// Utilidades de interface: criação de elementos, formatos, chamadas ao worker e registros.
import { VERSAO } from '../versao.js';

export const $ = (s) => document.querySelector(s);
export function h(tag, at = {}, ...filhos) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(at || {})) { if (v == null || v === false) continue; if (k.startsWith('on')) e.addEventListener(k.slice(2), v); else if (k === 'class') e.className = v; else if (k in e && typeof v !== 'string') e[k] = v; else e.setAttribute(k, v === true ? '' : v); }
  for (const f of filhos.flat(9)) if (f != null && f !== false) e.append(f.nodeType ? f : document.createTextNode(f)); return e;
}
const F = {}; export const num = (x, c = 1) => (x == null || !Number.isFinite(x) ? 'não medido' : (F[c] ||= new Intl.NumberFormat('pt-BR', { minimumFractionDigits: c, maximumFractionDigits: c })).format(x));
export const reais = (x) => new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(x);
export const tempo = (s) => { const m = Math.round(s / 60); return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')} min`; };
export const bytes = (n) => (n > 1e6 ? num(n / 1e6, 1) + ' MB' : num(n / 1e3, 0) + ' kB');

/* Registros: ficam só na memória e nunca incluem o nome do paciente. */
const L = []; export const registros = L;
export function registrar(nivel, texto, dados) { L.push({ t: new Date(), nivel, texto, dados }); if (L.length > 3000) L.shift(); }
export const textoRegistros = () => `CranioMolde ${VERSAO}\n` + L.map((r) => `${r.t.toLocaleTimeString('pt-BR')} [${r.nivel}] ${r.texto}${r.dados !== undefined ? ' ' + JSON.stringify(r.dados, (k, v) => (typeof v === 'number' ? +v.toFixed(4) : v)) : ''}`).join('\n');
addEventListener('error', (e) => registrar('erro', e.message, { onde: `${(e.filename || '').split('/').pop()}:${e.lineno}` })); addEventListener('unhandledrejection', (e) => registrar('erro', String(e.reason?.message || e.reason)));

/* Worker do núcleo */
let W = null, seq = 0; const espera = new Map();
export function iniciarNucleo() {
  W = new Worker(new URL('../workers/nucleo.worker.js', import.meta.url), { type: 'module', name: 'nucleo' });
  W.onmessage = ({ data: d }) => { const p = espera.get(d.id); if (!p) return; if (d.prog !== undefined) { p.prog?.(d.prog, d.texto); return; } espera.delete(d.id); if (d.erro) { registrar('erro', `${p.nome}: ${d.erro}`, { pilha: (d.pilha || '').split('\n').slice(1, 3).join(' ').trim().slice(0, 200) }); p.rej(new Error(d.erro)); } else { if (d.ms > 200) registrar('tempo', p.nome, { ms: Math.round(d.ms) }); p.res(d.ok); } };
  W.onerror = (e) => { const m = 'O processamento parou. ' + (/memory|alloc/i.test(e.message || '') ? 'Faltou memória: feche outros programas ou use o modo simplificado.' : 'Recarregue a página.'); registrar('erro', 'worker: ' + (e.message || 'falha')); for (const p of espera.values()) p.rej(new Error(m)); espera.clear(); };
}
export const chamar = (nome, args, prog) => new Promise((res, rej) => { const id = ++seq; espera.set(id, { nome, res, rej, prog }); W.postMessage({ id, nome, args }); });

/* Indicador de espera */
let cont = 0, atraso = 0;
export async function ocupar(texto, f) {
  cont++; const mostra = (p, t) => { $('#ocBarra').value = p ?? 0; if (t) $('#ocTexto').textContent = t; }; mostra(0, texto); clearTimeout(atraso); atraso = setTimeout(() => { if (cont) $('#ocupado').hidden = false; }, 180);
  try { return await f(mostra); } finally { if (--cont === 0) { clearTimeout(atraso); $('#ocupado').hidden = true; } }
}
export function folha(titulo, ...corpo) { const d = $('#folha'); $('#folhaTit').textContent = titulo; $('#folhaCorpo').replaceChildren(...corpo.flat(9).filter(Boolean)); if (!d.open) d.showModal(); d.scrollTop = 0; return d; }
export const fecharFolha = () => $('#folha').close();
export const falhou = (titulo, e) => folha(titulo, h('p', {}, e?.message || String(e)), h('p', { class: 'nota' }, 'Os detalhes estão em Menu, Registros.'));

export function baixar(nome, partes, tipo = 'application/octet-stream') { const u = URL.createObjectURL(new Blob(Array.isArray(partes) ? partes : [partes], { type: tipo })), a = h('a', { href: u, download: nome }); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 60000); }

/* Controles */
/** Barra + número ligados. aoMudar(valor, final) */
export function campo(rotulo, { min, max, passo = 0.1, valor, unidade = 'mm', faixa = true, nota }, aoMudar) {
  const id = 'c' + (++seq), n = h('input', { type: 'number', id, min: String(min), max: String(max), step: String(passo) }), r = faixa && h('input', { type: 'range', min: String(min), max: String(max), step: String(passo), 'aria-label': rotulo }); n.value = valor; if (r) r.value = valor;
  const vai = (v, fim) => { v = Math.max(min, Math.min(max, Number(v))); if (!Number.isFinite(v)) return; if (r) r.value = v; if (fim) n.value = +v.toFixed(4); else if (document.activeElement !== n) n.value = +v.toFixed(4); aoMudar(v, fim); };
  if (r) { r.addEventListener('input', () => { n.value = r.value; vai(r.value, false); }); r.addEventListener('change', () => vai(r.value, true)); } n.addEventListener('change', () => vai(n.value, true));
  const e = h('div', { class: 'campo' + (faixa ? '' : ' semfaixa') }, h('label', { for: id }, rotulo), r, h('span', { class: 'num' }, n, unidade), nota && h('small', {}, nota)); e.definir = (v) => { n.value = v; if (r) r.value = v; }; return e;
}
export function opcoes(lista, valor, aoMudar, pilha = false) { const b = lista.map(([v, t, s]) => h('button', { type: 'button', 'aria-pressed': String(v === valor), onclick: () => { for (const x of b) x.setAttribute('aria-pressed', String(x === b[lista.findIndex((l) => l[0] === v)])); aoMudar(v); } }, t, s && h('span', {}, s))); return h('div', { class: 'opcoes' + (pilha ? ' pilha' : ''), role: 'group' }, b); }
export const marcar = (texto, valor, aoMudar) => { const i = h('input', { type: 'checkbox', onchange: () => aoMudar(i.checked) }); i.checked = valor; return h('label', { class: 'marcar' }, i, h('span', {}, texto)); };
export const tabela = (linhas, cab) => h('table', {}, cab && h('thead', {}, h('tr', {}, cab.map((c, i) => h('th', { class: i ? 'n' : '', scope: 'col' }, c)))), h('tbody', {}, linhas.filter(Boolean).map((l) => h('tr', {}, l.map((c, i) => h(i ? 'td' : 'th', i ? { class: 'n' } : { scope: 'row' }, c))))));
export const checagem = (itens) => h('ul', { class: 'checar' }, itens.map((i) => h('li', { class: i.nivel === 'ok' || i.ok === true ? '' : i.nivel === 'aviso' ? 'aviso' : 'erro' }, h('span', {}, h('b', {}, i.item + ': '), i.texto))));
export const lista = (e, F2) => { const o = h('select', { onchange: () => F2(o.value) }, e.map(([v, t, s]) => h('option', { value: v, selected: !!s }, t))); return o; };

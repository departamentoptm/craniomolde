// Núcleo de processamento. Guarda o exame em memória e responde a chamadas da interface.
// Depois de carregar os próprios módulos, este worker perde o acesso à rede.
import * as D from '../core/dicom.js';
import * as V from '../core/volume.js';
import * as C from '../core/cranio.js';
import * as P from '../core/protese.js';
import * as M from '../core/molde.js';
import * as S from '../core/superficie.js';
import * as Me from '../core/medidas.js';
import * as A from '../core/arquivos.js';
import { validar } from '../core/validacao.js';
import { cranioSintetico, tomografar } from '../core/fantoma.js';
import { ambiente } from '../core/codecs.js';
import { zipSync, unzipSync, gzipSync, gunzipSync, strToU8, strFromU8 } from '../../vendor/fflate.js';
import Manifold from '../../vendor/manifold.js';

const E = { edicoes: [], desfazer: [] }; let W = null, prog = () => {};
const vendor = (p) => new URL('../../vendor/' + p, import.meta.url);

/** Carrega tudo que será usado e então bloqueia a rede: nada do exame pode sair deste worker. */
async function preparar() {
  const bin = async (u) => { const r = await fetch(u); if (!r.ok) throw new Error('Arquivo do programa não encontrado: ' + u.pathname.split('/').pop()); return new Uint8Array(await r.arrayBuffer()); };
  const nomes = ['openjpegwasm_decode', 'charlswasm_decode', 'libjpegturbowasm_decode'], cache = {}; await Promise.all(nomes.map(async (n) => { cache[n + '.wasm'] = await bin(vendor(`codecs/${n}.wasm`)); await import(vendor(`codecs/${n}.js`).href); })); await import(vendor('jpeg-lossless.js').href);
  ambiente.lerBinario = async (u) => cache[u.pathname.split('/').pop()];
  W = await Manifold({ wasmBinary: await bin(vendor('manifold.wasm')) }); W.setup();
  const negar = () => { throw new Error('Rede bloqueada por segurança'); };
  for (const k of ['fetch', 'XMLHttpRequest', 'WebSocket', 'EventSource', 'WebTransport', 'importScripts']) try { Object.defineProperty(self, k, { value: negar, configurable: false, writable: false }); } catch { /* sem suporte neste navegador */ }
  try { navigator.sendBeacon = negar; } catch { /* só leitura */ }
  return { rede: 'bloqueada' };
}

const malhaMsg = (m) => { const nor = S.normais(m); return { pos: m.pos.slice(), tri: m.tri.slice(), nor }; };
const exige = (x, t) => { if (!x) throw new Error(t); return x; };

const fn = {
  preparar,
  async indexar({ fontes }) {
    fontes = await D.expandirZips(fontes, (t) => prog(0.02, t)); const r = await D.indexar(fontes, prog); E.idx = r;
    const nomes = [...new Set(r.imagens.map((i) => i.h.paciente).filter(Boolean))];
    return { series: r.series.map((s) => ({ id: s.id, n: s.n, valida: s.valida, motivo: s.motivo, passo: s.passo, axial: s.axial, osso: s.osso, desc: s.h.descSerie || '(sem descrição)', kernel: s.h.kernel, pixel: s.h.pixel, espessura: s.h.espessura, ts: D.SINTAXES[s.h.ts] || s.h.ts, dataEstudo: s.h.dataEstudo, estudo: s.h.estudo, fabricante: s.h.fabricante })), pacientes: nomes, arquivos: fontes.length, ignorados: r.ignorados.length, dicomdir: r.dicomdir };
  },
  demonstracao() { const F = cranioSintetico({ demo: true }); prog(0.2, 'Criando um crânio sintético'); const L = tomografar(F.sdf, { lo: [-80, -98, -118], hi: [80, 96, 80], sp: [0.7, 0.7, 0.8], serie: '1.2.826.0.1.0' }); return fn.indexar({ fontes: L }); },
  async carregar({ id, simplificado }) {
    const s = exige(E.idx?.series[id], 'Série não encontrada'); E.vol = null; E.osso = null; E.edicoes = []; E.desfazer = [];
    const r = await D.montarVolume(s, prog); E.vol = r.vol; E.simplificado = simplificado; if (simplificado) { E.vol = V.reduzir(r.vol, Math.max(1, Math.round(0.8 / r.vol.spacing[0])), Math.max(1, Math.round(0.8 / r.vol.spacing[2]))); r.auditoria.itens.push({ nivel: 'aviso', item: 'Modo simplificado', texto: `Volume reduzido para ${E.vol.spacing.map((x) => x.toFixed(2)).join(' × ')} mm por média de blocos; a precisão é menor` }); }
    E.idx = null; return { auditoria: r.auditoria, dims: E.vol.dims, spacing: E.vol.spacing, origin: E.vol.origin, saturados: r.vol.saturados };
  },
  cranio({ limiar, incluir = [], edicoes = null }) {
    exige(E.vol, 'Carregue um exame'); prog(0.1, 'Separando o crânio do suporte e de peças soltas'); E.limiar = limiar; E.incluir = incluir;
    const r = C.isolarCranio(E.vol, limiar, { incluir }); E.osso = r.osso; E.lo = r.lo; E.hi = r.hi; E.desfazer = []; const eds = edicoes || E.edicoes; E.edicoes = []; for (const e of eds) pincel(e); E.an = null; E.F = null;
    prog(0.6, 'Gerando a superfície 3D'); return { malha: malhaCranio(), cm3: r.cm3, soltas: r.removidas, cortado: r.cortado, centro: S.caixa(ultimaMalha.pos) };
  },
  editarOsso(e) { pincel(e); E.an = null; return { malha: malhaCranio(), n: E.edicoes.length }; },
  desfazerOsso() { const d = E.desfazer.pop(); if (d) { E.edicoes.pop(); for (let i = 0; i < d.idx.length; i++) E.osso.data[d.idx[i]] = d.val[i]; } E.an = null; return { malha: malhaCranio(), n: E.edicoes.length }; },
  analisar() { exige(E.osso, 'Gere o crânio primeiro'); if (!E.an) E.an = C.analisar(E.osso, E.limiar, prog); const a = E.an; return { falhas: a.falhas, simetria: { n: a.simetria.n, p: a.simetria.p, erro: a.simetria.erro, erro95: a.simetria.erro95 }, C: a.C, R: a.R }; },
  falha({ semente }) { if (!E.an) fn.analisar(); prog(0.4, 'Seguindo a borda óssea'); E.F = P.prepararFalha(E.osso, E.limiar, E.an, semente); return resumoFalha(); },
  /** Durante o arrasto (final=false) reaproveita o mapa; ao soltar, recalcula só a partir dos pontos, para o resultado não depender da ordem dos cliques. */
  contorno({ pontos, final = true }) {
    if (!E.an) fn.analisar(); if (final || !E.F || distanciaEixo(E.F, pontos) > 0.35) E.F = P.prepararFalha(E.osso, E.limiar, E.an, { pontos }); else { P.definirContorno(E.F, pontos); E.F.manual = true; E.F.qualidade = P.medirBorda(E.F); }
    return resumoFalha();
  },
  curvatura({ modo, pontos = [], ajuste, tipoEsp = 'uniforme', esp = 0 }) {
    const F = exige(E.F, 'Defina o contorno da falha'), ch = JSON.stringify([modo, pontos]); if (E.curvCh !== ch || E.curvF !== F || F.versao !== E.curvV) { E.curv = P.curvatura(F, E.an, { modo, pontos }); E.curvCh = ch; E.curvF = F; E.curvV = F.versao; }
    const R = P.ajustarSuperficie(F, E.curv.R, ajuste); let t = esp; if (tipoEsp === 'variavel') { const v = P.espessuraVariavel(F, E.an); if (!v) throw new Error('Não há osso suficiente para calcular a espessura variável'); t = v.map((x) => Math.max(0.5, x + esp)); }
    E.R = R; E.T = t; E.Rint = tipoEsp === 'variavel' || esp > 0 ? P.superficieInterna(F.mapa, R, t) : null; const m = P.previa(F, R, E.Rint);
    let faixa = null; if (tipoEsp === 'variavel') { const L = []; for (let q = 0; q < F.mapa.N; q += 5) if (F.regiao[q]) L.push(t[q]); L.sort((a, b) => a - b); faixa = [L[Math.floor(L.length * 0.02)], L[L.length >> 1], L[Math.floor(L.length * 0.98)]]; }
    return { malha: malhaMsg(m), info: E.curv.info, perfil: P.perfilBorda(F, t), faixa };
  },
  protese({ op }) {
    exige(E.Rint, 'Defina uma espessura maior que zero'); const F = E.F, furos = op.furos ? P.posicoesFuros(F, E.R, op.furos) : [], emin = typeof E.T === 'number' ? E.T : null;
    const z = P.solidoProtese(F, E.osso, E.R, E.Rint, { ...op, furos, espessuraMin: emin, voxel: E.simplificado ? 0.7 : op.voxel || 0.45 }, (p, t) => prog(p * 0.7, t)); if (z.vazio) throw new Error('A prótese ficou vazia: aumente a espessura ou revise o contorno');
    prog(0.72, 'Limpando a malha'); const m = M.limpar(W, z.malha, 0.01); E.pr = { malha: m, campo: z.campo }; E.ori = M.orientar(m, E.an.C, F.mapa.e3); E.mo = null;
    prog(0.85, 'Medindo'); const med = Me.medir(m, E.ori.R), esp = Me.espessuraMedida(m, E.an.C), cx = S.caixa(m.pos), reg = recorteOsso(cx, 10), ossoM = S.marchingCubes(reg, E.limiar, 1), enc = esp ? Me.avaliarEncaixe(m, esp.lado, ossoM, V.amostrador(E.osso, C.FORA), E.limiar, z.campo) : null;
    E.med = { ...med, espessura: esp && { min: esp.min, media: esp.media, max: esp.max }, encaixe: enc, degrau: E.curv.info.degrau, retencao: E.ori.retencao }; return { malha: malhaMsg(m), medidas: E.med, furos: furos.length };
  },
  molde({ op }) {
    exige(E.pr, 'Gere a prótese primeiro'); E.mo = M.gerarMolde(W, E.pr.malha, E.pr.campo, E.an.C, E.F.mapa.e3, op, prog); const m = E.mo; prog(0.95, 'Preparando a visualização');
    m.mesa = m.pecas.map((p) => M.paraMesa(p, m)); return { dims: m.dims, altura: m.altura, retencao: m.retencao, R: m.R, t: m.t, pecas: m.pecas.map((p, i) => ({ id: p.id, metade: p.metade, parte: p.parte, volume: p.volume, tam: m.mesa[i].tam, paciente: malhaMsg(M.paraPaciente(p, m)), mesa: malhaMsg(m.mesa[i].malha), topologia: S.topologia(p.malha) })) };
  },
  divisao({ impressora, folga }) { return M.sugerirDivisao(exige(E.mo, 'Gere o molde primeiro'), impressora, folga); },
  posicionar({ virar, giro }) { const m = exige(E.mo, 'Gere o molde primeiro'); m.mesa = m.pecas.map((p) => M.paraMesa(p, m, { virar, giro })); return { pecas: m.mesa.map((x) => ({ mesa: malhaMsg(x.malha), tam: x.tam })) }; },
  pecaMesa({ id }) { const i = E.mo.pecas.findIndex((p) => p.id === id); const m = E.mo.mesa[i].malha; return { pos: m.pos.slice(), tri: m.tri.slice() }; },
  corte({ eixo, pos }) { return corte(eixo, pos); },
  tocar({ o, d, borda }) { const r = tocar(o, d); return borda ? tocarBorda(o, d, r) : r; },
  exportar({ itens, formato, coord, codigo, detalhe, relatorio }) { return exportar(itens, formato, coord, codigo, detalhe, relatorio); },
  async comparar({ fonte }) {
    const m = exige(E.pr, 'Gere a prótese primeiro').malha, b = new Uint8Array(await fonte.blob.arrayBuffer()), L = [];
    if (/\.stl$/i.test(fonte.nome)) L.push({ nome: fonte.nome, malha: A.lerStl(b) }); else if (/\.nrrd$/i.test(fonte.nome)) { const s = A.lerSegNrrd(b); for (const g of s.segmentos) { prog(0.3, `Lendo o segmento ${g.nome}`); L.push({ nome: g.nome, malha: malhaSegmento(s, g.valor) }); } } else throw new Error('Use um arquivo .stl ou .seg.nrrd');
    let best = null; const c = S.caixa(m.pos), cen = (x) => x.lo.map((v, i) => (v + x.hi[i]) / 2); for (const x of L) { if (!x.malha.tri.length) continue; const k = S.caixa(x.malha.pos), d = Math.hypot(...cen(k).map((v, i) => v - cen(c)[i])) + Math.hypot(...k.tam.map((v, i) => v - c.tam[i])); if (!best || d < best.d) best = { ...x, d }; }
    exige(best, 'O arquivo não tem superfície'); if (best.d > 120) throw new Error('A referência está em outra posição. Ela precisa estar nas coordenadas do mesmo exame (LPS)'); prog(0.6, 'Comparando superfícies'); const r = Me.comparar(m, best.malha); return { nome: best.nome, ...r, volumeRef: Math.abs(S.volumeMalha(best.malha)) / 1000, volume: S.volumeMalha(m) / 1000 };
  },
  async validar() { return validar(prog); },
  salvar({ estado }) {
    exige(E.vol, 'Não há exame para salvar'); prog(0.2, 'Recortando o volume ao redor do crânio'); const f = E.vol.spacing.map((s) => Math.ceil(8 / s)), lo = E.lo ? E.lo.map((v, a) => Math.max(0, v - f[a])) : [0, 0, 0], hi = E.hi ? E.hi.map((v, a) => Math.min(E.vol.dims[a] - 1, v + f[a])) : E.vol.dims.map((v) => v - 1), r = V.recortar(E.vol, lo, hi);
    prog(0.5, 'Compactando'); const z = zipSync({ 'projeto.json': [strToU8(JSON.stringify({ formato: 'craniomolde', versao: 1, simplificado: E.simplificado, volume: { dims: r.dims, spacing: r.spacing, origin: r.origin }, edicoes: E.edicoes, estado })), { level: 6 }], 'volume.i16.gz': [gzipSync(new Uint8Array(r.data.buffer, r.data.byteOffset, r.data.byteLength), { level: 1 }), { level: 0 }] }); return { bytes: z };
  },
  async abrir({ fonte }) {
    let z; try { z = unzipSync(new Uint8Array(await fonte.blob.arrayBuffer())); } catch { throw new Error('Este arquivo não é um projeto do CranioMolde'); } if (!z['projeto.json']) throw new Error('Este arquivo não é um projeto do CranioMolde');
    const j = JSON.parse(strFromU8(z['projeto.json'])); prog(0.4, 'Restaurando o volume'); const d = gunzipSync(z['volume.i16.gz']); E.vol = { ...j.volume, data: new Int16Array(d.buffer, d.byteOffset, d.byteLength / 2) }; E.simplificado = j.simplificado; E.osso = null; E.an = null; E.F = null; E.edicoes = j.edicoes || []; return { estado: j.estado, dims: E.vol.dims, spacing: E.vol.spacing, origin: E.vol.origin };
  },
  limparTudo() { for (const k in E) delete E[k]; E.edicoes = []; E.desfazer = []; return {}; }
};

let ultimaMalha = null;
function malhaCranio() { const o = E.osso, f = Math.max(1, Math.round((E.simplificado ? 1.4 : 0.9) / o.spacing[0])), g = Math.max(1, Math.round((E.simplificado ? 1.4 : 0.9) / o.spacing[2])); ultimaMalha = S.marchingCubes(f > 1 || g > 1 ? V.reduzir(o, f, g) : o, E.limiar, 1); return malhaMsg(ultimaMalha); }

/** Pincel esférico: acrescenta ou apaga osso, com borda suave abaixo do voxel. */
function pincel({ tipo, p, r }) {
  const o = E.osso, L = E.limiar, c = V.indiceDoPonto(o, p), idx = [], val = [], lo = [0, 1, 2].map((a) => Math.max(0, Math.floor(c[a] - r / o.spacing[a] - 1))), hi = [0, 1, 2].map((a) => Math.min(o.dims[a] - 1, Math.ceil(c[a] + r / o.spacing[a] + 1)));
  for (let k = lo[2]; k <= hi[2]; k++) for (let j = lo[1]; j <= hi[1]; j++) for (let i = lo[0]; i <= hi[0]; i++) { const d = r - Math.hypot((i - c[0]) * o.spacing[0], (j - c[1]) * o.spacing[1], (k - c[2]) * o.spacing[2]); if (d < -0.8) continue; const q = (k * o.dims[1] + j) * o.dims[0] + i, v = o.data[q], n = tipo === 'osso' ? Math.max(v, Math.min(1200, Math.round(L + d * 500))) : Math.min(v, Math.max(C.FORA, Math.round(L - d * 500))); if (n !== v) { idx.push(q); val.push(v); o.data[q] = n; } }
  E.edicoes.push({ tipo, p, r }); E.desfazer.push({ idx: Uint32Array.from(idx), val: Int16Array.from(val) }); if (E.desfazer.length > 60) E.desfazer.shift();
}
function distanciaEixo(F, pontos) { let m = [0, 0, 0]; for (const p of pontos) { const v = p.map((x, a) => x - F.mapa.C[a]), n = Math.hypot(...v); m = m.map((x, a) => x + v[a] / n); } const n = Math.hypot(...m) || 1; return Math.acos(Math.max(-1, Math.min(1, m.reduce((s, x, a) => s + x / n * F.mapa.e3[a], 0)))); }
function resumoFalha() {
  const F = E.F; F.versao = E.versaoF = (E.versaoF || 0) + 1; const mn = P.minimoDePontos(F.contorno); if (!F.manual) E.minimoAuto = { N: mn.N, e: F.mapa.e3 };
  // Em contorno manual, o mínimo vem da borda óssea detectada na mesma região, quando existe
  const a = E.minimoAuto; F.minimo = F.manual && a && a.e.reduce((s, x, k) => s + x * F.mapa.e3[k], 0) > 0.85 ? a.N : mn.N; if (!F.pontos) F.pontos = mn.pontos; const v = P.validarContorno(F, F.pontos, F.minimo);
  return { contorno: F.contorno, pontos: F.pontos, minimo: F.minimo, desvio: mn.p95, areaCm2: F.areaCm2, perimetro: F.perimetro, qualidade: F.qualidade, validacao: v, manual: F.manual, eixo: F.mapa.e3, centro: F.mapa.ponto(0, 0, F.mapa.em(F.E, 0, 0) || F.mapa.R0) };
}
function recorteOsso(cx, m) { const o = E.osso, a = V.indiceDoPonto(o, cx.lo.map((x) => x - m)).map((x) => Math.max(0, Math.floor(x))), b = V.indiceDoPonto(o, cx.hi.map((x) => x + m)).map((x, i) => Math.min(o.dims[i] - 1, Math.ceil(x))); return V.recortar(o, a, b); }
function malhaSegmento(s, valor) { const n = s.dims[0] * s.dims[1] * s.dims[2], b = new Int16Array(n); for (let i = 0; i < n; i++) b[i] = s.data[i] === valor ? 1000 : 0; const v = D.reordenar(b, s.dims, s.origin, s.eixos), f = Float32Array.from(v.data); V.gauss(f, v.dims, v.spacing, 0.4); return S.marchingCubes({ ...v, data: f }, 500, 1); }

/** Corte 2D do exame original em tons de cinza (janela de osso), na posição LPS pedida. */
function corte(eixo, pos) {
  const v = exige(E.vol, 'Carregue um exame'), [nx, ny, nz] = v.dims, d = v.data, a = { sagital: 0, coronal: 1, axial: 2 }[eixo], k = Math.max(0, Math.min(v.dims[a] - 1, Math.round((pos - v.origin[a]) / v.spacing[a]))), [u, w] = a === 0 ? [1, 2] : a === 1 ? [0, 2] : [0, 1], W0 = v.dims[u], H = v.dims[w], o = new Uint8Array(W0 * H), c = (h) => { const x = (h + 450) * 255 / 1900; return x < 0 ? 0 : x > 255 ? 255 : x; };
  if (a === 2) { const b = k * nx * ny; for (let i = 0; i < nx * ny; i++) o[i] = c(d[b + i]); } else if (a === 1) { for (let z = 0, q = 0; z < nz; z++) { const b = (z * ny + k) * nx; for (let x = 0; x < nx; x++) o[q++] = c(d[b + x]); } } else for (let z = 0, q = 0; z < nz; z++) for (let y = 0; y < ny; y++) o[q++] = c(d[(z * ny + y) * nx + k]);
  return { eixo, pos: v.origin[a] + k * v.spacing[a], w: W0, h: H, du: v.spacing[u], dw: v.spacing[w], u0: v.origin[u], w0: v.origin[w], cinza: o };
}
/** Ao marcar o contorno, um clique que passa pela falha não deve cair do outro lado do crânio: vale a superfície esperada. */
function tocarBorda(o, d, r) {
  if (!E.an) return r; const { mapa, E: S } = E.an._g, f = (t) => { const w = mapa.uvr([o[0] + t * d[0], o[1] + t * d[1], o[2] + t * d[2]]), s = mapa.em(S, w[0], w[1]); return s === s ? w[2] - s : NaN; }, tm = (E.an.C[0] - o[0]) * d[0] + (E.an.C[1] - o[1]) * d[1] + (E.an.C[2] - o[2]) * d[2]; let a = tm - 150, t = null; for (let x = a; x < tm + 20; x += 1) { const v = f(x); if (v <= 0) { let lo = x - 1, hi = x; for (let i = 0; i < 10; i++) { const m = (lo + hi) / 2; if (f(m) <= 0) hi = m; else lo = m; } t = hi; break; } }
  if (t == null) return r; const osso = r && (r.p[0] - o[0]) * d[0] + (r.p[1] - o[1]) * d[1] + (r.p[2] - o[2]) * d[2]; return r && osso < t + 9 ? r : { p: [o[0] + t * d[0], o[1] + t * d[1], o[2] + t * d[2]], esperado: true };
}
/** Primeiro encontro de um raio (LPS) com a superfície do osso. */
function tocar(o, d) {
  const v = E.osso; if (!v) return null; const am = V.amostrador(v, C.FORA), lo = v.origin, hi = v.dims.map((n, a) => lo[a] + (n - 1) * v.spacing[a]); let t0 = 0, t1 = 1e9; for (let a = 0; a < 3; a++) { if (Math.abs(d[a]) < 1e-9) { if (o[a] < lo[a] || o[a] > hi[a]) return null; continue; } const x = (lo[a] - o[a]) / d[a], y = (hi[a] - o[a]) / d[a]; t0 = Math.max(t0, Math.min(x, y)); t1 = Math.min(t1, Math.max(x, y)); } if (t0 > t1) return null;
  const P0 = (t) => [o[0] + t * d[0], o[1] + t * d[1], o[2] + t * d[2]]; let ant = -1e4; for (let t = t0; t <= t1; t += 0.3) { const h = am(...P0(t)); if (h >= E.limiar) { let a = t - 0.3, b = t; for (let i = 0; i < 12; i++) { const m = (a + b) / 2; if (am(...P0(m)) >= E.limiar) b = m; else a = m; } return { p: P0(b) }; } ant = h; } return null;
}

function exportar(itens, formato, coord, codigo, detalhe, relatorio) {
  const saida = [], conf = [], ext = formato === '3mf' ? '3mf' : 'stl', nome = (o, c) => `CM-${codigo}_${o}_${c}_mm.${ext}`; let k = 0;
  const grava = (obj, malha, c, matriz = null, grupo = null) => {
    prog(k++ / (itens.length + 1), `Gravando ${obj}`); if (!malha.tri.length) throw new Error(`O objeto ${obj} está vazio`); let partes; const esp = c === 'LPS' ? 'LPS' : 'MESA';
    if (formato === '3mf') { partes = A.tresMF(grupo || [{ nome: obj, malha, matriz }], { Title: `${codigo} ${obj}`, Description: `Coordenadas ${esp}, milimetros, escala 1:1` }); const x = unzipSync(partes[0])['3D/3dmodel.model'], n = contar(x, '<vertex '), t = contar(x, '<triangle '); conf.push({ arquivo: nome(obj, c), ok: n === malha.pos.length / 3 && t === malha.tri.length / 3, erroMaxMm: 5e-7, triangulos: t }); }
    else { partes = (formato === 'ascii' ? A.stlAscii : A.stlBinario)(malha, `${codigo} ${obj}`, esp); const r = Me.conferirStl(partes, malha, !!grupo); conf.push({ arquivo: nome(obj, c), ok: r.ok, erroMaxMm: r.erroMaxMm, triangulos: malha.tri.length / 3 }); }
    saida.push({ nome: nome(obj, c), partes });
  };
  const deMalhas = (L) => { let np = 0, nt = 0; for (const m of L) { np += m.pos.length; nt += m.tri.length; } const pos = new Float32Array(np), tri = new Uint32Array(nt); let a = 0, b = 0; for (const m of L) { pos.set(m.pos, a); for (let i = 0; i < m.tri.length; i++) tri[b + i] = m.tri[i] + a / 3; a += m.pos.length; b += m.tri.length; } return { pos, tri }; };
  for (const it of itens) {
    if (it === 'cranio') { const f = detalhe === 'total' ? 1 : Math.max(1, Math.round(0.9 / E.osso.spacing[0])); grava('cranio-completo', S.marchingCubes(f > 1 ? V.reduzir(E.osso, f, 1) : E.osso, E.limiar, 1), 'LPS'); }
    else if (it === 'regiao') { const c = E.pr ? S.caixa(E.pr.malha.pos) : S.caixa(Float32Array.from(E.F.contorno.flat())); grava('cranio-regiao-da-falha', S.marchingCubes(recorteOsso(c, 15), E.limiar, 1), 'LPS'); }
    else if (it === 'protese') grava('protese', E.pr.malha, 'LPS');
    else if (it === 'molde') { const g = E.mo.pecas.map((p) => ({ nome: 'molde-' + p.id, malha: M.paraPaciente(p, E.mo) })); grava('molde-montado', deMalhas(g.map((x) => x.malha)), 'LPS', null, g); }
    else if (it.startsWith('peca:')) { const i = E.mo.pecas.findIndex((p) => p.id === it.slice(5)), p = E.mo.pecas[i], z = E.mo.mesa[i]; if (coord === 'LPS') grava('molde-' + p.id, M.paraPaciente(p, E.mo), 'LPS'); else if (formato === '3mf') grava('molde-' + p.id, M.paraPaciente(p, E.mo), 'MESA', { R: z.R, t: z.t }); else grava('molde-' + p.id, z.malha, 'MESA'); }
  }
  const mats = E.mo ? E.mo.pecas.map((p, i) => `  molde-${p.id}: ${[0, 1, 2].map((r) => `[${[...E.mo.mesa[i].R.slice(3 * r, 3 * r + 3), E.mo.mesa[i].t[r]].map((x) => x.toFixed(9)).join(' ')}]`).join(' ')}`).join('\n') : '';
  const rel = `${relatorio}\n\nARQUIVOS (releitura após a gravação)\n${conf.map((c) => `  ${c.ok ? 'OK ' : 'ERRO'} ${c.arquivo}: ${c.triangulos} triângulos, desvio máximo ${c.erroMaxMm.toFixed(6).replace('.', ',')} mm`).join('\n')}\n\nTRANSFORMAÇÕES RÍGIDAS mesa ← LPS (p' = R·p + t, linhas [R|t], mm, sem escala)\n${mats || '  nenhuma'}\n`;
  if (conf.some((c) => !c.ok)) throw new Error('A conferência de um arquivo falhou: ' + conf.filter((c) => !c.ok).map((c) => c.arquivo).join(', ')); saida.push({ nome: `CM-${codigo}_relatorio.txt`, partes: [strToU8('\ufeff' + rel)] });
  return { arquivos: saida, conferencia: conf };
}
function contar(b, s) { const p = strToU8(s); let n = 0; for (let i = b.indexOf(p[0]); i >= 0; i = b.indexOf(p[0], i + 1)) { let j = 1; while (j < p.length && b[i + j] === p[j]) j++; if (j === p.length) n++; } return n; }

function transferiveis(x, L = [], viu = new Set()) { if (!x || typeof x !== 'object') return L; if (ArrayBuffer.isView(x)) { if (!viu.has(x.buffer)) { viu.add(x.buffer); L.push(x.buffer); } return L; } for (const k in x) transferiveis(x[k], L, viu); return L; }
let fila = Promise.resolve();
self.onmessage = ({ data: { id, nome, args } }) => {
  fila = fila.then(async () => {
    prog = (p, t) => self.postMessage({ id, prog: p, texto: t }); const t0 = performance.now();
    try { const r = await fn[nome](args || {}); self.postMessage({ id, ok: r, ms: performance.now() - t0 }, transferiveis(r)); } catch (e) { self.postMessage({ id, erro: e?.message || String(e), pilha: e?.stack, ms: performance.now() - t0 }); }
  });
};

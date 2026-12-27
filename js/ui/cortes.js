// Cortes sagital, coronal e axial do exame, com os contornos das malhas sobrepostos.
import { h, num, chamar } from './base.js';

const DEF = { axial: { t: 'Axial', u: 0, w: 1, a: 2, sobe: false, l: ['D', 'E', 'A', 'P'] }, coronal: { t: 'Coronal', u: 0, w: 2, a: 1, sobe: true, l: ['D', 'E', 'S', 'I'] }, sagital: { t: 'Sagital', u: 1, w: 2, a: 0, sobe: true, l: ['A', 'P', 'S', 'I'] } };
export class Cortes {
  constructor(raiz, visores, ev) {
    this.ev = ev; this.v = {}; this.camadas = []; this.pts = []; this.sel = null; this.cruz = [0, 0, 0]; this.ferramenta = null;
    for (const e of ['axial', 'coronal', 'sagital']) {
      const c = h('canvas', { tabindex: '0', 'aria-label': `Corte ${DEF[e].t.toLowerCase()}. Use a roda do mouse para mudar de corte.` }), s = h('input', { type: 'range', min: '0', max: '1', step: '0.1', 'aria-label': `Posição do corte ${e}` }), o = h('output'), L = DEF[e].l;
      const cx = h('div', { class: 'corte' }, h('div', { class: 'visor' }, c, h('span', { class: 'ori o-e' }, L[0]), h('span', { class: 'ori o-d' }, L[1]), h('span', { class: 'ori o-c' }, L[2]), h('span', { class: 'ori o-b' }, L[3])), h('footer', {}, DEF[e].t, s, o, h('button', { type: 'button', onclick: (ev2) => { const g = visores.classList.toggle('grande'); cx.classList.toggle('sel', g); ev2.target.textContent = g ? 'Reduzir' : 'Ampliar'; } }, 'Ampliar')));
      raiz.append(cx); const V = this.v[e] = { ...DEF[e], e, c, s, o, img: null, pos: 0, ocup: false, prox: null, zoom: 1 }; s.addEventListener('input', () => this.ir(e, +s.value)); this.eventos(V); new ResizeObserver(() => this.desenhar(V)).observe(c.parentElement);
    }
  }
  exame({ dims, spacing, origin }) { this.ex = { dims, spacing, origin }; for (const V of Object.values(this.v)) { V.lo = origin[V.a]; V.hi = origin[V.a] + (dims[V.a] - 1) * spacing[V.a]; V.passo = spacing[V.a]; V.s.min = V.lo; V.s.max = V.hi; V.s.step = V.passo; } this.centrar(origin.map((o, a) => o + (dims[a] - 1) * spacing[a] / 2)); }
  centrar(p) { this.cruz = p.slice(); for (const V of Object.values(this.v)) this.ir(V.e, p[V.a], false); }
  ir(e, pos, mover = true) { const V = this.v[e]; if (!this.ex) return; V.pos = Math.max(V.lo, Math.min(V.hi, pos)); V.s.value = V.pos; V.o.textContent = num(V.pos) + ' mm'; if (mover) { this.cruz[V.a] = V.pos; for (const X of Object.values(this.v)) if (X !== V) this.desenhar(X); } this.buscar(V); }
  async buscar(V) { if (V.ocup) { V.prox = V.pos; return; } V.ocup = true; try { const r = await chamar('corte', { eixo: V.e, pos: V.pos }); const n = r.w * r.h, d = new Uint8ClampedArray(4 * n); for (let i = 0, j = 0; i < n; i++, j += 4) { d[j] = d[j + 1] = d[j + 2] = r.cinza[i]; d[j + 3] = 255; } const t = document.createElement('canvas'); t.width = r.w; t.height = r.h; t.getContext('2d').putImageData(new ImageData(d, r.w, r.h), 0, 0); V.img = { t, ...r }; this.desenhar(V); } catch { /* exame trocado */ } V.ocup = false; if (V.prox != null) { V.prox = null; this.buscar(V); } }
  camada(nome, malha, cor, larg = 2) { this.camadas = this.camadas.filter((c) => c.nome !== nome); if (malha) this.camadas.push({ nome, malha, cor, larg, vis: true }); this.tudo(); }
  mostrar(nome, v) { for (const c of this.camadas) if (c.nome === nome) c.vis = v; this.tudo(); }
  pontos(L, sel) { this.pts = L; this.sel = sel; this.tudo(); }
  tudo() { for (const V of Object.values(this.v)) this.desenhar(V); }
  limpar() { this.camadas = []; this.pts = []; this.ex = null; for (const V of Object.values(this.v)) { V.img = null; this.desenhar(V); V.o.textContent = ''; } }
  proj(V) { const I = V.img, w = V.c.clientWidth, a = V.c.clientHeight, W = I.w * I.du, H = I.h * I.dw, k = Math.min(w / W, a / H) * V.zoom, x0 = w / 2 - k * (I.u0 - I.du / 2 + W / 2 + (V.px || 0)), y0 = a / 2 + (V.sobe ? 1 : -1) * k * (I.w0 - I.dw / 2 + H / 2 + (V.py || 0)); return { k, px: (u) => x0 + k * u, py: (v) => y0 + (V.sobe ? -k : k) * v, u: (x) => (x - x0) / k, v: (y) => (y - y0) / (V.sobe ? -k : k) }; }
  desenhar(V) {
    const c = V.c, w = c.clientWidth, a = c.clientHeight, r = Math.min(devicePixelRatio || 1, 2); if (!w || !a) return; if (c.width !== Math.round(w * r) || c.height !== Math.round(a * r)) { c.width = Math.round(w * r); c.height = Math.round(a * r); } const g = c.getContext('2d'); g.setTransform(r, 0, 0, r, 0, 0); g.fillStyle = '#000'; g.fillRect(0, 0, w, a); const I = V.img; if (!I) return; const P = V.P = this.proj(V);
    g.imageSmoothingEnabled = true; g.save(); const x = P.px(I.u0 - I.du / 2), y = P.py(I.w0 - I.dw / 2); g.translate(x, y); if (V.sobe) g.scale(1, -1); g.drawImage(I.t, 0, 0, I.w * I.du * P.k, I.h * I.dw * P.k); g.restore();
    for (const L of this.camadas) { if (!L.vis) continue; g.beginPath(); seccao(L.malha, V.a, V.pos, V.u, V.w, (a1, b1, a2, b2) => { g.moveTo(P.px(a1), P.py(b1)); g.lineTo(P.px(a2), P.py(b2)); }); g.lineWidth = L.larg + 2; g.strokeStyle = 'rgba(0,0,0,.55)'; g.stroke(); g.lineWidth = L.larg; g.strokeStyle = L.cor; g.stroke(); }
    g.strokeStyle = 'rgba(91,141,239,.55)'; g.lineWidth = 1; g.beginPath(); const cu = P.px(this.cruz[V.u]), cv = P.py(this.cruz[V.w]); g.moveTo(cu, 0); g.lineTo(cu, a); g.moveTo(0, cv); g.lineTo(w, cv); g.stroke();
    this.pts.forEach((q, i) => { const d = Math.abs(q.p[V.a] - V.pos); if (d > 3 && i !== this.sel) return; g.globalAlpha = d > 3 ? 0.35 : 1; g.beginPath(); g.arc(P.px(q.p[V.u]), P.py(q.p[V.w]), i === this.sel ? 6 : 4.5, 0, 7); g.fillStyle = q.tipo === 'curva' ? '#fff' : '#1f6bff'; g.fill(); g.lineWidth = 2; g.strokeStyle = i === this.sel ? '#fff' : q.tipo === 'curva' ? '#1f6bff' : '#cfe0ff'; g.stroke(); g.globalAlpha = 1; });
  }
  lps(V, e) { const b = V.c.getBoundingClientRect(), p = [0, 0, 0]; p[V.a] = V.pos; p[V.u] = V.P.u(e.clientX - b.left); p[V.w] = V.P.v(e.clientY - b.top); return p; }
  pontoEm(V, e) { const b = V.c.getBoundingClientRect(), x = e.clientX - b.left, y = e.clientY - b.top; let m = 11, k = null; this.pts.forEach((q, i) => { if (Math.abs(q.p[V.a] - V.pos) > 3) return; const d = Math.hypot(V.P.px(q.p[V.u]) - x, V.P.py(q.p[V.w]) - y); if (d < m) { m = d; k = i; } }); return k; }
  eventos(V) {
    const c = V.c; let arr = null;
    c.addEventListener('wheel', (e) => { if (!V.img) return; e.preventDefault(); if (e.ctrlKey) { const p = this.lps(V, e), b = c.getBoundingClientRect(), k = V.P.k / V.zoom; V.zoom = Math.max(1, Math.min(8, V.zoom * (e.deltaY < 0 ? 1.15 : 1 / 1.15))); if (V.zoom > 1) { const K = k * V.zoom, I = V.img; V.px = p[V.u] - (I.u0 - I.du / 2 + I.w * I.du / 2) - (e.clientX - b.left - b.width / 2) / K; V.py = p[V.w] - (I.w0 - I.dw / 2 + I.h * I.dw / 2) + (V.sobe ? 1 : -1) * (e.clientY - b.top - b.height / 2) / K; } else V.px = V.py = 0; this.desenhar(V); } else this.ir(V.e, V.pos + Math.sign(e.deltaY) * V.passo * (e.shiftKey ? 5 : 1)); }, { passive: false });
    c.addEventListener('keydown', (e) => { const d = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1 }[e.key]; if (d) { e.preventDefault(); this.ir(V.e, V.pos + d * V.passo); } });
    c.addEventListener('pointerdown', (e) => { if (!V.img || e.button) return; c.setPointerCapture(e.pointerId); if (this.ferramenta === 'pontos') { const i = this.pontoEm(V, e); if (i != null) { arr = i; this.ev.selecionar?.(i); return; } this.ev.clicar?.(this.lps(V, e)); return; } if (this.ferramenta === 'pincel') { arr = 'pincel'; this.ev.pincel?.(this.lps(V, e)); return; } arr = 'cruz'; this.mira(V, e); });
    c.addEventListener('pointermove', (e) => { if (arr == null) return; if (arr === 'cruz') this.mira(V, e); else if (arr === 'pincel') this.ev.pincel?.(this.lps(V, e)); else this.ev.arrastar?.(arr, this.lps(V, e)); });
    c.addEventListener('pointerup', () => { const a = arr; arr = null; if (a === 'pincel') this.ev.fimPincel?.(); else if (typeof a === 'number') this.ev.fimArrasto?.(a); });
  }
  mira(V, e) { const p = this.lps(V, e); for (const X of Object.values(this.v)) if (X !== V) this.ir(X.e, p[X.a]); }
}
/** Interseção de uma malha com um plano alinhado aos eixos. */
export function seccao({ pos, tri }, a, c, u, w, cb) {
  for (let i = 0; i < tri.length; i += 3) {
    const A = 3 * tri[i], B = 3 * tri[i + 1], C = 3 * tri[i + 2], x = pos[A + a] - c, y = pos[B + a] - c, z = pos[C + a] - c, s = (x > 0) + (y > 0) + (z > 0); if (s === 0 || s === 3) continue; let n = 0, p0 = 0, p1 = 0, q0 = 0, q1 = 0;
    const cr = (P, Q, d, e) => { if ((d > 0) === (e > 0)) return; const t = d / (d - e), m = pos[P + u] + t * (pos[Q + u] - pos[P + u]), k = pos[P + w] + t * (pos[Q + w] - pos[P + w]); if (n++) { q0 = m; q1 = k; } else { p0 = m; p1 = k; } }; cr(A, B, x, y); cr(B, C, y, z); cr(C, A, z, x); if (n === 2) cb(p0, p1, q0, q1);
  }
}

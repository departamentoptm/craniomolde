// Mapa azimutal equidistante: "desenrola" o crânio em volta de um eixo, a partir de um ponto interno.
// Cada célula (u,v), em mm sobre a esfera de raio R0, é uma direção; superfícies viram raios r(u,v).
import { unit, cross, dot } from './coords.js';

export class Mapa {
  constructor(C, eixo, R0, h, meiaLargura) {
    this.C = C; this.R0 = R0; this.h = h; this.e3 = unit(eixo);
    this.e1 = unit(cross(Math.abs(this.e3[2]) > 0.95 ? [0, 1, 0] : [0, 0, 1], this.e3)); this.e2 = cross(this.e3, this.e1);
    this.m = Math.ceil(meiaLargura / h); this.n = 2 * this.m + 1; this.N = this.n * this.n;
  }
  uvDe(i, j) { return [(i - this.m) * this.h, (j - this.m) * this.h]; }
  dirDeUV(u, v) {
    const s = Math.hypot(u, v), t = s / this.R0, k = s > 1e-9 ? Math.sin(t) / s : 1 / this.R0, a = u * k, b = v * k, c = Math.cos(t), { e1, e2, e3 } = this;
    return [a * e1[0] + b * e2[0] + c * e3[0], a * e1[1] + b * e2[1] + c * e3[1], a * e1[2] + b * e2[2] + c * e3[2]];
  }
  /** Todas as direções da grade (3·N valores). */
  get dirs() {
    if (this._d) return this._d; const d = new Float64Array(3 * this.N);
    for (let j = 0, q = 0; j < this.n; j++) for (let i = 0; i < this.n; i++, q += 3) { const w = this.dirDeUV((i - this.m) * this.h, (j - this.m) * this.h); d[q] = w[0]; d[q + 1] = w[1]; d[q + 2] = w[2]; }
    return (this._d = d);
  }
  /** Ponto LPS → [u, v, r]. */
  uvr(p) {
    const x = p[0] - this.C[0], y = p[1] - this.C[1], z = p[2] - this.C[2], r = Math.hypot(x, y, z), { e1, e2, e3 } = this;
    const a = x * e1[0] + y * e1[1] + z * e1[2], b = x * e2[0] + y * e2[1] + z * e2[2], c = x * e3[0] + y * e3[1] + z * e3[2], s = Math.hypot(a, b);
    const k = s > 1e-9 ? Math.atan2(s, c) * this.R0 / s : this.R0 / (r || 1); return [a * k, b * k, r];
  }
  ponto(u, v, r) { const d = this.dirDeUV(u, v); return [this.C[0] + r * d[0], this.C[1] + r * d[1], this.C[2] + r * d[2]]; }
  /** Interpolação bilinear de um campo; NaN fora da grade ou onde faltar dado. */
  em(campo, u, v) {
    const x = u / this.h + this.m, y = v / this.h + this.m, n = this.n; if (!(x >= 0 && y >= 0 && x <= n - 1 && y <= n - 1)) return NaN;
    const i = Math.min(n - 2, x | 0), j = Math.min(n - 2, y | 0), a = x - i, b = y - j, o = j * n + i;
    return (campo[o] * (1 - a) + campo[o + 1] * a) * (1 - b) + (campo[o + n] * (1 - a) + campo[o + n + 1] * a) * b;
  }
  /** Interpolação bicúbica (Catmull-Rom), para superfícies suaves. */
  cubica(c, u, v) {
    const n = this.n, x = u / this.h + this.m, y = v / this.h + this.m, i = Math.floor(x), j = Math.floor(y);
    if (i < 1 || j < 1 || i > n - 3 || j > n - 3) return this.em(c, u, v);
    const a = x - i, b = y - j, w = (t) => [((-0.5 * t + 1) * t - 0.5) * t, (1.5 * t - 2.5) * t * t + 1, ((-1.5 * t + 2) * t + 0.5) * t, (0.5 * t - 0.5) * t * t], wx = w(a), wy = w(b);
    let s = 0; for (let q = 0; q < 4; q++) { const o = (j - 1 + q) * n + i - 1; s += wy[q] * (wx[0] * c[o] + wx[1] * c[o + 1] + wx[2] * c[o + 2] + wx[3] * c[o + 3]); }
    return s;
  }
  vazio(x = NaN) { return new Float32Array(this.N).fill(x); }
}

/**
 * Lança um raio por célula e mede o osso: Rin (tábua interna) e Rout (tábua externa).
 * A partir do interior do crânio, a primeira peça de osso vale; falhas curtas (díploe) são unidas,
 * e falhas com ar (seio frontal) são unidas até 25 mm.
 */
export function lancarRaios(mapa, amostra, limiar, r0, r1, passo = 0.4, esperado = null, janela = [12, 7]) {
  const Rin = mapa.vazio(), Rout = mapa.vazio(), d = mapa.dirs, [cx, cy, cz] = mapa.C, nmax = Math.ceil((r1 - r0) / passo) + 1, buf = new Float32Array(nmax);
  for (let q = 0; q < mapa.N; q++) {
    let a = r0, b = r1; if (esperado) { const e = esperado[q]; if (Number.isNaN(e)) continue; a = Math.max(r0, e - janela[0]); b = Math.min(r1, e + janela[1]); }
    const x = d[3 * q], y = d[3 * q + 1], z = d[3 * q + 2], n = Math.ceil((b - a) / passo) + 1; let algum = false;
    for (let i = 0; i < n; i++) { const r = a + i * passo, h = amostra(cx + r * x, cy + r * y, cz + r * z); buf[i] = h; if (h >= limiar) algum = true; }
    if (!algum) continue;
    let ent = -1, sai = -1, i = 0; while (buf[i] < limiar) i++;
    ent = i ? a + (i - 1 + (limiar - buf[i - 1]) / (buf[i] - buf[i - 1])) * passo : a;
    for (; ;) {
      while (i < n && buf[i] >= limiar) i++;
      sai = i < n ? a + (i - 1 + (buf[i - 1] - limiar) / (buf[i - 1] - buf[i])) * passo : b;
      let j = i, ar = false; while (j < n && buf[j] < limiar) { if (buf[j] < -300) ar = true; j++; }
      if (j < n && (j - i) * passo <= (ar ? 25 : 4)) { i = j; continue; } break;
    }
    Rin[q] = ent; Rout[q] = sai;
  }
  return { Rin, Rout };
}

/**
 * Suaviza um campo do mapa por regressão linear local com peso gaussiano (sigma em mm), ignorando células sem dado.
 * Ajustar um plano, e não uma média, evita desviar a superfície junto à borda da falha.
 */
export function suavizar(mapa, campo, sigma, preencher = false) {
  const { n, h } = mapa, r = Math.max(1, Math.ceil(2.5 * sigma / h)), k = new Float64Array(2 * r + 1); for (let i = -r; i <= r; i++) k[i + r] = Math.exp(-((i * h) ** 2) / (2 * sigma * sigma));
  const N = n * n, H = [], sg = sigma / h;
  // Momentos em X: soma de peso·x^p e peso·x^p·f
  for (let p = 0; p < 3; p++) for (const f of [0, 1]) { if (f && p > 1) continue; const A = new Float64Array(N); for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { let s = 0; const a = Math.max(-r, -i), b = Math.min(r, n - 1 - i); for (let m = a; m <= b; m++) { const c = campo[j * n + i + m]; if (c === c) { const x = m / sg; s += k[m + r] * (p === 0 ? 1 : p === 1 ? x : x * x) * (f ? c : 1); } } A[j * n + i] = s; } H[p * 2 + f] = A; }
  const vert = (A, p, i, j) => { let s = 0; const a = Math.max(-r, -j), b = Math.min(r, n - 1 - j); for (let m = a; m <= b; m++) { const y = m / sg; s += k[m + r] * (p === 0 ? 1 : p === 1 ? y : y * y) * A[(j + m) * n + i]; } return s; };
  const o = mapa.vazio();
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const q = j * n + i; if (!preencher && campo[q] !== campo[q]) continue; const w = vert(H[0], 0, i, j); if (w < 1e-6) continue;
    const wx = vert(H[2], 0, i, j) / w, wy = vert(H[0], 1, i, j) / w, wxx = vert(H[4], 0, i, j) / w - wx * wx + 0.01, wxy = vert(H[2], 1, i, j) / w - wx * wy, wyy = vert(H[0], 2, i, j) / w - wy * wy + 0.01;
    const f = vert(H[1], 0, i, j) / w, fx = vert(H[3], 0, i, j) / w - wx * f, fy = vert(H[1], 1, i, j) / w - wy * f, D = wxx * wyy - wxy * wxy;
    // Sem apoio ao redor (extrapolação), a inclinação perde peso
    const c = Math.min(1, 2.5 / (1 + wx * wx + wy * wy)); o[q] = f - c * (wx * (fx * wyy - fy * wxy) + wy * (fy * wxx - fx * wxy)) / D;
  }
  return o;
}

/** Duas passadas (suaviza o resíduo e soma de volta): tira o ruído sem achatar a curvatura. */
export function suavizarFiel(mapa, campo, sigma, preencher = false) {
  const a = suavizar(mapa, campo, sigma, preencher), r = mapa.vazio(); for (let q = 0; q < mapa.N; q++) r[q] = campo[q] - a[q];
  const b = suavizar(mapa, r, sigma, preencher); for (let q = 0; q < mapa.N; q++) if (b[q] === b[q]) a[q] += b[q]; return a;
}

/** Distância (mm no mapa) até a máscara, por transformada de distância 2D exata. */
export function distancia2D(mapa, dentro) {
  const n = mapa.n, h = mapa.h, INF = 1e12, d = new Float64Array(n * n), f = new Float64Array(n), v = new Int32Array(n), z = new Float64Array(n + 1);
  for (let q = 0; q < n * n; q++) d[q] = dentro(q) ? 0 : INF;
  const linha = (o, st) => {
    let k = -1; for (let i = 0; i < n; i++) f[i] = d[o + i * st];
    for (let q = 0; q < n; q++) { if (f[q] >= INF) continue; let s = -Infinity; while (k >= 0) { const r = v[k]; s = ((f[q] + q * q) - (f[r] + r * r)) / (2 * (q - r)); if (s <= z[k]) k--; else break; } if (k < 0) s = -Infinity; k++; v[k] = q; z[k] = s; z[k + 1] = Infinity; }
    if (k < 0) return; for (let q = 0, j = 0; q < n; q++) { while (z[j + 1] < q) j++; d[o + q * st] = (q - v[j]) ** 2 + f[v[j]]; }
  };
  for (let j = 0; j < n; j++) linha(j * n, 1); for (let i = 0; i < n; i++) linha(i, n);
  for (let q = 0; q < n * n; q++) d[q] = Math.sqrt(d[q]) * h; return d;
}

export function regioes2D(n, masc) {
  const rot = new Int32Array(n * n).fill(-1), L = [], pilha = [];
  for (let s = 0; s < n * n; s++) {
    if (!masc[s] || rot[s] >= 0) continue; const id = L.length, c = []; rot[s] = id; pilha.push(s);
    while (pilha.length) { const q = pilha.pop(); c.push(q); const i = q % n, j = (q / n) | 0; for (const [a, b] of [[i - 1, j], [i + 1, j], [i, j - 1], [i, j + 1]]) if (a >= 0 && b >= 0 && a < n && b < n) { const p = b * n + a; if (masc[p] && rot[p] < 0) { rot[p] = id; pilha.push(p); } } }
    L.push(c);
  }
  return { rot, L };
}

/** Contorno externo (nível 0,5) da máscara, com sub-célula por suavização: devolve o laço mais longo em [u,v]. */
export function contorno2D(mapa, campo, iso = 0.5) {
  const n = mapa.n, seg = new Map(), pt = new Map(), P = (a, b) => { const k = a < b ? a * n * n + b : b * n * n + a; if (!pt.has(k)) { const t = (iso - campo[a]) / (campo[b] - campo[a]), [u0, v0] = mapa.uvDe(a % n, (a / n) | 0), [u1, v1] = mapa.uvDe(b % n, (b / n) | 0); pt.set(k, [u0 + t * (u1 - u0), v0 + t * (v1 - v0)]); } return k; };
  const lig = (a, b) => { (seg.get(a) || seg.set(a, []).get(a)).push(b); (seg.get(b) || seg.set(b, []).get(b)).push(a); };
  for (let j = 0; j < n - 1; j++) for (let i = 0; i < n - 1; i++) {
    const q = [j * n + i, j * n + i + 1, (j + 1) * n + i + 1, (j + 1) * n + i], d = q.map((x) => campo[x] > iso), e = [];
    for (let k = 0; k < 4; k++) if (d[k] !== d[(k + 1) % 4]) e.push(P(q[k], q[(k + 1) % 4]));
    if (e.length === 2) lig(e[0], e[1]); else if (e.length === 4) { if (d[0]) { lig(e[0], e[1]); lig(e[2], e[3]); } else { lig(e[3], e[0]); lig(e[1], e[2]); } }
  }
  let best = []; const visto = new Set();
  for (const s of seg.keys()) {
    if (visto.has(s)) continue; const laco = [s]; visto.add(s); let c = s, ant = null;
    for (; ;) { const p = seg.get(c).find((x) => x !== ant && !visto.has(x)); if (p === undefined) break; laco.push(p); visto.add(p); ant = c; c = p; }
    if (laco.length > best.length) best = laco;
  }
  return best.map((k) => pt.get(k));
}

/** Polígono fechado contém o ponto? */
export function dentroPoligono(P, x, y) {
  let c = false; for (let i = 0, j = P.length - 1; i < P.length; j = i++) { const [xi, yi] = P[i], [xj, yj] = P[j]; if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) c = !c; } return c;
}
export { dot };

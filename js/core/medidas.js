// Medidas, comparação entre superfícies e autoverificação dos arquivos exportados.
import { volumeMalha, areaMalha, caixa, topologia } from './superficie.js';
import { lerStl, juntar } from './arquivos.js';
import { quantil, transformar } from './coords.js';

/** Busca do ponto mais próximo sobre uma malha (distância exata ponto-triângulo, com grade espacial). */
export class Proximidade {
  constructor(malha, cel = 0, filtro = null) {
    this.m = malha; const { pos, tri } = malha, b = caixa(pos); this.lo = b.lo; const n = tri.length / 3; this.c = cel || Math.max(1, Math.min(6, Math.cbrt(b.tam[0] * b.tam[1] * b.tam[2] / Math.max(1, n)) * 1.6));
    this.d = b.tam.map((x) => Math.floor(x / this.c) + 1); const N = this.d[0] * this.d[1] * this.d[2], cont = new Uint32Array(N + 1), faixa = (i) => { const l = [0, 0, 0], h = [0, 0, 0]; for (let a = 0; a < 3; a++) { const x = pos[3 * tri[i] + a], y = pos[3 * tri[i + 1] + a], z = pos[3 * tri[i + 2] + a]; l[a] = Math.floor((Math.min(x, y, z) - b.lo[a]) / this.c); h[a] = Math.min(this.d[a] - 1, Math.floor((Math.max(x, y, z) - b.lo[a]) / this.c)); } return [l, h]; };
    const cada = (cb) => { for (let i = 0; i < tri.length; i += 3) { if (filtro && !filtro(i / 3)) continue; const [l, h] = faixa(i); for (let z = l[2]; z <= h[2]; z++) for (let y = l[1]; y <= h[1]; y++) for (let x = l[0]; x <= h[0]; x++) cb((z * this.d[1] + y) * this.d[0] + x, i); } };
    cada((q) => cont[q + 1]++); for (let i = 0; i < N; i++) cont[i + 1] += cont[i]; this.ini = cont; this.lista = new Uint32Array(cont[N]); const p = cont.slice(0, N); cada((q, i) => { this.lista[p[q]++] = i; });
  }
  distancia(x, y, z, max = Infinity) {
    const { c, d, lo } = this, f = [(x - lo[0]) / c, (y - lo[1]) / c, (z - lo[2]) / c], g = f.map(Math.floor); let b2 = max * max; const R = Math.max(...d) + Math.max(...g.map((v, a) => Math.max(0, -v, v - d[a] + 1)));
    for (let r = 0; r <= R; r++) {
      if (r > 0) { const m = (r - 1 + Math.min(...f.map((v, a) => Math.min(v - g[a], 1 - (v - g[a]))))) * c; if (m > 0 && m * m > b2) break; }
      for (let k = g[2] - r; k <= g[2] + r; k++) { if (k < 0 || k >= d[2]) continue; for (let j = g[1] - r; j <= g[1] + r; j++) { if (j < 0 || j >= d[1]) continue; const casca = Math.abs(k - g[2]) === r || Math.abs(j - g[1]) === r; for (let i = g[0] - r; i <= g[0] + r; i += casca || r === 0 ? 1 : 2 * r) { if (i < 0 || i >= d[0]) continue; const q = (k * d[1] + j) * d[0] + i; for (let e = this.ini[q]; e < this.ini[q + 1]; e++) { const v = this.tri2(this.lista[e], x, y, z); if (v < b2) b2 = v; } } } }
    }
    return Math.sqrt(b2);
  }
  tri2(i, px, py, pz) { // Ericson, Real-Time Collision Detection
    const { pos, tri } = this.m, A = 3 * tri[i], B = 3 * tri[i + 1], C = 3 * tri[i + 2], ax = pos[A], ay = pos[A + 1], az = pos[A + 2], abx = pos[B] - ax, aby = pos[B + 1] - ay, abz = pos[B + 2] - az, acx = pos[C] - ax, acy = pos[C + 1] - ay, acz = pos[C + 2] - az, apx = px - ax, apy = py - ay, apz = pz - az;
    const q = (u, v) => { const x = apx - u * abx - v * acx, y = apy - u * aby - v * acy, z = apz - u * abz - v * acz; return x * x + y * y + z * z; };
    const d1 = abx * apx + aby * apy + abz * apz, d2 = acx * apx + acy * apy + acz * apz; if (d1 <= 0 && d2 <= 0) return q(0, 0);
    const bx = apx - abx, by = apy - aby, bz = apz - abz, d3 = abx * bx + aby * by + abz * bz, d4 = acx * bx + acy * by + acz * bz; if (d3 >= 0 && d4 <= d3) return q(1, 0);
    const vc = d1 * d4 - d3 * d2; if (vc <= 0 && d1 >= 0 && d3 <= 0) return q(d1 / (d1 - d3), 0);
    const cx = apx - acx, cy = apy - acy, cz = apz - acz, d5 = abx * cx + aby * cy + abz * cz, d6 = acx * cx + acy * cy + acz * cz; if (d6 >= 0 && d5 <= d6) return q(0, 1);
    const vb = d5 * d2 - d1 * d6; if (vb <= 0 && d2 >= 0 && d6 <= 0) return q(0, d2 / (d2 - d6));
    const va = d3 * d6 - d5 * d4; if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) { const w = (d4 - d3) / (d4 - d3 + d5 - d6); return q(1 - w, w); }
    const s = 1 / (va + vb + vc); return q(vb * s, vc * s);
  }
}

/** Pontos uniformes por área (sequência determinística), com normal. */
export function amostrar({ pos, tri }, n, filtro = null) {
  const nt = tri.length / 3, ac = new Float64Array(nt + 1); for (let t = 0; t < nt; t++) { let a = 0; if (!filtro || filtro(t)) { const A = 3 * tri[3 * t], B = 3 * tri[3 * t + 1], C = 3 * tri[3 * t + 2], ux = pos[B] - pos[A], uy = pos[B + 1] - pos[A + 1], uz = pos[B + 2] - pos[A + 2], vx = pos[C] - pos[A], vy = pos[C + 1] - pos[A + 1], vz = pos[C + 2] - pos[A + 2]; a = Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx); } ac[t + 1] = ac[t] + a; }
  const o = new Float64Array(3 * n), id = new Uint32Array(n); if (!ac[nt]) return { p: o.slice(0, 0), id: id.slice(0, 0) }; let t = 0;
  for (let i = 0; i < n; i++) { const w = (i + 0.5) / n * ac[nt]; while (ac[t + 1] < w) t++; let u = (i * 0.7548776662466927) % 1, v = (i * 0.5698402909980532) % 1; if (u + v > 1) { u = 1 - u; v = 1 - v; } const A = 3 * tri[3 * t], B = 3 * tri[3 * t + 1], C = 3 * tri[3 * t + 2]; for (let a = 0; a < 3; a++) o[3 * i + a] = pos[A + a] + u * (pos[B + a] - pos[A + a]) + v * (pos[C + a] - pos[A + a]); id[i] = t; }
  return { p: o, id };
}

/** Comparação bidirecional entre duas superfícies: erro médio, Hausdorff 95% e máximo, em mm. */
export function comparar(a, b, n = 20000) {
  const L = []; for (const [x, y] of [[a, b], [b, a]]) { const S = amostrar(x, n), P = new Proximidade(y); for (let i = 0; i < S.p.length; i += 3) L.push(P.distancia(S.p[i], S.p[i + 1], S.p[i + 2])); }
  let s = 0, m = 0; for (const v of L) { s += v; if (v > m) m = v; } return { medio: s / L.length, hd95: quantil(L, 0.95), maximo: m, amostras: L.length };
}

/** Volume, dimensões nos eixos do paciente e, no plano da peça, comprimento, largura e altura máximos e mínimos. */
export function medir(malha, R = null) {
  const b = caixa(malha.pos), t = topologia(malha), o = { volumeCm3: volumeMalha(malha) / 1000, areaCm2: areaMalha(malha) / 100, eixos: { esquerdaDireita: b.tam[0], anteroposterior: b.tam[1], superoinferior: b.tam[2] }, fechada: t.fechada, arestasRuins: t.arestasRuins, triangulos: t.triangulos };
  if (R) { // largura = X, comprimento = Y, altura = Z com a peça deitada
    const p = transformar(malha.pos, R, [0, 0, 0]), c = caixa(p), faixas = (e, u, k = 60) => { const lo = new Float64Array(k).fill(1e9), hi = new Float64Array(k).fill(-1e9); for (let i = 0; i < p.length; i += 3) { const q = Math.min(k - 1, Math.floor((p[i + u] - c.lo[u]) / c.tam[u] * k)), v = p[i + e]; if (v < lo[q]) lo[q] = v; if (v > hi[q]) hi[q] = v; } const L = []; for (let q = Math.round(k * 0.1); q < k * 0.9; q++) if (hi[q] > lo[q]) L.push(hi[q] - lo[q]); return Math.min(...L); };
    o.peca = { comprimento: { max: c.tam[1], min: faixas(1, 0) }, largura: { max: c.tam[0], min: faixas(0, 1) }, altura: { max: c.tam[2], min: Math.min(faixas(2, 0), faixas(2, 1)) } };
  }
  return o;
}

/** Espessura medida na malha final: menor distância da face externa até a interna. */
export function espessuraMedida(malha, C, n = 6000) {
  const { pos, tri } = malha, lado = new Int8Array(tri.length / 3); for (let t = 0; t < lado.length; t++) { const A = 3 * tri[3 * t], B = 3 * tri[3 * t + 1], D = 3 * tri[3 * t + 2], ux = pos[B] - pos[A], uy = pos[B + 1] - pos[A + 1], uz = pos[B + 2] - pos[A + 2], vx = pos[D] - pos[A], vy = pos[D + 1] - pos[A + 1], vz = pos[D + 2] - pos[A + 2], x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx, rx = pos[A] - C[0], ry = pos[A + 1] - C[1], rz = pos[A + 2] - C[2], s = (x * rx + y * ry + z * rz) / ((Math.hypot(x, y, z) || 1) * (Math.hypot(rx, ry, rz) || 1)); lado[t] = s > 0.6 ? 1 : s < -0.6 ? -1 : 0; }
  const S = amostrar(malha, n, (t) => lado[t] === 1), P = new Proximidade(malha, 0, (t) => lado[t] === -1), L = []; if (!P.lista.length) return null; for (let i = 0; i < S.p.length; i += 3) L.push(P.distancia(S.p[i], S.p[i + 1], S.p[i + 2]));
  return { min: quantil(L, 0.02), media: L.reduce((a, b) => a + b, 0) / Math.max(1, L.length), max: quantil(L, 0.98), lado };
}

/** Encaixe: distância da lateral da prótese ao osso original (sem suavização) e volume de sobreposição. */
export function avaliarEncaixe(malha, lado, ossoMalha, amostraOsso, limiar, campo) {
  const S = amostrar(malha, 8000, (t) => lado[t] === 0), P = new Proximidade(ossoMalha), L = []; for (let i = 0; i < S.p.length; i += 3) L.push(P.distancia(S.p[i], S.p[i + 1], S.p[i + 2], 12));
  const [nx, ny, nz] = campo.dims, h = campo.spacing[0]; let v = 0; for (let k = 0, q = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++, q++) if (campo.data[q] < 0 && amostraOsso(campo.origin[0] + i * h, campo.origin[1] + j * h, campo.origin[2] + k * h) >= limiar) v++;
  const m = L.reduce((a, b) => a + b, 0) / Math.max(1, L.length); return { medio: m, p95: quantil(L, 0.95), contato: L.filter((x) => x <= 1).length / Math.max(1, L.length), sobreposicaoCm3: v * h ** 3 / 1000 };
}

/** Relê o STL gerado e confere com a malha em memória: caixa, volume, número de triângulos e topologia. */
export function conferirStl(partes, malha, montagem = false) { // montagem: peças encostadas, já conferidas uma a uma
  const r = lerStl(juntar(partes)), a = caixa(r.pos), b = caixa(malha.pos), e = Math.max(...[0, 1, 2].map((i) => Math.max(Math.abs(a.lo[i] - b.lo[i]), Math.abs(a.hi[i] - b.hi[i])))), v = Math.abs(volumeMalha(r) - volumeMalha(malha)), t = topologia(r);
  return { erroMaxMm: e, erroVolumeMm3: v, triangulos: r.tri.length === malha.tri.length, fechada: t.fechada, ok: e < 1e-3 && r.tri.length === malha.tri.length && (montagem || t.fechada) };
}

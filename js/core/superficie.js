// Extração de superfície (marching cubes) e utilidades de malha.
// Os vértices são compartilhados por aresta da grade, então a malha sai fechada e sem vértices duplicados.
import { edgeTable, triTable } from './mc-tables.js';

/**
 * Isosuperfície de um campo amostrado. sinal=+1: o interior tem valor > iso (osso em HU);
 * sinal=-1: o interior tem valor < iso (campo de distância). As normais apontam para fora.
 * Uma camada virtual "de fora" envolve a grade, para a malha ser sempre fechada.
 */
export function marchingCubes(v, iso, sinal = 1, passo = 1) {
  const [nx0, ny0, nz0] = v.dims, d = v.data, s = passo;
  const nx = Math.floor((nx0 - 1) / s) + 3, ny = Math.floor((ny0 - 1) / s) + 3, nz = Math.floor((nz0 - 1) / s) + 3;
  const fora = -1e3, nxy = nx * ny;
  let A = new Float32Array(nxy), B = new Float32Array(nxy);
  const plano = (k, P) => {
    P.fill(fora); const kk = (k - 1) * s; if (kk < 0 || kk > nz0 - 1) return;
    for (let j = 1; j < ny - 1; j++) { let o = (kk * ny0 + (j - 1) * s) * nx0, q = j * nx + 1; for (let i = 1; i < nx - 1; i++, o += s) P[q++] = Math.max(fora, Math.min(1e6, (d[o] - iso) * sinal)); }
  };
  // Índices de vértice por aresta: x e y do plano de baixo e de cima, z entre os planos
  let exA = new Int32Array(nxy), eyA = new Int32Array(nxy), exB = new Int32Array(nxy), eyB = new Int32Array(nxy); const ez = new Int32Array(nxy);
  let cap = 1 << 18, pos = new Float32Array(cap), np = 0, capT = 1 << 19, tri = new Uint32Array(capT), nt = 0;
  const [sx, sy, sz] = v.spacing.map((x) => x * s), [ox, oy, oz] = v.origin;
  const vert = (x, y, z) => {
    if (np + 3 > cap) { cap *= 2; const n = new Float32Array(cap); n.set(pos); pos = n; }
    pos[np] = ox + (x - 1) * sx; pos[np + 1] = oy + (y - 1) * sy; pos[np + 2] = oz + (z - 1) * sz; np += 3; return np / 3 - 1;
  };
  const e = new Int32Array(12);
  const inter = (a, b) => { const t = a / (a - b); return t < 1e-4 ? 1e-4 : t > 0.9999 ? 0.9999 : t; };
  const arestasXY = (P, ex, ey, z) => {
    for (let j = 0, q = 0; j < ny; j++) for (let i = 0; i < nx; i++, q++) {
      const a = P[q];
      if (i < nx - 1) { const b = P[q + 1]; if ((a > 0) !== (b > 0)) ex[q] = vert(i + inter(a, b), j, z); }
      if (j < ny - 1) { const b = P[q + nx]; if ((a > 0) !== (b > 0)) ey[q] = vert(i, j + inter(a, b), z); }
    }
  };
  plano(0, A); arestasXY(A, exA, eyA, 0);
  for (let k = 0; k < nz - 1; k++) {
    plano(k + 1, B); arestasXY(B, exB, eyB, k + 1);
    for (let q = 0, j = 0; j < ny; j++) for (let i = 0; i < nx; i++, q++) { const a = A[q], b = B[q]; if ((a > 0) !== (b > 0)) ez[q] = vert(i, j, k + inter(a, b)); }
    for (let j = 0; j < ny - 1; j++) for (let i = 0, q = j * nx; i < nx - 1; i++, q++) {
      let c = 0;
      if (A[q] > 0) c |= 1; if (A[q + 1] > 0) c |= 2; if (A[q + nx] > 0) c |= 8; if (A[q + nx + 1] > 0) c |= 4;
      if (B[q] > 0) c |= 16; if (B[q + 1] > 0) c |= 32; if (B[q + nx] > 0) c |= 128; if (B[q + nx + 1] > 0) c |= 64;
      const m = edgeTable[c]; if (!m) continue;
      if (m & 1) e[0] = exA[q]; if (m & 2) e[1] = eyA[q + 1]; if (m & 4) e[2] = exA[q + nx]; if (m & 8) e[3] = eyA[q];
      if (m & 16) e[4] = exB[q]; if (m & 32) e[5] = eyB[q + 1]; if (m & 64) e[6] = exB[q + nx]; if (m & 128) e[7] = eyB[q];
      if (m & 256) e[8] = ez[q]; if (m & 512) e[9] = ez[q + 1]; if (m & 1024) e[10] = ez[q + nx + 1]; if (m & 2048) e[11] = ez[q + nx];
      for (let t = c * 16; triTable[t] !== -1; t += 3) {
        if (nt + 3 > capT) { capT *= 2; const n = new Uint32Array(capT); n.set(tri); tri = n; }
        tri[nt] = e[triTable[t]]; tri[nt + 1] = e[triTable[t + 2]]; tri[nt + 2] = e[triTable[t + 1]]; nt += 3;
      }
    }
    let T = A; A = B; B = T; T = exA; exA = exB; exB = T; T = eyA; eyA = eyB; eyB = T;
  }
  const M = { pos: pos.slice(0, np), tri: tri.slice(0, nt) };
  if (volumeMalha(M) < 0) for (let i = 0; i < M.tri.length; i += 3) { const t = M.tri[i + 1]; M.tri[i + 1] = M.tri[i + 2]; M.tri[i + 2] = t; }
  return M;
}

/** Volume com sinal, em mm³ (positivo quando as normais apontam para fora). */
export function volumeMalha({ pos, tri }) {
  let s = 0; const [cx, cy, cz] = pos.length ? pos : [0, 0, 0];
  for (let i = 0; i < tri.length; i += 3) {
    const a = 3 * tri[i], b = 3 * tri[i + 1], c = 3 * tri[i + 2];
    const ax = pos[a] - cx, ay = pos[a + 1] - cy, az = pos[a + 2] - cz, bx = pos[b] - cx, by = pos[b + 1] - cy, bz = pos[b + 2] - cz, x = pos[c] - cx, y = pos[c + 1] - cy, z = pos[c + 2] - cz;
    s += ax * (by * z - bz * y) + ay * (bz * x - bx * z) + az * (bx * y - by * x);
  }
  return s / 6;
}
export function areaMalha({ pos, tri }) {
  let s = 0;
  for (let i = 0; i < tri.length; i += 3) {
    const a = 3 * tri[i], b = 3 * tri[i + 1], c = 3 * tri[i + 2];
    const ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2], vx = pos[c] - pos[a], vy = pos[c + 1] - pos[a + 1], vz = pos[c + 2] - pos[a + 2];
    s += Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx);
  }
  return s / 2;
}
export function caixa(pos) {
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < pos.length; i += 3) for (let a = 0; a < 3; a++) { const v = pos[i + a]; if (v < lo[a]) lo[a] = v; if (v > hi[a]) hi[a] = v; }
  return { lo, hi, tam: [hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]] };
}

/** Confere se a malha é fechada e manifold: cada aresta aparece uma vez em cada sentido. */
export function topologia({ pos, tri }) {
  const nv = pos.length / 3, nt = tri.length / 3, m = new Map(); let ruins = 0, degenerados = 0;
  for (let i = 0; i < tri.length; i += 3) for (let k = 0; k < 3; k++) {
    const a = tri[i + k], b = tri[i + (k + 1) % 3]; if (a === b) { degenerados++; continue; }
    const c = a < b ? a * nv + b : b * nv + a; m.set(c, (m.get(c) || 0) + (a < b ? 1 : 65536));
  }
  for (const c of m.values()) if (c !== 65537) ruins++;
  return { fechada: ruins === 0 && nt > 0, arestasRuins: ruins, degenerados, triangulos: nt, vertices: nv };
}

export function normais({ pos, tri }) {
  const n = new Float32Array(pos.length);
  for (let i = 0; i < tri.length; i += 3) {
    const a = 3 * tri[i], b = 3 * tri[i + 1], c = 3 * tri[i + 2];
    const ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2], vx = pos[c] - pos[a], vy = pos[c + 1] - pos[a + 1], vz = pos[c + 2] - pos[a + 2];
    const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx;
    for (const q of [a, b, c]) { n[q] += x; n[q + 1] += y; n[q + 2] += z; }
  }
  for (let i = 0; i < n.length; i += 3) { const l = Math.hypot(n[i], n[i + 1], n[i + 2]) || 1; n[i] /= l; n[i + 1] /= l; n[i + 2] /= l; }
  return n;
}

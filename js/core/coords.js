// Sistema de coordenadas canônico: LPS do DICOM, em milímetros, com a origem do paciente.
// +X = Esquerda (Left), +Y = Posterior, +Z = Superior. Nenhuma função deste arquivo aplica escala.

export const SISTEMA = 'LPS';
export const UNIDADE = 'mm';

/** LPS → RAS: inverte X e Y. A operação é a própria inversa. */
export const lpsParaRas = (p) => [-p[0], -p[1], p[2]];
export const rasParaLps = lpsParaRas;

export const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const norm = (a) => Math.hypot(a[0], a[1], a[2]);
export const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
export const unit = (a) => { const n = norm(a) || 1; return [a[0] / n, a[1] / n, a[2] / n]; };

/** Matriz 3×3 (linhas) aplicada a um vetor. */
export const m3v = (m, v) => [
  m[0] * v[0] + m[1] * v[1] + m[2] * v[2],
  m[3] * v[0] + m[4] * v[1] + m[5] * v[2],
  m[6] * v[0] + m[7] * v[1] + m[8] * v[2]];
export const m3mul = (a, b) => {
  const r = new Array(9);
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) r[3 * i + j] = a[3 * i] * b[j] + a[3 * i + 1] * b[3 + j] + a[3 * i + 2] * b[6 + j];
  return r;
};
export const m3t = (m) => [m[0], m[3], m[6], m[1], m[4], m[7], m[2], m[5], m[8]];
export const m3det = (m) => m[0] * (m[4] * m[8] - m[5] * m[7]) - m[1] * (m[3] * m[8] - m[5] * m[6]) + m[2] * (m[3] * m[7] - m[4] * m[6]);
export const m3inv = (m) => {
  const d = m3det(m);
  return [
    (m[4] * m[8] - m[5] * m[7]) / d, (m[2] * m[7] - m[1] * m[8]) / d, (m[1] * m[5] - m[2] * m[4]) / d,
    (m[5] * m[6] - m[3] * m[8]) / d, (m[0] * m[8] - m[2] * m[6]) / d, (m[2] * m[3] - m[0] * m[5]) / d,
    (m[3] * m[7] - m[4] * m[6]) / d, (m[1] * m[6] - m[0] * m[7]) / d, (m[0] * m[4] - m[1] * m[3]) / d];
};

/** Rotação em graus ao redor dos eixos X, Y e Z do paciente (aplicada nessa ordem). */
export function rotacaoXYZ(gx, gy, gz) {
  const [a, b, c] = [gx, gy, gz].map((g) => g * Math.PI / 180);
  const X = [1, 0, 0, 0, Math.cos(a), -Math.sin(a), 0, Math.sin(a), Math.cos(a)];
  const Y = [Math.cos(b), 0, Math.sin(b), 0, 1, 0, -Math.sin(b), 0, Math.cos(b)];
  const Z = [Math.cos(c), -Math.sin(c), 0, Math.sin(c), Math.cos(c), 0, 0, 0, 1];
  return m3mul(Z, m3mul(Y, X));
}

/** Rotação que leva o vetor unitário a até b. */
export function rotacaoEntre(a, b) {
  const v = cross(a, b), c = dot(a, b);
  if (c < -0.999999) {
    const o = unit(Math.abs(a[0]) < 0.9 ? cross(a, [1, 0, 0]) : cross(a, [0, 1, 0]));
    return [2 * o[0] * o[0] - 1, 2 * o[0] * o[1], 2 * o[0] * o[2], 2 * o[0] * o[1], 2 * o[1] * o[1] - 1, 2 * o[1] * o[2], 2 * o[0] * o[2], 2 * o[1] * o[2], 2 * o[2] * o[2] - 1];
  }
  const k = 1 / (1 + c);
  return [
    v[0] * v[0] * k + c, v[0] * v[1] * k - v[2], v[0] * v[2] * k + v[1],
    v[1] * v[0] * k + v[2], v[1] * v[1] * k + c, v[1] * v[2] * k - v[0],
    v[2] * v[0] * k - v[1], v[2] * v[1] * k + v[0], v[2] * v[2] * k + c];
}

/** Aplica p' = R·p + t a um vetor plano de posições (Float32Array ou Float64Array). */
export function transformar(pos, R, t) {
  const out = new Float32Array(pos.length);
  for (let i = 0; i < pos.length; i += 3) {
    const x = pos[i], y = pos[i + 1], z = pos[i + 2];
    out[i] = R[0] * x + R[1] * y + R[2] * z + t[0];
    out[i + 1] = R[3] * x + R[4] * y + R[5] * z + t[1];
    out[i + 2] = R[6] * x + R[7] * y + R[8] * z + t[2];
  }
  return out;
}

/** Sistema linear denso Ax = B (B com k colunas), eliminação de Gauss com pivô. */
export function resolver(A, B, n, k = 1) {
  const a = Float64Array.from(A), b = Float64Array.from(B);
  for (let c = 0; c < n; c++) {
    let p = c, best = Math.abs(a[c * n + c]);
    for (let r = c + 1; r < n; r++) { const v = Math.abs(a[r * n + c]); if (v > best) { best = v; p = r; } }
    if (best < 1e-14) throw new Error('Sistema singular');
    if (p !== c) {
      for (let j = c; j < n; j++) { const t = a[c * n + j]; a[c * n + j] = a[p * n + j]; a[p * n + j] = t; }
      for (let j = 0; j < k; j++) { const t = b[c * k + j]; b[c * k + j] = b[p * k + j]; b[p * k + j] = t; }
    }
    const inv = 1 / a[c * n + c];
    for (let r = c + 1; r < n; r++) {
      const f = a[r * n + c] * inv; if (f === 0) continue;
      for (let j = c; j < n; j++) a[r * n + j] -= f * a[c * n + j];
      for (let j = 0; j < k; j++) b[r * k + j] -= f * b[c * k + j];
    }
  }
  const x = new Float64Array(n * k);
  for (let j = 0; j < k; j++) for (let r = n - 1; r >= 0; r--) {
    let s = b[r * k + j];
    for (let c = r + 1; c < n; c++) s -= a[r * n + c] * x[c * k + j];
    x[r * k + j] = s / a[r * n + r];
  }
  return x;
}

export const mediana = (arr) => { if (!arr.length) return NaN; const s = Float64Array.from(arr).sort(); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
export const quantil = (arr, q) => { if (!arr.length) return NaN; const s = Float64Array.from(arr).sort(); const p = q * (s.length - 1), i = Math.floor(p); return i + 1 < s.length ? s[i] + (p - i) * (s[i + 1] - s[i]) : s[i]; };

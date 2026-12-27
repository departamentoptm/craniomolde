// Operações em volumes: { dims:[nx,ny,nz], spacing:[sx,sy,sz], origin:[ox,oy,oz], data }.
// O índice (i,j,k) corresponde ao ponto LPS origin + (i·sx, j·sy, k·sz), em mm, no centro do voxel.

export const pontoDoIndice = (v, i, j, k) => [v.origin[0] + i * v.spacing[0], v.origin[1] + j * v.spacing[1], v.origin[2] + k * v.spacing[2]];
export const indiceDoPonto = (v, p) => [(p[0] - v.origin[0]) / v.spacing[0], (p[1] - v.origin[1]) / v.spacing[1], (p[2] - v.origin[2]) / v.spacing[2]];

/** Amostragem trilinear em coordenadas LPS. */
export function amostrador(v, fora = -1024) {
  const [nx, ny, nz] = v.dims, d = v.data, ox = v.origin[0], oy = v.origin[1], oz = v.origin[2];
  const ix = 1 / v.spacing[0], iy = 1 / v.spacing[1], iz = 1 / v.spacing[2], nxy = nx * ny;
  return (px, py, pz) => {
    const x = (px - ox) * ix, y = (py - oy) * iy, z = (pz - oz) * iz;
    if (!(x >= 0 && y >= 0 && z >= 0 && x <= nx - 1 && y <= ny - 1 && z <= nz - 1)) return fora;
    let i = x | 0, j = y | 0, k = z | 0; if (i === nx - 1) i--; if (j === ny - 1) j--; if (k === nz - 1) k--;
    const a = x - i, b = y - j, c = z - k, o = k * nxy + j * nx + i, q = o + nxy;
    return ((d[o] * (1 - a) + d[o + 1] * a) * (1 - b) + (d[o + nx] * (1 - a) + d[o + nx + 1] * a) * b) * (1 - c)
      + ((d[q] * (1 - a) + d[q + 1] * a) * (1 - b) + (d[q + nx] * (1 - a) + d[q + nx + 1] * a) * b) * c;
  };
}

export function recortar(v, lo, hi) {
  const [nx, ny] = v.dims, nd = [hi[0] - lo[0] + 1, hi[1] - lo[1] + 1, hi[2] - lo[2] + 1];
  const out = new v.data.constructor(nd[0] * nd[1] * nd[2]); let q = 0;
  for (let k = lo[2]; k <= hi[2]; k++) for (let j = lo[1]; j <= hi[1]; j++) { const o = (k * ny + j) * nx + lo[0]; out.set(v.data.subarray(o, o + nd[0]), q); q += nd[0]; }
  return { dims: nd, spacing: v.spacing.slice(), origin: pontoDoIndice(v, ...lo), data: out };
}

/** Reduz a resolução por média de blocos f×f×g (modo simplificado e visualização). O centro do voxel é recalculado. */
export function reduzir(v, f, g = f) {
  const [nx, ny, nz] = v.dims, nd = [Math.floor(nx / f), Math.floor(ny / f), Math.floor(nz / g)];
  const out = new Int16Array(nd[0] * nd[1] * nd[2]), acc = new Int32Array(nd[0] * nd[1]), inv = 1 / (f * f * g); let q = 0;
  for (let k = 0; k < nd[2]; k++) {
    acc.fill(0);
    for (let c = 0; c < g; c++) for (let j = 0; j < nd[1] * f; j++) {
      let o = ((k * g + c) * ny + j) * nx; const r = ((j / f) | 0) * nd[0];
      for (let i = 0; i < nd[0]; i++) { let s = 0; for (let a = 0; a < f; a++) s += v.data[o++]; acc[r + i] += s; }
    }
    for (let i = 0; i < acc.length; i++) out[q++] = Math.round(acc[i] * inv);
  }
  const s = [v.spacing[0] * f, v.spacing[1] * f, v.spacing[2] * g];
  return { dims: nd, spacing: s, origin: [v.origin[0] + (f - 1) / 2 * v.spacing[0], v.origin[1] + (f - 1) / 2 * v.spacing[1], v.origin[2] + (g - 1) / 2 * v.spacing[2]], data: out };
}

/** Componentes conexos (vizinhança 6) por segmentos em X e união de conjuntos. */
export function componentes(dims, dentro) {
  const [nx, ny, nz] = dims, ini = [], fim = [], pai = [], lin = new Uint32Array(ny * nz + 1);
  const raiz = (a) => { while (pai[a] !== a) { pai[a] = pai[pai[a]]; a = pai[a]; } return a; };
  for (let k = 0, l = 0, o = 0; k < nz; k++) for (let j = 0; j < ny; j++, l++, o += nx) {
    lin[l] = ini.length; let i = 0;
    while (i < nx) { while (i < nx && !dentro(o + i)) i++; if (i >= nx) break; const s = i; while (i < nx && dentro(o + i)) i++; ini.push(s); fim.push(i - 1); pai.push(pai.length); }
    for (const v of [j ? l - 1 : -1, k ? l - ny : -1]) if (v >= 0) {
      let a = lin[v], b = lin[l]; const ea = lin[v + 1], eb = ini.length;
      while (a < ea && b < eb) { if (fim[a] < ini[b]) a++; else if (fim[b] < ini[a]) b++; else { const x = raiz(a), y = raiz(b); if (x !== y) pai[Math.max(x, y)] = Math.min(x, y); if (fim[a] < fim[b]) a++; else b++; } }
    }
    lin[l + 1] = ini.length;
  }
  const n = ini.length, rot = new Int32Array(n).fill(-1), tam = [], caixa = []; let c = 0;
  const id = new Int32Array(n);
  for (let r = 0; r < n; r++) { const q = raiz(r); if (rot[q] < 0) { rot[q] = c++; tam.push(0); caixa.push([1e9, 1e9, 1e9, -1, -1, -1]); } id[r] = rot[q]; tam[id[r]] += fim[r] - ini[r] + 1; }
  for (let k = 0, l = 0; k < nz; k++) for (let j = 0; j < ny; j++, l++) for (let r = lin[l]; r < lin[l + 1]; r++) {
    const b = caixa[id[r]]; if (ini[r] < b[0]) b[0] = ini[r]; if (j < b[1]) b[1] = j; if (k < b[2]) b[2] = k; if (fim[r] > b[3]) b[3] = fim[r]; if (j > b[4]) b[4] = j; if (k > b[5]) b[5] = k;
  }
  /** Percorre os segmentos: cb(rótulo, deslocamentoInicial, comprimento). */
  const percorrer = (cb) => { for (let l = 0; l < ny * nz; l++) for (let r = lin[l]; r < lin[l + 1]; r++) cb(id[r], l * nx + ini[r], fim[r] - ini[r] + 1); };
  const rotuloEm = (i, j, k) => { const l = k * ny + j; for (let r = lin[l]; r < lin[l + 1]; r++) if (i >= ini[r] && i <= fim[r]) return id[r]; return -1; };
  return { n: c, tamanhos: tam, caixas: caixa, percorrer, rotuloEm };
}

/** Transformada de distância euclidiana exata (Felzenszwalb), em mm. dentro(i)=true tem distância zero. */
export function distancia(dims, sp, dentro, max = Infinity) {
  const [nx, ny, nz] = dims, N = nx * ny * nz, INF = 1e12, d = new Float32Array(N);
  for (let i = 0; i < N; i++) d[i] = dentro(i) ? 0 : INF;
  const m = Math.max(nx, ny, nz), f = new Float64Array(m), v = new Int32Array(m), z = new Float64Array(m + 1);
  const passe = (n, st, w, bases) => {
    const w2 = w * w;
    bases((o) => {
      let vazio = true; for (let i = 0, p = o; i < n; i++, p += st) { f[i] = d[p]; if (f[i] < INF) vazio = false; }
      if (vazio) return;
      let k = -1;
      for (let q = 0; q < n; q++) {
        if (f[q] >= INF) continue;
        let s = -Infinity;
        while (k >= 0) { const r = v[k]; s = ((f[q] + w2 * q * q) - (f[r] + w2 * r * r)) / (2 * w2 * (q - r)); if (s <= z[k]) k--; else break; }
        if (k < 0) s = -Infinity;
        k++; v[k] = q; z[k] = s; z[k + 1] = Infinity;
      }
      for (let q = 0, j = 0, p = o; q < n; q++, p += st) { while (z[j + 1] < q) j++; const e = q - v[j]; d[p] = w2 * e * e + f[v[j]]; }
    });
  };
  passe(nx, 1, sp[0], (cb) => { for (let i = 0; i < ny * nz; i++) cb(i * nx); });
  passe(ny, nx, sp[1], (cb) => { for (let k = 0; k < nz; k++) for (let i = 0; i < nx; i++) cb(k * nx * ny + i); });
  passe(nz, nx * ny, sp[2], (cb) => { for (let i = 0; i < nx * ny; i++) cb(i); });
  for (let i = 0; i < N; i++) d[i] = Math.min(max, Math.sqrt(d[i]));
  return d;
}

/** Desfoque gaussiano separável, em mm (bordas replicadas). Altera o vetor recebido. */
export function gauss(data, dims, sp, sigma) {
  const [nx, ny, nz] = dims;
  const eixo = (n, st, s, bases) => {
    const sg = sigma / s; if (sg < 0.15 || n < 2) return;
    const r = Math.ceil(3 * sg), k = new Float64Array(r + 1); let t = 0;
    for (let i = 0; i <= r; i++) { k[i] = Math.exp(-i * i / (2 * sg * sg)); t += i ? 2 * k[i] : k[i]; }
    for (let i = 0; i <= r; i++) k[i] /= t;
    const b = new Float32Array(n + 2 * r);
    bases((o) => {
      for (let i = 0, p = o; i < n; i++, p += st) b[i + r] = data[p];
      for (let i = 0; i < r; i++) { b[i] = b[r]; b[n + r + i] = b[n + r - 1]; }
      for (let i = 0, p = o; i < n; i++, p += st) { const c = i + r; let a = b[c] * k[0]; for (let m = 1; m <= r; m++) a += (b[c - m] + b[c + m]) * k[m]; data[p] = a; }
    });
  };
  eixo(nx, 1, sp[0], (cb) => { for (let i = 0; i < ny * nz; i++) cb(i * nx); });
  eixo(ny, nx, sp[1], (cb) => { for (let k = 0; k < nz; k++) for (let i = 0; i < nx; i++) cb(k * nx * ny + i); });
  eixo(nz, nx * ny, sp[2], (cb) => { for (let i = 0; i < nx * ny; i++) cb(i); });
  return data;
}

/**
 * Distância com sinal corrigida (equação eikonal, varredura rápida), com precisão abaixo do voxel.
 * Parte dos cruzamentos por zero do campo f e propaga só para fora (f > 0), até max mm.
 */
export function eikonal(f, dims, h, max) {
  const [nx, ny, nz] = dims, nxy = nx * ny, N = f.length, d = new Float32Array(N).fill(1e6), fixo = new Uint8Array(N);
  for (let k = 0, q = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++, q++) {
    const a = f[q]; if (a <= 0) { d[q] = 0; fixo[q] = 1; continue; } let s = 0;
    const t = (p, ok) => { if (!ok) return 9; const b = f[p]; return b <= 0 ? a / (a - b) : 9; };
    const x = Math.min(t(q - 1, i > 0), t(q + 1, i < nx - 1)), y = Math.min(t(q - nx, j > 0), t(q + nx, j < ny - 1)), z = Math.min(t(q - nxy, k > 0), t(q + nxy, k < nz - 1));
    for (const v of [x, y, z]) if (v < 9) s += 1 / Math.max(1e-6, v * v); if (s > 0) { d[q] = h / Math.sqrt(s); fixo[q] = 1; }
  }
  const lim = max + 2 * h;
  for (let v = 0; v < 8; v++) {
    const sx = v & 1 ? -1 : 1, sy = v & 2 ? -1 : 1, sz = v & 4 ? -1 : 1;
    for (let kk = 1; kk < nz - 1; kk++) { const k = sz > 0 ? kk : nz - 1 - kk; for (let jj = 1; jj < ny - 1; jj++) { const j = sy > 0 ? jj : ny - 1 - jj; let q = (k * ny + j) * nx + (sx > 0 ? 1 : nx - 2); for (let ii = 1; ii < nx - 1; ii++, q += sx) {
      if (fixo[q]) continue; let a = d[q - 1] < d[q + 1] ? d[q - 1] : d[q + 1], b = d[q - nx] < d[q + nx] ? d[q - nx] : d[q + nx], c = d[q - nxy] < d[q + nxy] ? d[q - nxy] : d[q + nxy], t;
      if (a > lim && b > lim && c > lim) continue; if (a > b) { t = a; a = b; b = t; } if (b > c) { t = b; b = c; c = t; } if (a > b) { t = a; a = b; b = t; }
      let u = a + h; if (u > b) { u = (a + b + Math.sqrt(2 * h * h - (a - b) * (a - b))) / 2; if (u > c) { const s = a + b + c; u = (s + Math.sqrt(Math.max(0, s * s - 3 * (a * a + b * b + c * c - h * h)))) / 3; } }
      if (u < d[q]) d[q] = u;
    } } }
  }
  for (let q = 0; q < N; q++) if (f[q] <= 0) d[q] = Math.max(-1, f[q]); return d;
}

// Análise do crânio: isolamento do osso, centro, plano de simetria e detecção automática das falhas.
import { componentes, recortar, amostrador, pontoDoIndice, reduzir, gauss } from './volume.js';
import { Mapa, lancarRaios, suavizar, distancia2D, regioes2D, contorno2D } from './mapa.js';
import { unit, mediana, quantil, resolver, dot, dist } from './coords.js';

export const LIMIAR_PADRAO = 300;
export const FORA = -1000;

/** Mantém a maior peça óssea (o crânio) e apaga suporte de cabeça, fios e fragmentos soltos. Recorta ao redor. */
export function isolarCranio(vol, limiar, { folga = 6, incluir = [] } = {}) {
  const C = componentes(vol.dims, (i) => vol.data[i] >= limiar); if (!C.n) throw new Error('Nenhum osso encontrado com este limiar');
  let m = 0; for (let i = 1; i < C.n; i++) if (C.tamanhos[i] > C.tamanhos[m]) m = i;
  const mm3 = vol.spacing[0] * vol.spacing[1] * vol.spacing[2], b = C.caixas[m].slice(); for (const id of incluir) if (C.caixas[id]) for (let a = 0; a < 3; a++) { b[a] = Math.min(b[a], C.caixas[id][a]); b[a + 3] = Math.max(b[a + 3], C.caixas[id][a + 3]); }
  const outras = C.tamanhos.map((t, i) => ({ id: i, cm3: t * mm3 / 1000, caixa: C.caixas[i] })).filter((o) => o.id !== m && o.cm3 > 0.3).sort((x, y) => y.cm3 - x.cm3).slice(0, 12);
  const limpo = { ...vol, data: vol.data.slice() };
  const fica = new Set([m, ...incluir]); C.percorrer((id, o, n) => { if (!fica.has(id)) limpo.data.fill(Math.min(FORA, limiar - 400), o, o + n); });
  const f = vol.spacing.map((s) => Math.ceil(folga / s)), lo = [0, 1, 2].map((a) => Math.max(0, b[a] - f[a])), hi = [0, 1, 2].map((a) => Math.min(vol.dims[a] - 1, b[a + 3] + f[a]));
  const cortado = { topo: b[5] >= vol.dims[2] - 1, lados: b[0] <= 0 || b[1] <= 0 || b[3] >= vol.dims[0] - 1 || b[4] >= vol.dims[1] - 1 };
  return { osso: recortar(limpo, lo, hi), lo, hi, cm3: C.tamanhos[m] * mm3 / 1000, removidas: outras, cortado };
}

/** Esfera ajustada à calota: centro e raio usados como origem dos raios. */
export function centroCranio(osso, limiar) {
  const [nx, ny, nz] = osso.dims, d = osso.data; let topo = nz - 1;
  const area = (k) => { let c = 0; const o = k * nx * ny; for (let i = 0; i < nx * ny; i += 3) if (d[o + i] >= limiar) c++; return c * 3 * osso.spacing[0] * osso.spacing[1]; };
  while (topo > 0 && area(topo) < 100) topo--;
  const zt = pontoDoIndice(osso, 0, 0, topo)[2], P = [];
  for (let z = zt - 12; z > zt - 80; z -= 4) {
    const k = Math.round((z - osso.origin[2]) / osso.spacing[2]); if (k < 0) break;
    for (let a = 0; a < 72; a++) { // último osso ao longo de cada direção horizontal, a partir do meio da caixa
      const c = Math.cos(a * Math.PI / 36), s = Math.sin(a * Math.PI / 36), cx = nx / 2, cy = ny / 2; let u = null;
      for (let r = 0; r < nx + ny; r++) { const i = Math.round(cx + c * r), j = Math.round(cy + s * r * osso.spacing[0] / osso.spacing[1]); if (i < 0 || j < 0 || i >= nx || j >= ny) break; if (d[(k * ny + j) * nx + i] >= limiar) u = [i, j]; }
      if (u) P.push(pontoDoIndice(osso, u[0], u[1], k));
    }
  }
  if (P.length < 50) throw new Error('A calota craniana não foi reconhecida neste exame');
  let S = P, C = null, R = 0;
  for (let it = 0; it < 6; it++) {
    const A = new Float64Array(16), b = new Float64Array(4);
    for (const p of S) { const l = [p[0], p[1], p[2], 1], w = p[0] ** 2 + p[1] ** 2 + p[2] ** 2; for (let i = 0; i < 4; i++) { b[i] += l[i] * w; for (let j = 0; j < 4; j++) A[4 * i + j] += l[i] * l[j]; } }
    const x = resolver(A, b, 4); C = [x[0] / 2, x[1] / 2, x[2] / 2]; R = Math.sqrt(x[3] + dot(C, C));
    const e = P.map((p) => Math.abs(dist(p, C) - R)), t = Math.max(4, 2.5 * mediana(e)); S = P.filter((_, i) => e[i] < t);
  }
  C[2] = Math.min(Math.max(C[2], zt - 85), zt - 55);
  return { C, R, zTopo: zt };
}

/**
 * Plano sagital mediano em duas fases: (1) sobreposição de todo o osso com o próprio espelho (face, base e calota),
 * que evita falsos ótimos em calotas quase esféricas; (2) refinamento fino pela superfície externa da calota.
 */
export function planoSimetria(osso, limiar, mapa, Rout) {
  const f = Math.max(1, Math.round(2 / osso.spacing[0])), g = Math.max(1, Math.round(2 / osso.spacing[2])), B = reduzir(osso, f, g);
  const F = Float32Array.from(B.data, (x) => Math.max(0, Math.min(1, (x + 100) / (limiar + 300)))); gauss(F, B.dims, B.spacing, 3);
  const am = amostrador({ ...B, data: F }, 0), [nx, ny, nz] = B.dims, L = [], N = nx * ny * nz, c = [0, 0, 0]; let cont = 0;
  for (let i = 0; i < N; i++) if (B.data[i] >= limiar) cont++;
  const salto = Math.max(1, Math.floor(cont / 5000)); let q = 0;
  for (let i = 0; i < N; i++) if (B.data[i] >= limiar && q++ % salto === 0) { const p = pontoDoIndice(B, i % nx, ((i / nx) | 0) % ny, (i / (nx * ny)) | 0); L.push(p); for (let a = 0; a < 3; a++) c[a] += p[a]; }
  for (let a = 0; a < 3; a++) c[a] /= L.length;
  const plano = (x) => { const n = unit([1, x[1], x[2]]); return { n, p: [c[0] + x[0], c[1], c[2]] }; };
  const global = (x) => { const pl = plano(x); let s = 0; for (const a of L) { const r = refletir(pl, a); s += am(r[0], r[1], r[2]); } return -s / L.length; };
  let best = [1e9, null];
  for (let y = -30; y <= 30; y += 6) for (let r = -12; r <= 12; r += 6) for (let t = -18; t <= 18; t += 4) { const x = [t, Math.tan(y * Math.PI / 180), Math.tan(r * Math.PI / 180)], v = global(x); if (v < best[0]) best = [v, x]; }
  const x1 = nelderMead(global, best[1], [2, 0.05, 0.05], 200);
  // Fase 2: calota
  const d = mapa.dirs, C = mapa.C, passo = Math.max(1, Math.round(4 / mapa.h)), S = [];
  for (let j = 0; j < mapa.n; j += passo) for (let i = 0; i < mapa.n; i += passo) { const k = j * mapa.n + i, r = Rout[k]; if (r === r && Math.hypot(...mapa.uvDe(i, j)) < mapa.R0 * 1.4) S.push([C[0] + r * d[3 * k], C[1] + r * d[3 * k + 1], C[2] + r * d[3 * k + 2]]); }
  const residuos = (x) => { const pl = plano(x), e = []; for (const a of S) { const w = mapa.uvr(refletir(pl, a)), r = mapa.em(Rout, w[0], w[1]); if (r === r) e.push(Math.abs(w[2] - r)); } return e; };
  const custo = (x) => { const e = residuos(x).sort((a, b) => a - b), m = Math.floor(e.length * 0.8); let s = 0; for (let i = 0; i < m; i++) s += e[i]; const fuga = Math.hypot((x[0] - x1[0]) / 3, (x[1] - x1[1]) / 0.05, (x[2] - x1[2]) / 0.05); return s / Math.max(1, m) + 0.15 * fuga * fuga; };
  const x = nelderMead(custo, x1, [1, 0.02, 0.02], 160), e = residuos(x);
  return { ...plano(x), erro: mediana(e), erro95: quantil(e, 0.95), sobreposicao: -global(x) };
}
export const refletir = (pl, p) => { const s = 2 * ((p[0] - pl.p[0]) * pl.n[0] + (p[1] - pl.p[1]) * pl.n[1] + (p[2] - pl.p[2]) * pl.n[2]); return [p[0] - s * pl.n[0], p[1] - s * pl.n[1], p[2] - s * pl.n[2]]; };

export function nelderMead(f, x0, esc, max) {
  const n = x0.length; let S = [x0, ...esc.map((e, i) => x0.map((v, j) => v + (i === j ? e : 0)))].map((x) => [f(x), x]);
  for (let it = 0; it < max; it++) {
    S.sort((a, b) => a[0] - b[0]); if (S[n][0] - S[0][0] < 1e-5) break;
    const c = x0.map((_, j) => S.slice(0, n).reduce((s, p) => s + p[1][j], 0) / n), p = (t) => { const x = c.map((v, j) => v + t * (S[n][1][j] - v)); return [f(x), x]; };
    const r = p(-1); if (r[0] < S[0][0]) { const e = p(-2); S[n] = e[0] < r[0] ? e : r; } else if (r[0] < S[n - 1][0]) S[n] = r; else { const k = p(r[0] < S[n][0] ? -0.5 : 0.5); if (k[0] < Math.min(r[0], S[n][0])) S[n] = k; else for (let i = 1; i <= n; i++) { const x = S[i][1].map((v, j) => (v + S[0][1][j]) / 2); S[i] = [f(x), x]; } }
  }
  S.sort((a, b) => a[0] - b[0]); return S[0][1];
}

/** Analisa o crânio inteiro e localiza falhas na calota (unilaterais, bilaterais ou múltiplas). */
export function analisar(osso, limiar, progresso = () => {}) {
  progresso(0.1, 'Localizando a calota');
  const { C, R, zTopo } = centroCranio(osso, limiar), am = amostrador(osso, FORA);
  const mapa = new Mapa(C, [0, 0, 1], R, 1.5, R * 2.45), rMax = R * 1.55;
  progresso(0.3, 'Medindo as tábuas interna e externa');
  const G = lancarRaios(mapa, am, limiar, R * 0.35, rMax, 0.5);
  progresso(0.55, 'Encontrando o plano de simetria');
  const simetria = planoSimetria(osso, limiar, mapa, G.Rout);
  progresso(0.75, 'Procurando a falha óssea');
  // Superfície esperada: média robusta entre o espelho e o próprio osso ao redor
  const Rm = espelhar(mapa, G.Rout, simetria), liso = suavizar(mapa, G.Rout, 14, true), esp = mapa.vazio();
  for (let q = 0; q < mapa.N; q++) esp[q] = Rm[q] === Rm[q] ? Rm[q] : liso[q];
  const E = suavizar(mapa, esp, 3), own = lancarRaios(mapa, am, limiar, R * 0.35, rMax, 0.5, E, [13, 8]);
  const osX = espelhar(mapa, own.Rout, simetria), masc = new Uint8Array(mapa.N), dv = mapa.dirs;
  const zMin = osso.origin[2] + 3;
  for (let q = 0; q < mapa.N; q++) {
    const i = q % mapa.n, j = (q / mapa.n) | 0, ang = Math.hypot(...mapa.uvDe(i, j)) / R; if (ang > 2.3 || E[q] !== E[q]) continue;
    if (C[2] + E[q] * dv[3 * q + 2] < zMin) continue; // fora da área tomografada
    const buraco = own.Rout[q] !== own.Rout[q], par = osX[q] === osX[q]; // o lado oposto tem osso aqui?
    if (buraco && (ang < 1.45 || par)) masc[q] = 1;
  }
  // Abertura: elimina forames e fendas finas; mantém falhas com mais de 3 cm²
  const de = distancia2D(mapa, (q) => !masc[q]), dd = distancia2D(mapa, (q) => de[q] > 4), ab = new Uint8Array(mapa.N);
  for (let q = 0; q < mapa.N; q++) if (masc[q] && dd[q] <= 5) ab[q] = 1;
  const rg = regioes2D(mapa.n, ab), falhas = [];
  for (const c of rg.L) {
    let a = 0; const m = [0, 0, 0]; for (const q of c) { const i = q % mapa.n, j = (q / mapa.n) | 0, t = Math.hypot(...mapa.uvDe(i, j)) / R, w = mapa.h * mapa.h * (t > 1e-6 ? Math.sin(t) / t : 1) * (E[q] / R) ** 2; a += w; for (let x = 0; x < 3; x++) m[x] += w * dv[3 * q + x]; }
    // Aceita se a região sobe até a calota; aberturas só na base não são falhas de craniectomia
    const alto = c.some((q) => Math.hypot(...mapa.uvDe(q % mapa.n, (q / mapa.n) | 0)) / R < 1.35);
    if (a / 100 < 3 || !alto) continue; falhas.push({ cm2: a / 100, eixo: unit(m), centro: null });
  }
  falhas.sort((a, b) => b.cm2 - a.cm2);
  falhas.forEach((f, i) => { const w = mapa.uvr([C[0] + f.eixo[0], C[1] + f.eixo[1], C[2] + f.eixo[2]]), r = mapa.em(E, w[0], w[1]) || R; f.id = i; f.centro = [C[0] + r * f.eixo[0], C[1] + r * f.eixo[1], C[2] + r * f.eixo[2]]; f.nome = nomeRegiao(f.eixo, simetria); });
  return { C, R, zTopo, simetria, falhas, _g: { mapa, G, E, masc, own } };
}

/** Descrição anatômica aproximada da direção da falha. */
function nomeRegiao(e, s) {
  const x = dot(e, s.n), y = e[1], z = e[2], lado = Math.abs(x) < 0.28 ? 'na linha média' : x > 0 ? 'à esquerda' : 'à direita';
  const reg = z > 0.85 ? 'do vértice' : y < -0.6 ? 'frontal' : y > 0.65 ? (z > 0.45 ? 'parietal posterior' : 'occipital') : z > 0.6 ? 'parietal' : y < -0.25 ? 'frontotemporal' : 'temporoparietal';
  return `Falha ${reg} ${lado}`;
}

/** Campo de raios do lado oposto, visto nas mesmas direções do mapa. */
export function espelhar(mapa, campo, plano, amostras = null) {
  const o = mapa.vazio(), d = mapa.dirs, C = mapa.C;
  for (let q = 0; q < mapa.N; q++) {
    // Procura r tal que o ponto refletido esteja sobre a superfície: poucas iterações de ponto fixo
    let r = mapa.R0, ok = false;
    for (let it = 0; it < 12; it++) {
      const p = refletir(plano, [C[0] + r * d[3 * q], C[1] + r * d[3 * q + 1], C[2] + r * d[3 * q + 2]]), w = mapa.uvr(p), s = mapa.em(campo, w[0], w[1]);
      if (s !== s) { ok = false; break; } const e = s - w[2]; r += e; ok = true; if (Math.abs(e) < 0.01) break;
    }
    if (ok) o[q] = r;
  }
  return o;
}
export { reduzir, contorno2D };

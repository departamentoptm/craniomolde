// Da falha óssea à prótese: contorno, curvatura, espessura e sólido final.
import { amostrador, distancia, gauss, componentes } from './volume.js';
import { Mapa, lancarRaios, suavizar, suavizarFiel, distancia2D, regioes2D, contorno2D, dentroPoligono } from './mapa.js';
import { espelhar, FORA } from './cranio.js';
import { marchingCubes } from './superficie.js';
import { unit, sub, add, mul, dot, cross, norm, dist, mediana, quantil, resolver, rotacaoXYZ, m3inv, m3v } from './coords.js';

/* ------------------------------------------------------------------ Falha e contorno */

/**
 * Prepara a falha num mapa local fino.
 * semente: { eixo } vinda da detecção automática, ou { pontos:[LPS…] } marcados pelo usuário.
 */
export function prepararFalha(osso, limiar, an, semente, h = 0.7) {
  const am = amostrador(osso, FORA), manual = semente.pontos?.length >= 3;
  let eixo = semente.eixo;
  if (manual) { const L = curvaFechada(semente.pontos, 200), m = [0, 0, 0]; for (const p of L) { const d = unit(sub(p, an.C)); for (let a = 0; a < 3; a++) m[a] += d[a]; } eixo = unit(m); }
  // Meia-largura: alcance da falha no mapa global mais uma faixa de 34 mm de osso
  const G = an._g, sondar = new Mapa(an.C, eixo, an.R, 2, an.R * 2.2);
  let alc = 0;
  if (manual) for (const p of semente.pontos) { const w = sondar.uvr(p); alc = Math.max(alc, Math.hypot(w[0], w[1])); }
  else { const rg = regioes2D(G.mapa.n, G.masc), w0 = G.mapa.uvr(add(an.C, eixo)), q0 = Math.round(w0[1] / G.mapa.h + G.mapa.m) * G.mapa.n + Math.round(w0[0] / G.mapa.h + G.mapa.m); let id = rg.rot[q0]; if (id < 0) id = rg.L.reduce((b, c, i) => c.length > (rg.L[b]?.length || 0) ? i : b, 0); for (const q of rg.L[id]) { const d = G.mapa.dirs, w = sondar.uvr([an.C[0] + d[3 * q], an.C[1] + d[3 * q + 1], an.C[2] + d[3 * q + 2]]); alc = Math.max(alc, Math.hypot(w[0], w[1])); } }
  const mapa = new Mapa(an.C, eixo, an.R, h, Math.min(an.R * 2.35, alc + 34));
  // Superfície esperada, trazida do mapa global
  const E = mapa.vazio(), d = mapa.dirs; for (let q = 0; q < mapa.N; q++) { const w = G.mapa.uvr([an.C[0] + d[3 * q], an.C[1] + d[3 * q + 1], an.C[2] + d[3 * q + 2]]); E[q] = G.mapa.em(G.E, w[0], w[1]); }
  const R = lancarRaios(mapa, am, limiar, an.R * 0.35, an.R * 1.55, 0.35, E, [13, 8]);
  const F = { mapa, E, Rout: R.Rout, Rin: R.Rin, limiar, manual };
  // Região sem osso, regularizada
  const livre = new Uint8Array(mapa.N); for (let q = 0; q < mapa.N; q++) livre[q] = R.Rout[q] === R.Rout[q] ? 0 : 1;
  if (manual) { F.pontos = semente.pontos.map((p) => p.slice()); definirContorno(F, semente.pontos); }
  else {
    const e = distancia2D(mapa, (q) => !livre[q]), c = distancia2D(mapa, (q) => e[q] > 3.5), ab = new Uint8Array(mapa.N); for (let q = 0; q < mapa.N; q++) ab[q] = livre[q] && c[q] <= 4 ? 1 : 0;
    const rg = regioes2D(mapa.n, ab), q0 = mapa.m * mapa.n + mapa.m; let id = rg.rot[q0];
    if (id < 0) { let bd = 1e9; rg.L.forEach((l, i) => { if (l.length * h * h > 200) for (const q of l) { const x = Math.hypot(...mapa.uvDe(q % mapa.n, (q / mapa.n) | 0)); if (x < bd) { bd = x; id = i; } } }); }
    if (id < 0) throw new Error('A falha óssea não foi encontrada nesta região');
    // tapa ilhas internas (fragmentos soltos no meio da falha)
    const fora = new Uint8Array(mapa.N); for (let q = 0; q < mapa.N; q++) fora[q] = rg.rot[q] === id ? 0 : 1;
    const rf = regioes2D(mapa.n, fora), M = new Float32Array(mapa.N); for (let q = 0; q < mapa.N; q++) M[q] = fora[q] && rf.rot[q] === rf.rot[0] ? 0 : 1;
    const S = suavizar(mapa, M, 1.2); F.contornoUV = contorno2D(mapa, S, 0.5);
    const dl = distancia2D(mapa, (q) => M[q] === 1); F.contorno = pontosDaBorda(F, F.contornoUV, semBeirada(F.Rout, dl)); finalizarRegiao(F);
  }
  F.qualidade = medirBorda(F);
  return F;
}

/** Eleva o contorno (u,v) à tábua externa do osso vizinho, com perfil suave ao longo da borda. */
function pontosDaBorda(F, uv, Rout) {
  const { mapa } = F, S = suavizar(mapa, Rout, 2.5, true), n = uv.length;
  let r = uv.map(([u, v]) => { const x = mapa.em(S, u, v); return x === x ? x : mapa.em(F.E, u, v); });
  r = r.map((x) => (x === x ? x : mapa.R0));
  const w = 6, s = r.map((_, i) => { let a = 0; for (let k = -w; k <= w; k++) a += r[(i + k + n) % n]; return a / (2 * w + 1); });
  return uv.map(([u, v], i) => mapa.ponto(u, v, s[i]));
}

/** Contorno a partir de pontos do usuário: curva suave fechada que passa por todos eles. */
export function definirContorno(F, pontos) {
  F.pontos = pontos.map((p) => p.slice()); F.contorno = curvaFechada(pontos, Math.max(160, Math.min(900, Math.round(comprimento(pontos) / 0.8))));
  F.contornoUV = F.contorno.map((p) => F.mapa.uvr(p).slice(0, 2)); finalizarRegiao(F);
}
function finalizarRegiao(F) {
  const { mapa } = F, { n } = mapa, P = F.contornoUV, M = new Uint8Array(mapa.N);
  for (let j = 0; j < n; j++) { // preenchimento por varredura
    const y = (j - mapa.m) * mapa.h, X = []; for (let i = 0, k = P.length - 1; i < P.length; k = i++) if ((P[i][1] > y) !== (P[k][1] > y)) X.push((P[k][0] - P[i][0]) * (y - P[i][1]) / (P[k][1] - P[i][1]) + P[i][0]);
    X.sort((a, b) => a - b); for (let q = 0; q + 1 < X.length; q += 2) for (let i = Math.max(0, Math.ceil(X[q] / mapa.h + mapa.m)); i <= Math.min(n - 1, Math.floor(X[q + 1] / mapa.h + mapa.m)); i++) M[j * n + i] = 1;
  }
  F.regiao = M; F.dFora = distancia2D(mapa, (q) => M[q]); F.dDentro = distancia2D(mapa, (q) => !M[q]);
  let a = 0; for (let q = 0; q < mapa.N; q++) if (M[q]) { const t = Math.hypot(...mapa.uvDe(q % n, (q / n) | 0)) / mapa.R0; a += mapa.h ** 2 * (t > 1e-6 ? Math.sin(t) / t : 1) * ((F.E[q] || mapa.R0) / mapa.R0) ** 2; } F.areaCm2 = a / 100;
  F.perimetro = comprimento(F.contorno);
}
export const comprimento = (P) => P.reduce((s, p, i) => s + dist(p, P[(i + 1) % P.length]), 0);

/** Catmull-Rom centrípeta fechada: passa por todos os pontos sem criar laços. */
export function curvaFechada(P, m) {
  const n = P.length, out = [], seg = P.map((p, i) => dist(p, P[(i + 1) % n])), tot = seg.reduce((a, b) => a + b, 0) || 1;
  for (let i = 0; i < n; i++) {
    const [a, b, c, d] = [P[(i - 1 + n) % n], P[i], P[(i + 1) % n], P[(i + 2) % n]], k = Math.max(1, Math.round(m * seg[i] / tot));
    const t0 = 0, t1 = t0 + Math.sqrt(dist(a, b) || 1e-6), t2 = t1 + Math.sqrt(dist(b, c) || 1e-6), t3 = t2 + Math.sqrt(dist(c, d) || 1e-6);
    const mix = (p, q, x, y, t) => { const w = (t - x) / (y - x); return [0, 1, 2].map((e) => p[e] + (q[e] - p[e]) * w); };
    for (let s = 0; s < k; s++) { const t = t1 + (t2 - t1) * s / k, A1 = mix(a, b, t0, t1, t), A2 = mix(b, c, t1, t2, t), A3 = mix(c, d, t2, t3, t), B1 = mix(A1, A2, t0, t2, t), B2 = mix(A2, A3, t1, t3, t); out.push(mix(B1, B2, t1, t2, t)); }
  }
  return out;
}

/** Desvio entre o contorno detalhado e a curva por N pontos (máximo e percentil 95, em mm). */
function desvioCurva(contorno, pts) {
  const C = curvaFechada(pts, Math.max(300, contorno.length)), e = contorno.map((p) => { let b = 1e9; for (const c of C) { const d = (p[0] - c[0]) ** 2 + (p[1] - c[1]) ** 2 + (p[2] - c[2]) ** 2; if (d < b) b = d; } return Math.sqrt(b); });
  return { max: Math.max(...e), p95: quantil(e, 0.95) };
}
/** Escolhe N pontos concentrados onde a borda curva mais. */
export function pontosDeControle(contorno, N) {
  const n = contorno.length, w = 5, peso = contorno.map((p, i) => { const a = contorno[(i - w + n) % n], b = contorno[(i + w) % n], u = unit(sub(p, a)), v = unit(sub(b, p)); return 0.35 + Math.acos(Math.max(-1, Math.min(1, dot(u, v)))) * 1.6; });
  const s = peso.map((_, i) => { let x = 0; for (let k = -6; k <= 6; k++) x += peso[(i + k + n) % n]; return x / 13 * dist(contorno[i], contorno[(i + 1) % n]); }), tot = s.reduce((a, b) => a + b, 0), out = [];
  let ac = 0, q = 0; for (let i = 0; i < n && q < N; i++) { if (ac >= q * tot / N - 1e-9) { out.push(contorno[i].slice()); q++; } ac += s[i]; }
  return out;
}
/** Menor número de pontos que reproduz o contorno com 95% da borda dentro da tolerância. */
export function minimoDePontos(contorno, tol = 1.5) {
  for (let N = 6; N <= 60; N += N < 16 ? 1 : 2) { const p = pontosDeControle(contorno, N), d = desvioCurva(contorno, p); if (d.p95 <= tol) return { N, pontos: p, ...d }; }
  const p = pontosDeControle(contorno, 60); return { N: 60, pontos: p, ...desvioCurva(contorno, p) };
}

/** Valida pontos marcados à mão: quantidade, cruzamentos e apoio em osso. */
export function validarContorno(F, pontos, minimo) {
  const avisos = []; if (pontos.length < 3) return { ok: false, avisos: ['Marque pelo menos 3 pontos'] };
  if (minimo && pontos.length < minimo) avisos.push(`Você marcou ${pontos.length} pontos; o recomendado para esta borda é ${minimo}`);
  const uv = F.contornoUV, n = uv.length, st = Math.max(1, Math.floor(n / 160)), S = uv.filter((_, i) => i % st === 0); let x = false;
  const o = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  for (let i = 0; i < S.length && !x; i++) for (let j = i + 2; j < S.length; j++) { if (i === 0 && j === S.length - 1) continue; const a = S[i], b = S[(i + 1) % S.length], c = S[j], d = S[(j + 1) % S.length]; if (o(a, b, c) * o(a, b, d) < 0 && o(c, d, a) * o(c, d, b) < 0) { x = true; break; } }
  if (x) avisos.push('O contorno cruza a si mesmo: reordene ou remova pontos');
  const q = F.qualidade || medirBorda(F); if (q.semOsso > 0.15) avisos.push(`${Math.round(q.semOsso * 100)}% do contorno está longe do osso`);
  return { ok: !x && pontos.length >= 3, cruzado: x, avisos };
}

/** Estatísticas do osso ao redor da falha: espessura e apoio. */
export function medirBorda(F) {
  const { mapa, Rout, Rin, dFora } = F, esp = []; let sem = 0;
  const cos = cosNormal(mapa, suavizar(mapa, F.E, 3, true));
  for (let q = 0; q < mapa.N; q++) if (dFora[q] > 1.5 && dFora[q] < 9 && Rout[q] === Rout[q]) esp.push((Rout[q] - Rin[q]) * cos[q]);
  for (const [u, v] of F.contornoUV) { let ok = false; for (let a = 0; a < 12 && !ok; a++) for (const r of [2, 4]) { const x = mapa.em(Rout, u + r * Math.cos(a * Math.PI / 6), v + r * Math.sin(a * Math.PI / 6)); if (x === x) { ok = true; break; } } if (!ok) sem++; }
  return { espessura: { mediana: mediana(esp), p10: quantil(esp, 0.1), p90: quantil(esp, 0.9) }, semOsso: sem / Math.max(1, F.contornoUV.length) };
}

/* ------------------------------------------------------------------ Curvatura */

/** cos do ângulo entre o raio e a normal da superfície r(u,v). */
export function cosNormal(mapa, R) {
  const { n, h, R0 } = mapa, o = new Float32Array(mapa.N).fill(1);
  for (let j = 1; j < n - 1; j++) for (let i = 1; i < n - 1; i++) {
    const q = j * n + i, r = R[q], gu = (R[q + 1] - R[q - 1]) / (2 * h), gv = (R[q + n] - R[q - n]) / (2 * h); if (!(gu === gu && gv === gv)) continue;
    const u = (i - mapa.m) * h, v = (j - mapa.m) * h, s = Math.hypot(u, v), t = s / R0; let gt = 0, gp = 0;
    if (s > 1e-6) { gt = (gu * u + gv * v) / s; gp = (-gu * v + gv * u) / s * (t / Math.max(1e-6, Math.sin(t))); } else { gt = gu; gp = gv; }
    o[q] = 1 / Math.sqrt(1 + (gt * gt + gp * gp) * (R0 / r) ** 2);
  }
  return o;
}

/** Spline de placa fina sobre a esfera (distância de corda), com suavização. */
export function placaFina(dirs, val, lambda = 0) {
  const n = dirs.length, N = n + 4, A = new Float64Array(N * N), b = new Float64Array(N), f = (x) => (x > 1e-18 ? 0.5 * x * Math.log(x) : 0);
  const d2 = (a, c) => (a[0] - c[0]) ** 2 + (a[1] - c[1]) ** 2 + (a[2] - c[2]) ** 2;
  for (let i = 0; i < n; i++) { for (let j = 0; j < i; j++) A[i * N + j] = A[j * N + i] = f(d2(dirs[i], dirs[j])); A[i * N + i] = lambda; const p = [1, ...dirs[i]]; for (let k = 0; k < 4; k++) A[i * N + n + k] = A[(n + k) * N + i] = p[k]; b[i] = val[i]; }
  for (let k = 1; k < 4; k++) A[(n + k) * N + n + k] = -1e-6; // regulariza quando os pontos são quase coplanares
  const x = resolver(A, b, N);
  return (dx, dy, dz) => { let s = x[n] + x[n + 1] * dx + x[n + 2] * dy + x[n + 3] * dz; for (let i = 0; i < n; i++) { const p = dirs[i], r = (p[0] - dx) ** 2 + (p[1] - dy) ** 2 + (p[2] - dz) ** 2; if (r > 1e-18) s += x[i] * 0.5 * r * Math.log(r); } return s; };
}
/** Interpolação por processo gaussiano (Matérn 5/2): segue os dados e volta a zero longe deles, com alcance em radianos. */
export function matern(dirs, val, alcance, ruido = 2e-3) {
  const n = dirs.length, A = new Float64Array(n * n), f = (d2) => { const r = Math.sqrt(5 * d2) / alcance; return (1 + r + r * r / 3) * Math.exp(-r); }, d2 = (a, c) => (a[0] - c[0]) ** 2 + (a[1] - c[1]) ** 2 + (a[2] - c[2]) ** 2;
  for (let i = 0; i < n; i++) { for (let j = 0; j < i; j++) A[i * n + j] = A[j * n + i] = f(d2(dirs[i], dirs[j])); A[i * n + i] = 1 + ruido; }
  const x = resolver(A, Float64Array.from(val), n); return (dx, dy, dz) => { let s = 0; for (let i = 0; i < n; i++) { const p = dirs[i]; s += x[i] * f((p[0] - dx) ** 2 + (p[1] - dy) ** 2 + (p[2] - dz) ** 2); } return s; };
}
/** Avalia uma função suave numa grade grossa e interpola (bicúbica) para a fina. */
function espalhar(mapa, f, passo = 5) {
  const g = new Mapa(mapa.C, mapa.e3, mapa.R0, mapa.h * passo, mapa.m * mapa.h + 3 * mapa.h * passo); const c = g.vazio(), d = g.dirs, o = mapa.vazio();
  for (let q = 0; q < g.N; q++) c[q] = f(d[3 * q], d[3 * q + 1], d[3 * q + 2]);
  for (let j = 0, q = 0; j < mapa.n; j++) for (let i = 0; i < mapa.n; i++, q++) o[q] = g.cubica(c, (i - mapa.m) * mapa.h, (j - mapa.m) * mapa.h);
  return o;
}
function amostrasAnel(F, campo, dmin, dmax, max) {
  const { mapa, dFora, regiao } = F, L = [], n = mapa.n; let cel = 3.5;
  for (; ;) {
    const viu = new Map(); L.length = 0; const k = cel / mapa.h;
    for (let q = 0; q < mapa.N; q++) { if (regiao[q] || dFora[q] < dmin || dFora[q] > dmax || campo[q] !== campo[q]) continue; const c = Math.floor((q % n) / k) + 4096 * Math.floor(((q / n) | 0) / k); const a = viu.get(c); if (a === undefined || dFora[q] < dFora[a]) viu.set(c, q); }
    if (viu.size <= max) { for (const q of viu.values()) L.push(q); return L; } cel *= 1.15;
  }
}

/** Junto ao corte, o raio atravessa a parede da falha e lê uma altura falsa: descarta 2 mm de beirada. */
const semBeirada = (campo, d) => campo.map((x, q) => (d[q] < 2 ? NaN : x));

/**
 * Curvatura sugerida (raio da superfície externa em cada direção).
 * modo 'espelho': lado oposto refletido e corrigido para encostar na borda da falha.
 * modo 'borda': placa fina que continua a curvatura do osso ao redor (falhas bilaterais ou da linha média).
 * modo 'manual': passa só pelo contorno e pelos pontos do usuário.
 * pontos: pontos LPS por onde a superfície externa deve passar (edição manual).
 */
export function curvatura(F, an, { modo = 'espelho', pontos = [] } = {}) {
  const { mapa, dFora } = F, d = mapa.dirs, dirDe = (q) => [d[3 * q], d[3 * q + 1], d[3 * q + 2]];
  const firme = semBeirada(F.Rout, dFora), osso = suavizarFiel(mapa, firme, 2), local = suavizar(mapa, firme, 9, true);
  for (let q = 0; q < mapa.N; q++) if (Math.abs(osso[q] - local[q]) > 6) osso[q] = NaN; // cristas e arco zigomático não guiam a superfície
  let R, info = { modo };
  const pdir = (p) => { const v = sub(p, mapa.C), r = norm(v); return [v.map((x) => x / r), r]; };
  if (modo === 'manual') {
    const P = F.pontos?.length ? F.pontos : pontosDeControle(F.contorno, 24), D = [], V = []; for (const p of [...P, ...pontos]) { const [a, r] = pdir(p); D.push(a); V.push(r); }
    R = espalhar(mapa, placaFina(D, V, 1e-4));
  } else {
    let baseR = null;
    if (modo === 'espelho') {
      const g = an._g; if (!g.espelhoLiso) { const s = suavizarFiel(g.mapa, g.G.Rout, 2.2); g.espelhoLiso = espelhar(g.mapa, s, an.simetria); }
      const Rm = mapa.vazio(); let falta = 0, tot = 0; for (let q = 0; q < mapa.N; q++) { const w = g.mapa.uvr([mapa.C[0] + d[3 * q], mapa.C[1] + d[3 * q + 1], mapa.C[2] + d[3 * q + 2]]); Rm[q] = g.mapa.em(g.espelhoLiso, w[0], w[1]); if (F.regiao[q]) { tot++; if (Rm[q] !== Rm[q]) falta++; } }
      info.semEspelho = falta / Math.max(1, tot);
      if (info.semEspelho > 0.25) { info.modo = modo = 'borda'; info.motivo = 'O lado oposto também não tem osso nesta região'; }
      else { // remove irregularidades (suturas, inserções musculares) e completa pequenas lacunas
        const l = suavizar(mapa, Rm, 10, true); for (let q = 0; q < mapa.N; q++) if (Math.abs(Rm[q] - l[q]) > 5) Rm[q] = NaN; baseR = suavizarFiel(mapa, Rm, 3, true);
      }
    }
    if (modo === 'borda') {
      const A = amostrasAnel(F, osso, 2, 26, 340); if (A.length < 12) throw new Error('Não há osso suficiente ao redor da falha para continuar a curvatura');
      R = espalhar(mapa, placaFina(A.map(dirDe), A.map((q) => osso[q]), 2e-3));
    } else {
      const dif = mapa.vazio(); for (let q = 0; q < mapa.N; q++) dif[q] = osso[q] - baseR[q];
      const m0 = mediana(amostrasAnel(F, dif, 2, 14, 400).map((q) => dif[q])); for (let q = 0; q < mapa.N; q++) if (Math.abs(dif[q] - m0) > 7) dif[q] = NaN;
      const A = amostrasAnel(F, dif, 2, 13, 300); if (A.length < 12) throw new Error('Não há osso suficiente ao redor da falha');
      // A assimetria natural do paciente é corrigida na borda e se desfaz para o centro, onde vale a forma do lado oposto.
      // 1) difusão com atenuação (sem ultrapassar os valores da borda); 2) ajuste curto que alinha a inclinação junto ao osso.
      const base = difundir(F, A, dif, F.alcance || 40), res = matern(A.map(dirDe), A.map((q) => dif[q] - base[q]), 9 / mapa.R0, 5e-3), c = espalhar(mapa, res); R = mapa.vazio(); for (let q = 0; q < mapa.N; q++) R[q] = baseR[q] + base[q] + c[q];
      info.correcaoMaxima = quantil(A.map((q) => Math.abs(dif[q])), 0.95);
    }
    if (pontos.length) R = deformarPorPontos(F, R, pontos);
  }
  // Qualquer célula sem valor (canto do mapa) recebe a média vizinha
  if (R.some((x) => x !== x)) R = suavizar(mapa, R, 2, true); for (let q = 0; q < mapa.N; q++) if (R[q] !== R[q]) R[q] = mapa.R0;
  let e = [], n = 0; for (let q = 0; q < mapa.N; q++) if (dFora[q] > 2 && dFora[q] < 6 && osso[q] === osso[q]) { e.push(Math.abs(R[q] - osso[q])); n++; }
  info.degrau = { medio: e.reduce((a, b) => a + b, 0) / Math.max(1, n), p95: quantil(e, 0.95) };
  return { R, info };
}

/** Leva os valores da borda para dentro da falha: ∇²c = c/L², resolvido numa grade grossa. */
function difundir(F, A, dif, L) {
  const { mapa } = F, g = new Mapa(mapa.C, mapa.e3, mapa.R0, mapa.h * 4, mapa.m * mapa.h + 12 * mapa.h), n = g.n, c = g.vazio(0), livre = [], uv = A.map((q) => mapa.uvDe(q % mapa.n, (q / mapa.n) | 0));
  for (let j = 0, q = 0; j < n; j++) for (let i = 0; i < n; i++, q++) {
    const [u, v] = g.uvDe(i, j), dentro = mapa.em(F.dDentro, u, v) > g.h * 0.5; let s = 0, w = 0; for (let k = 0; k < A.length; k++) { const d2 = (uv[k][0] - u) ** 2 + (uv[k][1] - v) ** 2, p = Math.exp(-d2 / 98 - F.dFora[A[k]] / 4) + 1e-12 / (1 + d2 * d2); s += p * dif[A[k]]; w += p; }
    c[q] = s / w; if (dentro && i > 0 && j > 0 && i < n - 1 && j < n - 1) livre.push(q);
  }
  const k = 1 / (4 + (g.h / L) ** 2); for (let it = 0; it < 600; it++) { let m = 0; for (const q of livre) { const d = 1.85 * ((c[q - 1] + c[q + 1] + c[q - n] + c[q + n]) * k - c[q]); c[q] += d; if (Math.abs(d) > m) m = Math.abs(d); } if (m < 1e-4) break; }
  const o = mapa.vazio(); for (let j = 0, q = 0; j < mapa.n; j++) for (let i = 0; i < mapa.n; i++, q++) o[q] = g.cubica(c, (i - mapa.m) * mapa.h, (j - mapa.m) * mapa.h); return o;
}
/** Puxa a superfície para os pontos do usuário, com influência que se anula na borda da falha. */
function deformarPorPontos(F, R, pontos) {
  const { mapa } = F, D = [], V = []; for (const p of pontos) { const w = mapa.uvr(p), r = mapa.cubica(R, w[0], w[1]); if (r === r) { D.push(unit(sub(p, mapa.C))); V.push(w[2] - r); } }
  if (!D.length) return R;
  for (const p of pontosDeControle(F.contorno, 28)) { const dd = unit(sub(p, mapa.C)); if (D.slice(0, pontos.length).some((x) => dist(x, dd) * mapa.R0 < 4)) continue; D.push(dd); V.push(0); }
  const c = espalhar(mapa, placaFina(D, V, 1e-6)), o = mapa.vazio(); for (let q = 0; q < mapa.N; q++) o[q] = R[q] + c[q] * Math.max(0, 1 - Math.max(0, F.dFora[q] - 4) / 20); return o;
}

/* ------------------------------------------------------------------ Espessura e ajustes */

/** Espessura do crânio (mm, na normal) interpolada para dentro da falha, usada no modo variável. */
export function espessuraVariavel(F, an) {
  const { mapa, Rout, Rin } = F, cos = cosNormal(mapa, suavizar(mapa, F.E, 3, true)), T = mapa.vazio(), g = an._g, d = mapa.dirs;
  for (let q = 0; q < mapa.N; q++) if (!F.regiao[q] && Rout[q] === Rout[q] && F.dFora[q] > 1) { const t = (Rout[q] - Rin[q]) * cos[q]; if (t > 0.8 && t < 16) T[q] = t; }
  if (!g.espEspelho) { const t = g.mapa.vazio(); const c2 = cosNormal(g.mapa, suavizar(g.mapa, g.E, 4, true)); for (let q = 0; q < g.mapa.N; q++) { const x = (g.own.Rout[q] - g.own.Rin[q]) * c2[q]; if (x > 0.8 && x < 16) t[q] = x; } g.espEspelho = espelharValor(g.mapa, suavizar(g.mapa, t, 3), g.G.Rout, an.simetria); }
  const M = mapa.vazio(); for (let q = 0; q < mapa.N; q++) { const w = g.mapa.uvr([mapa.C[0] + d[3 * q], mapa.C[1] + d[3 * q + 1], mapa.C[2] + d[3 * q + 2]]); M[q] = g.mapa.em(g.espEspelho, w[0], w[1]); }
  const Tl = suavizar(mapa, T, 3), dif = mapa.vazio(); let tem = 0; for (let q = 0; q < mapa.N; q++) { dif[q] = Tl[q] - M[q]; if (F.regiao[q] && M[q] === M[q]) tem++; }
  const usaM = tem > 0.7 * F.regiao.reduce((a, b) => a + b, 0), campo = usaM ? dif : Tl, A = amostrasAnel(F, campo, 1.2, 14, 260); if (A.length < 8) return null;
  const c = espalhar(mapa, placaFina(A.map((q) => [d[3 * q], d[3 * q + 1], d[3 * q + 2]]), A.map((q) => campo[q]), 2e-2)), Ml = suavizar(mapa, M, 5, true), o = mapa.vazio();
  const lo = quantil(A.map((q) => Tl[q]), 0.03), hi = quantil(A.map((q) => Tl[q]), 0.97);
  for (let q = 0; q < mapa.N; q++) o[q] = Math.max(Math.max(1.5, lo * 0.8), Math.min(hi * 1.2, usaM ? Ml[q] + c[q] : c[q])) || mediana(A.map((x) => Tl[x]));
  return suavizar(mapa, o, 4, true);
}
function espelharValor(mapa, val, Rout, pl) {
  const o = mapa.vazio(), d = mapa.dirs, C = mapa.C; for (let q = 0; q < mapa.N; q++) { const r = Rout[q] === Rout[q] ? Rout[q] : mapa.R0, p = [C[0] + r * d[3 * q], C[1] + r * d[3 * q + 1], C[2] + r * d[3 * q + 2]], s = 2 * ((p[0] - pl.p[0]) * pl.n[0] + (p[1] - pl.p[1]) * pl.n[1] + (p[2] - pl.p[2]) * pl.n[2]), w = mapa.uvr([p[0] - s * pl.n[0], p[1] - s * pl.n[1], p[2] - s * pl.n[2]]); o[q] = mapa.em(val, w[0], w[1]); } return o;
}

/** Limites dos ajustes manuais, em mm, graus e %. */
export const LIMITES = { translacao: 20, rotacao: 20, escala: [80, 120], abaulamento: 15, espessura: [0, 20], folga: [0, 3], suavizacao: [0, 2] };
export const AJUSTE_NEUTRO = () => ({ t: [0, 0, 0], r: [0, 0, 0], e: [100, 100, 100], abaulamento: 0 });
const lim = (x, a, b) => Math.max(a, Math.min(b, Number.isFinite(x) ? x : 0));

/** Aplica translação, rotação, escala e abaulamento à superfície externa, na âncora do centro da falha. */
export function ajustarSuperficie(F, R, aj) {
  const { mapa } = F, L = LIMITES, t = aj.t.map((x) => lim(x, -L.translacao, L.translacao)), r = aj.r.map((x) => lim(x, -L.rotacao, L.rotacao)), e = aj.e.map((x) => lim(x, ...L.escala) / 100), b = lim(aj.abaulamento, -L.abaulamento, L.abaulamento);
  let S = R;
  if (b) { const m = F.dDentro.reduce((a, x) => Math.max(a, x), 0) || 1; S = mapa.vazio(); const w = mapa.vazio(); for (let q = 0; q < mapa.N; q++) { const x = Math.min(1, F.dDentro[q] / m); w[q] = F.regiao[q] ? x * x * (3 - 2 * x) : 0; } const g = suavizar(mapa, w, Math.min(6, m / 4), true), mx = g.reduce((a, x) => Math.max(a, x || 0), 0) || 1; for (let q = 0; q < mapa.N; q++) S[q] = R[q] + b * (g[q] || 0) / mx; }
  if (t.some(Boolean) || r.some(Boolean) || e.some((x) => x !== 1)) {
    const M = rotacaoXYZ(...r); for (let i = 0; i < 9; i++) M[i] *= e[i % 3];
    const c0 = mapa.ponto(0, 0, mapa.em(S, 0, 0)), P = pontosDaGrade(mapa, S); for (let i = 0; i < P.length; i += 3) { const x = P[i] - c0[0], y = P[i + 1] - c0[1], z = P[i + 2] - c0[2]; P[i] = c0[0] + t[0] + M[0] * x + M[1] * y + M[2] * z; P[i + 1] = c0[1] + t[1] + M[3] * x + M[4] * y + M[5] * z; P[i + 2] = c0[2] + t[2] + M[6] * x + M[7] * y + M[8] * z; }
    S = gradeParaRaio(mapa, P, S);
  }
  return S;
}
function pontosDaGrade(mapa, R) { const d = mapa.dirs, C = mapa.C, P = new Float64Array(3 * mapa.N); for (let q = 0; q < mapa.N; q++) for (let a = 0; a < 3; a++) P[3 * q + a] = C[a] + R[q] * d[3 * q + a]; return P; }

/** Reprojeta uma grade de pontos 3D para o campo de raios do mapa (rasteriza cada quadrado em u,v). */
function gradeParaRaio(mapa, P, reserva) {
  const n = mapa.n, o = mapa.vazio(), W = new Float64Array(3 * mapa.N); for (let q = 0; q < mapa.N; q++) { const w = mapa.uvr([P[3 * q], P[3 * q + 1], P[3 * q + 2]]); W[3 * q] = w[0] / mapa.h + mapa.m; W[3 * q + 1] = w[1] / mapa.h + mapa.m; W[3 * q + 2] = w[2]; }
  const tri = (a, b, c) => {
    const ax = W[3 * a], ay = W[3 * a + 1], bx = W[3 * b], by = W[3 * b + 1], cx = W[3 * c], cy = W[3 * c + 1], D = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax); if (Math.abs(D) < 1e-9 || Math.abs(D) > 25) return;
    for (let y = Math.max(0, Math.ceil(Math.min(ay, by, cy) - 1e-6)); y <= Math.min(n - 1, Math.floor(Math.max(ay, by, cy) + 1e-6)); y++) for (let x = Math.max(0, Math.ceil(Math.min(ax, bx, cx) - 1e-6)); x <= Math.min(n - 1, Math.floor(Math.max(ax, bx, cx) + 1e-6)); x++) {
      const s = ((x - ax) * (cy - ay) - (y - ay) * (cx - ax)) / D, t = ((bx - ax) * (y - ay) - (by - ay) * (x - ax)) / D; if (s < -1e-6 || t < -1e-6 || s + t > 1 + 1e-6) continue; o[y * n + x] = W[3 * a + 2] * (1 - s - t) + W[3 * b + 2] * s + W[3 * c + 2] * t;
    }
  };
  for (let j = 0; j < n - 1; j++) for (let i = 0; i < n - 1; i++) { const q = j * n + i; tri(q, q + 1, q + n); tri(q + 1, q + n + 1, q + n); }
  let falta = false; for (let q = 0; q < mapa.N; q++) if (o[q] !== o[q]) { falta = true; break; }
  if (falta) { const s = suavizar(mapa, o, 6, true); for (let q = 0; q < mapa.N; q++) if (o[q] !== o[q]) o[q] = s[q] === s[q] ? s[q] : reserva[q]; } return o;
}

/** Superfície interna: cada ponto externo recuado pela espessura ao longo da normal. */
export function superficieInterna(mapa, R, esp) {
  const n = mapa.n, P = pontosDaGrade(mapa, R), I = P.slice(), T = typeof esp === 'number' ? null : esp;
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const q = j * n + i, a = 3 * (j * n + Math.max(0, i - 1)), b = 3 * (j * n + Math.min(n - 1, i + 1)), c = 3 * (Math.max(0, j - 1) * n + i), e = 3 * (Math.min(n - 1, j + 1) * n + i);
    const u = [P[b] - P[a], P[b + 1] - P[a + 1], P[b + 2] - P[a + 2]], v = [P[e] - P[c], P[e + 1] - P[c + 1], P[e + 2] - P[c + 2]], w = unit(cross(u, v)), t = T ? T[q] : esp; for (let k = 0; k < 3; k++) I[3 * q + k] = P[3 * q + k] - t * w[k];
  }
  const ref = mapa.vazio(); for (let q = 0; q < mapa.N; q++) ref[q] = R[q] - (T ? T[q] : esp); return gradeParaRaio(mapa, I, ref);
}

/* ------------------------------------------------------------------ Sólido */

/** Aba opcional: lâmina apoiada sobre a tábua externa ao redor da falha. */
function adicionarAba(F, f, bone, dims, h, org, Rext, { largura, altura }) {
  const { mapa } = F, sup = mapa.vazio(), o = suavizar(mapa, semBeirada(F.Rout, F.dFora), 1.5); for (let q = 0; q < mapa.N; q++) sup[q] = o[q] === o[q] && F.dFora[q] > 1 ? Math.max(o[q], Rext[q] - 1) : Rext[q]; const S = suavizar(mapa, sup, 1.5, true), [nx, ny, nz] = dims;
  for (let k = 0, q = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++, q++) { const w = mapa.uvr([org[0] + i * h, org[1] + j * h, org[2] + k * h]), d = mapa.em(F.dFora, w[0], w[1]); if (!(d < largura + 3)) continue; const r = mapa.em(S, w[0], w[1]), x = Math.max(w[2] - r - altura, r - 0.3 - w[2], d - largura, bone[q] * 1.4); if (x < f[q]) f[q] = x; }
}
/** Furo cilíndrico radial. fu = { p: ponto LPS na superfície, d: diâmetro em mm }. */
function furar(f, dims, h, org, C, fu, rmin, rmax) {
  const e = unit(sub(fu.p, C)), [nx, ny, nz] = dims, R = fu.d / 2, lo = [0, 0, 0], hi = [0, 0, 0]; for (let a = 0; a < 3; a++) { const x = C[a] + e[a] * rmin, y = C[a] + e[a] * rmax; lo[a] = Math.max(0, Math.floor((Math.min(x, y) - R - 2 - org[a]) / h)); hi[a] = Math.min(dims[a] - 1, Math.ceil((Math.max(x, y) + R + 2 - org[a]) / h)); }
  for (let k = lo[2]; k <= hi[2]; k++) for (let j = lo[1]; j <= hi[1]; j++) for (let i = lo[0]; i <= hi[0]; i++) { const x = org[0] + i * h - C[0], y = org[1] + j * h - C[1], z = org[2] + k * h - C[2], t = x * e[0] + y * e[1] + z * e[2]; if (t < 0) continue; const d = R - Math.sqrt(Math.max(0, x * x + y * y + z * z - t * t)), q = (k * ny + j) * nx + i; if (d > f[q]) f[q] = d; }
}
/** Posições de furos: malha de drenagem no interior e fixação ao longo da borda. */
export function posicoesFuros(F, R, { drenagem = null, fixacao = null }) {
  const { mapa } = F, L = [], P = (u, v) => mapa.ponto(u, v, mapa.cubica(R, u, v));
  if (drenagem?.d > 0 && drenagem.passo > 0) { const s = drenagem.passo, w = mapa.m * mapa.h; for (let j = -Math.ceil(w / (s * 0.866)); j * s * 0.866 <= w; j++) for (let i = -Math.ceil(w / s); i * s <= w; i++) { const u = i * s + (j & 1 ? s / 2 : 0), v = j * s * 0.866; if (mapa.em(F.dDentro, u, v) > Math.max(10, drenagem.d + 4)) L.push({ p: P(u, v), d: drenagem.d }); } }
  if (fixacao?.n > 0 && fixacao.d > 0) { const c = F.contornoUV, n = c.length; let cu = 0, cv = 0; for (const [u, v] of c) { cu += u / n; cv += v / n; } for (let k = 0; k < fixacao.n; k++) { const [u, v] = c[Math.floor(k * n / fixacao.n)], l = Math.hypot(cu - u, cv - v) || 1; let t = 4; while (t < l && mapa.em(F.dDentro, u + (cu - u) * t / l, v + (cv - v) * t / l) < 6) t += 0.5; L.push({ p: P(u + (cu - u) * t / l, v + (cv - v) * t / l), d: fixacao.d }); } }
  return L;
}
/**
 * Propaga o osso para dentro na direção perpendicular ao crânio (radial). O que fica escondido sob a borda óssea
 * é retirado: a peça entra por fora e não forma lábio por dentro. Calculado no mapa (u, v, r).
 */
function sombra(F, bone, dims, h, org, rmin, rmax) {
  const { mapa } = F, n = mapa.n, dr = 0.6, nr = Math.ceil((rmax - rmin) / dr) + 1, B = new Float32Array(n * n * nr).fill(-1), am = amostrador({ dims, spacing: [h, h, h], origin: org, data: bone }, -1), d = mapa.dirs, C = mapa.C, at = 0.1;
  for (let q = 0; q < mapa.N; q++) { if (F.dFora[q] > 9) continue; let c = -1; for (let k = nr - 1; k >= 0; k--) { const r = rmin + k * dr, b = am(C[0] + r * d[3 * q], C[1] + r * d[3 * q + 1], C[2] + r * d[3 * q + 2]); c = Math.max(b, c - at); B[k * n * n + q] = c; } }
  return (w) => { const x = w[0] / mapa.h + mapa.m, y = w[1] / mapa.h + mapa.m, z = (w[2] - rmin) / dr; if (!(x >= 0 && y >= 0 && z >= 0 && x < n - 1 && y < n - 1 && z < nr - 1)) return -1; const i = x | 0, j = y | 0, k = z | 0, a = x - i, b = y - j, c = z - k, o = (k * n + j) * n + i, p = o + n * n; return ((B[o] * (1 - a) + B[o + 1] * a) * (1 - b) + (B[o + n] * (1 - a) + B[o + n + 1] * a) * b) * (1 - c) + ((B[p] * (1 - a) + B[p + 1] * a) * (1 - b) + (B[p + n] * (1 - a) + B[p + n + 1] * a) * b) * c; };
}

/**
 * Gera o sólido da prótese como campo de distância e extrai a malha.
 * A interface com o osso é a mesma superfície suavizada usada para o crânio (equivalente ao joint smoothing).
 */
export function solidoProtese(F, osso, Rext, Rint, op, progresso = () => {}) {
  const { mapa, limiar } = F, h = op.voxel || 0.45, sg = op.suavizacao ?? 0.8, folga = op.folga || 0, margem = op.margem ?? 2, n = mapa.n, d = mapa.dirs, C = mapa.C;
  // Caixa que envolve a casca dentro do contorno
  const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9]; for (let q = 0; q < mapa.N; q++) if (F.dFora[q] <= margem + 1) for (const r of [Rext[q], Rint[q]]) for (let a = 0; a < 3; a++) { const x = C[a] + r * d[3 * q + a]; if (x < lo[a]) lo[a] = x; if (x > hi[a]) hi[a] = x; }
  const pad = 4, org = lo.map((x) => x - pad), dims = [0, 1, 2].map((a) => Math.ceil((hi[a] - lo[a] + 2 * pad) / h) + 1), [nx, ny, nz] = dims, N = nx * ny * nz; if (N > 9e7) throw new Error('Região grande demais para esta resolução');
  const am = amostrador(osso, FORA), cE = cosNormal(mapa, Rext), cI = cosNormal(mapa, Rint), casca = new Float32Array(N).fill(9), bone = new Float32Array(N).fill(-1), sp = [h, h, h];
  progresso(0.1, 'Construindo a casca');
  const rmin = Rint.reduce((a, x) => (x === x && x < a ? x : a), 1e9) - 8, rmax = Rext.reduce((a, x) => (x === x && x > a ? x : a), 0) + 8;
  for (let k = 0, q = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++, q++) {
    const p = [org[0] + i * h, org[1] + j * h, org[2] + k * h], r2 = (p[0] - C[0]) ** 2 + (p[1] - C[1]) ** 2 + (p[2] - C[2]) ** 2; if (r2 < rmin * rmin || r2 > rmax * rmax) continue; const w = mapa.uvr(p);
    const o = mapa.em(F.dFora, w[0], w[1]); if (!(o < margem + 5)) continue;
    const e = (w[2] - mapa.cubica(Rext, w[0], w[1])) * mapa.em(cE, w[0], w[1]), g = (mapa.cubica(Rint, w[0], w[1]) - w[2]) * mapa.em(cI, w[0], w[1]), x = Math.max(e, g);
    if (x > 5) continue; casca[q] = Math.max(x, o - margem);
    bone[q] = Math.max(-1, Math.min(1, (am(p[0], p[1], p[2]) - limiar) / 250)); // simétrico em torno do limiar: o desfoque não desloca a borda
  }
  progresso(0.4, 'Ajustando à borda óssea');
  // Fecha poros da díploe (1,2 mm) para a prótese não invadir o osso esponjoso
  const rc = 1.2, dil = distancia(dims, sp, (q) => bone[q] >= 0, 9), ero = distancia(dims, sp, (q) => dil[q] > rc, 9); for (let q = 0; q < N; q++) if (bone[q] < 0 && ero[q] > rc + h * 0.5) bone[q] = Math.min(1, 0.2 + 0.4 * (ero[q] - rc));
  if (sg > 0) gauss(bone, dims, sp, sg);
  let livre = bone;
  if (op.semRetencao !== false) { const s = sombra(F, bone, dims, h, org, rmin, rmax); livre = bone.slice(); for (let k = 0, q = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++, q++) if (casca[q] < 2) { const v = s(mapa.uvr([org[0] + i * h, org[1] + j * h, org[2] + k * h])); if (v > livre[q]) livre[q] = v; } }
  const f = new Float32Array(N); for (let q = 0; q < N; q++) f[q] = Math.max(casca[q], livre[q] * 1.4);
  if (folga > 0) { const s = distancia(dims, sp, (q) => livre[q] >= 0, 9); for (let q = 0; q < N; q++) f[q] = Math.max(f[q], folga - Math.max(0, s[q] - h / 2)); }
  progresso(0.6, 'Removendo rebarbas finas');
  // Abertura morfológica: elimina lâminas mais finas que ~2·ra que sobram sobre o osso
  const ra = Math.min(op.rebarba ?? 0.6, op.espessuraMin ? op.espessuraMin * 0.35 : 9), E = distancia(dims, sp, (q) => f[q] > 0, 9);
  const nuc = componentes(dims, (q) => E[q] > ra); if (!nuc.n) return { vazio: true };
  let m = 0; const cen = new Float64Array(nuc.n); nuc.percorrer((id, o, c) => { cen[id] += c; }); for (let i = 1; i < nuc.n; i++) if (cen[i] > cen[m]) m = i;
  const mk = new Uint8Array(N); nuc.percorrer((id, o, c) => { if (id === m || cen[id] * h ** 3 > 400) mk.fill(1, o, o + c); });
  const D = distancia(dims, sp, (q) => mk[q] === 1, 9); for (let q = 0; q < N; q++) { const x = D[q] - ra - 0.8; if (x > f[q]) f[q] = x; if (f[q] > 3) f[q] = 3; else if (f[q] < -3) f[q] = -3; }
  if (sg > 0) gauss(f, dims, sp, Math.min(0.6, sg * 0.5));
  if (op.aba?.largura > 0 && op.aba?.altura > 0) adicionarAba(F, f, bone, dims, h, org, Rext, op.aba);
  if (op.furos?.length) for (const fu of op.furos) furar(f, dims, h, org, C, fu, rmin, rmax);
  progresso(0.85, 'Extraindo a superfície');
  const campo = { dims, spacing: sp, origin: org, data: f }; let malha = marchingCubes(campo, 0, -1);
  return { malha, campo, ossoSuave: { dims, spacing: sp, origin: org, data: bone } };
}
export { Mapa, dentroPoligono, m3inv, m3v, mul };

/** Prévia imediata: faces externa e interna recortadas pelo contorno (sem ajuste fino à borda). */
export function previa(F, Rext, Rint) {
  const { mapa } = F, n = mapa.n, st = 3, pos = [], tri = [], id = new Int32Array(mapa.N * 2).fill(-1), v = (q, l) => { const k = q + l * mapa.N; if (id[k] < 0) { id[k] = pos.length / 3; const r = (l ? Rint : Rext)[q], d = mapa.dirs; pos.push(mapa.C[0] + r * d[3 * q], mapa.C[1] + r * d[3 * q + 1], mapa.C[2] + r * d[3 * q + 2]); } return id[k]; };
  const cel = (i, j) => i >= 0 && j >= 0 && i + st < n && j + st < n && F.regiao[j * n + i] && F.regiao[j * n + i + st] && F.regiao[(j + st) * n + i] && F.regiao[(j + st) * n + i + st], lados = Rint ? 2 : 1;
  for (let j = 0; j + st < n; j += st) for (let i = 0; i + st < n; i += st) { if (!cel(i, j)) continue; const a = j * n + i, b = a + st, c = a + st * n, d = c + st; tri.push(v(a, 0), v(b, 0), v(d, 0), v(a, 0), v(d, 0), v(c, 0)); if (lados === 2) { tri.push(v(a, 1), v(d, 1), v(b, 1), v(a, 1), v(c, 1), v(d, 1)); const par = (x, y) => tri.push(v(x, 0), v(x, 1), v(y, 1), v(x, 0), v(y, 1), v(y, 0)); if (!cel(i, j - st)) par(a, b); if (!cel(i + st, j)) par(b, d); if (!cel(i, j + st)) par(d, c); if (!cel(i - st, j)) par(c, a); } }
  return { pos: Float32Array.from(pos), tri: Uint32Array.from(tri) };
}

/** Espessura do crânio e da prótese ao longo da borda, para o gráfico comparativo. */
export function perfilBorda(F, esp, n = 120) {
  const { mapa } = F, cos = cosNormal(mapa, suavizar(mapa, F.E, 3, true)), t = mapa.vazio(); for (let q = 0; q < mapa.N; q++) if (F.dFora[q] > 0.8 && F.dFora[q] < 9 && F.Rout[q] === F.Rout[q]) { const x = (F.Rout[q] - F.Rin[q]) * cos[q]; if (x > 0.5 && x < 18) t[q] = x; }
  const s = suavizar(mapa, t, 2.5, true), c = F.contornoUV, cr = [], pr = []; for (let i = 0; i < n; i++) { const [u, v] = c[Math.floor(i * c.length / n)], a = mapa.em(s, u, v); cr.push(a === a ? a : null); pr.push(typeof esp === 'number' ? esp : mapa.em(esp, u, v)); } return { cranio: cr, protese: pr };
}

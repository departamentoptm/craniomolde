// Molde de duas metades (base e tampa) com a morfologia dos moldes de referência:
// casca fina que copia a prótese, anel elíptico externo e grade de nervuras.
import { eikonal } from './volume.js';
import { marchingCubes } from './superficie.js';
import { nelderMead } from './cranio.js';
import { cross, dot, m3t, m3v, rotacaoEntre, m3mul, transformar, unit } from './coords.js';

export const MOLDE_PADRAO = { casca: 1.5, nervura: 1.0, passo: 10, anel: 2.0, margem: 6, abaixo: 6, acima: 7, junta: 2.4, folga: 0, divX: 1, divY: 1 };
export const LIMITES_MOLDE = { casca: [0.8, 3.5], nervura: [0.8, 4], passo: [5, 25], anel: [0.8, 6], margem: [2, 20], folga: [0, 2], div: [1, 4] };

export const paraManifold = (W, m) => { const o = new W.Manifold(new W.Mesh({ numProp: 3, vertProperties: m.pos, triVerts: m.tri })); const s = o.status(); if (s !== 'NoError' && s !== 0 && s?.value !== 0) throw new Error('Malha inválida: ' + (s?.value ?? s)); return o; };
export const deManifold = (o) => { const g = o.getMesh(); let pos = g.vertProperties; if (g.numProp !== 3) { pos = new Float32Array(g.numVert * 3); for (let i = 0; i < g.numVert; i++) for (let a = 0; a < 3; a++) pos[3 * i + a] = g.vertProperties[i * g.numProp + a]; } return { pos: Float32Array.from(pos), tri: Uint32Array.from(g.triVerts) }; };

/** Limpa e simplifica sem sair da tolerância geométrica (mm). Mantém peças acima de minMm3. */
export function limpar(W, malha, tol = 0.01, minMm3 = 20) {
  let a = paraManifold(W, malha), b = a.simplify(tol); a.delete(); const P = b.decompose(); if (P.length > 1) { const bons = P.filter((p) => p.volume() > minMm3); b.delete(); b = bons.length > 1 ? W.Manifold.union(bons) : bons[0]; for (const p of P) if (p !== b) p.delete(); } else for (const p of P) p.delete();
  const r = deManifold(b); r.volume = b.volume(); b.delete(); return r;
}

/** Orientação de desmoldagem: convexidade para cima, menor altura e menos retenção. */
export function orientar(malha, C, eixo) {
  const { pos, tri } = malha, F = [], salto = Math.max(1, Math.floor(tri.length / 3 / 9000));
  for (let i = 0; i < tri.length; i += 3 * salto) { const a = 3 * tri[i], b = 3 * tri[i + 1], c = 3 * tri[i + 2], p = [pos[a], pos[a + 1], pos[a + 2]], n = cross([pos[b] - p[0], pos[b + 1] - p[1], pos[b + 2] - p[2]], [pos[c] - p[0], pos[c + 1] - p[1], pos[c + 2] - p[2]]), l = Math.hypot(...n); if (l < 1e-9) continue; const u = n.map((x) => x / l), r = unit([p[0] - C[0], p[1] - C[1], p[2] - C[2]]), s = dot(u, r); F.push({ p, u, w: l, lado: s > 0.35 ? 1 : s < -0.35 ? -1 : 0 }); }
  const A = F.reduce((s, f) => s + (f.lado ? f.w : 0), 0), e = unit(eixo), R0 = rotacaoEntre(e, [0, 0, 1]), ex = [R0[0], R0[1], R0[2]], ey = [R0[3], R0[4], R0[5]];
  const dir = (x) => unit([0, 1, 2].map((a) => e[a] + x[0] * ex[a] + x[1] * ey[a]));
  const med = (d) => { let lo = 1e9, hi = -1e9, ret = 0; for (const f of F) { const z = dot(f.p, d); if (z < lo) lo = z; if (z > hi) hi = z; if (f.lado && dot(f.u, d) * f.lado < 0.02) ret += f.w; } return { h: hi - lo, ret: ret / A }; };
  const custo = (x) => { const m = med(dir(x)); return m.h + 600 * m.ret; };
  let best = [1e9]; for (let a = -0.6; a <= 0.6; a += 0.2) for (let b = -0.6; b <= 0.6; b += 0.2) { const c = custo([a, b]); if (c < best[0]) best = [c, [a, b]]; }
  const d = dir(nelderMead(custo, best[1], [0.08, 0.08], 80)), m = med(d); let R = rotacaoEntre(d, [0, 0, 1]);
  // Gira no plano: maior comprimento em Y
  let sx = 0, sy = 0, xx = 0, xy = 0, yy = 0, n = 0; for (const f of F) { const q = m3v(R, f.p); sx += q[0]; sy += q[1]; xx += q[0] * q[0]; xy += q[0] * q[1]; yy += q[1] * q[1]; n++; } xx = xx / n - (sx / n) ** 2; yy = yy / n - (sy / n) ** 2; xy = xy / n - sx * sy / n / n;
  const t = Math.PI / 2 - 0.5 * Math.atan2(2 * xy, xx - yy), c = Math.cos(t), s = Math.sin(t); R = m3mul([c, -s, 0, s, c, 0, 0, 0, 1], R);
  return { R, altura: m.h, retencao: m.ret };
}

/** Casca: superfície paralela à prótese, a uma distância fixa. */
function deslocar(D, campo, dist) { return marchingCubes({ dims: campo.dims, spacing: campo.spacing, origin: campo.origin, data: D }, dist, -1); }

/**
 * Gera base e tampa. malha: prótese em LPS; campo: campo de distância da prótese (para a casca).
 * Devolve as peças no sistema do molde e a matriz rígida molde ← LPS.
 */
export function gerarMolde(W, malha, campo, C, eixo, op = {}, progresso = () => {}) {
  const o = { ...MOLDE_PADRAO, ...op }, lixo = [], g = (x) => (lixo.push(x), x), { Manifold, CrossSection } = W;
  progresso(0.05, 'Orientando a prótese');
  const ori = orientar(malha, C, eixo), R = ori.R;
  let P = transformar(malha.pos, R, [0, 0, 0]); const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9]; for (let i = 0; i < P.length; i++) { const a = i % 3; if (P[i] < lo[a]) lo[a] = P[i]; if (P[i] > hi[a]) hi[a] = P[i]; }
  const t = [-(lo[0] + hi[0]) / 2, -(lo[1] + hi[1]) / 2, -lo[2]]; P = transformar(malha.pos, R, t); const alt = hi[2] - lo[2], hx = (hi[0] - lo[0]) / 2, hy = (hi[1] - lo[1]) / 2;
  const p0 = g(paraManifold(W, { pos: P, tri: malha.tri }));
  progresso(0.15, 'Criando a casca');
  const D = eikonal(campo.data, campo.dims, campo.spacing[0], o.casca + o.folga), casca = deslocar(D, campo, o.casca + o.folga); let cas = g(g(paraManifold(W, { pos: transformar(casca.pos, R, t), tri: casca.tri })).simplify(0.04));
  let cav = p0; if (o.folga > 0) { const f = deslocar(D, campo, o.folga); cav = g(g(paraManifold(W, { pos: transformar(f.pos, R, t), tri: f.tri })).simplify(0.02)); }
  // Elipse que envolve a silhueta
  const sil = casco2D(P), ajuste = nelderMead((x) => { const r = Math.exp(x[2]); let k = 0; for (const [u, v] of sil) k = Math.max(k, Math.hypot((u - x[0]) / (hx * r), (v - x[1]) * r / hy)); return k; }, [0, 0, 0], [6, 6, 0.08], 200), razao = Math.exp(ajuste[2]);
  let k = 0; for (const [u, v] of sil) k = Math.max(k, Math.hypot((u - ajuste[0]) / (hx * razao), (v - ajuste[1]) * razao / hy));
  // Recentra tudo na elipse, para o molde ficar centrado em (0,0)
  for (let i = 0; i < P.length; i += 3) { P[i] -= ajuste[0]; P[i + 1] -= ajuste[1]; } t[0] -= ajuste[0]; t[1] -= ajuste[1];
  const p1 = g(p0.translate([-ajuste[0], -ajuste[1], 0])); cav = cav === p0 ? p1 : g(cav.translate([-ajuste[0], -ajuste[1], 0])); cas = g(cas.translate([-ajuste[0], -ajuste[1], 0]));
  const ai = k * hx * razao + o.margem, bi = k * hy / razao + o.margem, ae = ai + o.anel, be = bi + o.anel, z0 = -o.abaixo, z1 = alt + o.acima, zj = o.junta;
  progresso(0.3, 'Calculando a linha de separação');
  const dx = Math.max(0.6, Math.max(ae, be) / 200), nx = Math.ceil(2 * (ae + 2) / dx) + 1, ny = Math.ceil(2 * (be + 2) / dx) + 1, x0 = -(nx - 1) / 2 * dx, y0 = -(ny - 1) / 2 * dx;
  const env = envelope(P, malha.tri, nx, ny, x0, y0, dx), H = separacao(env, nx, ny, x0, y0, dx, ai, bi, zj);
  const abaixo = g(paraManifold(W, solidoAltura(H, nx, ny, x0, y0, dx, z0 - 5)));
  progresso(0.45, 'Montando anel e nervuras');
  const el = (a, b, n = 96) => { const L = []; for (let i = 0; i < n; i++) L.push([a * Math.cos(2 * Math.PI * i / n), b * Math.sin(2 * Math.PI * i / n)]); return g(new CrossSection([L])); };
  const Eo = el(ae, be), Ei = el(ai, bi), alturaT = z1 - z0, anel = g(g(g(Eo.subtract(Ei)).extrude(alturaT)).translate([0, 0, z0]));
  const barras = []; for (const [ex, me] of [[0, ae], [1, be]]) { const n = Math.floor(me / o.passo); for (let i = -n; i <= n; i++) { const c = i * o.passo + o.passo / 2 * 0; if (Math.abs(c) > me - o.anel - o.nervura) continue; const s = ex === 0 ? [[c - o.nervura / 2, -be], [c + o.nervura / 2, -be], [c + o.nervura / 2, be], [c - o.nervura / 2, be]] : [[-ae, c - o.nervura / 2], [ae, c - o.nervura / 2], [ae, c + o.nervura / 2], [-ae, c + o.nervura / 2]]; barras.push(g(new CrossSection([s]))); } }
  const grade2 = g(g(CrossSection.union(barras)).intersect(Eo)), grade = g(g(grade2.extrude(alturaT)).translate([0, 0, z0]));
  progresso(0.55, 'Unindo as peças');
  const cheio = g(g(Eo.extrude(alturaT)).translate([0, 0, z0])), corpo = g(g(Manifold.union([anel, grade, cas])).intersect(cheio));
  progresso(0.7, 'Abrindo a cavidade');
  const semP = g(corpo.subtract(cav)), partes = semP.split(abaixo); lixo.push(...partes); // [dentro, fora]
  const pecas = []; const nomes = [['base', partes[0]], ['tampa', partes[1]]];
  for (const [nome, m] of nomes) {
    let ps = [[m, 0, 0]]; const cortar = (L, eixoC, n, lim2) => { if (n <= 1) return L; const out = []; for (const [q, a, b] of L) { let resto = q; for (let i = 0; i < n; i++) { const cHi = -lim2 + 2 * lim2 * (i + 1) / n, nrm = eixoC ? [0, 1, 0] : [1, 0, 0]; if (i < n - 1) { const [cima, baixo] = resto.splitByPlane(nrm, cHi); lixo.push(cima, baixo); out.push(eixoC ? [baixo, a, i] : [baixo, i, b]); resto = cima; } else out.push(eixoC ? [resto, a, i] : [resto, i, b]); } } return out; };
    ps = cortar(ps, 0, o.divX, ae); ps = cortar(ps, 1, o.divY, be); let i = 0;
    for (const [q] of ps) { const L = q.decompose(); lixo.push(...L); const bons = L.filter((x) => x.volume() > 15); if (!bons.length) continue; const u = bons.length > 1 ? g(Manifold.union(bons)) : bons[0], s = g(u.simplify(0.01)); i++; const mm = deManifold(s), id = ps.length > 1 ? `${nome}-${i}` : nome; pecas.push({ id, metade: nome, parte: ps.length > 1 ? i : 0, malha: mm, volume: s.volume(), soltas: bons.length - 1 }); }
  }
  for (const x of lixo) try { x.delete(); } catch { /* já liberado */ }
  progresso(1, 'Molde pronto');
  return { pecas, R, t, altura: alt, retencao: ori.retencao, dims: [2 * ae, 2 * be, alturaT], z0, z1, zj, anelZ: zj, opcoes: o };
}

/** Casco convexo da projeção no plano XY. */
function casco2D(P) {
  const L = []; for (let i = 0; i < P.length; i += 3) L.push([P[i], P[i + 1]]); L.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const o = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]), meia = (A) => { const h = []; for (const p of A) { while (h.length > 1 && o(h[h.length - 2], h[h.length - 1], p) <= 0) h.pop(); h.push(p); } h.pop(); return h; };
  return [...meia(L), ...meia(L.reverse())];
}

/** Altura máxima e mínima da prótese em cada coluna (x,y). */
function envelope(P, tri, nx, ny, x0, y0, dx) {
  const top = new Float32Array(nx * ny).fill(-1e9), bot = new Float32Array(nx * ny).fill(1e9);
  for (let i = 0; i < tri.length; i += 3) {
    const a = 3 * tri[i], b = 3 * tri[i + 1], c = 3 * tri[i + 2], ax = (P[a] - x0) / dx, ay = (P[a + 1] - y0) / dx, bx = (P[b] - x0) / dx, by = (P[b + 1] - y0) / dx, cx = (P[c] - x0) / dx, cy = (P[c + 1] - y0) / dx, D = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax); if (Math.abs(D) < 1e-12) continue;
    for (let y = Math.max(0, Math.ceil(Math.min(ay, by, cy))); y <= Math.min(ny - 1, Math.floor(Math.max(ay, by, cy))); y++) for (let x = Math.max(0, Math.ceil(Math.min(ax, bx, cx))); x <= Math.min(nx - 1, Math.floor(Math.max(ax, bx, cx))); x++) { const s = ((x - ax) * (cy - ay) - (y - ay) * (cx - ax)) / D, u = ((bx - ax) * (y - ay) - (by - ay) * (x - ax)) / D; if (s < -1e-7 || u < -1e-7 || s + u > 1 + 1e-7) continue; const z = P[a + 2] * (1 - s - u) + P[b + 2] * s + P[c + 2] * u, q = y * nx + x; if (z > top[q]) top[q] = z; if (z < bot[q]) bot[q] = z; }
  }
  return { top, bot };
}
/** Superfície de separação: meio da prótese por dentro, transição harmônica até o plano do anel por fora. */
function separacao({ top, bot }, nx, ny, x0, y0, dx, ai, bi, zj) {
  const H = new Float32Array(nx * ny), fixo = new Uint8Array(nx * ny);
  for (let j = 0, q = 0; j < ny; j++) for (let i = 0; i < nx; i++, q++) { if (top[q] > -1e8) { H[q] = (top[q] + bot[q]) / 2; fixo[q] = 1; } else if (Math.hypot((x0 + i * dx) / (ai - 0.5), (y0 + j * dx) / (bi - 0.5)) >= 1) { H[q] = zj; fixo[q] = 1; } else H[q] = NaN; }
  // Partida: propaga os vizinhos conhecidos para dentro da região livre
  let fila = []; for (let q = 0; q < H.length; q++) if (fixo[q]) fila.push(q);
  for (let c = 0; c < fila.length; c++) { const q = fila[c], i = q % nx; for (const p of [i > 0 ? q - 1 : -1, i < nx - 1 ? q + 1 : -1, q - nx, q + nx]) if (p >= 0 && p < H.length && H[p] !== H[p]) { H[p] = H[q]; fila.push(p); } }
  const w = 1.9, L = []; for (let q = nx; q < H.length - nx; q++) if (!fixo[q] && q % nx > 0 && q % nx < nx - 1) L.push(q);
  for (let it = 0; it < 500; it++) { let m = 0; for (const q of L) { const n = (H[q - 1] + H[q + 1] + H[q - nx] + H[q + nx]) / 4, d = w * (n - H[q]); H[q] += d; if (Math.abs(d) > m) m = Math.abs(d); } if (m < 1e-3) break; }
  return H;
}
function solidoAltura(H, nx, ny, x0, y0, dx, zb) {
  const borda = []; for (let i = 0; i < nx; i++) borda.push(i); for (let j = 1; j < ny; j++) borda.push(j * nx + nx - 1); for (let i = nx - 2; i >= 0; i--) borda.push((ny - 1) * nx + i); for (let j = ny - 2; j > 0; j--) borda.push(j * nx);
  const nb = borda.length, pos = new Float32Array(3 * (nx * ny + nb + 1)), tri = []; for (let j = 0, q = 0; j < ny; j++) for (let i = 0; i < nx; i++, q += 3) { pos[q] = x0 + i * dx; pos[q + 1] = y0 + j * dx; pos[q + 2] = H[j * nx + i]; }
  const b0 = nx * ny, ct = b0 + nb; borda.forEach((q, i) => { pos[3 * (b0 + i)] = pos[3 * q]; pos[3 * (b0 + i) + 1] = pos[3 * q + 1]; pos[3 * (b0 + i) + 2] = zb; }); pos[3 * ct + 2] = zb;
  for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) { const a = j * nx + i; tri.push(a, a + 1, a + nx + 1, a, a + nx + 1, a + nx); }
  for (let i = 0; i < nb; i++) { const k = (i + 1) % nb, a = borda[i], b = borda[k]; tri.push(a, b0 + i, b0 + k, a, b0 + k, b, ct, b0 + k, b0 + i); }
  return { pos, tri: Uint32Array.from(tri) };
}

/**
 * Posição de impressão. Por padrão a grade plana fica na mesa e a cavidade para cima (base como está, tampa virada).
 * virar: cavidade para baixo; giro: rotação no plano da mesa, em graus.
 */
export function paraMesa(peca, molde, { virar = false, giro = 0 } = {}) {
  const inv = (peca.metade === 'tampa') !== virar, c = Math.cos(giro * Math.PI / 180), s = Math.sin(giro * Math.PI / 180), Rm = m3mul([c, -s, 0, s, c, 0, 0, 0, 1], inv ? [1, 0, 0, 0, -1, 0, 0, 0, -1] : [1, 0, 0, 0, 1, 0, 0, 0, 1]);
  let p = transformar(peca.malha.pos, Rm, [0, 0, 0]); const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9]; for (let i = 0; i < p.length; i++) { const a = i % 3; if (p[i] < lo[a]) lo[a] = p[i]; if (p[i] > hi[a]) hi[a] = p[i]; }
  const d = [-(lo[0] + hi[0]) / 2, -(lo[1] + hi[1]) / 2, -lo[2]]; p = transformar(p, [1, 0, 0, 0, 1, 0, 0, 0, 1], d); for (let i = 2; i < p.length; i += 3) if (p[i] < 0) p[i] = 0;
  // Matriz mesa ← LPS, para o arquivo de rastreabilidade
  const a = m3v(Rm, molde.t); return { malha: { pos: p, tri: peca.malha.tri }, R: m3mul(Rm, molde.R), t: a.map((x, k) => x + d[k]), tam: [hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]] };
}
/** Traz uma peça do molde de volta ao sistema do paciente (LPS). */
export function paraPaciente(peca, molde) { const Ri = m3t(molde.R), v = m3v(Ri, molde.t); return { pos: transformar(peca.malha.pos, Ri, [-v[0], -v[1], -v[2]]), tri: peca.malha.tri }; }

/** Sugere em quantas partes dividir e quanto girar para caber na impressora. folga: borda livre da mesa, em mm. */
export function sugerirDivisao(molde, imp, folga = 6) {
  const [w, d, h] = molde.dims, X = imp.x - 2 * folga, Y = imp.y - 2 * folga, r = { cabeAltura: h <= imp.z, divX: 1, divY: 1, giro: 0 }, ang = [0, 90]; for (let g = 5; g < 90; g += 5) ang.push(g);
  const giro = (a, b) => ang.find((g) => { const c = Math.cos(g * Math.PI / 180), s = Math.sin(g * Math.PI / 180); return a * c + b * s <= X && a * s + b * c <= Y; });
  let best = null; for (let i = 1; i <= 4; i++) for (let j = 1; j <= 4; j++) { const g = giro(w / i, d / j); if (g !== undefined && r.cabeAltura && (!best || i * j < best[2] || (i * j === best[2] && g < best[3]))) best = [i, j, i * j, g]; }
  const nx = molde.opcoes?.divX || 1, ny = molde.opcoes?.divY || 1, ga = giro(w / nx, d / ny); r.cabe = r.cabeAltura && ga !== undefined; if (r.cabe) { r.giro = ga; r.divX = nx; r.divY = ny; } else if (best) [r.divX, r.divY, , r.giro] = best; r.necessaria = !r.cabe; r.possivel = !!best; return r;
}

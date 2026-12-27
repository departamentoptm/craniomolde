// Leitura de DICOM: cabeçalhos, DICOMDIR, agrupamento em séries, auditoria geométrica e montagem do volume.
// A geometria vem sempre de ImagePositionPatient + ImageOrientationPatient + PixelSpacing.
// SliceThickness e SpacingBetweenSlices servem só para conferência: em aquisições sobrepostas eles diferem do passo real.
import dicomParser from '../../vendor/dicom-parser.js';
import { inflateSync, unzipSync } from '../../vendor/fflate.js';
import { decodificarQuadro, SINTAXES } from './codecs.js';
import { cross, dot, sub, unit, norm, mediana } from './coords.js';

const PIXEL = 'x7fe00010';
const inflar = (bytes, pos) => { // sintaxe "Deflated"
  const r = inflateSync(bytes.subarray(pos)); const o = new Uint8Array(pos + r.length);
  o.set(bytes.subarray(0, pos)); o.set(r, pos); return o;
};
const texto = (ds, tag, latin = true) => {
  const e = ds.elements[tag]; if (!e || !e.length) return '';
  const b = ds.byteArray.subarray(e.dataOffset, e.dataOffset + e.length);
  const cs = ds.string('x00080005') || '';
  let dec; try { dec = new TextDecoder(/192/.test(cs) ? 'utf-8' : 'windows-1252'); } catch { dec = new TextDecoder(); }
  return dec.decode(b).replace(/\0+$/, '').trim();
};
const nums = (ds, tag) => { const s = ds.string(tag); if (!s) return null; const v = s.split('\\').map(Number); return v.every(Number.isFinite) ? v : null; };
const num1 = (ds, tag) => { const v = nums(ds, tag); return v ? v[0] : null; };

export function lerCabecalho(bytes, opts = {}) {
  const ds = dicomParser.parseDicom(bytes, { inflater: inflar, ...opts });
  const h = {
    sop: ds.string('x00080016') || ds.string('x00020002') || '', uid: ds.string('x00080018') || '',
    ts: ds.string('x00020010') || '1.2.840.10008.1.2',
    modalidade: ds.string('x00080060') || '', tipo: (ds.string('x00080008') || '').split('\\'),
    paciente: texto(ds, 'x00100010').replace(/\^+/g, ' ').trim(), idPaciente: texto(ds, 'x00100020'),
    estudo: ds.string('x0020000d') || '', dataEstudo: ds.string('x00080020') || '', descEstudo: texto(ds, 'x00081030'),
    serie: ds.string('x0020000e') || '', descSerie: texto(ds, 'x0008103e'), numSerie: num1(ds, 'x00200011'),
    fabricante: texto(ds, 'x00080070'), kernel: texto(ds, 'x00181210'),
    linhas: ds.uint16('x00280010'), colunas: ds.uint16('x00280011'), bits: ds.uint16('x00280100'), bitsUsados: ds.uint16('x00280101'),
    sinal: ds.uint16('x00280103') || 0, amostras: ds.uint16('x00280002') || 1, foto: ds.string('x00280004') || '',
    inclinacao: num1(ds, 'x00180050'), passoTag: num1(ds, 'x00180088'), tilt: num1(ds, 'x00181120') || 0,
    pixel: nums(ds, 'x00280030'), pixelDetector: nums(ds, 'x00181164'),
    ori: nums(ds, 'x00200037'), pos: nums(ds, 'x00200032'),
    a: num1(ds, 'x00281053') ?? 1, b: num1(ds, 'x00281052') ?? 0,
    quadros: num1(ds, 'x00280008') || 1, instancia: num1(ds, 'x00200013') ?? 0,
    perda: ds.string('x00282110') === '01', posicaoPaciente: ds.string('x00185100') || '',
  };
  h.espessura = h.inclinacao; delete h.inclinacao;
  if (h.quadros > 1) lerMultiquadro(ds, h);
  return { h, ds };
}

/** CT multiquadro (Enhanced CT): geometria por quadro nos grupos funcionais. */
function lerMultiquadro(ds, h) {
  const sh = ds.elements.x52009229?.items?.[0]?.dataSet, pf = ds.elements.x52009230?.items;
  const sub1 = (d, g) => d?.elements?.[g]?.items?.[0]?.dataSet;
  const pm = (d) => sub1(d, 'x00289110'), po = (d) => sub1(d, 'x00209116'), pp = (d) => sub1(d, 'x00209113'), pt = (d) => sub1(d, 'x00289145');
  if (!pf) return;
  const get = (f, d, tag) => { const s = f(d) || f(sh); return s ? nums(s, tag) : null; };
  h.pixel = h.pixel || get(pm, pf[0].dataSet, 'x00280030');
  h.espessura = h.espessura ?? (get(pm, pf[0].dataSet, 'x00180050') || [null])[0];
  h.ori = h.ori || get(po, pf[0].dataSet, 'x00200037');
  h.quadroGeo = pf.map((it) => ({
    pos: get(pp, it.dataSet, 'x00200032'), ori: get(po, it.dataSet, 'x00200037'),
    a: (get(pt, it.dataSet, 'x00281053') || [h.a])[0], b: (get(pt, it.dataSet, 'x00281052') || [h.b])[0]
  }));
}

const ehDicom = (b) => b.length > 132 && b[128] === 0x44 && b[129] === 0x49 && b[130] === 0x43 && b[131] === 0x4d;

/** Uma fonte é { nome, blob } (arquivo do disco) ou { nome, bytes } (entrada de um .zip). */
export const lerFonte = async (f, n) => {
  if (f.bytes) return n ? f.bytes.subarray(0, n) : f.bytes;
  const b = n && n < f.blob.size ? f.blob.slice(0, n) : f.blob;
  return new Uint8Array(await b.arrayBuffer());
};

export async function expandirZips(fontes, aviso = () => {}) {
  const out = [];
  for (const f of fontes) {
    if (/\.zip$/i.test(f.nome)) {
      aviso('Abrindo o arquivo .zip…');
      const z = unzipSync(await lerFonte(f), { filter: (e) => !e.name.endsWith('/') });
      for (const n in z) out.push({ nome: n, bytes: z[n] });
    } else out.push(f);
  }
  return out;
}

/** Lê o DICOMDIR e devolve a lista de arquivos que ele referencia. */
export function lerDicomdir(bytes) {
  const ds = dicomParser.parseDicom(bytes);
  const seq = ds.elements.x00041220?.items || [];
  const arquivos = [];
  for (const it of seq) {
    const d = it.dataSet; if ((d.string('x00041430') || '').trim() !== 'IMAGE') continue;
    const id = d.string('x00041500'); if (id) arquivos.push(id.split('\\').map((s) => s.trim()).join('/'));
  }
  return arquivos;
}

export async function indexar(fontes, progresso = () => {}) {
  const imagens = [], ignorados = []; let dicomdir = null;
  const porNome = new Set(fontes.map((f) => f.nome.toUpperCase().replace(/\\/g, '/')));
  for (let i = 0; i < fontes.length; i++) {
    const f = fontes[i];
    if (i % 25 === 0) progresso(i / fontes.length, `Lendo cabeçalhos: ${i} de ${fontes.length}`);
    try {
      if (/(^|\/)DICOMDIR$/i.test(f.nome)) {
        const refs = lerDicomdir(await lerFonte(f)); const base = f.nome.replace(/DICOMDIR$/i, '').toUpperCase();
        const faltam = refs.filter((r) => !porNome.has(base + r.toUpperCase()) && ![...porNome].some((n) => n.endsWith('/' + r.toUpperCase())));
        dicomdir = { arquivo: f.nome, referencias: refs.length, faltam }; continue;
      }
      let b = await lerFonte(f, 131072), r;
      if (!ehDicom(b) && !/\.(dcm|ima)$|(^|\/)[^.]*$/i.test(f.nome)) { ignorados.push(f.nome); continue; }
      const o = { untilTag: PIXEL };
      if (!ehDicom(b)) o.TransferSyntaxUID = '1.2.840.10008.1.2'; // arquivo antigo, sem preâmbulo
      try { r = lerCabecalho(b, o); if (r.h.quadros > 1) throw 0; } catch { b = await lerFonte(f); r = lerCabecalho(b, o); }
      if (!r.h.linhas || !r.h.serie) { ignorados.push(f.nome); continue; }
      imagens.push({ fonte: f, h: r.h });
    } catch { ignorados.push(f.nome); }
  }
  return { imagens, ignorados, dicomdir, series: agrupar(imagens) };
}

function agrupar(imagens) {
  const g = new Map();
  for (const im of imagens) {
    const h = im.h, o = h.ori ? h.ori.map((v) => v.toFixed(3)).join() : 'x';
    const k = [h.serie, h.linhas, h.colunas, h.sop, o].join('|');
    if (!g.has(k)) g.set(k, []);
    g.get(k).push(im);
  }
  const L = [];
  for (const itens of g.values()) {
    const h = itens[0].h, n = itens.reduce((s, i) => s + i.h.quadros, 0);
    const s = { itens, h, n, id: L.length };
    const mono = h.amostras === 1 && h.modalidade === 'CT' && !/localizer/i.test(h.tipo.join());
    const geo = !!(h.pixel && h.ori && (h.pos || h.quadroGeo));
    s.valida = mono && geo && n >= 20;
    s.motivo = s.valida ? '' : h.modalidade !== 'CT' ? 'não é tomografia' : /localizer/i.test(h.tipo.join()) ? 'radiografia de planejamento' : !geo ? 'sem posição espacial' : n < 20 ? 'poucos cortes' : 'imagem colorida';
    s.passo = geo ? passoDe(itens) : null;
    // Pontuação para sugerir a melhor série: cortes finos, axial original e filtro de osso.
    const axial = geo && Math.abs(unit(cross(h.ori.slice(0, 3), h.ori.slice(3)))[2]) > 0.9;
    s.axial = axial;
    s.osso = /bone|osso|b[67]\d|h[67]\d|br[67]\d|hr[67]\d|fc[38]\d|edge|sharp|ultra/i.test(h.kernel + ' ' + h.descSerie);
    s.pontos = s.valida ? (s.passo ? Math.max(0, 5 - s.passo) * 4 : 0) + (axial ? 5 : 0) + (/original/i.test(h.tipo[0]) ? 3 : 0) + (s.osso ? 3 : 0) + Math.min(n, 400) / 100 : -1;
    L.push(s);
  }
  L.sort((a, b) => b.pontos - a.pontos || b.n - a.n);
  L.forEach((s, i) => { s.id = i; });
  return L;
}

const cortesDe = (itens) => {
  const c = [];
  for (const it of itens) {
    if (it.h.quadroGeo) it.h.quadroGeo.forEach((q, k) => c.push({ it, quadro: k, pos: q.pos, ori: q.ori || it.h.ori, a: q.a, b: q.b }));
    else c.push({ it, quadro: 0, pos: it.h.pos, ori: it.h.ori, a: it.h.a, b: it.h.b });
  }
  return c.filter((x) => x.pos);
};
function passoDe(itens) {
  const h = itens[0].h, n = unit(cross(h.ori.slice(0, 3), h.ori.slice(3)));
  const z = cortesDe(itens).map((c) => dot(c.pos, n)).sort((a, b) => a - b), d = [];
  for (let i = 1; i < z.length; i++) if (z[i] - z[i - 1] > 1e-3) d.push(z[i] - z[i - 1]);
  return d.length ? mediana(d) : null;
}

/** Confere PixelSpacing, SliceThickness, orientação, espaçamento e reamostragem. Nada é corrigido em silêncio. */
export function auditar(serie) {
  const itens = serie.itens, h = itens[0].h, R = [];
  const ad = (nivel, item, msg) => R.push({ nivel, item, texto: msg.replace(/(\d)\.(\d)/g, '$1,$2') }); // decimais em português
  const u = unit(h.ori.slice(0, 3)), v = unit(h.ori.slice(3)), n = unit(cross(u, v));
  const ps = h.pixel; // [distância entre linhas, distância entre colunas]
  const iguais = itens.every((i) => i.h.pixel && Math.abs(i.h.pixel[0] - ps[0]) < 1e-5 && Math.abs(i.h.pixel[1] - ps[1]) < 1e-5);
  ad(iguais ? 'ok' : 'erro', 'PixelSpacing', iguais ? `${ps[0]} × ${ps[1]} mm em todos os cortes` : 'O valor muda entre cortes da mesma série');
  if (h.pixelDetector && Math.abs(h.pixelDetector[0] - ps[0]) > 1e-3) ad('aviso', 'ImagerPixelSpacing', 'Difere do PixelSpacing; foi usado o PixelSpacing');
  const orto = Math.abs(dot(u, v));
  ad(orto < 1e-3 ? 'ok' : 'erro', 'Orientação', orto < 1e-3 ? descreverOri(u, v, n) : 'Eixos de linha e coluna não são perpendiculares');

  let c = cortesDe(itens).map((x) => ({ ...x, z: dot(x.pos, n) })).sort((a, b) => a.z - b.z);
  const antes = c.length; c = c.filter((x, i) => i === 0 || x.z - c[i - 1].z > 1e-3);
  if (c.length < antes) ad('aviso', 'Cortes repetidos', `${antes - c.length} corte(s) na mesma posição foram descartados`);
  const d = []; for (let i = 1; i < c.length; i++) d.push(c[i].z - c[i - 1].z);
  const passo = mediana(d), desvio = Math.max(...d.map((x) => Math.abs(x - passo)));
  const faltas = d.reduce((s, x) => s + Math.max(0, Math.round(x / passo) - 1), 0);
  const uniforme = desvio <= Math.max(0.01, 0.02 * passo);
  ad(uniforme ? 'ok' : faltas ? 'erro' : 'aviso', 'Distância entre cortes',
    uniforme ? `${passo.toFixed(4)} mm, medida pela posição de ${c.length} cortes (desvio máximo ${desvio.toFixed(4)} mm)`
      : faltas ? `Faltam cerca de ${faltas} corte(s); o trecho foi interpolado` : `Irregular: desvio de até ${desvio.toFixed(3)} mm; os cortes foram reposicionados pela posição real`);
  if (h.espessura != null) {
    const r = h.espessura / passo;
    ad(r < 0.98 ? 'aviso' : 'ok', 'SliceThickness', `${h.espessura} mm` + (r > 1.02 ? ` (cortes sobrepostos; o passo usado é ${passo.toFixed(4)} mm)` : r < 0.98 ? ' (há espaço sem imagem entre os cortes)' : ' (igual ao passo)'));
  } else ad('aviso', 'SliceThickness', 'Ausente no exame');
  if (h.passoTag != null && Math.abs(h.passoTag - passo) > 0.01) ad('aviso', 'SpacingBetweenSlices', `O exame informa ${h.passoTag} mm, mas a posição dos cortes mostra ${passo.toFixed(4)} mm; foi usada a posição`);
  if (passo > 1.5) ad('aviso', 'Resolução', `Cortes a cada ${passo.toFixed(2)} mm limitam a precisão. Prefira uma série com 1 mm ou menos`);
  if (itens.some((i) => i.h.perda)) ad('aviso', 'Compressão', 'O exame foi comprimido com perda');

  const span = sub(c[c.length - 1].pos, c[0].pos), pz = norm(span) > 0 ? span.map((x) => x / (c.length - 1)) : n;
  const ang = Math.acos(Math.min(1, Math.abs(dot(unit(pz), n)))) * 180 / Math.PI;
  const eixo = (w) => Math.max(...w.map(Math.abs)) > 1 - 1e-6;
  const alinhado = eixo(u) && eixo(v) && ang < 0.02 && uniforme;
  if (ang >= 0.02) ad('aviso', 'Inclinação do gantry', `${ang.toFixed(2)}°, corrigida pela posição real dos cortes`);
  ad('ok', 'Reamostragem', alinhado ? 'Nenhuma: os valores originais foram mantidos' : 'Volume oblíquo ou irregular: reamostrado por interpolação trilinear em LPS');
  return { itens: R, passo, desvio, cortes: c, u, v, n, ps, alinhado, tilt: ang, erro: R.some((r) => r.nivel === 'erro') };
}
function descreverOri(u, v, n) {
  const nome = (w) => { const i = w.map(Math.abs).indexOf(Math.max(...w.map(Math.abs))); return [['D', 'E'], ['A', 'P'], ['I', 'S']][i][w[i] > 0 ? 1 : 0]; };
  const i = n.map(Math.abs).indexOf(Math.max(...n.map(Math.abs)));
  const plano = ['Sagital', 'Coronal', 'Axial'][i], obl = Math.acos(Math.min(1, Math.abs(n[i]))) * 180 / Math.PI;
  return `${plano}${obl > 0.1 ? ` com ${obl.toFixed(1)}° de obliquidade` : ''}; linhas para ${nome(u)}, colunas para ${nome(v)}`;
}

/** Monta o volume em grade alinhada a LPS. Sem fator de escala: tudo em mm do paciente. */
export async function montarVolume(serie, progresso = () => {}) {
  const A = auditar(serie), { cortes, u, v, ps } = A, h = serie.h;
  const nc = h.colunas, nl = h.linhas, ns = cortes.length;
  const bruto = new Int16Array(nc * nl * ns); let saturados = 0;
  let cacheIt = null, cacheDs = null;
  for (let k = 0; k < ns; k++) {
    const c = cortes[k];
    if (k % 8 === 0) progresso(k / ns, `Decodificando corte ${k + 1} de ${ns}`);
    if (cacheIt !== c.it) { const bytes = await lerFonte(c.it.fonte); cacheDs = dicomParser.parseDicom(bytes, { inflater: inflar, ...(ehDicom(bytes) ? {} : { TransferSyntaxUID: '1.2.840.10008.1.2' }) }); cacheIt = c.it; }
    const px = await decodificarQuadro(cacheDs, c.it.h, c.quadro), off = k * nc * nl, a = c.a, b = c.b;
    if (px.length < nc * nl) throw new Error(`Corte ${k + 1} incompleto`);
    for (let i = 0; i < nc * nl; i++) { let x = Math.round(px[i] * a + b); if (x > 32767) { x = 32767; saturados++; } else if (x < -32768) x = -32768; bruto[off + i] = x; }
  }
  cacheDs = null;
  progresso(1, 'Montando o volume');
  const du = u.map((x) => x * ps[1]), dv = v.map((x) => x * ps[0]);
  const p0 = cortes[0].pos, dz = sub(cortes[ns - 1].pos, p0).map((x) => x / (ns - 1));
  const vol = A.alinhado ? reordenar(bruto, [nc, nl, ns], p0, [du, dv, dz]) : reamostrar(bruto, [nc, nl, ns], cortes, [du, dv], Math.min(ps[0], ps[1]), A.passo, progresso);
  vol.saturados = saturados; vol.reamostrado = !A.alinhado;
  return { vol, auditoria: { itens: A.itens, passo: A.passo, desvio: A.desvio, tilt: A.tilt, alinhado: A.alinhado, erro: A.erro } };
}

/** Volume já alinhado: só troca/inverte eixos. Os valores e o espaçamento originais são preservados. */
export function reordenar(src, dim, p0, eixos) {
  const ax = eixos.map((e) => { const a = e.map(Math.abs); return a.indexOf(Math.max(...a)); });
  const sp = [0, 0, 0], o = p0.slice(), nd = [0, 0, 0], st = [1, dim[0], dim[0] * dim[1]], passo = [0, 0, 0]; let ini = 0;
  for (let e = 0; e < 3; e++) {
    const a = ax[e], val = eixos[e][a]; sp[a] = Math.abs(val); nd[a] = dim[e];
    if (val < 0) { ini += st[e] * (dim[e] - 1); passo[a] = -st[e]; o[a] = p0[a] + val * (dim[e] - 1); } else passo[a] = st[e];
  }
  if (passo[0] === 1 && passo[1] === nd[0] && passo[2] === nd[0] * nd[1]) return { dims: nd, spacing: sp, origin: o, data: src };
  const out = new Int16Array(src.length); let q = 0;
  for (let z = 0; z < nd[2]; z++) for (let y = 0; y < nd[1]; y++) { let s = ini + z * passo[2] + y * passo[1]; for (let x = 0; x < nd[0]; x++, s += passo[0]) out[q++] = src[s]; }
  return { dims: nd, spacing: sp, origin: o, data: out };
}

/** Volume oblíquo, com inclinação do gantry ou passo irregular: interpolação trilinear em uma grade LPS. */
function reamostrar(src, dim, cortes, [du, dv], hxy, passo, progresso) {
  const [nc, nl, ns] = dim, lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
  for (const c of [cortes[0], cortes[ns - 1]]) for (const i of [0, nc - 1]) for (const j of [0, nl - 1]) for (let a = 0; a < 3; a++) {
    const p = c.pos[a] + i * du[a] + j * dv[a]; lo[a] = Math.min(lo[a], p); hi[a] = Math.max(hi[a], p);
  }
  const h = Math.max(hxy, Math.min(passo, 1)), sp = [h, h, h];
  let nd = [0, 1, 2].map((a) => Math.floor((hi[a] - lo[a]) / h) + 1);
  const out = new Int16Array(nd[0] * nd[1] * nd[2]).fill(-1024);
  const nU = unit(du), nV = unit(dv), sU = norm(du), sV = norm(dv), n = unit(cross(nU, nV));
  const zs = cortes.map((c) => dot(c.pos, n)), oU = cortes.map((c) => dot(c.pos, nU)), oV = cortes.map((c) => dot(c.pos, nV));
  // Índice de corte por busca em tabela fina
  const T = 4096, tab = new Int32Array(T + 1); for (let i = 0, k = 0; i <= T; i++) { const z = zs[0] + (zs[ns - 1] - zs[0]) * i / T; while (k < ns - 2 && zs[k + 1] <= z) k++; tab[i] = k; }
  let q = 0;
  for (let z = 0; z < nd[2]; z++) {
    if (z % 16 === 0) progresso(z / nd[2], 'Reamostrando para o sistema do paciente');
    for (let y = 0; y < nd[1]; y++) for (let x = 0; x < nd[0]; x++, q++) {
      const px = lo[0] + x * h, py = lo[1] + y * h, pz = lo[2] + z * h;
      const w = px * n[0] + py * n[1] + pz * n[2]; if (w < zs[0] || w > zs[ns - 1]) continue;
      let k = tab[Math.min(T, Math.max(0, Math.floor((w - zs[0]) / (zs[ns - 1] - zs[0]) * T)))]; while (k < ns - 2 && zs[k + 1] <= w) k++;
      const f = (w - zs[k]) / (zs[k + 1] - zs[k]); const pu = px * nU[0] + py * nU[1] + pz * nU[2], pv = px * nV[0] + py * nV[1] + pz * nV[2];
      let s = 0, ok = true;
      for (let m = 0; m < 2; m++) {
        const i = (pu - oU[k + m]) / sU, j = (pv - oV[k + m]) / sV;
        if (i < 0 || j < 0 || i > nc - 1 || j > nl - 1) { ok = false; break; }
        const i0 = Math.min(nc - 2, i | 0), j0 = Math.min(nl - 2, j | 0), a = i - i0, b = j - j0, o = (k + m) * nc * nl + j0 * nc + i0;
        s += (m ? f : 1 - f) * ((src[o] * (1 - a) + src[o + 1] * a) * (1 - b) + (src[o + nc] * (1 - a) + src[o + nc + 1] * a) * b);
      }
      if (ok) out[q] = Math.round(s);
    }
  }
  return { dims: nd, spacing: sp, origin: lo, data: out };
}
export { SINTAXES };

// Leitura e escrita de malhas. Coordenadas gravadas exatamente como estão em memória: mm, escala 1:1.
import { zipSync, strToU8, gunzipSync } from '../../vendor/fflate.js';

const APP = 'CranioMolde';

/** STL binário. O cabeçalho informa SPACE=LPS, convenção que o 3D Slicer reconhece. */
export function stlBinario({ pos, tri }, titulo = '', espaco = 'LPS') {
  const n = tri.length / 3, b = new ArrayBuffer(84 + 50 * n), d = new DataView(b), h = `${APP} ${titulo} SPACE=${espaco} UNIT=mm 1:1`.normalize('NFD').replace(/[^\x20-\x7e]/g, '').slice(0, 80);
  for (let i = 0; i < 80; i++) d.setUint8(i, i < h.length ? h.charCodeAt(i) : 32); d.setUint32(80, n, true);
  for (let i = 0, o = 84; i < tri.length; i += 3, o += 50) {
    const a = 3 * tri[i], b1 = 3 * tri[i + 1], c = 3 * tri[i + 2], [x, y, z] = nrm(pos, a, b1, c); d.setFloat32(o, x, true); d.setFloat32(o + 4, y, true); d.setFloat32(o + 8, z, true);
    let q = o + 12; for (const p of [a, b1, c]) { d.setFloat32(q, pos[p], true); d.setFloat32(q + 4, pos[p + 1], true); d.setFloat32(q + 8, pos[p + 2], true); q += 12; }
  }
  return [new Uint8Array(b)];
}
function nrm(P, a, b, c) { const ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2], vx = P[c] - P[a], vy = P[c + 1] - P[a + 1], vz = P[c + 2] - P[a + 2], x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx, l = Math.hypot(x, y, z) || 1; return [x / l, y / l, z / l]; }

/** STL ASCII, em blocos para não estourar o tamanho máximo de texto. */
export function stlAscii({ pos, tri }, titulo = '', espaco = 'LPS') {
  const nome = `${APP}_${titulo}_SPACE=${espaco}_mm`.normalize('NFD').replace(/[^\w=.-]/g, '_'), enc = new TextEncoder(), out = [enc.encode(`solid ${nome}\n`)], f = (x) => x.toFixed(6), e = (x) => x.toExponential(6); let s = [];
  for (let i = 0; i < tri.length; i += 3) { const a = 3 * tri[i], b = 3 * tri[i + 1], c = 3 * tri[i + 2], n = nrm(pos, a, b, c); s.push(`facet normal ${e(n[0])} ${e(n[1])} ${e(n[2])}\n outer loop\n`); for (const p of [a, b, c]) s.push(`  vertex ${f(pos[p])} ${f(pos[p + 1])} ${f(pos[p + 2])}\n`); s.push(' endloop\nendfacet\n'); if (s.length > 60000) { out.push(enc.encode(s.join(''))); s = []; } }
  s.push(`endsolid ${nome}\n`); out.push(enc.encode(s.join(''))); return out;
}

/** 3MF com um ou mais objetos. matriz (opcional) = { R, t } posiciona o objeto na mesa sem alterar a malha. */
export function tresMF(objetos, meta = {}) {
  const esc = (x) => String(x).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])), P = [], f = (x) => +x.toFixed(6), enc = new TextEncoder();
  P.push('<?xml version="1.0" encoding="UTF-8"?>\n<model unit="millimeter" xml:lang="pt-BR" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02">\n');
  for (const [k, v] of Object.entries({ Application: APP, ...meta })) P.push(` <metadata name="${esc(k)}">${esc(v)}</metadata>\n`);
  P.push(' <resources>\n');
  objetos.forEach((o, i) => {
    P.push(`  <object id="${i + 1}" type="model" name="${esc(o.nome)}"><mesh><vertices>\n`); const { pos, tri } = o.malha;
    for (let q = 0; q < pos.length; q += 3) P.push(`<vertex x="${f(pos[q])}" y="${f(pos[q + 1])}" z="${f(pos[q + 2])}"/>\n`); P.push('</vertices><triangles>\n');
    for (let q = 0; q < tri.length; q += 3) P.push(`<triangle v1="${tri[q]}" v2="${tri[q + 1]}" v3="${tri[q + 2]}"/>\n`); P.push('</triangles></mesh></object>\n');
  });
  P.push(' </resources>\n <build>\n'); objetos.forEach((o, i) => { const m = o.matriz; P.push(`  <item objectid="${i + 1}"${m ? ` transform="${[m.R[0], m.R[3], m.R[6], m.R[1], m.R[4], m.R[7], m.R[2], m.R[5], m.R[8], ...m.t].map((x) => +x.toFixed(9)).join(' ')}"` : ''}/>\n`); }); P.push(' </build>\n</model>\n');
  const partes = []; let tot = 0; for (let i = 0; i < P.length; i += 20000) { const u = enc.encode(P.slice(i, i + 20000).join('')); partes.push(u); tot += u.length; } const xml = new Uint8Array(tot); let o = 0; for (const u of partes) { xml.set(u, o); o += u.length; }
  return [zipSync({
    '[Content_Types].xml': strToU8('<?xml version="1.0" encoding="UTF-8"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/></Types>'),
    '_rels/.rels': strToU8('<?xml version="1.0" encoding="UTF-8"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>'),
    '3D/3dmodel.model': xml
  }, { level: 6 })];
}

export const juntar = (partes) => { const n = partes.reduce((s, p) => s + p.length, 0), o = new Uint8Array(n); let q = 0; for (const p of partes) { o.set(p, q); q += p.length; } return o; };

/** Lê STL (binário ou ASCII) e solda vértices idênticos. */
export function lerStl(bytes) {
  const d = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), n = bytes.length >= 84 ? d.getUint32(80, true) : 0; let V;
  if (bytes.length === 84 + 50 * n) { V = new Float32Array(9 * n); for (let i = 0; i < n; i++) for (let k = 0; k < 9; k++) V[9 * i + k] = d.getFloat32(84 + 50 * i + 12 + 4 * k, true); }
  else { const L = []; const dec = new TextDecoder(); let resto = ''; for (let o = 0; o < bytes.length; o += 1 << 22) { const s = resto + dec.decode(bytes.subarray(o, o + (1 << 22)), { stream: true }), c = s.lastIndexOf('\n'); resto = s.slice(c + 1); for (const m of s.slice(0, c + 1).matchAll(/vertex\s+(\S+)\s+(\S+)\s+(\S+)/g)) L.push(+m[1], +m[2], +m[3]); } V = Float32Array.from(L); }
  if (!V.length || V.length % 9) throw new Error('Arquivo STL inválido'); return soldar(V);
}
export function soldar(V) {
  const m = new Map(), pos = [], tri = new Uint32Array(V.length / 3), b = new Int32Array(V.buffer, V.byteOffset, V.length);
  for (let i = 0; i < V.length; i += 3) { const k = b[i] + '_' + b[i + 1] + '_' + b[i + 2]; let q = m.get(k); if (q === undefined) { q = pos.length / 3; m.set(k, q); pos.push(V[i], V[i + 1], V[i + 2]); } tri[i / 3] = q; }
  return { pos: Float32Array.from(pos), tri };
}

/** Lê .seg.nrrd do 3D Slicer (gzip ou bruto, 8/16 bits) e devolve um volume LPS por segmento. */
export function lerSegNrrd(bytes) {
  let i = 0; for (; i < bytes.length - 1; i++) if (bytes[i] === 10 && (bytes[i + 1] === 10 || (bytes[i + 1] === 13 && bytes[i + 2] === 10))) break;
  const cab = new TextDecoder().decode(bytes.subarray(0, i)), ini = bytes[i + 1] === 13 ? i + 3 : i + 2, h = {}, kv = {}; if (!cab.startsWith('NRRD')) throw new Error('Arquivo NRRD inválido');
  for (const l of cab.split(/\r?\n/)) { let m = l.match(/^([^:=]+):=(.*)$/); if (m) { kv[m[1]] = m[2]; continue; } m = l.match(/^([^:]+):\s*(.*)$/); if (m) h[m[1].toLowerCase()] = m[2]; }
  const sizes = h.sizes.split(/\s+/).map(Number), vec = [...(h['space directions'] || '').matchAll(/\(([^)]+)\)/g)].map((m) => m[1].split(',').map(Number)), o = h['space origin'].match(/\(([^)]+)\)/)[1].split(',').map(Number);
  if (sizes.length !== 3) throw new Error('A segmentação tem camadas sobrepostas; exporte-a com uma única camada');
  let raw = bytes.subarray(ini); if (/gz/i.test(h.encoding)) raw = gunzipSync(raw); else if (!/raw/i.test(h.encoding)) throw new Error('Codificação NRRD não suportada');
  const tipo = /short|16/.test(h.type) ? 2 : 1, data = tipo === 2 ? new Uint16Array(raw.slice(0, sizes[0] * sizes[1] * sizes[2] * 2).buffer) : raw;
  const esp = (h.space || 'left-posterior-superior').toLowerCase(), sg = /right-anterior|ras/.test(esp) ? -1 : 1; for (const v of [...vec, o]) { v[0] *= sg; v[1] *= sg; }
  const segs = []; for (let k = 0; kv[`Segment${k}_ID`] !== undefined; k++) segs.push({ nome: kv[`Segment${k}_Name`] || `Segmento ${k + 1}`, valor: Number(kv[`Segment${k}_LabelValue`] ?? 1) });
  return { dims: sizes, eixos: vec, origin: o, data, segmentos: segs.length ? segs : [{ nome: 'Segmento 1', valor: 1 }] };
}

// Decodificadores de imagem DICOM, todos locais (WebAssembly ou JavaScript).
import dicomParser from '../../vendor/dicom-parser.js';

export const SINTAXES = {
  '1.2.840.10008.1.2': 'Implicit VR Little Endian', '1.2.840.10008.1.2.1': 'Explicit VR Little Endian',
  '1.2.840.10008.1.2.1.99': 'Deflated', '1.2.840.10008.1.2.2': 'Explicit VR Big Endian', '1.2.840.10008.1.2.5': 'RLE',
  '1.2.840.10008.1.2.4.50': 'JPEG Baseline', '1.2.840.10008.1.2.4.57': 'JPEG Lossless', '1.2.840.10008.1.2.4.70': 'JPEG Lossless SV1',
  '1.2.840.10008.1.2.4.80': 'JPEG-LS Lossless', '1.2.840.10008.1.2.4.81': 'JPEG-LS', '1.2.840.10008.1.2.4.90': 'JPEG 2000 Lossless', '1.2.840.10008.1.2.4.91': 'JPEG 2000'
};
const base = new URL('../../vendor/codecs/', import.meta.url);
const cache = {};
/** Em testes no Node, o binário é lido do disco. */
export const ambiente = { lerBinario: async (url) => new Uint8Array(await (await fetch(url)).arrayBuffer()) };

async function wasm(nome) {
  if (!cache[nome]) cache[nome] = (async () => {
    const [m, bin] = await Promise.all([import(new URL(nome + '.js', base)), ambiente.lerBinario(new URL(nome + '.wasm', base))]);
    return m.default({ wasmBinary: bin, print() {}, printErr() {} });
  })();
  return cache[nome];
}
export const precarregar = async (ts) => {
  if (/4\.9[01]$/.test(ts)) await wasm('openjpegwasm_decode'); else if (/4\.8[01]$/.test(ts)) await wasm('charlswasm_decode');
  else if (/4\.50$/.test(ts)) await wasm('libjpegturbowasm_decode'); else if (/4\.(57|70)$/.test(ts)) cache.jll ??= import('../../vendor/jpeg-lossless.js');
};

function interpretar(buf, off, n, bits, sinal, usados, grande = false) {
  if (bits === 8) return sinal ? new Int8Array(buf, off, n) : new Uint8Array(buf, off, n);
  const dv = new DataView(buf, off, n * 2), out = sinal ? new Int16Array(n) : new Uint16Array(n);
  if (sinal) for (let i = 0; i < n; i++) out[i] = dv.getInt16(2 * i, !grande); else for (let i = 0; i < n; i++) out[i] = dv.getUint16(2 * i, !grande);
  if (usados < 16 && usados > 8) { // limpa bits acima de BitsStored e estende o sinal
    const s = 16 - usados;
    if (sinal) for (let i = 0; i < n; i++) out[i] = (out[i] << (16 + s)) >> (16 + s); else { const m = (1 << usados) - 1; for (let i = 0; i < n; i++) out[i] &= m; }
  }
  return out;
}

export async function decodificarQuadro(ds, h, quadro = 0) {
  const e = ds.elements.x7fe00010; if (!e) throw new Error('Arquivo sem imagem');
  const n = h.linhas * h.colunas, ts = h.ts;
  if (h.bits !== 16 && h.bits !== 8) throw new Error(`Imagem de ${h.bits} bits não suportada`);
  if (!e.encapsulatedPixelData) {
    const off = ds.byteArray.byteOffset + e.dataOffset + quadro * n * (h.bits / 8);
    return interpretar(ds.byteArray.buffer, off, n, h.bits, h.sinal, h.bitsUsados, ts === '1.2.840.10008.1.2.2');
  }
  const frag = quadroEncapsulado(ds, e, quadro, h.quadros);
  if (ts.endsWith('.1.2.5')) return rle(frag, n, h);
  if (/4\.(57|70)$/.test(ts)) {
    const m = await (cache.jll ??= import('../../vendor/jpeg-lossless.js')); const d = new m.Decoder();
    const r = d.decode(frag.buffer, frag.byteOffset, frag.byteLength, h.bits / 8);
    const u = ArrayBuffer.isView(r) ? r : new Uint8Array(r); return interpretar(u.buffer.slice(u.byteOffset, u.byteOffset + n * h.bits / 8), 0, n, h.bits, h.sinal, h.bitsUsados);
  }
  let m, C;
  if (/4\.9[01]$/.test(ts)) { m = await wasm('openjpegwasm_decode'); C = 'J2KDecoder'; }
  else if (/4\.8[01]$/.test(ts)) { m = await wasm('charlswasm_decode'); C = 'JpegLSDecoder'; }
  else if (/4\.50$/.test(ts)) { m = await wasm('libjpegturbowasm_decode'); C = 'JPEGDecoder'; }
  else throw new Error(`Compressão DICOM não suportada (${ts}). Exporte o exame sem compressão`);
  const d = new m[C]();
  try {
    d.getEncodedBuffer(frag.length).set(frag); d.decode();
    const o = d.getDecodedBuffer(), i = d.getFrameInfo(); const c = o.slice();
    const sinal = i.isSigned !== undefined ? i.isSigned : h.sinal;
    return interpretar(c.buffer, c.byteOffset, n, i.bitsPerSample > 8 ? 16 : 8, sinal ? 1 : 0, 16);
  } finally { d.delete(); }
}

function quadroEncapsulado(ds, e, quadro, total) {
  if (total <= 1) return dicomParser.readEncapsulatedPixelDataFromFragments(ds, e, 0, e.fragments.length);
  if (e.basicOffsetTable?.length) return dicomParser.readEncapsulatedImageFrame(ds, e, quadro);
  if (e.fragments.length === total) return dicomParser.readEncapsulatedPixelDataFromFragments(ds, e, quadro, 1);
  return dicomParser.readEncapsulatedImageFrame(ds, e, quadro, dicomParser.createJPEGBasicOffsetTable(ds, e));
}

function rle(b, n, h) {
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength), ns = dv.getUint32(0, true), by = h.bits / 8, out = new Uint8Array(n * by);
  for (let s = 0; s < ns; s++) {
    let i = dv.getUint32(4 + 4 * s, true), fim = s + 1 < ns ? dv.getUint32(8 + 4 * s, true) : b.length, o = by - 1 - s, k = 0;
    while (i < fim && k < n) {
      const c = dv.getInt8(i++);
      if (c >= 0) for (let j = 0; j <= c && k < n; j++, k++) out[k * by + o] = b[i++];
      else if (c !== -128) { const val = b[i++]; for (let j = 0; j < 1 - c && k < n; j++, k++) out[k * by + o] = val; }
    }
  }
  return interpretar(out.buffer, 0, n, h.bits, h.sinal, h.bitsUsados);
}

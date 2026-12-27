// Objetos de dimensões conhecidas, gravados como DICOM de verdade, para validar todo o caminho DICOM → STL.
import { unit, cross } from './coords.js';

/** Escreve um corte DICOM (Explicit VR Little Endian). */
export function escreverDicom({ nx, ny, pixels, pixel, ori, pos, espessura, instancia, serie = '1.2.3.4.5', nome = 'FANTOMA^VALIDACAO', desc = 'FANTOMA' }) {
  const P = [], enc = new TextEncoder(), el = (g, e, vr, v) => { let b = typeof v === 'string' ? enc.encode(v) : v; if (b.length % 2) { const c = new Uint8Array(b.length + 1); c.set(b); c[b.length] = vr === 'UI' ? 0 : 32; b = c; } const lg = ['OB', 'OW', 'SQ', 'UN'].includes(vr), h = new DataView(new ArrayBuffer(lg ? 12 : 8)); h.setUint16(0, g, true); h.setUint16(2, e, true); h.setUint8(4, vr.charCodeAt(0)); h.setUint8(5, vr.charCodeAt(1)); if (lg) h.setUint32(8, b.length, true); else h.setUint16(6, b.length, true); P.push(new Uint8Array(h.buffer), b); return h.byteLength + b.length; };
  const us = (x) => new Uint8Array([x & 255, x >> 8]), ds = (a) => a.map((x) => { let s = String(+x.toFixed(10)); if (s.length > 16) s = x.toPrecision(10); return s; }).join('\\');
  const meta = P.length; let n = 0; n += el(2, 1, 'OB', new Uint8Array([0, 1])); n += el(2, 2, 'UI', '1.2.840.10008.5.1.4.1.1.2'); n += el(2, 3, 'UI', `${serie}.${instancia}`); n += el(2, 0x10, 'UI', '1.2.840.10008.1.2.1');
  const resto = P.splice(meta); el(2, 0, 'UL', new Uint8Array([n & 255, n >> 8, 0, 0])); P.push(...resto);
  el(8, 8, 'CS', 'ORIGINAL\\PRIMARY\\AXIAL'); el(8, 0x16, 'UI', '1.2.840.10008.5.1.4.1.1.2'); el(8, 0x18, 'UI', `${serie}.${instancia}`); el(8, 0x60, 'CS', 'CT'); el(8, 0x103e, 'LO', desc); el(0x10, 0x10, 'PN', nome);
  el(0x18, 0x50, 'DS', ds([espessura])); el(0x20, 0xd, 'UI', serie + '.0'); el(0x20, 0xe, 'UI', serie); el(0x20, 0x13, 'IS', String(instancia)); el(0x20, 0x32, 'DS', ds(pos)); el(0x20, 0x37, 'DS', ds(ori));
  el(0x28, 2, 'US', us(1)); el(0x28, 4, 'CS', 'MONOCHROME2'); el(0x28, 0x10, 'US', us(ny)); el(0x28, 0x11, 'US', us(nx)); el(0x28, 0x30, 'DS', ds(pixel)); el(0x28, 0x100, 'US', us(16)); el(0x28, 0x101, 'US', us(16)); el(0x28, 0x102, 'US', us(15)); el(0x28, 0x103, 'US', us(1)); el(0x28, 0x1052, 'DS', '-1024'); el(0x28, 0x1053, 'DS', '1');
  el(0x7fe0, 0x10, 'OW', new Uint8Array(pixels.buffer, pixels.byteOffset, pixels.byteLength));
  const tot = P.reduce((s, b) => s + b.length, 132), o = new Uint8Array(tot); o.set([68, 73, 67, 77], 128); let q = 132; for (const b of P) { o.set(b, q); q += b.length; } return o;
}

/**
 * Tomografia sintética de um sólido descrito por uma função de distância (mm, negativa por dentro).
 * O volume parcial é simulado pela distância, com largura de borda de um voxel.
 */
export function tomografar(sdf, { lo, hi, sp, ori = [1, 0, 0, 0, 1, 0], hu = [1240, 0], cis = [0, 0, 0], serie }) {
  const u = unit(ori.slice(0, 3)), v = unit(ori.slice(3)), w = unit(cross(u, v)), c = lo.map((x, i) => (x + hi[i]) / 2), ext = Math.hypot(...lo.map((x, i) => hi[i] - x)) / 2, alinhado = Math.abs(u[0]) > 0.999999 && Math.abs(v[1]) > 0.999999;
  const T = alinhado ? lo.map((x, i) => (hi[i] - x) / 2) : [ext, ext, ext], nx = Math.ceil(2 * T[0] / sp[0]), ny = Math.ceil(2 * T[1] / sp[1]), nz = Math.ceil(2 * T[2] / sp[2]), L = [], f = (sp[0] + sp[1] + sp[2]) / 3;
  for (let k = 0; k < nz; k++) {
    const px = new Int16Array(nx * ny), dk = (k - (nz - 1) / 2) * sp[2], p0 = [0, 1, 2].map((a) => c[a] + dk * (w[a] + cis[a]) - (nx - 1) / 2 * sp[0] * u[a] - (ny - 1) / 2 * sp[1] * v[a]);
    for (let j = 0, q = 0; j < ny; j++) for (let i = 0; i < nx; i++, q++) { const d = sdf(p0[0] + i * sp[0] * u[0] + j * sp[1] * v[0], p0[1] + i * sp[0] * u[1] + j * sp[1] * v[1], p0[2] + i * sp[0] * u[2] + j * sp[1] * v[2]), o = Math.max(0, Math.min(1, 0.5 - d / f)); px[q] = Math.round(hu[1] + o * (hu[0] - hu[1])) + 1024; }
    L.push({ nome: `IM${String(k + 1).padStart(4, '0')}`, bytes: escreverDicom({ nx, ny, pixels: px, pixel: [sp[1], sp[0]], ori, pos: p0, espessura: sp[2], instancia: k + 1, serie }) });
  }
  return L;
}

/** Crânio sintético: elipsoide oco com espessura conhecida e uma falha circular lateral. */
export function cranioSintetico({ eixos = [70, 88, 72], esp = 6, raio = 38, lado = -1, falha = true, demo = false } = {}) {
  // Distância exata ao elipsoide: multiplicador de Lagrange por Newton (perto da superfície; aproximada longe dela)
  const el = (x, y, z, a) => {
    const k0 = Math.hypot(x / a[0], y / a[1], z / a[2]), k1 = Math.hypot(x / a[0] ** 2, y / a[1] ** 2, z / a[2] ** 2); if (k0 < 1e-6) return -Math.min(...a); const d0 = k0 * (k0 - 1) / k1; if (Math.abs(d0) > 14) return d0;
    const p = [x, y, z], A = a.map((v) => v * v); let t = d0 * Math.min(...a) * (d0 < 0 ? 1.15 : 0.85); t = Math.max(t, -0.9 * Math.min(...A));
    for (let it = 0; it < 30; it++) { let F = -1, G = 0; for (let i = 0; i < 3; i++) { const m = A[i] + t, r = A[i] * p[i] * p[i] / (m * m); F += r; G -= 2 * r / m; } const dt = F / G; t -= dt; if (Math.abs(dt) < 1e-7) break; }
    return Math.sign(d0) * Math.hypot(...p.map((v, i) => v - A[i] * v / (A[i] + t)));
  };
  const eixo = unit([lado, -0.15, 0.45]), alfa = raio / 78, dentro = (x, y, z) => { const r = Math.hypot(x, y, z), t = (x * eixo[0] + y * eixo[1] + z * eixo[2]) / (r || 1); return r * Math.sin(Math.max(-1.5, Math.min(1.5, Math.acos(Math.max(-1, Math.min(1, t))) - alfa))); }; // parede perpendicular ao crânio
  const casca = (x, y, z) => { const e = el(x, y, z, eixos); return Math.max(e, -e - esp); };
  // "face" simples que quebra a simetria anteroposterior e dá apoio ao plano sagital
  const face = (x, y, z) => Math.max(Math.abs(x) - 22, Math.abs(y + 72) - 16, Math.abs(z + 52) - 20);
  const elip = (x, y, z, a, b, c) => { const k = Math.hypot(x / a, y / b, z / c); return (k - 1) * Math.min(a, b, c); }, uniao = (a, b, k) => { const t = Math.max(0, k - Math.abs(a - b)) / k; return Math.min(a, b) - t * t * k / 4; };
  // Face estilizada para a demonstração: órbitas, abertura nasal, zigomas e maxila
  const rosto = (x, y, z, c) => {
    const s = Math.abs(x); let m = Math.max(elip(x, y + 62, z + 58, 46, 32, 42), -elip(x, y + 40, z + 62, 34, 36, 34));
    m = uniao(m, elip(s - 48, y + 52, z + 48, 14, 26, 8), 8); m = uniao(m, elip(s - 62, y + 20, z + 50, 6, 30, 5), 6); let o = uniao(c, m, 10);
    o = Math.max(o, -elip(s - 23, y + 88, z + 42, 16, 24, 14)); o = Math.max(o, -elip(s - 4, y + 96, z + 68, 8, 22, 15));
    return o;
  };
  if (demo) return { sdf: (x, y, z) => { const c = rosto(x, y, z, casca(x, y, z)); return falha ? Math.max(c, -dentro(x, y, z)) : c; }, eixo, eixos, esp, raio };
  return { sdf: (x, y, z) => { const c = Math.min(casca(x, y, z), face(x, y, z)); return falha ? Math.max(c, -dentro(x, y, z)) : c; }, protese: (x, y, z) => Math.max(casca(x, y, z), dentro(x, y, z)), externa: (x, y, z) => el(x, y, z, eixos), eixo, eixos, esp, raio };
}

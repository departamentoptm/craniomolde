// Validação dimensional completa, executável no navegador e nos testes automatizados:
// objetos de dimensões conhecidas são gravados como DICOM, lidos de volta e comparados com a função exata.
import * as D from './dicom.js';
import { tomografar, cranioSintetico } from './fantoma.js';
import { isolarCranio, analisar } from './cranio.js';
import { prepararFalha, curvatura, superficieInterna, solidoProtese } from './protese.js';
import { marchingCubes, caixa, topologia, volumeMalha } from './superficie.js';
import { comparar, espessuraMedida, conferirStl } from './medidas.js';
import { stlBinario } from './arquivos.js';
import { quantil } from './coords.js';

const MEIO = 620; // metade entre osso (1240 HU) e fundo (0 HU): borda exata do objeto
export async function validar(prog = () => {}) {
  const T = [], bloco = (x, y, z) => { const q = [Math.abs(x - 5) - 30, Math.abs(y + 8) - 20, Math.abs(z - 12) - 15]; return Math.hypot(...q.map((v) => Math.max(0, v))) + Math.min(0, Math.max(...q)); }, esfera = (x, y, z) => Math.hypot(x - 5, y + 8, z - 12) - 25, g = Math.PI / 180;
  const casos = [['Bloco 60 × 40 × 30 mm, axial 0,45 × 0,625 mm', bloco, { sp: [0.449219, 0.449219, 0.625] }, [60, 40, 30]], ['Esfera de 50 mm, axial 0,45 × 0,625 mm', esfera, { sp: [0.449219, 0.449219, 0.625] }, [50, 50, 50]], ['Bloco, cortes de 1,25 mm', bloco, { sp: [0.5, 0.5, 1.25] }, [60, 40, 30]], ['Bloco, gantry inclinado 15°', bloco, { sp: [0.45, 0.45, 0.625], cis: [0, Math.tan(15 * g), 0] }, [60, 40, 30]], ['Esfera, aquisição oblíqua', esfera, { sp: [0.45, 0.45, 0.625], ori: [Math.cos(6 * g), Math.sin(6 * g), 0, -Math.sin(6 * g) * Math.cos(14 * g), Math.cos(6 * g) * Math.cos(14 * g), Math.sin(14 * g)] }, [50, 50, 50]]];
  for (let i = 0; i < casos.length; i++) {
    const [nome, f, o, real] = casos[i]; prog(i / 8, `Medindo: ${nome}`); const L = tomografar(f, { lo: [-35, -38, -13], hi: [45, 22, 37], serie: `1.2.${i + 1}`, ...o }), { vol } = await D.montarVolume((await D.indexar(L)).series[0]), m = marchingCubes(vol, MEIO, 1), e = [], b = caixa(m.pos);
    for (let k = 0; k < m.pos.length; k += 3) e.push(Math.abs(f(m.pos[k], m.pos[k + 1], m.pos[k + 2]))); const c = conferirStl(stlBinario(m), m);
    T.push({ tipo: 'geometria', nome, real, medido: b.tam, medio: e.reduce((a, x) => a + x, 0) / e.length, hd95: quantil(e, 0.95), maximo: e.reduce((a, x) => Math.max(a, x), 0), stl: c.ok, fechada: topologia(m).fechada });
  }
  prog(0.65, 'Reconstruindo um crânio de dimensões conhecidas'); const F = cranioSintetico(), cx = { lo: [-80, -98, -80], hi: [80, 98, 80] }, { vol } = await D.montarVolume((await D.indexar(tomografar(F.sdf, { ...cx, sp: [0.5, 0.5, 0.625], serie: '1.2.9' }))).series[0]);
  const s = 0.4, dims = [0, 1, 2].map((a) => Math.round((cx.hi[a] - cx.lo[a]) / s) + 1), d = new Float32Array(dims[0] * dims[1] * dims[2]).fill(5); for (let k = 0, q = 0; k < dims[2]; k++) for (let j = 0; j < dims[1]; j++) for (let i = 0; i < dims[0]; i++, q++) { const x = cx.lo[0] + i * s; if (x < 10) d[q] = F.protese(x, cx.lo[1] + j * s, cx.lo[2] + k * s); } const ref = marchingCubes({ dims, spacing: [s, s, s], origin: cx.lo, data: d }, 0, -1);
  const { osso } = isolarCranio(vol, MEIO), an = analisar(osso, MEIO), fa = prepararFalha(osso, MEIO, an, an.falhas[0]);
  for (const [k, modo] of ['espelho', 'borda'].entries()) { prog(0.75 + k * 0.12, 'Comparando a prótese com a peça exata'); const R = curvatura(fa, an, { modo }).R, z = solidoProtese(fa, osso, R, superficieInterna(fa.mapa, R, F.esp), {}), c = comparar(z.malha, ref), e = espessuraMedida(z.malha, an.C); T.push({ tipo: 'protese', nome: modo === 'espelho' ? 'Prótese automática, espelho do lado oposto' : 'Prótese automática, continuação da borda', real: [volumeMalha(ref) / 1000], medido: [volumeMalha(z.malha) / 1000], medio: c.medio, hd95: c.hd95, maximo: c.maximo, espessura: [F.esp, e.media], fechada: topologia(z.malha).fechada, stl: conferirStl(stlBinario(z.malha), z.malha).ok }); }
  return { testes: T, medio: Math.max(...T.map((t) => t.medio)), maximo: Math.max(...T.map((t) => t.maximo)), hd95: Math.max(...T.map((t) => t.hd95)) };
}

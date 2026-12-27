// Execução do CuraEngine (AGPL-3.0, Ultimaker; compilação cura-wasm) dentro de um Web Worker.
import CuraEngine from '../../vendor/cura/CuraEngine.js';
import { configurar, EXTRUSOR, finalizarGcode, lerGcode, validarGcode, MATERIAIS, custo } from './fatiador.js';
import { stlBinario, juntar } from './arquivos.js';
import { caixa, volumeMalha } from './superficie.js';

export async function fatiar({ malha, nome, imp, mat, cfg, base, wasm, versao }, progresso = () => {}) {
  const log = [], m = await CuraEngine({ wasmBinary: wasm, print: (s) => log.push(s), printErr: (s) => log.push(s) }), cx = caixa(malha.pos); let meta = null, ult = -1;
  if (cx.lo[2] < -1e-3) throw new Error('A peça não está apoiada na mesa');
  m.FS.mkdir('/definitions'); m.FS.writeFile('/definitions/printer.def.json', JSON.stringify(configurar(base, imp, mat, cfg))); m.FS.writeFile('/definitions/extruder-0.def.json', JSON.stringify(EXTRUSOR)); m.FS.writeFile('Model.stl', juntar(stlBinario(malha, nome, 'MESA')));
  globalThis['cura-wasm-progress-callback'] = (p) => { const v = Math.round(p * 100); if (v !== ult) { ult = v; progresso(p * 0.92, 'Fatiando camadas'); } };
  globalThis['cura-wasm-metadata-callback'] = (f, tempo, mm3) => { meta = { tempo, mm3 }; }; globalThis['cura-wasm-gcode-header-callback'] = () => {};
  m.callMain(['slice', '-j', 'definitions/printer.def.json', '-o', 'Model.gcode', '-l', 'Model.stl']);
  let bruto; try { bruto = m.FS.readFile('Model.gcode'); } catch { throw new Error('O fatiador não gerou o arquivo. ' + log.filter((l) => /error/i.test(l)).slice(-2).join(' ')); }
  if (!meta || !bruto.length) throw new Error('O fatiador terminou sem resultado');
  progresso(0.94, 'Relendo e conferindo o G-code');
  const g = lerGcode(bruto), val = validarGcode(g, { tam: cx.tam, volume: volumeMalha(malha), imp, mat, cfg }), saida = finalizarGcode(bruto, meta, { camada: cfg.camada, caixa: g.caixa, versao, peca: nome, impressora: imp.nome, material: mat });
  const total = g.mm3.peca + g.mm3.suporte + g.mm3.saia, gramas = total / 1000 * MATERIAIS[mat].dens, horas = meta.tempo / 3600;
  return { gcode: saida, validacao: val, tempo: meta.tempo, gramas, camadas: g.camadas, custo: custo(gramas, horas, imp, { ...MATERIAIS[mat], preco: cfg.preco ?? MATERIAIS[mat].preco }, cfg), avisos: log.filter((l) => /WARNING|ERROR/.test(l)).length };
}

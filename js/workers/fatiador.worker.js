// Fatiador embutido (CuraEngine em WebAssembly). Um worker por fatiamento; encerrado ao terminar.
import { fatiar } from '../core/cura.js';
self.onmessage = async ({ data }) => {
  try {
    const base = new URL('../../vendor/cura/', import.meta.url), [def, wasm] = await Promise.all([fetch(new URL('definicoes.json', base)).then((r) => r.json()), fetch(new URL('CuraEngine.wasm', base)).then((r) => r.arrayBuffer())]);
    const r = await fatiar({ ...data, base: def, wasm: new Uint8Array(wasm) }, (p, t) => self.postMessage({ prog: p, texto: t })); self.postMessage({ ok: r }, [r.gcode.buffer]);
  } catch (e) { self.postMessage({ erro: e?.message || String(e) }); }
};

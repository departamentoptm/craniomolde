// Permite rodar o mesmo núcleo do navegador dentro do Node, para os testes.
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
globalThis.require ??= createRequire(import.meta.url); globalThis.__dirname ??= '/'; globalThis.__filename ??= '/x.js';
import { ambiente } from '../js/core/codecs.js';
ambiente.lerBinario = async (u) => new Uint8Array(await readFile(fileURLToPath(u)));

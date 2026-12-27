import './ambiente.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import * as Co from '../js/core/coords.js';
import * as D from '../js/core/dicom.js';
import * as X from '../js/core/fantoma.js';
import * as S from '../js/core/superficie.js';
import * as V from '../js/core/volume.js';
import * as A from '../js/core/arquivos.js';
import * as Me from '../js/core/medidas.js';
import * as F from '../js/core/fatiador.js';
import { zipSync, unzipSync, strFromU8 } from '../vendor/fflate.js';

const perto = (a, b, t, m) => assert.ok(Math.abs(a - b) <= t, `${m || ''} ${a} ≉ ${b} (±${t})`);
const bloco = (x, y, z) => { const q = [Math.abs(x - 5) - 30, Math.abs(y + 8) - 20, Math.abs(z - 12) - 15]; return Math.hypot(...q.map((v) => Math.max(0, v))) + Math.min(0, Math.max(...q)); };
const cx = { lo: [-35, -38, -13], hi: [45, 22, 37] };
const ler = async (L, i = 0) => D.montarVolume((await D.indexar(L)).series[i]);

test('LPS ↔ RAS inverte só X e Y e é a própria inversa', () => {
  assert.deepEqual(Co.lpsParaRas([1, 2, 3]), [-1, -2, 3]); assert.deepEqual(Co.rasParaLps(Co.lpsParaRas([4, -5, 6])), [4, -5, 6]);
});
test('Rotações são rígidas: determinante 1 e distâncias preservadas', () => {
  for (const R of [Co.rotacaoXYZ(10, -20, 35), Co.rotacaoEntre(Co.unit([1, 2, 3]), [0, 0, 1]), Co.rotacaoEntre([0, 0, -1], [0, 0, 1])]) { perto(Co.m3det(R), 1, 1e-9); const p = Co.m3v(R, [3, 4, 12]); perto(Co.norm(p), 13, 1e-9); const q = Co.m3v(Co.m3t(R), p); [3, 4, 12].forEach((v, i) => perto(q[i], v, 1e-9)); }
});

test('DICOM axial: valores, espaçamento e origem preservados, sem reamostragem', async () => {
  const { vol, auditoria } = await ler(X.tomografar(bloco, { ...cx, sp: [0.449219, 0.449219, 0.625], serie: '1.2.1' }));
  assert.ok(auditoria.alinhado); perto(vol.spacing[0], 0.449219, 1e-6); perto(vol.spacing[2], 0.625, 1e-6); assert.equal(auditoria.itens.filter((i) => i.nivel === 'erro').length, 0);
});
test('Ordem dos arquivos não altera o volume', async () => {
  const L = X.tomografar(bloco, { ...cx, sp: [1, 1, 1], serie: '1.2.2' }), a = await ler(L), b = await ler(L.slice().reverse()); assert.deepEqual(a.vol.data, b.vol.data); assert.deepEqual(a.vol.origin, b.vol.origin);
});
test('Passo entre cortes vem da posição, não de SliceThickness', async () => {
  const L = X.tomografar(bloco, { ...cx, sp: [1, 1, 0.5], serie: '1.2.3' }); for (const f of L) { const s = new TextDecoder('latin1').decode(f.bytes), i = s.indexOf('\x18\x00\x50\x00DS'); assert.ok(i > 0); f.bytes[i + 8] = 0x32; } // "0.5 " vira "2.5 "
  const { vol, auditoria } = await ler(L); perto(vol.spacing[2], 0.5, 1e-6); assert.match(auditoria.itens.find((i) => i.item === 'SliceThickness').texto, /sobrepostos/);
});
test('Corte faltando é acusado como erro', async () => { const L = X.tomografar(bloco, { ...cx, sp: [1, 1, 1], serie: '1.2.4' }); L.splice(20, 1); const { auditoria } = await ler(L); assert.ok(auditoria.erro); });
test('Volume sagital é reordenado para LPS sem perder medida', async () => {
  const { vol } = await ler(X.tomografar(bloco, { ...cx, sp: [0.8, 0.8, 0.8], ori: [0, 1, 0, 0, 0, -1], serie: '1.2.5' })), t = S.caixa(S.marchingCubes(vol, 620).pos).tam; [60, 40, 30].forEach((v, i) => perto(t[i], v, 0.2));
});
test('Leitura de .zip e de arquivo que não é DICOM', async () => {
  const L = X.tomografar(bloco, { ...cx, sp: [1.5, 1.5, 1.5], serie: '1.2.6' }), z = zipSync(Object.fromEntries([...L.map((f) => ['EXAME/' + f.nome, f.bytes]), ['leia.txt', new Uint8Array([1, 2, 3])]]), { level: 1 });
  const r = await D.indexar(await D.expandirZips([{ nome: 'exame.zip', bytes: z }])); assert.equal(r.series[0].n, L.length); assert.equal(r.ignorados.length, 1);
});

test('Marching cubes é sempre fechado, mesmo em campo aleatório', () => {
  let s = 1; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647, n = 20, t = S.topologia(S.marchingCubes({ dims: [n, n, n], spacing: [1, 1, 1], origin: [0, 0, 0], data: Float32Array.from({ length: n ** 3 }, () => rnd() - 0.5) }, 0)); assert.ok(t.fechada); assert.equal(t.degenerados, 0);
});
test('Transformada de distância é exata', () => { const d = V.distancia([20, 20, 20], [0.5, 1, 2], (q) => q === 10 * 400 + 10 * 20 + 10, 99); perto(d[13 * 400 + 14 * 20 + 16], Math.hypot(3, 4, 6), 1e-5); });
test('Redução do volume mantém o centro geométrico', () => { const v = V.reduzir({ dims: [8, 8, 8], spacing: [1, 1, 1], origin: [0, 0, 0], data: new Int16Array(512).fill(7) }, 2, 2); assert.deepEqual(v.origin, [0.5, 0.5, 0.5]); assert.ok(v.data.every((x) => x === 7)); });

const esfera = (r = 10, c = [0, 0, 0], h = 0.5) => { const n = Math.ceil((2 * r + 4) / h), d = new Float32Array(n ** 3), o = c.map((x) => x - r - 2); let q = 0; for (let k = 0; k < n; k++) for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) d[q++] = Math.hypot(o[0] + i * h - c[0], o[1] + j * h - c[1], o[2] + k * h - c[2]) - r; return S.marchingCubes({ dims: [n, n, n], spacing: [h, h, h], origin: o, data: d }, 0, -1); };
test('STL binário e ASCII: ida e volta idêntica, em mm', () => {
  const m = esfera(12, [80.5, -60.25, 33]); for (const f of [A.stlBinario, A.stlAscii]) { const c = Me.conferirStl(f(m, 'teste'), m); assert.ok(c.ok); assert.ok(c.erroMaxMm < 1e-5); } assert.match(new TextDecoder().decode(A.stlBinario(m)[0].subarray(0, 80)), /SPACE=LPS UNIT=mm 1:1/);
});
test('3MF declara milímetros e traz todos os triângulos', () => { const m = esfera(6), x = strFromU8(unzipSync(A.tresMF([{ nome: 'a', malha: m }, { nome: 'b', malha: m }])[0])['3D/3dmodel.model']); assert.match(x, /unit="millimeter"/); assert.equal(x.match(/<triangle /g).length, 2 * m.tri.length / 3); });
test('Comparação de superfícies mede um deslocamento conhecido', () => { const a = esfera(15), b = esfera(16), r = Me.comparar(a, b, 4000); perto(r.medio, 1, 0.03); perto(r.maximo, 1, 0.06); });
test('Volume e área de esfera conhecida', () => { const m = esfera(15); perto(S.volumeMalha(m) / (4 / 3 * Math.PI * 15 ** 3), 1, 0.003); perto(S.areaMalha(m) / (4 * Math.PI * 225), 1, 0.003); });

test('Validação do G-code aprova o correto e reprova o adulterado', () => {
  const imp = F.IMPRESSORAS[1], cfg = { ...F.IMPRESSAO_PADRAO, camada: 0.2, preenchimento: 100, suporte: 'nenhum' }, area = Math.PI * 0.875 ** 2, tam = [20.4, 20.4, 2]; let e = 0; const L = ['M140 S60', 'M104 S200', 'G90', 'M82', 'G92 E0'];
  for (let k = 0; k < 10; k++) { const z = (0.2 * (k + 1)).toFixed(2); L.push(`;LAYER:${k}`, ';TYPE:WALL-OUTER'); for (let y = 0; y <= 50; y++) { L.push(`G0 X100 Y${(100 + y * 0.4).toFixed(2)} Z${z}`); e += 20.4 * 0.4 * 0.2 / area; L.push(`G1 X120 Y${(100 + y * 0.4).toFixed(2)} E${e.toFixed(5)}`); } }
  const cod = (T) => F.lerGcode(new TextEncoder().encode(T.join('\n'))), ctx = { tam, volume: 20.4 * 20.4 * 2, imp, mat: 'PLA', cfg }; assert.ok(F.validarGcode(cod(L), ctx).ok);
  assert.ok(!F.validarGcode(cod(L.slice(0, -300)), ctx).ok, 'arquivo truncado'); assert.ok(!F.validarGcode(cod(L.map((l) => l.replace('X120', 'X320'))), ctx).ok, 'fora da mesa'); assert.ok(!F.validarGcode(cod(L.map((l) => l.replace('S200', 'S260'))), ctx).ok, 'temperatura'); assert.ok(!F.validarGcode(cod([...L, 'G1 Xabc E1']), ctx).ok, 'comando ilegível');
});

test('Privacidade: o código não contém endereço externo nem armazenamento no navegador', () => {
  const raiz = fileURLToPath(new URL('../', import.meta.url)), arq = []; const anda = (d) => { for (const f of readdirSync(d)) { const p = d + '/' + f; statSync(p).isDirectory() ? anda(p) : /\.(js|html|css)$/.test(f) && arq.push(p); } }; anda(raiz + 'js'); anda(raiz + 'css'); arq.push(raiz + 'index.html');
  for (const p of arq) { const t = readFileSync(p, 'utf8'); assert.doesNotMatch(t, /localStorage|sessionStorage|indexedDB|document\.cookie/, p); const u = (t.match(/https?:\/\/[^\s"'`)<]+/g) || []).filter((x) => !/schemas\.(openxmlformats|microsoft)\.|www\.w3\.org/.test(x)); assert.deepEqual(u, [], p); }
  assert.match(readFileSync(raiz + 'index.html', 'utf8'), /connect-src 'self'/);
});

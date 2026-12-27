// Fluxo completo com objetos de dimensões conhecidas: DICOM → crânio → falha → prótese → molde.
import './ambiente.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { validar } from '../js/core/validacao.js';
import * as D from '../js/core/dicom.js';
import * as X from '../js/core/fantoma.js';
import * as C from '../js/core/cranio.js';
import * as P from '../js/core/protese.js';
import * as M from '../js/core/molde.js';
import * as S from '../js/core/superficie.js';
import { ERRO_DECLARADO, VALIDACAO } from '../js/versao.js';
import Manifold from '../vendor/manifold.js';

test('Erro dimensional dentro do valor declarado e da meta de 0,5 mm', async () => {
  const r = await validar(); assert.ok(r.maximo <= VALIDACAO.meta, `máximo ${r.maximo}`); assert.ok(r.maximo <= ERRO_DECLARADO + 0.005, `máximo ${r.maximo} acima do declarado`); for (const t of r.testes) { assert.ok(t.fechada, t.nome); assert.ok(t.stl, t.nome); if (t.tipo === 'geometria') t.real.forEach((v, i) => assert.ok(Math.abs(v - t.medido[i]) <= 0.2, `${t.nome}: ${t.medido}`)); else { assert.ok(Math.abs(t.espessura[0] - t.espessura[1]) < 0.1); assert.ok(Math.abs(t.real[0] - t.medido[0]) / t.real[0] < 0.01); } }
});

test('Molde: peças fechadas, cavidade igual à prótese, divisão e posição na mesa', async () => {
  const W = await Manifold({ wasmBinary: readFileSync(new URL('../vendor/manifold.wasm', import.meta.url)) }); W.setup();
  const F = X.cranioSintetico(), L = X.tomografar(F.sdf, { lo: [-80, -98, -80], hi: [80, 98, 80], sp: [0.7, 0.7, 0.8], serie: '1.2.7' }), { vol } = await D.montarVolume((await D.indexar(L)).series[0]), { osso } = C.isolarCranio(vol, 620), an = C.analisar(osso, 620);
  assert.equal(an.falhas.length, 1); assert.match(an.falhas[0].nome, /direita/); assert.ok(an.simetria.erro < 0.1);
  const fa = P.prepararFalha(osso, 620, an, an.falhas[0]), mn = P.minimoDePontos(fa.contorno); assert.ok(mn.N >= 6 && mn.N <= 14); assert.ok(P.validarContorno(fa, mn.pontos, mn.N).ok);
  const manual = P.prepararFalha(osso, 620, an, { pontos: mn.pontos }); assert.ok(Math.abs(manual.areaCm2 - fa.areaCm2) / fa.areaCm2 < 0.05); const oito = [0, 2, 1, 3].map((i) => P.pontosDeControle(fa.contorno, 4)[i]); assert.ok(P.validarContorno(P.prepararFalha(osso, 620, an, { pontos: oito }), oito, 4).cruzado);
  const R = P.curvatura(fa, an, {}).R, z = P.solidoProtese(fa, osso, R, P.superficieInterna(fa.mapa, R, 5), { voxel: 0.6 }), p = M.limpar(W, z.malha); assert.ok(S.topologia(p).fechada);
  // Ajustes: translação desloca a superfície exatamente o pedido
  const T = P.ajustarSuperficie(fa, R, { ...P.AJUSTE_NEUTRO(), abaulamento: 4 }), c = fa.mapa.m * fa.mapa.n + fa.mapa.m; assert.ok(Math.abs(Math.max(...T.map((v, q) => v - R[q])) - 4) < 0.05); assert.ok(Number.isFinite(T[c]));
  for (const op of [{}, { divX: 2, divY: 2 }]) {
    const m = M.gerarMolde(W, p, z.campo, an.C, fa.mapa.e3, op); assert.equal(m.pecas.length, op.divX ? 8 : 2); for (const q of m.pecas) { assert.ok(S.topologia(q.malha).fechada, q.id); assert.equal(q.soltas, 0, q.id); }
    const pr = M.paraManifold(W, p); let toque = 0; for (const q of m.pecas) { const x = M.paraManifold(W, M.paraPaciente(q, m)), i = pr.intersect(x); assert.ok(i.volume() < 0.002 * p.volume, `${q.id} invade a cavidade: ${i.volume()} mm³`); toque += x.volume(); } assert.ok(toque > 0);
    const b = M.paraMesa(m.pecas[0], m), cb = S.caixa(b.malha.pos); assert.ok(Math.abs(cb.lo[2]) < 1e-4); assert.ok(Math.abs(cb.lo[0] + cb.hi[0]) < 1e-3);
    // A matriz mesa ← LPS do relatório leva a peça do paciente à mesa
    const v = M.paraPaciente(m.pecas[0], m).pos, q = [0, 1, 2].map((r) => b.R[3 * r] * v[0] + b.R[3 * r + 1] * v[1] + b.R[3 * r + 2] * v[2] + b.t[r]); q.forEach((x, i) => assert.ok(Math.abs(x - b.malha.pos[i]) < 1e-3));
    if (!op.divX) { const g = M.sugerirDivisao(m, { x: 60, y: 60, z: 200 }); assert.ok(g.necessaria && g.divX * g.divY > 1); assert.ok(!M.sugerirDivisao(m, { x: 300, y: 300, z: 300 }).necessaria); }
  }
});

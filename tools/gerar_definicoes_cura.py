#!/usr/bin/env python3
"""Resolve as fórmulas das definições do Cura (LGPL-3.0, Ultimaker) em valores fixos.

O CuraEngine de linha de comando lê só "default_value"; as fórmulas ("value") são Python e normalmente
são avaliadas pelo Cura. Este script gera vendor/cura/definicoes.json para bico de 0,4 mm e camada de 0,2 mm.
O que depende das escolhas do usuário é recalculado em js/core/fatiador.js.

Uso: python3 tools/gerar_definicoes_cura.py <dir cura-wasm-definitions/src/definitions> <dir cura-wasm/src/definitions> vendor/cura/definicoes.json
"""
import json, math, sys

def achatar(no, out):
    for k, v in no.items():
        out[k] = {x: y for x, y in v.items() if x != 'children'}
        if 'children' in v: achatar(v['children'], out)

def main(dir_maq, dir_base, saida):
    S = {}
    for n in ('fdmprinter', 'fdmextruder'): achatar(json.load(open(f'{dir_base}/{n}.def.json'))['settings'], S)
    for k, o in json.load(open(f'{dir_maq}/creality_base.def.json')).get('overrides', {}).items():
        if k in S:
            S[k].update(o)
            if 'default_value' in o and 'value' not in o: S[k].pop('value', None)
    cache = {}
    def get(k):
        if k in cache: return cache[k]
        s = S[k]; v = s.get('default_value'); cache[k] = v
        if isinstance(s.get('value'), str):
            amb = dict(math=math, round=round, max=max, min=min, int=int, float=float, abs=abs, sum=sum, any=any, all=all, len=len, map=map,
                extruderValue=lambda e, x: get(x), extruderValues=lambda x: [get(x)], resolveOrValue=get, anyExtruderNrWithOrDefault=lambda x: 0,
                anyExtruderWithMaterial=lambda x: 0, defaultExtruderPosition=lambda: 0, valueFromContainer=lambda *a: None, extruderValueFromContainer=lambda *a: None)
            try: v = eval(s['value'], amb, NS())
            except Exception: v = s.get('default_value')
        elif 'value' in s: v = s['value']
        cache[k] = v; return v
    class NS(dict):
        def __missing__(self, k):
            if k in S: return get(k)
            raise KeyError(k)
    out = {k: [S[k].get('type', 'str'), get(k)] for k in S if S[k].get('type') != 'category'}
    json.dump(out, open(saida, 'w'), separators=(',', ':'), ensure_ascii=False); print(len(out), 'parâmetros')

if __name__ == '__main__': main(*sys.argv[1:4])

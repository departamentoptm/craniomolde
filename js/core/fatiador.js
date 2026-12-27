// Perfis de impressão, configuração do CuraEngine e validação do G-code por releitura.

const INI_ENDER = `; Rotina inicial Ender 3 (Cura)
G92 E0
G28 ; origem de todos os eixos
G1 Z2.0 F3000
G1 X0.1 Y20 Z0.3 F5000.0
G1 X0.1 Y200.0 Z0.3 F1500.0 E15 ; linha de purga
G1 X0.4 Y200.0 Z0.3 F5000.0
G1 X0.4 Y20 Z0.3 F1500.0 E30
G92 E0
G1 Z2.0 F3000
G1 X5 Y20 Z0.3 F5000.0
G92 E0`;
const fimMarlin = (y) => `G91
G1 E-2 F2700
G1 E-2 Z0.2 F2400
G1 X5 Y5 F3000
G1 Z10
G90
G1 X0 Y${y} ; apresenta a peça
M106 S0
M104 S0
M140 S0
M84 X Y E`;
const INI_K1 = `; Rotina inicial Creality K1 (macros Klipper da impressora)
START_PRINT EXTRUDER_TEMP={bico} BED_TEMP={mesa}
G90
G1 Z3 F600
G92 E0`;

/** Impressoras: dimensões úteis em mm. "vel" é a velocidade nominal; paredes externas e tampas usam metade. */
export const IMPRESSORAS = [
  { id: 'k1max', nome: 'Creality K1 Max', x: 300, y: 300, z: 300, bico: 0.4, vel: 200, viagem: 500, acel: 12000, retracao: 0.8, vRet: 40, watts: 1000, macros: true, ini: INI_K1, fim: 'END_PRINT', temp: { PLA: [230, 45], PETG: [240, 70], ABS: [260, 100] }, rend: 0.28 },
  { id: 'ender3', nome: 'Creality Ender 3 (V1)', x: 220, y: 220, z: 250, bico: 0.4, vel: 50, viagem: 150, acel: 500, retracao: 5, vRet: 45, watts: 360, ini: INI_ENDER, fim: fimMarlin(220), temp: { PLA: [200, 60], PETG: [235, 75], ABS: [240, 100] }, rend: 0.285 },
  { id: 'k1', nome: 'Creality K1', x: 220, y: 220, z: 250, bico: 0.4, vel: 200, viagem: 500, acel: 12000, retracao: 0.8, vRet: 40, watts: 350, macros: true, ini: INI_K1, fim: 'END_PRINT', temp: { PLA: [220, 50], PETG: [240, 70], ABS: [260, 100] }, rend: 0.28 },
  { id: 'cr10', nome: 'Creality CR-10', x: 300, y: 300, z: 400, bico: 0.4, vel: 50, viagem: 150, acel: 500, retracao: 5, vRet: 45, watts: 360, ini: INI_ENDER, fim: fimMarlin(300), temp: { PLA: [200, 60], PETG: [235, 75], ABS: [240, 100] }, rend: 0.285 }
];
export const novaImpressora = () => ({ ...IMPRESSORAS[1], id: 'minha' + Date.now().toString(36), nome: 'Minha impressora', propria: true });

/** Densidade em g/cm³. O preço inicial do PLA é o do TCC (R$ 0,065/g); os outros devem ser informados. */
export const MATERIAIS = { PLA: { dens: 1.24, preco: 65, vent: 100 }, PETG: { dens: 1.27, preco: 65, vent: 50 }, ABS: { dens: 1.04, preco: 65, vent: 0, nota: 'O ABS contrai cerca de 0,5 a 0,8% ao esfriar: um molde de 160 mm pode perder perto de 1 mm. Prefira PLA ou PETG quando a medida for crítica.' } };
export const IMPRESSAO_PADRAO = { impressora: 'k1max', material: 'PLA', camada: 0.2, paredes: 2, preenchimento: 100, suporte: 'nenhum', aderencia: 'skirt', energia: 0.70 };
export const LIMITES_IMPRESSAO = { camada: [0.08, 0.32], paredes: [1, 8], preenchimento: [5, 100] };

/** Estimativa rápida (antes de fatiar), calibrada com o G-code e os tempos de referência do projeto. */
export function estimar(volumeMm3, imp, mat, cfg) {
  const lw = imp.bico, vaz = imp.vel * lw * cfg.camada * imp.rend, f = cfg.preenchimento >= 99 ? 1 : Math.min(1, 0.45 + 0.55 * cfg.preenchimento / 100), extra = cfg.suporte === 'nenhum' ? 1.02 : 1.12;
  const v = volumeMm3 * f * extra, g = v / 1000 * mat.dens, h = v / vaz / 3600; return { horas: h, gramas: g, ...custo(g, h, imp, mat, cfg) };
}
export function custo(g, h, imp, mat, cfg) { const material = g / 1000 * mat.preco, energia = h * imp.watts / 1000 * cfg.energia; return { material, energia, total: material + energia }; }

/** Parâmetros que dependem das escolhas do usuário (as fórmulas equivalentes às do Cura). */
export function configurar(base, imp, matNome, cfg) {
  const m = MATERIAIS[matNome], [tb, tm] = imp.temp[matNome], lw = imp.bico, lh = cfg.camada, v = imp.vel, cheio = cfg.preenchimento >= 99, vp = v / 2, sup = cfg.suporte !== 'nenhum', troca = (s) => s.replaceAll('{bico}', tb).replaceAll('{mesa}', tm), v0 = Math.min(50, Math.max(20, v * 0.25));
  const S = {
    machine_name: imp.nome, machine_width: imp.x, machine_depth: imp.y, machine_height: imp.z, machine_nozzle_size: lw, machine_center_is_zero: false, machine_shape: 'rectangular', machine_disallowed_areas: [], machine_heated_bed: true, machine_gcode_flavor: 'RepRap (Marlin/Sprinter)',
    machine_start_gcode: troca(imp.ini), machine_end_gcode: troca(imp.fim), material_bed_temp_prepend: !imp.macros, material_print_temp_prepend: !imp.macros, material_bed_temp_wait: true, material_print_temp_wait: true,
    machine_max_acceleration_x: imp.acel, machine_max_acceleration_y: imp.acel, machine_acceleration: imp.acel, machine_max_feedrate_x: Math.max(500, imp.viagem), machine_max_feedrate_y: Math.max(500, imp.viagem),
    layer_height: lh, layer_height_0: lh, material_diameter: 1.75, relative_extrusion: false, center_object: false, mesh_position_x: 0, mesh_position_y: 0, mesh_position_z: 0,
    material_print_temperature: tb, material_print_temperature_layer_0: tb, material_initial_print_temperature: tb, material_final_print_temperature: tb, default_material_print_temperature: tb, material_bed_temperature: tm, material_bed_temperature_layer_0: tm, default_material_bed_temperature: tm,
    wall_line_count: cfg.paredes, wall_thickness: cfg.paredes * lw, infill_sparse_density: cfg.preenchimento, infill_line_distance: cheio ? lw : lw * 100 / cfg.preenchimento * 3, infill_pattern: cheio ? 'lines' : 'cubic', top_layers: cheio ? 0 : Math.ceil(0.8 / lh), bottom_layers: cheio ? 999999 : Math.ceil(0.8 / lh), initial_bottom_layers: cheio ? 999999 : Math.ceil(0.8 / lh), top_bottom_pattern: 'lines', top_bottom_pattern_0: 'lines',
    speed_print: v, speed_infill: v, speed_wall: vp, speed_wall_0: vp, speed_wall_x: vp, speed_roofing: vp, speed_topbottom: vp, speed_support: vp, speed_support_infill: vp, speed_support_interface: vp, speed_support_roof: vp, speed_support_bottom: vp, speed_travel: imp.viagem, speed_layer_0: v0, speed_print_layer_0: v0, speed_travel_layer_0: Math.min(imp.viagem, v0 * 5), skirt_brim_speed: v0,
    retraction_amount: imp.retracao, retraction_speed: imp.vRet, retraction_retract_speed: imp.vRet, retraction_prime_speed: imp.vRet, retraction_enable: true, retraction_combing: 'noskin',
    cool_fan_enabled: m.vent > 0, cool_fan_speed: m.vent, cool_fan_speed_min: m.vent, cool_fan_speed_max: m.vent, cool_fan_full_at_height: 3 * lh, cool_fan_full_layer: 4, cool_min_layer_time: 8,
    support_enable: sup, support_type: cfg.suporte === 'todos' ? 'everywhere' : 'buildplate', support_structure: 'normal', support_angle: 55, support_pattern: 'zigzag', support_infill_rate: 15, support_line_distance: lw * 100 / 15, support_initial_layer_line_distance: lw * 100 / 15, support_z_distance: lh, support_top_distance: lh, support_bottom_distance: lh, support_interface_enable: true, support_roof_enable: true, support_bottom_enable: false, support_interface_height: 4 * lh, support_roof_height: 4 * lh,
    adhesion_type: cfg.aderencia, skirt_line_count: 2, skirt_gap: 4, brim_width: 6, brim_line_count: Math.ceil(6 / lw), brim_outside_only: true,
    meshfix_union_all: true, meshfix_extensive_stitching: false, meshfix_maximum_resolution: 0.05, meshfix_maximum_travel_resolution: 0.25, meshfix_maximum_deviation: 0.02, xy_offset: 0, xy_offset_layer_0: 0, hole_xy_offset: 0,
    acceleration_enabled: false, jerk_enabled: false, z_seam_type: 'back', z_seam_corner: 'z_seam_corner_weighted', magic_mesh_surface_mode: 'normal', print_sequence: 'all_at_once'
  };
  for (const k in base) if (/(^|_)acceleration_(?!enabled)/.test('_' + k) && k.startsWith('acceleration_') && k !== 'acceleration_enabled') S[k] = imp.acel;
  const st = {}; for (const k in base) st[k] = { label: k, description: '', type: base[k][0], default_value: k in S ? S[k] : base[k][1] }; for (const k in S) if (!st[k]) st[k] = { label: k, description: '', type: typeof S[k] === 'number' ? 'float' : typeof S[k] === 'boolean' ? 'bool' : 'str', default_value: S[k] };
  return { version: 2, name: 'CranioMolde', metadata: { machine_extruder_trains: { 0: 'extruder-0' } }, settings: { tudo: { label: 'tudo', type: 'category', description: '', children: st } }, overrides: {} };
}
export const EXTRUSOR = { version: 2, name: 'extrusor', metadata: { machine: 'printer', position: '0' }, settings: {}, overrides: {} };

/** Corrige o cabeçalho (o motor deixa marcadores) e registra a origem do arquivo. */
export function finalizarGcode(bytes, meta, info) {
  let t = new TextDecoder('latin1').decode(bytes.subarray(0, 4000)); const i = t.indexOf(';Generated with'); const cab = [';FLAVOR:Marlin', `;TIME:${Math.round(meta.tempo)}`, `;Filament used: ${(meta.mm3 / (Math.PI * 0.875 ** 2) / 1000).toFixed(4)}m`, `;Layer height: ${info.camada}`, ...['X', 'Y', 'Z'].map((e, k) => `;MIN${e}:${info.caixa.lo[k].toFixed(3)}`), ...['X', 'Y', 'Z'].map((e, k) => `;MAX${e}:${info.caixa.hi[k].toFixed(3)}`), `;CranioMolde ${info.versao} | ${info.peca} | ${info.impressora} | ${info.material}`, ';PROJETO EXPERIMENTAL: confira o arquivo na impressora antes de imprimir', ''].join('\n');
  const ini = i > 0 ? i : 0, enc = new TextEncoder().encode(cab.normalize('NFD').replace(/[^\x00-\x7e]/g, '')), o = new Uint8Array(enc.length + bytes.length - ini); o.set(enc); o.set(bytes.subarray(ini), enc.length); return o;
}

/** Relê o G-code inteiro e mede o que será impresso. */
export function lerGcode(bytes) {
  const n = bytes.length, r = { linhas: 0, camadas: 0, caixa: { lo: [1e9, 1e9, 1e9], hi: [-1e9, -1e9, -1e9] }, mm3: { peca: 0, suporte: 0, saia: 0 }, bicoMax: 0, mesaMax: 0, foraDeOrdem: 0, invalidos: 0, eMaxNegativo: 0, viagemFora: false, zs: 0, camadasZ: [], contornos: [] };
  let x = 0, y = 0, z = 0, e = 0, abs = true, eAbs = true, tipo = 'peca', emCamada = false, zAnt = -1, tr = []; const A = Math.PI * 0.875 ** 2, dec = new TextDecoder('latin1');
  const proc = (l) => {
    r.linhas++; if (!l) return; const c0 = l.charCodeAt(0);
    if (c0 === 59) { if (l.startsWith(';LAYER:')) { r.camadas++; emCamada = true; } else if (l.startsWith(';TYPE:')) { const t = l.slice(6); tipo = t.startsWith('SUPPORT') ? 'suporte' : t.startsWith('SKIRT') ? 'saia' : 'peca'; } else if (l.startsWith(';TIME_ELAPSED')) { /* fim de camada */ } return; }
    const k = l.indexOf(';'), s = (k >= 0 ? l.slice(0, k) : l).trim(); if (!s) return; const P = s.split(/\s+/), g = P[0];
    if (g === 'G0' || g === 'G1') { let nx = x, ny = y, nz = z, ne = e, tem = false; for (let i = 1; i < P.length; i++) { const v = Number(P[i].slice(1)); if (!Number.isFinite(v)) { r.invalidos++; return; } switch (P[i][0]) { case 'X': nx = abs ? v : x + v; break; case 'Y': ny = abs ? v : y + v; break; case 'Z': nz = abs ? v : z + v; break; case 'E': ne = eAbs && abs ? v : eAbs ? v : e + v; tem = true; break; } }
      const de = tem ? ne - e : 0; if (emCamada && de > 0 && (nx !== x || ny !== y)) { r.mm3[tipo] += de * A; if (tipo !== 'saia') for (const [a, b, c] of [[x, y, nz], [nx, ny, nz]]) { const L = r.caixa.lo, H = r.caixa.hi; if (a < L[0]) L[0] = a; if (a > H[0]) H[0] = a; if (b < L[1]) L[1] = b; if (b > H[1]) H[1] = b; if (c < L[2]) L[2] = c; if (c > H[2]) H[2] = c; } if (Math.abs(nz - zAnt) > 1e-4) { if (nz < zAnt) r.foraDeOrdem++; else r.zs++; zAnt = nz; } }
      x = nx; y = ny; z = nz; e = ne; if (emCamada) { r.xmin = Math.min(r.xmin ?? 1e9, x); r.xmax = Math.max(r.xmax ?? -1e9, x); r.ymin = Math.min(r.ymin ?? 1e9, y); r.ymax = Math.max(r.ymax ?? -1e9, y); }
    } else if (g === 'G92') { for (const p of P.slice(1)) if (p[0] === 'E') e = Number(p.slice(1)); } else if (g === 'G90') abs = true; else if (g === 'G91') { abs = false; emCamada = false; } else if (g === 'M82') eAbs = true; else if (g === 'M83') eAbs = false;
    else if (g === 'M104' || g === 'M109') r.bicoMax = Math.max(r.bicoMax, Number((s.match(/S([\d.]+)/) || [0, 0])[1])); else if (g === 'M140' || g === 'M190') r.mesaMax = Math.max(r.mesaMax, Number((s.match(/S([\d.]+)/) || [0, 0])[1]));
    else if (g === 'START_PRINT') { r.bicoMax = Math.max(r.bicoMax, Number((s.match(/EXTRUDER_TEMP=([\d.]+)/) || [0, 0])[1])); r.mesaMax = Math.max(r.mesaMax, Number((s.match(/BED_TEMP=([\d.]+)/) || [0, 0])[1])); }
  };
  let resto = ''; for (let o = 0; o < n; o += 1 << 21) { const s = resto + dec.decode(bytes.subarray(o, Math.min(n, o + (1 << 21)))), L = s.split('\n'); resto = L.pop(); for (const l of L) proc(l.endsWith('\r') ? l.slice(0, -1) : l); } proc(resto); return r;
}

/** Valida o G-code contra a peça e a impressora. Só é oferecido para download se tudo passar. */
export function validarGcode(g, { tam, volume, imp, mat, cfg }) {
  const L = [], t = (ok, item, texto) => L.push({ ok, item, texto }), esp = Math.max(1, Math.round(tam[2] / cfg.camada)), d = [0, 1, 2].map((i) => g.caixa.hi[i] - g.caixa.lo[i]), lw = imp.bico;
  const ex = Math.abs(d[0] + lw - tam[0]), ey = Math.abs(d[1] + lw - tam[1]), ez = Math.abs(g.caixa.hi[2] - tam[2]), limXY = cfg.suporte === 'nenhum' ? 0.5 : 4;
  t(ex <= limXY && ey <= limXY, 'Largura e comprimento', `G-code ${(d[0] + lw).toFixed(2)} × ${(d[1] + lw).toFixed(2)} mm; peça ${tam[0].toFixed(2)} × ${tam[1].toFixed(2)} mm`);
  t(ez <= cfg.camada * 1.01, 'Altura', `G-code ${g.caixa.hi[2].toFixed(2)} mm; peça ${tam[2].toFixed(2)} mm (tolerância de uma camada)`);
  t(Math.abs(g.camadas - esp) <= 2, 'Número de camadas', `${g.camadas} (esperado ${esp})`);
  const rel = g.mm3.peca / volume; t(cfg.preenchimento >= 99 ? rel > 0.88 && rel < 1.12 : rel > 0.2 && rel < 1.12, 'Volume extrudado', `${(g.mm3.peca / 1000).toFixed(1)} cm³, ${(rel * 100).toFixed(1)}% do volume da peça` + (g.mm3.suporte ? `; suportes ${(g.mm3.suporte / 1000).toFixed(1)} cm³` : ''));
  t(g.xmin >= 0 && g.ymin >= 0 && g.xmax <= imp.x && g.ymax <= imp.y && g.caixa.hi[2] <= imp.z, 'Limites da impressora', `X ${g.xmin.toFixed(1)} a ${g.xmax.toFixed(1)}, Y ${g.ymin.toFixed(1)} a ${g.ymax.toFixed(1)}, Z até ${g.caixa.hi[2].toFixed(1)} mm; área útil ${imp.x} × ${imp.y} × ${imp.z} mm`);
  const [tb, tm] = imp.temp[mat]; t(g.bicoMax === tb && g.mesaMax === tm, 'Temperaturas', `Bico ${g.bicoMax} °C, mesa ${g.mesaMax} °C`);
  t(g.invalidos === 0 && g.foraDeOrdem === 0, 'Integridade', g.invalidos || g.foraDeOrdem ? `${g.invalidos} comando(s) ilegível(is), ${g.foraDeOrdem} camada(s) fora de ordem` : `${g.linhas.toLocaleString('pt-BR')} linhas lidas, camadas em ordem crescente`);
  return { ok: L.every((x) => x.ok), itens: L };
}

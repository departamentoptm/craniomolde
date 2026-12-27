// Visor 3D. As malhas ficam em LPS (mm); só a visualização é convertida para RAS,
// girando o grupo do paciente 180° em torno do eixo superoinferior (x, y → −x, −y).
import * as T from '../../vendor/three.js';

export const CORES = { cranio: 0xe8edf6, protese: 0x1f6bff, base: 0xbfd4ff, tampa: 0x5b8def, contorno: 0x0b4fd8 };
export class Cena {
  constructor(canvas, caixa, ev) {
    this.ev = ev; this.canvas = canvas; this.caixa = caixa; this.obj = new Map(); this.visivel = {};
    this.r = new T.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' }); this.r.setPixelRatio(Math.min(devicePixelRatio, 2)); this.cena = new T.Scene(); this.cena.background = new T.Color(0x0a1222);
    this.cam = new T.PerspectiveCamera(28, 1, 5, 4000); this.cam.position.set(0, 600, 0); this.cam.up.set(0, 0, 1);
    this.pac = new T.Group(); this.pac.rotation.z = Math.PI; this.mesa = new T.Group(); this.mesa.visible = false; this.cena.add(this.pac, this.mesa, new T.HemisphereLight(0xffffff, 0x25324f, 1.1)); this.luz = new T.DirectionalLight(0xffffff, 2.1); this.cam.add(this.luz); this.luz.position.set(-0.5, 0.7, 1); this.cena.add(this.cam);
    this.ctl = new T.TrackballControls(this.cam, canvas); Object.assign(this.ctl, { rotateSpeed: 3.2, zoomSpeed: 1.1, panSpeed: 0.7, staticMoving: true, minDistance: 40, maxDistance: 1800 }); this.ctl.addEventListener('change', () => this.pedir());
    this.raio = new T.Raycaster(); this.bolas = new T.Group(); this.pac.add(this.bolas); this.pac.updateMatrixWorld(); this.sel = null; this.ferramenta = null;
    new ResizeObserver(() => this.medir()).observe(caixa); this.medir(); this.eventos(); this.laco = () => { this.ctl.update(); if (this.suja) { this.suja = false; this.r.render(this.cena, this.cam); this.letras(); } requestAnimationFrame(this.laco); }; this.laco();
  }
  pedir() { this.suja = true; }
  medir() { const w = this.caixa.clientWidth, hh = this.caixa.clientHeight; if (!w || !hh) return; this.r.setSize(w, hh, false); this.cam.aspect = w / hh; this.cam.updateProjectionMatrix(); this.ctl.handleResize(); this.pedir(); }
  malha(nome, m, { cor = 0xffffff, opaco = 1, grupo = 'pac', pos, dupla = false } = {}) {
    this.tirar(nome); const g = new T.BufferGeometry(); g.setAttribute('position', new T.BufferAttribute(m.pos, 3)); if (m.nor) g.setAttribute('normal', new T.BufferAttribute(m.nor, 3)); g.setIndex(new T.BufferAttribute(m.tri, 1)); if (!m.nor) g.computeVertexNormals();
    const x = new T.Mesh(g, new T.MeshPhongMaterial({ color: cor, specular: 0x223355, shininess: 18, transparent: opaco < 1, opacity: opaco, side: dupla ? T.DoubleSide : T.FrontSide, depthWrite: opaco >= 1 })); if (pos) x.position.set(...pos); x.visible = this.visivel[nome] !== false; this[grupo].add(x); this.obj.set(nome, x); this.pedir(); return x;
  }
  linha(nome, P, cor = 0x1f6bff) { this.tirar(nome); if (!P?.length) return; const s = Math.max(1, Math.ceil(P.length / 400)), t = new T.TubeGeometry(new T.CatmullRomCurve3(P.filter((_, k) => k % s === 0).map((p) => new T.Vector3(...p)), true), Math.min(600, P.length * 2), 0.55, 5, true); const x = new T.Mesh(t, new T.MeshBasicMaterial({ color: cor, depthTest: false, transparent: true })); x.renderOrder = 4; x.visible = this.visivel[nome] !== false; this.pac.add(x); this.obj.set(nome, x); this.pedir(); }
  tirar(nome) { const x = this.obj.get(nome); if (!x) return; x.parent.remove(x); x.geometry.dispose(); x.material.dispose(); this.obj.delete(nome); this.pedir(); }
  mostrar(nome, v) { this.visivel[nome] = v; const x = this.obj.get(nome); if (x) x.visible = v; this.pedir(); }
  mover(nome, p) { const x = this.obj.get(nome); if (x) { x.position.set(...p); this.pedir(); } }
  opacidade(nome, o) { const x = this.obj.get(nome); if (!x) return; x.material.opacity = o; x.material.transparent = o < 1; x.material.depthWrite = o >= 1; x.material.needsUpdate = true; this.pedir(); }
  limpar() { for (const n of [...this.obj.keys()]) this.tirar(n); this.pontos([]); }
  /** Pontos editáveis: lista de { p, tipo } */
  pontos(L, sel = null) { for (const b of [...this.bolas.children]) { this.bolas.remove(b); b.material.dispose(); } this.geo ||= new T.SphereGeometry(1.7, 14, 10); L.forEach((x, i) => { const b = new T.Mesh(this.geo, new T.MeshBasicMaterial({ color: i === sel ? 0xffffff : x.tipo === 'curva' ? 0x000000 : 0x0b4fd8, depthTest: false, transparent: true })); b.renderOrder = 5; b.position.set(...x.p); if (i === sel) b.scale.setScalar(1.35); b.userData.i = i; this.bolas.add(b); }); this.pedir(); }
  modoMesa(v, imp) { this.mesa.visible = v; this.pac.visible = !v; if (v && imp) { this.tirar('placa'); const g = new T.GridHelper(1, 1); g.dispose(); const L = [], X = imp.x / 2, Y = imp.y / 2; for (let i = -X; i <= X + 0.1; i += 10) L.push(i, -Y, 0, i, Y, 0); for (let j = -Y; j <= Y + 0.1; j += 10) L.push(-X, j, 0, X, j, 0); for (const [a, b] of [[-X, -Y], [X, -Y], [X, Y], [-X, Y]]) L.push(a, b, 0, a, b, imp.z); for (const [a, b, c, d] of [[-X, -Y, X, -Y], [X, -Y, X, Y], [X, Y, -X, Y], [-X, Y, -X, -Y]]) L.push(a, b, imp.z, c, d, imp.z); const q = new T.BufferGeometry(); q.setAttribute('position', new T.Float32BufferAttribute(L, 3)); const x = new T.LineSegments(q, new T.LineBasicMaterial({ color: 0x2f56a8 })); this.mesa.add(x); this.obj.set('placa', x); } this.pedir(); }
  /** Enquadra os objetos visíveis olhando de uma direção (vetor em LPS, do alvo para a câmera). */
  ver(dir, cima = [0, 0, 1], nomes = null, recuo = 1) {
    const b = new T.Box3(); this.cena.updateMatrixWorld(true); for (const [n, x] of this.obj) { if (!(nomes ? nomes.includes(n) : x.visible && x.parent.visible)) continue; x.geometry.computeBoundingBox(); b.union(x.geometry.boundingBox.clone().applyMatrix4(x.matrixWorld)); } if (b.isEmpty()) return;
    const c = b.getCenter(new T.Vector3()), raio = b.getSize(new T.Vector3()).length() / 2, f = this.mesa.visible ? new T.Vector3(...dir) : new T.Vector3(-dir[0], -dir[1], dir[2]), u = this.mesa.visible ? new T.Vector3(...cima) : new T.Vector3(-cima[0], -cima[1], cima[2]); f.normalize(); const an = Math.min(this.cam.fov, 2 * Math.atan(Math.tan(this.cam.fov * Math.PI / 360) * this.cam.aspect) * 180 / Math.PI);
    this.ctl.target.copy(c); this.cam.up.copy(u); this.cam.position.copy(c).addScaledVector(f, raio / Math.sin(an * Math.PI / 360) * 0.98 * recuo); this.cam.lookAt(c); this.ctl.update(); this.pedir();
  }
  letras() { if (!this.pac.visible) { for (const s of ['e', 'd', 'c', 'b']) this.caixa.querySelector('.o-' + s).textContent = ''; return; } const m = this.cam.matrixWorld.elements, L = (x, y, z) => { const a = [x, y, z].map(Math.abs), i = a.indexOf(Math.max(...a)); return [['D', 'E'], ['A', 'P'], ['S', 'I']][i][[x, y, z][i] > 0 ? 0 : 1]; }; const t = (s, v) => { const e = this.caixa.querySelector('.o-' + s); if (e.textContent !== v) e.textContent = v; }; t('d', L(m[0], m[1], m[2])); t('e', L(-m[0], -m[1], -m[2])); t('c', L(m[4], m[5], m[6])); t('b', L(-m[4], -m[5], -m[6])); }
  raioDe(e) { const b = this.canvas.getBoundingClientRect(); this.raio.setFromCamera(new T.Vector2((e.clientX - b.left) / b.width * 2 - 1, -(e.clientY - b.top) / b.height * 2 + 1), this.cam); const o = this.raio.ray.origin, d = this.raio.ray.direction; return { o: [-o.x, -o.y, o.z], d: [-d.x, -d.y, d.z] }; }
  bolaEm(e) { this.raioDe(e); this.raio.params.Mesh = {}; const r = this.raio.intersectObjects(this.bolas.children); return r.length ? r[0].object.userData.i : null; }
  eventos() {
    let ini = null, arr = null; const c = this.canvas;
    c.addEventListener('pointerdown', (e) => { if (e.button) return; ini = [e.clientX, e.clientY]; if (this.ferramenta === 'pontos') { const i = this.bolaEm(e); if (i != null) { arr = i; this.ctl.enabled = false; c.setPointerCapture(e.pointerId); this.ev.selecionar?.(i); } } else if (this.ferramenta === 'pincel') { arr = 'pincel'; this.ctl.enabled = false; c.setPointerCapture(e.pointerId); this.ev.pincel?.(this.raioDe(e)); } }, true);
    c.addEventListener('pointermove', (e) => { if (arr == null) return; if (arr === 'pincel') this.ev.pincel?.(this.raioDe(e)); else if (Math.hypot(e.clientX - ini[0], e.clientY - ini[1]) > 3) this.ev.arrastar?.(arr, this.raioDe(e)); });
    c.addEventListener('pointerup', (e) => { const clique = ini && Math.hypot(e.clientX - ini[0], e.clientY - ini[1]) < 5; if (arr != null) { const a = arr; arr = null; this.ctl.enabled = true; if (a === 'pincel') this.ev.fimPincel?.(); else if (!clique) this.ev.fimArrasto?.(a); } else if (clique && this.ferramenta) this.ev.clicar?.(this.raioDe(e)); ini = null; });
  }
}

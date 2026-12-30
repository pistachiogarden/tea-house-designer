import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { POST, BEAM_H, BEAM_W, PLY_T, PAINTS, levelTop, ftIn } from './config.js';
import { isRack, lineX, frontZ, backZ, faceOrigin, teaLumber, teaDeckSheets, deckLift } from './layout.js';
import { boardRole, roleOf, structuralScrews, deckScrews, sisterScrews } from './fasten.js';
import { soloDesign } from './exporter.js';

/**
 * One building on its own in white space over a grid, put together in seven stages. The camera goes all the way round, also
 * underneath. It draws with a renderer of its own, so nothing in here touches the look of Mars.
 */
export const STAGES = [
  ['Whole building', 'Everything together'],
  ['Uprights and cross beams', 'Stand the uprights and hook the orange beams between them'],
  ['Floor 2×4s', 'Lay the 2×4s across the beams, join them with sisters, and screw the edge ones to the uprights'],
  ['Floor plywood', 'Three T25 screws along every 2×4 under each sheet'],
  ['Ceiling 2×4s', 'The same as the floor: 2×4s, sisters, and structural screws through the uprights'],
  ['Ceiling plywood', 'Three T25 screws along every 2×4 under each sheet'],
  ['Walls', 'Hang the wall sheets on the uprights'],
  ['Doors and windows', 'Close the openings'],
];
const FT = 1 / 12, COLORS = { steel: '#6f9d9a', orange: '#f0641e', 16: '#ecc98c', 8: '#d9a55a', 4: '#c9824a', sister: '#b4602f', ply: '#e6c48f', screw: '#4a4f57', washer: '#8b929b', window: '#a9cfe0', door: '#c48a4c' };
const V = (x, y, z) => new THREE.Vector3(x, y, z);

export class Stages {
  constructor(app) {
    this.app = app;
    this.el = document.getElementById('stages');
    this.isOpen = false; this.stage = 0; this.alone = false; this.only = null; this.hover = null;
    this.types = new Map(); this.pieces = [];
  }
  init() { // on the first visit
    this.el.innerHTML = `<canvas></canvas><div class="sg-labels"></div>
      <header class="sg-head"><h2></h2><p></p></header>
      <nav class="sg-nav" aria-label="Build stages">${STAGES.map(([n], i) => `<button data-s="${i}"><i>${i || '★'}</i><span>${n}</span></button>`).join('')}</nav>
      <div class="sg-tools"><div class="sg-seg" role="group" aria-label="What to show"><button data-alone="0">Built so far</button><button data-alone="1">Only this stage</button></div>
      <div class="sg-seg" role="group" aria-label="View"><button data-view="corner">Corner</button><button data-view="top">Above</button><button data-view="under">Underneath</button></div><div class="sg-seg" role="group" aria-label="Labels"><span>Labels</span><button data-tags="0">Off</button><button data-tags="1">Names</button><button data-tags="2">Every piece</button></div></div>`;
    const q = (s) => this.el.querySelector(s);
    this.canvas = q('canvas'); this.root = q('.sg-labels'); this.tags = 2; // 0: no labels, 1: one for every material, 2: also a number on every piece
    const r = (this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true }));
    r.setPixelRatio(Math.min(devicePixelRatio, 2)); r.toneMapping = THREE.NoToneMapping; r.setClearColor('#ffffff');
    r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFSoftShadowMap; r.shadowMap.autoUpdate = false;
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(38, 1, 0.3, 600);
    const c = (this.orbit = new OrbitControls(this.camera, this.canvas));
    c.enableDamping = true; c.dampingFactor = 0.09; c.minDistance = 2.5; c.maxDistance = 130; c.maxPolarAngle = Math.PI - 0.02; c.minPolarAngle = 0.02; c.zoomToCursor = true;
    c.addEventListener('start', () => { this.fly = null; });
    this.scene.add(new THREE.HemisphereLight('#ffffff', '#efe9e0', 2.1));
    const sun = (this.sun = new THREE.DirectionalLight('#fff6ea', 1.7));
    sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.03; sun.shadow.intensity = 0.55;
    this.scene.add(sun, sun.target, this.makeGrid());
    this.model = new THREE.Group(); this.model.scale.setScalar(FT); this.scene.add(this.model);
    this.makeSurfaces();
    this.ray = new THREE.Raycaster(); this.mouse = null;
    this.canvas.addEventListener('pointermove', (e) => { this.mouse = e.buttons ? null : [e.clientX, e.clientY]; this.moved = true; });
    this.canvas.addEventListener('pointerleave', () => { this.mouse = null; this.moved = true; });
    const click = (fn) => (e) => { fn(e.currentTarget); this.app.audio.play('click', { volume: 0.4 }); };
    this.el.querySelectorAll('[data-s]').forEach((b) => (b.onclick = click(() => this.go(+b.dataset.s))));
    this.el.querySelectorAll('[data-alone]').forEach((b) => (b.onclick = click(() => { this.alone = b.dataset.alone === '1'; this.show(); })));
    this.el.querySelectorAll('[data-view]').forEach((b) => (b.onclick = click(() => this.view(b.dataset.view))));
    this.el.querySelectorAll('[data-tags]').forEach((b) => (b.onclick = click(() => this.setTags(+b.dataset.tags))));
    this.setTags(this.tags);
    window.addEventListener('resize', () => { if (this.isOpen) this.resize(); });
  }
  setTags(n) { this.tags = n; this.el.querySelectorAll('[data-tags]').forEach((b) => { b.classList.toggle('on', +b.dataset.tags === n); b.setAttribute('aria-pressed', +b.dataset.tags === n); }); this.moved = true; }
  /** 1 ft squares, a stronger line every 4 ft, fading out into the white. Lines, so it can be looked through from below. */
  makeGrid() {
    const pos = [], col = [], R = 56, white = new THREE.Color('#ffffff'), step = 4, c = new THREE.Color();
    for (let k = -R; k <= R; k++) for (let t = -R; t < R; t += step) for (const flip of [0, 1]) for (const u of [t, t + step]) {
      pos.push(...(flip ? [u, 0, k] : [k, 0, u]));
      c.set(k % 4 ? '#e3e6ea' : '#b4bcc6').lerp(white, Math.min(1, Math.max(0, Math.hypot(k, u) / R - 0.25) / 0.7));
      col.push(c.r, c.g, c.b);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    return new THREE.LineSegments(g, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false }));
  }
  makeSurfaces() {
    const T = this.app.materials.textures, std = (color, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.75, ...o });
    const steel = (t) => std(COLORS.steel, { alphaMap: t.alpha, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.5 });
    this.S = {
      front: steel(T.tear), side: steel(T.round), steel: std(COLORS.steel, { roughness: 0.5 }), orange: std(COLORS.orange, { roughness: 0.5 }),
      16: std(COLORS[16]), 8: std(COLORS[8]), 4: std(COLORS[4]), sister: std(COLORS.sister), ply: std('#ffffff', { map: T.ply.map }), edge: std('#c99f63'), screw: std(COLORS.screw, { roughness: 0.4 }), washer: std(COLORS.washer, { roughness: 0.4 }),
      window: std(COLORS.window, { transparent: true, opacity: 0.45, side: THREE.DoubleSide, depthWrite: false }), frame: std(COLORS.door),
    };
    this.line = new THREE.LineBasicMaterial({ color: '#5b4630', transparent: true, opacity: 0.5 });
    this.hots = new Map();
  }
  paint(color) { const k = 'paint' + color; return this.S[k] || (this.S[k] = new THREE.MeshStandardMaterial({ color, roughness: 0.75, map: this.app.materials.textures.ply.gray })); }
  hot(m) { let h = this.hots.get(m); if (!h) { h = m.clone(); h.emissive = new THREE.Color('#ff5a1f'); h.emissiveIntensity = 0.55; this.hots.set(m, h); } return h; }

  // ---------------------------------------------------------------- in and out
  open(cells) {
    if (!this.renderer) this.init();
    clearTimeout(this._t);
    this.el.classList.remove('hidden'); void this.el.offsetWidth; this.el.classList.add('show');
    this.isOpen = true; this.app.controls.keys = {};
    this.build(cells);
    this.stage = 0; this.alone = false; this.only = null;
    this.show(true);
    this.resize();
    this.view('corner', true);
  }
  close() {
    if (!this.isOpen) return;
    this.isOpen = false;
    this.el.classList.remove('show');
    this._t = setTimeout(() => { this.el.classList.add('hidden'); this.clear(); }, 260);
  }
  clear() {
    this.model.traverse((o) => { if (o.geometry) o.geometry.dispose(); if (o.isInstancedMesh) o.dispose(); });
    this.model.clear(); this.pieces = []; this.types.clear(); this.root.innerHTML = ''; this.pool = []; this.behind = new Map(); this.solid = []; this.lit = this.fromList = this.over = null;
  }
  resize() {
    const w = innerWidth, h = innerHeight, side = document.getElementById('matlist').offsetWidth;
    this.w = w; this.h = h; this.side = side < w * 0.7 ? side : 0; // the list covers this much on the right
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    const room = w - this.side;
    this.left = room > 700 ? 230 : room > 420 ? 50 : 0; // and the stages this much on the left
    this.camera.setViewOffset(w, h, (this.side - this.left) / 2, 0, w, h); // the middle of what is left between them
    this.camera.updateProjectionMatrix();
    const area = this.el.getBoundingClientRect();
    this.keep = ['.sg-nav', '.sg-tools', '.sg-head'].map((s) => { const r = this.el.querySelector(s).getBoundingClientRect(); return { x0: r.left - area.left, x1: r.right - area.left, y0: r.top - area.top, y1: r.bottom - area.top }; }); // no labels over these
    this.moved = true;
  }
  key(e) {
    const k = e.key.toLowerCase();
    if (k === 'escape') { e.preventDefault(); this.app.bill.close(); }
    else if (k >= '0' && k <= '7' && !e.ctrlKey && !e.metaKey) this.go(+k);
    else if (k === 'arrowright' || k === 'arrowleft') { e.preventDefault(); this.go(Math.max(0, Math.min(7, this.stage + (k === 'arrowright' ? 1 : -1)))); }
    else if (k === 'l') this.setTags((this.tags + 2) % 3);
    else if (k === 'm') { this.app.audio.toggleMute(); this.app.ui.syncMute(); }
  }
  go(n) { if (n === this.stage) return; this.stage = n; this.only = null; this.show(true); this.app.bill.refresh(true); }
  /** What is in this stage: [{ key, name, note, color, n }]. */
  list(stage = this.stage) { return [...this.types.values()].filter((t) => t.stage === stage); }
  isolate(key) { this.only = this.only === key ? null : key; this.show(); }

  /** Shows the right parts; those of a stage just chosen come down into place. */
  show(drop) {
    const s = this.stage, calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
    let i = 0;
    const fresh = this.pieces.filter((p) => p.type.stage === s).length;
    for (const p of this.pieces) {
      p.obj.visible = this.only ? p.type.key === this.only : !s || (this.alone ? p.type.stage === s : p.type.stage <= s);
      p.obj.position.y = p.y; p.t = 1;
      if (drop && !calm && s && p.type.stage === s) p.t = -(i++ / Math.max(1, fresh)) * 1.6;
    }
    const [name, note] = STAGES[s];
    this.el.querySelector('.sg-head h2').textContent = s ? `Stage ${s}: ${name}` : name;
    this.el.querySelector('.sg-head p').textContent = s && !this.list(s).length ? 'This building has none of these' : note;
    this.el.querySelectorAll('[data-s]').forEach((b) => { b.classList.toggle('on', +b.dataset.s === s); b.setAttribute('aria-current', +b.dataset.s === s); });
    this.el.querySelectorAll('[data-alone]').forEach((b) => { b.classList.toggle('on', (b.dataset.alone === '1') === this.alone); b.disabled = !s; });
    this.light(null);
    this.renderer.shadowMap.needsUpdate = true; this.moved = true;
  }
  view(name, now) {
    const c = this.bounds.getCenter(V(0, 0, 0)), to = this.from({ corner: V(0.72, 0.5, 1), top: V(0.02, 1, 0.12), under: V(0.5, -0.62, 0.9) }[name]);
    if (now) { this.camera.position.copy(to); this.orbit.target.copy(c); this.orbit.update(); this.fly = null; } else this.fly = { t: 0, p: this.camera.position.clone().sub(this.orbit.target), q: this.orbit.target.clone(), to: to.sub(c), c };
    this.moved = true;
  }
  /** Where to stand to see all of the building from this side. */
  from(dir) {
    const b = this.bounds, c = b.getCenter(V(0, 0, 0)), r = b.getSize(V(0, 0, 0)).length() / 2, wide = (this.w - this.side - this.left) / this.h;
    const far = (r / Math.sin(THREE.MathUtils.degToRad(19))) * Math.max(1, 0.92 / wide);
    return c.clone().addScaledVector(dir.clone().normalize(), far);
  }

  // ---------------------------------------------------------------- the building
  type(key, stage, name, note, color) { // `outside`: can be seen on the finished building
    if (!this.types.has(key)) this.types.set(key, { key, stage, name, note, color, n: 0, items: [], outside: stage === 1 || (stage > 4 && !/t25|sill|s$/.test(key)) });
    return this.types.get(key);
  }
  add(type, obj, tag, at) {
    const p = { type, obj, y: obj.position.y, t: 1, tag, at }; // `at`: where its label sits, or a list of places
    type.n++; obj.userData.piece = p;
    obj.traverse((o) => { o.userData.piece = p; if (o.isMesh && !(o.material.transparent)) { o.castShadow = true; o.receiveShadow = true; } });
    this.model.add(obj); this.pieces.push(p); type.items.push(p);
    return p;
  }
  /** A box from corner to corner, with its edges drawn. */
  box(x0, y0, z0, x1, y1, z1, mat, edges = true) {
    const g = new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0), m = new THREE.Mesh(g, mat);
    m.position.set((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
    if (edges) m.add(new THREE.LineSegments(new THREE.EdgesGeometry(g), this.line));
    return m;
  }
  /** A 4x8: the grain runs along the long side. `axis` is the way it faces. */
  sheet(cx, cy, cz, w, h, axis, face) {
    const t = PLY_T, g = axis === 'y' ? new THREE.BoxGeometry(w, t, h) : axis === 'z' ? new THREE.BoxGeometry(w, h, t) : new THREE.BoxGeometry(t, h, w);
    const uv = g.attributes.uv, first = { x: 0, y: 8, z: 16 }[axis], turn = w > h, flip = Math.round(Math.abs(cx * 3 + cz * 7 + cy)) % 2;
    for (let i = first; i < first + 8; i++) { let a = uv.getX(i), b = uv.getY(i); if (turn) [a, b] = [b, a]; uv.setXY(i, (a + flip) / 2, b); }
    const e = this.S.edge, mats = [e, e, e, e, e, e]; mats[first / 4] = mats[first / 4 + 1] = face;
    const m = new THREE.Mesh(g, mats);
    m.position.set(cx, cy, cz);
    m.add(new THREE.LineSegments(new THREE.EdgesGeometry(g), this.line));
    return m;
  }
  /** Many small screws in one go. `parts`: [geometry, material] drawn at every spot, turned so that they point along `dir`. */
  screws(type, spots, parts, dir) {
    if (!spots.length) return;
    const g = new THREE.Group(), m = new THREE.Matrix4(), q = new THREE.Quaternion(), one = V(1, 1, 1);
    for (const [geo, mat] of parts) {
      const im = new THREE.InstancedMesh(geo, mat, spots.length);
      spots.forEach((s, i) => im.setMatrixAt(i, m.compose(V(s.x - this.ox, s.y, s.z - this.oz), q.setFromUnitVectors(V(0, -1, 0), dir(s)), one)));
      im.frustumCulled = false;
      g.add(im);
    }
    const p = this.add(type, g, '', spots.map((s) => V(s.x - this.ox, s.y, s.z - this.oz)));
    type.n = spots.length;
    return p;
  }
  build(cells) {
    this.clear();
    const d = soloDesign(this.app.design, cells), S = this.S, xs = cells.map((c) => c.i), js = cells.map((c) => c.j);
    const ox = (this.ox = (lineX(d, Math.min(...xs)) + lineX(d, Math.max(...xs) + 1)) / 2), oz = (this.oz = (frontZ(d, Math.min(...js)) + backZ(d, Math.max(...js))) / 2), hp = POST / 2;

    // 1: uprights, each with its two posts and bracing, and the beams between them
    const frames = new Map();
    for (const c of cells) if (isRack(d, c.j)) for (const i of [c.i, c.i + 1]) { const k = `${i},${c.j}`; frames.set(k, Math.max(frames.get(k) || 0, c.h)); }
    for (const [k, h] of [...frames].sort((a, b) => { const [p, q] = [a[0], b[0]].map((s) => s.split(',').map(Number)); return p[0] - q[0] || p[1] - q[1]; })) {
      const [i, j] = k.split(',').map(Number), x = lineX(d, i) - ox, za = frontZ(d, j) - oz, zb = backZ(d, j) - oz, g = new THREE.Group();
      for (const z of [za, zb]) {
        const post = this.box(x - hp, 0, z - hp, x + hp, h, z + hp, [S.side, S.side, S.steel, S.steel, S.front, S.front], false), uv = post.geometry.attributes.uv;
        for (let q = 0; q < 24; q++) if (q < 8 || q > 15) uv.setXY(q, uv.getX(q) * 2, uv.getY(q) * (h / 2));
        g.add(post, this.box(x - 3.4, 0, z - hp, x + 3.4, 0.3, z + hp, S.steel, false));
      }
      const z0 = za + hp, z1 = zb - hp, lo = 6, hi = h - 5, n = Math.max(1, Math.round((hi - lo) / 42));
      for (let s = 0; s <= n; s++) {
        const y = lo + ((hi - lo) * s) / n;
        g.add(this.box(x - 0.8, y - 0.95, z0, x + 0.8, y + 0.95, z1, S.steel, false));
        if (s === n) break;
        const y2 = lo + ((hi - lo) * (s + 1)) / n, brace = this.box(-0.8, -0.8, -Math.hypot(z1 - z0, y2 - y) / 2, 0.8, 0.8, Math.hypot(z1 - z0, y2 - y) / 2, S.steel, false);
        brace.position.set(x, (y + y2) / 2, (z0 + z1) / 2); brace.rotation.x = (s % 2 ? 1 : -1) * Math.atan2(y2 - y, z1 - z0);
        g.add(brace);
      }
      const t = this.type('upright' + h, 1, 'Upright', `${ftIn(h)} tall, ${ftIn(d.depth)} deep`, COLORS.steel);
      this.add(t, g, `U${t.n + 1}`, V(x, h * 0.62, (za + zb) / 2));
    }
    const seen = new Set();
    for (const c of cells) for (const lv of c.levels) for (const [on, zc] of [[lv.front, frontZ(d, c.j)], [lv.back, backZ(d, c.j)]]) {
      const k = `${c.i}:${zc.toFixed(1)}:${lv.hole}`;
      if (!on || seen.has(k)) continue;
      seen.add(k);
      const x0 = lineX(d, c.i) + hp - ox, x1 = lineX(d, c.i + 1) - hp - ox, top = levelTop(lv.hole), z = zc - oz, g = new THREE.Group();
      g.add(this.box(x0, top - BEAM_H, z - BEAM_W / 2, x1, top, z + BEAM_W / 2, S.orange));
      for (const [a, b] of [[x0, x0 + 1.5], [x1 - 1.5, x1]]) g.add(this.box(a, top - BEAM_H - 0.8, z - hp - 0.16, b, top + 0.4, z + hp + 0.16, S.orange, false));
      const t = this.type('beam', 1, 'Cross beam', `${ftIn(d.span)}, orange`, COLORS.orange);
      this.add(t, g, `B${t.n + 1}`, V((x0 + x1) / 2, top - BEAM_H / 2, z));
    }

    // 2 and 4: the 2x4s with their sisters and screws · 3 and 5: the plywood on top. Desk and shelf tops go in with the ceiling: they only lie on their beams.
    const boards = teaLumber(d), sheets = teaDeckSheets(d);
    const at = (role) => (role === 'floor' ? 2 : 4);
    for (const q of boards) {
      const role = boardRole(d, q), s = at(role), kind = q.sister ? 'sister' : q.ft;
      const t = this.type(`${s}lumber${kind}`, s, q.sister ? 'Sister 2×4' : '2×4', q.sister ? '4 ft, over a joint' : `${q.ft} ft`, COLORS[kind]);
      this.add(t, this.box(q.x - 0.75 - ox, q.top - 3.5, q.z0 + 0.06 - oz, q.x + 0.75 - ox, q.top, q.z1 - 0.06 - oz, S[kind]), `${q.sister ? 'S' : q.ft + "'"} ${t.n + 1}`, V(q.x - ox, q.top - 1.75, (q.z0 + q.z1) / 2 - oz));
    }
    for (const q of sheets) {
      const role = roleOf(d, q.i, q.j, q.li), s = at(role) + 1, half = q.half;
      const t = this.type(`${s}ply${half ? 'h' : ''}${role === 'shelf' ? 's' : ''}`, s, role === 'shelf' ? 'Desk or shelf top' : half ? 'Half sheet' : 'Plywood', `${half ? '4×4, cut from a full sheet' : '4×8, 3/4"'}${role === 'shelf' ? ', laid on the beams, no screws' : ''}`, COLORS.ply);
      const y = q.top + deckLift(q);
      this.add(t, this.sheet(q.x - ox, y, q.z - oz, q.w - 0.12, q.h - 0.12, 'y', S.ply), `P${t.n + 1}`, V(q.x - ox, y + PLY_T / 2, q.z - oz));
    }
    // screws are drawn thicker than they are, or nobody would find them
    const cyl = (r, h, y, n = 12) => new THREE.CylinderGeometry(r, r, h, n).translate(0, y, 0), groups = (list, f) => { const m = new Map(); for (const s of list) { const k = f(s); m.set(k, [...(m.get(k) || []), s]); } return m; };
    for (const [s, list] of groups(structuralScrews(d, boards), (q) => at(q.role)))
      this.screws(this.type(`${s}structural`, s, 'Structural screw', 'with washer, upright into 2×4', COLORS.washer), list.map((q) => ({ ...q, x: q.x - q.to * (hp + 0.02) })), [[cyl(1.05, 0.14, 0.07, 20), S.washer], [cyl(0.55, 0.26, 0.27, 6), S.screw], [cyl(0.2, 5, -2.5), S.screw]], (q) => V(q.to, 0, 0));
    for (const [s, list] of groups(sisterScrews(boards), (q) => at(boardRole(d, q.q))))
      this.screws(this.type(`${s}sisterscrew`, s, 'Sister screw', '4 into each board', COLORS.screw), list, [[cyl(0.34, 0.12, 0.05), S.screw], [cyl(0.13, 2.5, -1.25), S.screw]], (q) => V(q.to, 0, 0));
    for (const [s, list] of groups(deckScrews(d, sheets, boards, (q) => deckLift(q) + PLY_T / 2), (q) => at(q.role) + 1))
      this.screws(this.type(`${s}t25`, s, 'T25 wood screw', '3 along each 2×4 under a sheet', COLORS.screw), list, [[cyl(0.5, 0.12, 0.05), S.screw], [cyl(0.17, 2.5, -1.25), S.screw]], () => V(0, -1, 0));

    // 6: walls · 7: doors and windows, placed the way builder.js places them
    for (const p of d.panels.values()) {
      const s = d.faceSlots(p.axis, p.a, p.b).find((q) => q.col === p.col && q.tier === p.tier);
      if (!s) continue;
      const fo = faceOrigin(d, p.axis, p.a, p.b, p.side), off = p.side * (hp + 0.35 + PLY_T / 2 + s.layer * (PLY_T + 0.05)), z = p.axis === 'z';
      const cx = (z ? fo.x + s.u + s.w / 2 : fo.x + off) - ox, cz = (z ? fo.z + off : fo.z + s.u + s.w / 2) - oz, cy = s.v + s.h / 2 + 0.25, face = z ? 'z' : 'x';
      const [n0, q0] = d.faceCells(p.axis, p.a, p.b), home = !n0 !== !q0 ? n0 || q0 : null, fl = home && (p.type === 'door' || p.type === 'open') && !p.tier && home.levels.find((l) => d.isFloor(home, l));
      const lift = fl && d.surface(home, fl) > 16 ? d.surface(home, fl) + 0.4 : 0, col = PAINTS.find((q) => q.id === p.paint), skin = col && col.color ? this.paint(col.color) : S.ply;
      const put = (t, obj, tag, y = cy) => this.add(t, obj, `${tag}${t.n + 1}`, V(cx, y, cz));
      if (lift) put(this.type('sill', 6, 'Wall piece under a doorway', `cut to ${ftIn(lift)} high`, COLORS.ply), this.sheet(cx, (lift - 0.6) / 2 + 0.25, cz, s.w, lift - 0.6, face, skin), 'C', lift / 2);
      if (p.type === 'wall') put(this.type(col && col.color ? 'wall' + p.paint : 'wall', 6, 'Wall sheet', `4×8 plywood${col && col.color ? `, ${col.name.toLowerCase()}` : ''}`, (col && col.color) || COLORS.ply), this.sheet(cx, cy, cz, s.w - 0.12, s.h - 0.12, face, skin), 'W');
      if (p.type === 'window') {
        const g = this.box(cx - (z ? s.w / 2 : 0.3), cy - s.h / 2, cz - (z ? 0.3 : s.w / 2), cx + (z ? s.w / 2 : 0.3), cy + s.h / 2, cz + (z ? 0.3 : s.w / 2), S.window);
        put(this.type('window', 7, 'Window sheet', '4×8 twin-wall polycarbonate', COLORS.window), g, 'G');
      }
      if (p.type === 'door') {
        const g = new THREE.Group(), h = s.h - lift, y = cy + lift / 2, bar = (u0, v0, u1, v1) => this.box(cx + (z ? u0 : -0.9), y + v0, cz + (z ? -0.9 : u0), cx + (z ? u1 : 0.9), y + v1, cz + (z ? 0.9 : u1), S.frame);
        const W = s.w / 2 - 0.5, H = h / 2 - 0.5;
        g.add(this.sheet(cx, y, cz, s.w - 1, h - 1, face, skin), bar(-W, H - 3, W, H), bar(-W, -H, W, -H + 3), bar(-W, -4, W, -1), bar(-W, -H + 3, -W + 3, H - 3), bar(W - 3, -H + 3, W, H - 3));
        put(this.type('door', 7, 'Door', `plywood, ${ftIn(s.w)} × ${ftIn(h)}, with hinges and a handle`, COLORS.door), g, 'D', y);
      }
    }

    this.model.updateMatrixWorld(true);
    this.bounds = new THREE.Box3().setFromObject(this.model);
    const c = this.bounds.getCenter(V(0, 0, 0)), r = this.bounds.getSize(V(0, 0, 0)).length() / 2 + 1, L = this.sun.shadow.camera;
    this.sun.position.copy(c).add(V(0.5, 1.2, 0.75).normalize().multiplyScalar(r * 2)); this.sun.target.position.copy(c); this.sun.target.updateMatrixWorld();
    Object.assign(L, { left: -r, right: r, top: r, bottom: -r, near: r * 0.4, far: r * 3.6 }); L.updateProjectionMatrix();
  }

  // ---------------------------------------------------------------- every frame
  /** Lights up one piece, or every piece of a material. */
  light(target) {
    if (target === this.lit) return;
    const set = (t, on) => { for (const p of !t ? [] : t.items ? t.items : [t]) p.obj.traverse((o) => { if (!o.isMesh) return; if (!o.userData.cold) o.userData.cold = o.material; const m = o.userData.cold; o.material = !on ? m : Array.isArray(m) ? m.map((q) => this.hot(q)) : this.hot(m); }); };
    set(this.lit, false); set(target, true);
    this.lit = target; this.moved = true;
  }
  /** Pointing at a line of the list. */
  point(key) { this.fromList = key ? this.types.get(key) : null; this.light(this.fromList); }
  pick() {
    if (!this.mouse) return null;
    this.ray.setFromCamera(new THREE.Vector2((this.mouse[0] / this.w) * 2 - 1, 1 - (this.mouse[1] / this.h) * 2), this.camera);
    const h = this.ray.intersectObjects(this.pieces.filter((p) => p.obj.visible).map((p) => p.obj), true).find((q) => q.object.isMesh);
    return h ? h.object.userData.piece : null;
  }
  frame(dt) {
    const f = this.fly;
    if (f) {
      f.t = Math.min(1, f.t + dt / 0.9);
      const e = f.t < 0.5 ? 4 * f.t ** 3 : 1 - (-2 * f.t + 2) ** 3 / 2, a = new THREE.Spherical().setFromVector3(f.p), b = new THREE.Spherical().setFromVector3(f.to);
      let turn = b.theta - a.theta; turn = Math.atan2(Math.sin(turn), Math.cos(turn)); // round the building, not through it
      this.orbit.target.lerpVectors(f.q, f.c, e);
      this.camera.position.setFromSpherical(new THREE.Spherical(a.radius + (b.radius - a.radius) * e, a.phi + (b.phi - a.phi) * e, a.theta + turn * e)).add(this.orbit.target);
      if (f.t >= 1) this.fly = null;
      this.moved = true;
    }
    if (this.orbit.update()) this.moved = true;
    let falling = false;
    for (const p of this.pieces) if (p.t < 1) {
      p.t = Math.min(1, p.t + dt / 0.45); falling = true;
      const k = 1 - Math.max(0, p.t);
      p.obj.position.y = p.y + 40 * k * k * k; p.obj.visible = p.t > 0;
    }
    if (falling) { this.renderer.shadowMap.needsUpdate = true; this.moved = true; }
    if (this.moved) this.rest = 0.12;
    else if (this.rest > 0 && (this.rest -= dt) <= 0) { this.behind = new Map(); this.moved = true; this.rest = 0; } // it came to rest: look again at what hides what
    if (!this.moved) return;
    const resting = this.rest === 0;
    this.moved = false;
    if (!this.fromList) { this.over = f || falling ? null : this.pick(); this.light(this.over); this.moved = false; }
    this.camera.updateMatrixWorld();
    this.renderer.render(this.scene, this.camera);
    this.drawLabels(resting);
  }
  /** Is a sheet of plywood in front of this spot? Worked out when the view comes to rest, remembered while it moves. */
  hidden(s, look) {
    if (!this.behind) this.behind = new Map();
    if (look && !this.behind.has(s.a)) {
      const at = V(s.a.x, s.a.y, s.a.z).multiplyScalar(FT), dir = at.clone().sub(this.camera.position), far = dir.length();
      this.ray.set(this.camera.position, dir.normalize());
      this.behind.set(s.a, this.ray.intersectObjects(this.solid, false).some((h) => h.distance < far - 0.35 && h.object.userData.piece !== s.p));
    }
    return !!this.behind.get(s.a);
  }
  /** One full label for every material in view, a short tag on each part where there is room. */
  layLabels(look, top = 70) {
    if (look) this.solid = this.pieces.filter((p) => p.obj.visible && p.obj.isMesh && /ply|wall|sill/.test(p.type.key)).map((p) => p.obj);
    const want = [], v = V(0, 0, 0), eye = this.camera.position;
    const spot = (p, at) => {
      v.copy(at).multiplyScalar(FT); v.y += (p.obj.position.y - p.y) * FT;
      const dist = v.distanceTo(eye); v.project(this.camera);
      const x = ((v.x + 1) / 2) * this.w, y = ((1 - v.y) / 2) * this.h;
      return v.z > 1 || x < 8 || y < top || x > this.w - this.side - 8 || y > this.h - 8 ? null : { x, y, dist, p };
    };
    if (this.tags || this.lit) for (const t of this.types.values()) {
      const on = t === this.lit || (this.only ? this.only === t.key : this.stage ? t.stage === this.stage : t.outside);
      if (!on || !this.tags && t !== this.lit) continue;
      const spots = [];
      for (const p of t.items) if (p.obj.visible) for (const a of Array.isArray(p.at) ? p.at : [p.at]) { const s = spot(p, a); if (s) { s.a = a; spots.push(s); } }
      if (!spots.length) continue;
      spots.sort((a, b) => a.dist - b.dist);
      const step = Math.max(1, Math.floor(spots.length / 24)), open = (s, i) => (spots.length < 40 || i % step === 0) && !this.hidden(s, look);
      const kept = spots.find((s) => s.a === t.main && !this.hidden(s, look)), near = spots.find(open), main = kept && kept.dist < spots[0].dist * 1.35 ? kept : near || spots[0]; // stays with one part for as long as that is a near one
      t.main = main.a;
      want.push({ ...main, full: true, name: t.name, note: near || main === kept ? t.note : 'hidden from this side', color: t.color, order: -1 });
      if (this.tags > 1 && (this.stage || this.only)) for (const s of spots) if (s !== main && s.p.tag && !this.hidden(s, look)) want.push({ ...s, name: s.p.tag, note: '', color: t.color, order: s.dist });
    }
    const one = this.over;
    if (one && this.mouse) want.push({ x: this.mouse[0], y: this.mouse[1] - 10, full: true, over: true, name: `${one.type.name}${one.tag ? ` ${one.tag}` : ''}`, note: one.type.note, color: one.type.color, order: -2 });
    want.sort((a, b) => a.order - b.order);
    const taken = [...this.keep], out = [];
    for (const q of want) {
      if (out.length >= 90) break;
      const W = (q.name.length + (q.note ? q.note.length + 1 : 0)) * (q.full ? 6.7 : 7.4) + (q.full ? 34 : 22), H = 24;
      let up = 0, r;
      const place = () => { const x = q.full ? Math.max(8 + W / 2, Math.min(this.w - this.side - W / 2 - 8, q.x)) : q.x; return { x, x0: x - W / 2, x1: x + W / 2, y0: q.y - 14 - H - up, y1: q.y - 14 - up }; };
      const hit = () => taken.some((t) => t.x0 < r.x1 + 4 && t.x1 > r.x0 - 4 && t.y0 < r.y1 + 3 && t.y1 > r.y0 - 3);
      for (r = place(); q.full && hit() && up < 260; ) { up += 14; r = place(); } // the full ones move up until they fit
      if (hit()) continue;
      taken.push(r);
      out.push({ ...q, r });
    }
    return out;
  }
  drawLabels(look) {
    const pool = this.pool || (this.pool = []);
    let n = 0;
    for (const { r, ...q } of this.layLabels(look)) {
      let e = pool[n];
      if (!e) { e = pool[n] = document.createElement('div'); this.root.append(e); }
      n++;
      const cls = `sg-label${q.full ? ' full' : ''}${q.over ? ' over' : ''}`;
      if (e.className !== cls) e.className = cls;
      const html = `<i style="background:${q.color}"></i><span><b>${q.name}</b> ${q.note}</span>`;
      if (e._t !== html) { e.innerHTML = html; e._t = html; }
      e.style.transform = `translate(${r.x.toFixed(1)}px,${r.y1.toFixed(1)}px) translate(-50%,-100%)`;
      e.style.setProperty('--stem', `${(q.y - r.y1).toFixed(0)}px`); e.style.setProperty('--sx', `${(q.x - r.x).toFixed(0)}px`);
    }
    for (let i = n; i < pool.length; i++) if (pool[i].className) pool[i].className = '';
  }

  // ---------------------------------------------------------------- pictures for the PDF
  /** The whole building and every stage it has, drawn in one go so the screen does not flicker: [{ n, title, note, list, main, small, smallTitle }]. */
  async pictures() {
    const was = { stage: this.stage, alone: this.alone, only: this.only, pos: this.camera.position.clone(), q: this.camera.quaternion.clone() }, target = this.orbit.target.clone(), ratio = this.renderer.getPixelRatio(), size = [this.w, this.h, this.side, this.left, this.keep];
    const out = [], mouse = this.mouse;
    this.light(null); this.over = null; this.mouse = null; this.fly = null; this.fromList = null;
    this.camera.clearViewOffset();
    const shoot = (stage, alone, dir, w, h, labels) => {
      this.stage = stage; this.alone = alone; this.only = null; this.show();
      Object.assign(this, { w, h, side: 0, left: 0, keep: [] });
      this.renderer.setPixelRatio(2); this.renderer.setSize(w, h, false);
      this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
      this.camera.position.copy(this.from(dir)); this.camera.lookAt(this.bounds.getCenter(V(0, 0, 0))); this.camera.updateMatrixWorld();
      this.behind = new Map(); for (const t of this.types.values()) t.main = null;
      const tags = labels ? this.layLabels(true, 34) : [];
      this.renderer.render(this.scene, this.camera);
      const c = document.createElement('canvas'), g = c.getContext('2d');
      c.width = w * 2; c.height = h * 2;
      g.fillStyle = '#ffffff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(this.canvas, 0, 0, c.width, c.height); g.scale(2, 2);
      for (const q of tags.reverse()) this.inkLabel(g, q);
      return c;
    };
    // walls, doors and windows: from the corner that shows the most of them
    const best = (stage) => { let top = -1, dir = null; for (const [x, z] of [[0.72, 1], [-0.72, 1], [0.72, -1], [-0.72, -1]]) {
      const v = V(x, 0.5, z), eye = this.from(v).multiplyScalar(12);
      let n = 0;
      for (const t of this.list(stage)) for (const p of t.items) if (!Array.isArray(p.at)) { const s = p.at, out = Math.abs(s.x) / (this.bounds.max.x * 12) > Math.abs(s.z) / (this.bounds.max.z * 12) ? s.x * eye.x : s.z * eye.z; if (out > 0) n += p.type.key === 'door' ? 3 : 1; }
      if (n > top) { top = n; dir = v; }
    } return dir; };
    const corner = V(0.72, 0.5, 1), under = V(0.5, -0.62, 0.9);
    for (let n = 0; n < STAGES.length; n++) {
      const list = this.list(n);
      if (n && !list.length) continue;
      const dir = n > 5 ? best(n) : corner, below = n === 2 || n === 3;
      out.push({ n, title: STAGES[n][0], note: STAGES[n][1], list, main: shoot(n, false, dir, 880, 790, this.tags > 0), small: n > 1 ? shoot(n, !below, below ? under : dir, 400, 320, false) : null, smallTitle: below ? 'From underneath' : 'This stage on its own' });
    }
    Object.assign(this, { stage: was.stage, alone: was.alone, only: was.only, mouse });
    [this.w, this.h, this.side, this.left, this.keep] = size;
    this.renderer.setPixelRatio(ratio); this.show(); this.resize();
    this.camera.position.copy(was.pos); this.camera.quaternion.copy(was.q); this.orbit.target.copy(target); this.behind = new Map(); this.moved = true; this.frame(0);
    const jpeg = async (c) => c && { w: c.width, h: c.height, bytes: new Uint8Array(await (await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.88))).arrayBuffer()) };
    await Promise.all(out.flatMap((q) => ['main', 'small'].map(async (k) => { q[k] = await jpeg(q[k]); })));
    return out;
  }
  /** A label, drawn into a picture. */
  inkLabel(g, { r, x, y, name, note, color, full }) {
    const px = full ? 12.5 : 11.5, font = '"Segoe UI", Arial, sans-serif', dark = '#2b221d', h = full ? 25 : 20;
    g.font = `700 ${px}px ${font}`; const a = g.measureText(name).width; g.font = `400 ${px}px ${font}`; const b = note ? g.measureText(note).width + 5 : 0;
    const w = a + b + 30, x0 = r.x - w / 2, y0 = r.y1 - h;
    if (full) { g.strokeStyle = dark; g.lineWidth = 1.4; g.beginPath(); g.moveTo(x, y0 + h); g.lineTo(x, y); g.stroke(); }
    g.beginPath(); g.roundRect(x0, y0, w, h, h / 2); g.fillStyle = full ? dark : 'rgba(255,255,255,0.93)'; g.fill();
    if (!full) { g.strokeStyle = '#d0c8bf'; g.lineWidth = 1; g.stroke(); }
    g.beginPath(); g.arc(x0 + 12, y0 + h / 2, 4, 0, 7); g.fillStyle = color; g.fill();
    g.textBaseline = 'middle'; g.fillStyle = full ? '#ffffff' : dark; g.font = `700 ${px}px ${font}`; g.fillText(name, x0 + 21, y0 + h / 2 + 0.5);
    if (note) { g.fillStyle = full ? '#e9ded3' : dark; g.font = `400 ${px}px ${font}`; g.fillText(note, x0 + 26 + a, y0 + h / 2 + 0.5); }
  }
}

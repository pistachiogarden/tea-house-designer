import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { patchSeeThrough } from './seethrough.js';

/**
 * The Mesa: a 33′ 6″ travel trailer with three slides and two doors, built from its floorplan ("Landscape Notes :: The Mesa").
 * Plan positions below are the drawing's own coordinates (2.18 units to the inch: across = road side to door side,
 * down = hitch to bumper), so every wall and fitting can be checked against it. Numbers in brackets are the drawing's.
 * Heights are inches above the ground. Origin: middle of the footprint with the slides out; the hitch points to -z, doors to +x.
 */
const U = 2.18, X = (x) => (x - 617.5) / U, Z = (y) => (y - 860.5) / U;
const SKIRT = 18, F = 30, CEIL = 106, ROOF = 110, SLIDE_LOW = 27, SLIDE_TOP = 105, DOOR_TOP = 103;
const LEFT = 524, RIGHT = 742, FRONT = 497, REAR = 1286;

// ------------------------------------------------------------------ materials
export function canvasTex(w, h, draw) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8;
  return t;
}
export const grain = (g, x, y, w, h, n, a) => { for (let i = 0; i < n; i++) { g.fillStyle = `rgba(70,42,20,${Math.random() * a})`; g.fillRect(x, y + Math.random() * h, w, 0.6 + Math.random() * 1.6); } };
let _mats;
const PLANAR = { floor: 48, oak: 40, stone: 40 }; // inches that one tile of the picture covers
function materials() {
  if (_mats) return _mats;
  const std = (o) => new THREE.MeshStandardMaterial(o), wall = (o) => patchSeeThrough(std(o)); // walls open up in see-through view
  const planks = canvasTex(512, 512, (g) => {
    for (let r = 0; r < 8; r++) for (let c = -1; c < 2; c++) {
      const x = c * 340 + ((r * 137) % 340), l = 47 + ((r * 7 + c * 13) % 5) * 2.4;
      g.fillStyle = `hsl(29, 26%, ${l}%)`; g.fillRect(x, r * 64, 340, 64); grain(g, x, r * 64, 340, 64, 26, 0.14);
      g.fillStyle = 'rgba(40,24,12,0.5)'; g.fillRect(x, r * 64, 340, 1.5); g.fillRect(x, r * 64, 1.5, 64);
    }
  });
  const oak = canvasTex(256, 256, (g) => { g.fillStyle = '#b98d5e'; g.fillRect(0, 0, 256, 256); grain(g, 0, 0, 256, 256, 110, 0.13); });
  const stone = canvasTex(256, 256, (g) => { g.fillStyle = '#e5e0d6'; g.fillRect(0, 0, 256, 256); for (let i = 0; i < 900; i++) { g.fillStyle = `rgba(${90 + Math.random() * 60},80,70,${Math.random() * 0.3})`; g.fillRect(Math.random() * 256, Math.random() * 256, 1.6, 1.6); } });
  const name = canvasTex(512, 160, (g) => { g.fillStyle = '#2b2f33'; g.font = '900 150px "Arial Black", Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('MESA', 256, 88, 490); });
  return (_mats = {
    skin: wall({ color: '#efece4', roughness: 0.42, metalness: 0.05 }),
    dark: wall({ color: '#34393d', roughness: 0.5, metalness: 0.2 }),
    rust: wall({ color: '#c4592c', roughness: 0.5 }), teal: wall({ color: '#5f9794', roughness: 0.5 }),
    trim: wall({ color: '#1f2224', roughness: 0.55 }),
    glass: wall({ color: '#26343a', roughness: 0.06, metalness: 0.2, transparent: true, opacity: 0.36, depthWrite: false }),
    lining: wall({ color: '#ebe3d4', roughness: 0.9 }),
    name: wall({ map: name, transparent: true, roughness: 0.6, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }),
    white: std({ color: '#f3f1eb', roughness: 0.5 }), roof: std({ color: '#dedbd2', roughness: 0.85 }), ceiling: std({ color: '#f1ece1', roughness: 0.95 }),
    part: std({ color: '#e6dccb', roughness: 0.9 }), cab: std({ color: '#ede7da', roughness: 0.6 }),
    floor: std({ map: planks, roughness: 0.62 }), oak: std({ map: oak, roughness: 0.6 }), stone: std({ map: stone, roughness: 0.3 }),
    steel: std({ color: '#c3c8cb', metalness: 0.75, roughness: 0.3 }), mirror: std({ color: '#b9c6c9', metalness: 0.35, roughness: 0.12 }), screen: std({ color: '#0d0f11', roughness: 0.12 }),
    black: std({ color: '#1b1d1f', roughness: 0.45, metalness: 0.3 }), rubber: std({ color: '#191919', roughness: 0.95 }),
    linen: std({ color: '#f4efe4', roughness: 0.95 }), clear: std({ color: '#cfe4e6', transparent: true, opacity: 0.22, roughness: 0.05, depthWrite: false }),
    red: std({ color: '#a51f17', emissive: '#7a0d08', emissiveIntensity: 0.5, roughness: 0.35 }),
    glow: std({ color: '#fff2da', emissive: '#ffd49a', emissiveIntensity: 1.8, roughness: 0.5 }),
    leaf: std({ color: '#5f7d3c', roughness: 0.8 }), clay: std({ color: '#b5643f', roughness: 0.85 }),
  });
}

// ------------------------------------------------------------------ a kit gathers parts and joins them by material
export class Kit {
  constructor(turn, planar = PLANAR) { this.by = new Map(); this.turn = turn; this.base = null; this.planar = planar; }
  add(mat, geo, m, out) {
    let g = geo.index ? geo.toNonIndexed() : geo.clone();
    for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
    if (m) g.applyMatrix4(m);
    if (this.base) g.applyMatrix4(this.base);
    const P = g.attributes.position, N = g.attributes.normal, n = P.count, S = this.planar[mat];
    if (S) for (let i = 0; i < n; i++) { // the grain runs the long way of the trailer, whatever the part's size
      const ax = Math.abs(N.getX(i)), ay = Math.abs(N.getY(i)), az = Math.abs(N.getZ(i));
      const [u, v] = ay >= ax && ay >= az ? [P.getZ(i), P.getX(i)] : ax >= az ? [P.getZ(i), P.getY(i)] : [P.getX(i), P.getY(i)];
      g.attributes.uv.setXY(i, u / S, v / S);
    }
    const a = new Float32Array(n * 2);
    if (out) { // which way is out, in the world: see seethrough.js
      const fine = (v) => Math.round(v * 1e6) / 1e6, c = fine(Math.cos(this.turn)), s = fine(Math.sin(this.turn)), ox = out[0] * c + out[1] * s, oz = out[1] * c - out[0] * s;
      for (let i = 0; i < n; i++) { a[i * 2] = ox; a[i * 2 + 1] = oz; }
    }
    g.setAttribute('aOut', new THREE.BufferAttribute(a, 2));
    if (!this.by.has(mat)) this.by.set(mat, []);
    this.by.get(mat).push(g);
  }
  /** Box between two corners, inches. r rounds the edges. */
  box(mat, x0, x1, y0, y1, z0, z1, { r = 0, out = null } = {}) {
    const w = Math.abs(x1 - x0), h = Math.abs(y1 - y0), d = Math.abs(z1 - z0);
    if (w < 0.01 || h < 0.01 || d < 0.01) return;
    const g = r ? new RoundedBoxGeometry(w, h, d, 3, Math.min(r, w / 2 - 0.01, h / 2 - 0.01, d / 2 - 0.01)) : new THREE.BoxGeometry(w, h, d);
    this.add(mat, g, new THREE.Matrix4().makeTranslation((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2), out);
  }
  /** The same, with the footprint in plan units. */
  plan(mat, x0, x1, z0, z1, y0, y1, o) { this.box(mat, X(x0), X(x1), y0, y1, Z(z0), Z(z1), o); }
  at(mat, geo, x, y, z, rx = 0, ry = 0, rz = 0, out = null) {
    this.add(mat, geo, new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(1, 1, 1)), out);
  }
  cyl(mat, r0, r1, h, x, y, z, rx = 0, rz = 0, s = 20) { this.at(mat, new THREE.CylinderGeometry(r0, r1, h, s), x, y, z, rx, 0, rz); }
  /** Straight bar between two points. */
  bar(mat, a, b, w, h) {
    const p = new THREE.Vector3(...a), q = new THREE.Vector3(...b), len = p.distanceTo(q);
    const m = new THREE.Matrix4().lookAt(q, p, new THREE.Vector3(0, 1, 0)); m.setPosition(p.add(q).multiplyScalar(0.5));
    this.add(mat, new THREE.BoxGeometry(w, h, len), m);
  }
  join() { return [...this.by].map(([mat, list]) => { const g = mergeGeometries(list, false); g.computeBoundingSphere(); list.forEach((q) => q.dispose()); return [mat, g]; }); }
}

/** Split a wall into rectangles around its openings. */
export function around(a0, a1, y0, y1, holes) {
  const cut = (lo, hi, list) => [...new Set([lo, ...list.filter((v) => v > lo && v < hi), hi])].sort((p, q) => p - q);
  const A = cut(a0, a1, holes.flatMap((h) => [h.a0, h.a1])), out = [];
  for (let i = 0; i + 1 < A.length; i++) {
    const m = (A[i] + A[i + 1]) / 2, here = holes.filter((h) => m > h.a0 && m < h.a1), Y = cut(y0, y1, here.flatMap((h) => [h.y0, h.y1]));
    for (let k = 0; k + 1 < Y.length; k++) { const v = (Y[k] + Y[k + 1]) / 2; if (!here.some((h) => v > h.y0 && v < h.y1)) out.push([A[i], A[i + 1], Y[k], Y[k + 1]]); }
  }
  return out;
}

// ------------------------------------------------------------------ the trailer
function construct(turn) {
  const shell = new Kit(turn), roof = new Kit(turn), sofa = new Kit(turn), bench = new Kit(turn), bed = new Kit(turn), awning = new Kit(turn), solids = [], steps = [];
  const solid = (x0, x1, y0, y1, z0, z1) => solids.push(new THREE.Box3(new THREE.Vector3(Math.min(x0, x1), y0, Math.min(z0, z1)), new THREE.Vector3(Math.max(x0, x1), y1, Math.max(z0, z1))));
  const block = (x0, x1, z0, z1, y0, y1) => solid(X(x0), X(x1), y0, y1, Z(z0), Z(z1));

  /** An outside wall. along 'z' runs hitch to bumper, 'x' runs across. Windows get frames and glass; open holes let you through. */
  const wall = (along, at, dir, a0, a1, y0, y1, holes = [], { stripes = true } = {}) => {
    const A = along === 'z' ? Z : X, p = along === 'z' ? X(at) : Z(at), out = along === 'z' ? [dir, 0] : [0, dir];
    const H = holes.map((h) => ({ ...h, a0: A(h.a0), a1: A(h.a1) })), lo = A(a0), hi = A(a1);
    const slab = (mat, d0, d1, b0, b1, v0, v1) => { const q0 = p + dir * d0, q1 = p + dir * d1; if (along === 'z') shell.box(mat, q0, q1, v0, v1, b0, b1, { out }); else shell.box(mat, b0, b1, v0, v1, q0, q1, { out }); };
    const layer = (mat, d0, d1, v0, v1) => { for (const [b0, b1, w0, w1] of around(lo, hi, Math.max(v0, y0), Math.min(v1, y1), H)) slab(mat, d0, d1, b0, b1, w0, w1); };
    layer('skin', -0.9, 0, 31, ROOF); layer('dark', -0.9, 0, 0, 31); // darker below the floor line
    layer('lining', -2.4, -0.9, F, CEIL);
    if (stripes) { layer('rust', 0, 0.14, 45, 50); layer('teal', 0, 0.14, 51.5, 53); }
    for (const [b0, b1, v0, v1] of around(lo, hi, y0, y1, H.filter((h) => h.open))) if (along === 'z') solid(p, p - dir * 2.4, v0, v1, b0, b1); else solid(b0, b1, v0, v1, p, p - dir * 2.4);
    for (const h of H) if (h.win) {
      for (const [mat, d0, d1, t] of [['trim', -0.9, 0.5, 1.4], ['oak', -2.8, -2.2, 1.6]]) {
        slab(mat, d0, d1, h.a0 - 0.6, h.a1 + 0.6, h.y0 - 0.6, h.y0 + t); slab(mat, d0, d1, h.a0 - 0.6, h.a1 + 0.6, h.y1 - t, h.y1 + 0.6);
        slab(mat, d0, d1, h.a0 - 0.6, h.a0 + t, h.y0 + t, h.y1 - t); slab(mat, d0, d1, h.a1 - t, h.a1 + 0.6, h.y0 + t, h.y1 - t);
      }
      slab('glass', -0.8, -0.5, h.a0 + 1, h.a1 - 1, h.y0 + 1, h.y1 - 1);
      slab('soft', -4.2, -2.8, h.a0 - 1.5, h.a1 + 1.5, h.y1 - 3.5, h.y1 + 1.5); // rolled blind
    }
  };
  const win = (a0, a1, y0 = 63, y1 = 91) => ({ a0, a1, y0, y1, win: true });
  const hole = (a0, a1, y0, y1) => ({ a0, a1, y0, y1, open: true });
  const arch = { a0: 950, a1: 1085, y0: SKIRT, y1: 28.5 };

  // body: road side, door side, rear, front
  wall('z', LEFT, -1, FRONT, REAR, SKIRT, ROOF, [hole(604, 739, SLIDE_LOW, SLIDE_TOP), hole(858, 1172, SLIDE_LOW, SLIDE_TOP), win(765, 838), win(1204, 1268, 65, 89), arch]);
  wall('z', RIGHT, 1, FRONT, REAR, SKIRT, ROOF, [hole(638, 702, F, DOOR_TOP), hole(898, 1104, SLIDE_LOW, SLIDE_TOP), hole(1132, 1195, F, DOOR_TOP), win(563, 626), win(1212, 1268, 65, 89), arch]);
  wall('x', REAR, 1, LEFT, RIGHT, SKIRT, ROOF, [win(575, 692, 65, 88)]);
  wall('x', FRONT, -1, LEFT, RIGHT, SKIRT, ROOF, [], { stripes: false });
  // slides: wardrobe [13], sofa and worktable [8, 9], kitchen [5, 6]
  for (const [a, b, z0, z1, side, windows] of [[479, 524, 604, 739, -1, []], [437, 524, 858, 1172, -1, [win(882, 988), win(1036, 1150)]], [742, 798, 898, 1104, 1, [win(968, 1024, 69, 83)]]]) {
    wall('z', side < 0 ? a : b, side, z0, z1, SLIDE_LOW, SLIDE_TOP, windows);
    wall('x', z0, -1, a, b, SLIDE_LOW, SLIDE_TOP); wall('x', z1, 1, a, b, SLIDE_LOW, SLIDE_TOP);
    shell.plan('floor', a + (side < 0 ? 3 : 0), b - (side > 0 ? 3 : 0), z0 + 3, z1 - 3, F - 1, F); shell.plan('black', a, b, z0, z1, SLIDE_LOW, F - 1);
    block(a, b, z0, z1, SLIDE_LOW, F);
    roof.plan('ceiling', a, b, z0 + 2, z1 - 2, SLIDE_TOP - 1.2, SLIDE_TOP); roof.plan('roof', a - 1.5, b + 1.5, z0 - 1.5, z1 + 1.5, SLIDE_TOP, SLIDE_TOP + 1.4);
    const e = side < 0 ? LEFT : RIGHT, s = side * 2.4; // seal around the opening
    for (const z of [z0 - 3, z1]) shell.plan('trim', e, e + s, z, z + 3, SLIDE_LOW - 1, SLIDE_TOP + 1.4, { out: [side, 0] });
    shell.plan('trim', e, e + s, z0, z1, SLIDE_TOP + 1.4, SLIDE_TOP + 2.6, { out: [side, 0] });
  }

  // floor, frame, running gear
  shell.plan('floor', LEFT + 1, RIGHT - 1, FRONT + 1, REAR - 1, F - 1, F); shell.plan('black', LEFT + 2, RIGHT - 2, FRONT + 2, REAR - 2, F - 1.6, F - 1);
  shell.plan('black', LEFT + 26, RIGHT - 26, FRONT + 4, REAR - 4, 19, F - 1.6);
  block(LEFT, RIGHT, FRONT, REAR, SKIRT, F);
  for (const z of [985, 1050]) for (const [x, s] of [[LEFT, 1], [RIGHT, -1]]) {
    const cx = X(x) + s * 5, cz = Z(z);
    shell.cyl('rubber', 13.5, 13.5, 8, cx, 13.5, cz, 0, Math.PI / 2, 36);
    shell.at('rubber', new THREE.TorusGeometry(11.6, 2, 10, 36), cx - s * 3.2, 13.5, cz, 0, Math.PI / 2);
    shell.cyl('white', 7.6, 7.6, 0.8, cx - s * 4, 13.5, cz, 0, Math.PI / 2, 28); shell.cyl('steel', 2.4, 2.8, 2, cx - s * 4.6, 13.5, cz, 0, Math.PI / 2);
    for (let k = 0; k < 6; k++) shell.cyl('black', 0.95, 0.95, 0.3, cx - s * 4.35, 13.5 + Math.sin(k * Math.PI / 3) * 5.2, cz + Math.cos(k * Math.PI / 3) * 5.2, 0, Math.PI / 2, 10);
    block(x, x + s * 20, z - 29, z + 29, 0, 27);
  }
  shell.bar('black', [X(LEFT) + 6, 13.5, Z(985)], [X(RIGHT) - 6, 13.5, Z(985)], 3, 3); shell.bar('black', [X(LEFT) + 6, 13.5, Z(1050)], [X(RIGHT) - 6, 13.5, Z(1050)], 3, 3);
  for (const x of [LEFT + 22, RIGHT - 22]) for (const z of [FRONT + 40, REAR - 30]) { shell.cyl('steel', 1.2, 1.2, 19, X(x), 9.5, Z(z)); shell.box('black', X(x) - 5, X(x) + 5, 0, 1, Z(z) - 5, Z(z) + 5); }

  // hitch and two propane bottles [16]
  const tip = [X(633), 21, Z(428)];
  for (const x of [592, 675]) shell.bar('black', [X(x), 21, Z(FRONT + 4)], tip, 3, 5);
  shell.box('black', X(633) - 2.5, X(633) + 2.5, 19, 24.5, Z(422), Z(440)); shell.bar('black', [X(608), 21, Z(471)], [X(658), 21, Z(471)], 10, 1.5);
  shell.cyl('steel', 1.3, 1.3, 30, X(633), 16, Z(447)); shell.cyl('black', 1.8, 1.8, 6, X(633), 32, Z(447)); shell.box('black', X(633) - 5, X(633) + 5, 0, 1.2, Z(447) - 5, Z(447) + 5);
  const bottle = new THREE.LatheGeometry([[0, 0], [4.8, 0], [5.8, 1.4], [6, 3], [6, 13], [5.4, 15.5], [3.4, 17.3], [1.4, 18], [1.4, 19.5], [0, 19.5]].map(([a, b]) => new THREE.Vector2(a, b)), 28);
  for (const x of [619.5, 646.5]) { shell.at('white', bottle, X(x), 22, Z(471)); shell.at('white', new THREE.CylinderGeometry(3.8, 3.8, 3.4, 20, 1, true, 0.6, 5), X(x), 40.6, Z(471)); shell.cyl('black', 0.9, 0.9, 1.6, X(x), 42, Z(471)); }
  block(606, 660, 455, 486, 0, 43); block(626, 640, 422, 455, 0, 34);
  // rounded nose
  const nose = new THREE.Shape(); nose.moveTo(0, SKIRT); nose.splineThru([[5, 23], [7.4, 42], [7.4, 64], [4.6, 92]].map((p) => new THREE.Vector2(...p))); nose.lineTo(0.2, ROOF); nose.lineTo(0, SKIRT);
  const across = new THREE.Matrix4().makeBasis(new THREE.Vector3(0, 0, -1), new THREE.Vector3(0, 1, 0), new THREE.Vector3(1, 0, 0)).setPosition(X(LEFT), 0, Z(FRONT));
  shell.add('dark', new THREE.ExtrudeGeometry(nose, { depth: X(RIGHT) - X(LEFT), bevelEnabled: false, curveSegments: 28 }), across, [0, -1]);
  // rear: bumper, lights, ladder
  shell.plan('black', LEFT + 4, RIGHT - 4, REAR, 1299, 18, 22);
  for (const x of [LEFT + 12, RIGHT - 26]) shell.plan('red', x, x + 14, REAR, REAR + 2, 34, 42);
  for (const x of [702, 728]) shell.plan('steel', x, x + 2.4, REAR + 9, REAR + 11.4, 34, ROOF + 6);
  for (let y = 40; y < 112; y += 12) shell.plan('steel', 702, 730, REAR + 9, REAR + 11.4, y, y + 1.1);
  for (const x of [702, 728]) for (const y of [38, 104]) shell.plan('steel', x, x + 2.4, REAR, REAR + 10, y, y + 1);
  // pass-through storage hatches, one on each side [15]
  for (const [x, s] of [[LEFT, -1], [RIGHT, 1]]) {
    const o = { out: [s, 0] };
    shell.plan('trim', x, x + s * 0.8, 506, 542, 32.4, 44, o); shell.plan('skin', x, x + s * 1.4, 508, 540, 33.4, 43, o); shell.plan('steel', x, x + s * 2.6, 520, 528, 35, 36.6);
  }
  const plate = (w) => new THREE.PlaneGeometry(w, w * 0.3125);
  shell.at('name', plate(40), X(LEFT) - 0.25, 78, Z(552), 0, -Math.PI / 2, 0, [-1, 0]); shell.at('name', plate(28), X(798) + 0.25, 76, Z(1062), 0, Math.PI / 2, 0, [1, 0]);
  // fold-out steps
  for (const z of [670, 1163.5]) {
    const kit = new Kit(turn), boxes = [];
    for (const [k, y] of [[0, 20], [1, 10]]) {
      const x0 = X(RIGHT) + k * 10, z0 = Z(z) - 13, z1 = Z(z) + 13;
      kit.box('black', x0, x0 + 10.5, y - 1.4, y, z0, z1); for (const q of [z0, z1 - 1]) kit.box('steel', x0 + 1, x0 + 9.5, 0, y - 1.4, q, q + 1);
      boxes.push(new THREE.Box3(new THREE.Vector3(x0, 0, z0), new THREE.Vector3(x0 + 10.5, y, z1)));
    }
    steps.push({ parts: kit.join(), boxes });
  }
  for (const z of [712, 1122]) { shell.plan('black', RIGHT, RIGHT + 5, z - 5, z + 5, 88, 95); shell.plan('glow', RIGHT + 5, RIGHT + 8, z - 4, z + 4, 89, 94); shell.bar('steel', [X(RIGHT) + 2, 56, Z(z + 2)], [X(RIGHT) + 2, 78, Z(z + 2)], 1, 1); }

  // roof: everything here is out of the way in the open view
  roof.plan('ceiling', LEFT + 2, RIGHT - 2, FRONT + 2, REAR - 2, CEIL, CEIL + 1); roof.plan('roof', LEFT - 1.5, RIGHT + 1.5, FRONT - 1.5, REAR + 1.5, ROOF - 0.6, ROOF + 1.2);
  for (const z of [640, 1010]) { roof.box('white', X(633) - 14, X(633) + 14, ROOF + 1, ROOF + 11, Z(z) - 19, Z(z) + 19, { r: 3.5 }); for (let k = -3; k <= 3; k++) roof.box('black', X(633) - 9, X(633) + 9, ROOF + 10.6, ROOF + 11.1, Z(z) + k * 3 - 0.5, Z(z) + k * 3 + 0.5); }
  for (const [x, z] of [[640, 745], [633, 1190]]) roof.box('white', X(x) - 8, X(x) + 8, ROOF + 1, ROOF + 5, Z(z) - 8, Z(z) + 8, { r: 1.5 });
  roof.at('clear', new THREE.SphereGeometry(11, 24, 8, 0, Math.PI * 2, 0, Math.PI / 2.6), X(704), ROOF - 5, Z(808)); roof.cyl('white', 1.5, 1.5, 7, X(560), ROOF + 4, Z(900));
  awning.cyl('soft', 2.6, 2.6, (1255 - 725) / U, X(RIGHT) + 4, ROOF + 3.6, Z(990), Math.PI / 2); // rolled awning
  for (const z of [725, 1255]) awning.box('black', X(RIGHT), X(RIGHT) + 7, ROOF - 0.5, ROOF + 6.6, Z(z) - 1, Z(z) + 1);
  for (const [x, z] of [[600, 910], [600, 1100], [660, 1180], [560, 1220], [600, 700], [560, 800], [650, 770], [560, 590]]) { roof.cyl('white', 3.4, 3.4, 0.5, X(x), CEIL - 0.2, Z(z)); roof.cyl('glow', 2.6, 2.6, 0.3, X(x), CEIL - 0.5, Z(z)); }

  // ---------------------------------------------------------------- inside
  /** Cupboard fronts on one face of a cabinet: n doors with handles. face: '+x' '-x' '+z' '-z' */
  const fronts = (kit, face, at, a0, a1, y0, y1, n, mat = 'cab') => {
    const s = face[0] === '+' ? 1 : -1, ax = face[1], w = (a1 - a0) / n;
    const put = (m, d0, d1, b0, b1, v0, v1) => (ax === 'x' ? kit.box(m, at + s * d0, at + s * d1, v0, v1, b0, b1) : kit.box(m, b0, b1, v0, v1, at + s * d0, at + s * d1));
    for (let i = 0; i < n; i++) { const b0 = a0 + i * w + 0.35, b1 = a0 + (i + 1) * w - 0.35, h = i % 2 ? b0 + 1.6 : b1 - 2.2, v = y0 > 80 ? y0 + 1.5 : y1 - 7; put(mat, 0, 0.7, b0, b1, y0 + 0.35, y1 - 0.35); put('black', 0.7, 1.5, h, h + 0.6, v, v + 5); }
  };
  // bathroom walls [11] and the media wall [10], floor to ceiling
  const wallTo = (x0, z0, x1, z1, y0 = F) => {
    shell.add('part', new THREE.BoxGeometry(2, CEIL - y0, Math.hypot(X(x1) - X(x0), Z(z1) - Z(z0)) + 1.4), new THREE.Matrix4().makeRotationY(Math.atan2(X(x1) - X(x0), Z(z1) - Z(z0))).setPosition((X(x0) + X(x1)) / 2, (y0 + CEIL) / 2, (Z(z0) + Z(z1)) / 2));
    if (y0 > F) return;
    const n = Math.max(1, Math.round(Math.hypot(x1 - x0, z1 - z0) / 8)), straight = x0 === x1 || z0 === z1;
    if (straight) block(Math.min(x0, x1) - 2, Math.max(x0, x1) + 2, Math.min(z0, z1) - 2, Math.max(z0, z1) + 2, F, CEIL);
    else for (let i = 0; i <= n; i++) { const x = x0 + ((x1 - x0) * i) / n, z = z0 + ((z1 - z0) * i) / n; block(x - 4, x + 4, z - 4, z + 4, F, CEIL); }
  };
  for (const s of [[738, 716, 691, 716], [636, 716, 612, 716], [612, 716, 599, 728], [599, 728, 599, 752], [599, 805, 599, 811], [599, 811, 663, 848], [663, 848, 738, 848]]) wallTo(...s);
  for (const s of [[691, 716, 636, 716], [599, 752, 599, 805], [526, 752, 599, 752]]) wallTo(...s, F + 73); // the dashed lines: doorways
  { // television on the media wall, facing the sofa
    const a = Math.atan2(-37, 64), m = new THREE.Matrix4().makeRotationY(a).setPosition(X(631), F + 46, Z(829.5));
    shell.base = m; shell.box('black', -15, 15, -9, 9, 1.2, 2.8, { r: 0.6 }); shell.box('screen', -14.2, 14.2, -8.2, 8.2, 2.8, 2.9); shell.box('oak', -15.5, 15.5, -15.5, -14, 1, 5.5); shell.base = null;
  }
  // toilet, washstand, corner shower
  shell.plan('white', 603, 614, 731, 757, F + 14, F + 30, { r: 1.5 }); shell.cyl('white', 4.4, 3.6, 14, X(624), F + 7, Z(744));
  { const b = new THREE.CylinderGeometry(1, 0.8, 4, 28), s = new THREE.Matrix4().makeScale(8, 1, 5.7).setPosition(X(627), F + 15, Z(744)), l = new THREE.Matrix4().makeScale(7.9, 0.3, 5.6).setPosition(X(627), F + 17.6, Z(744)); shell.add('white', b, s); shell.add('linen', b, l); }
  block(603, 644, 731, 757, F, F + 30);
  shell.plan('cab', 692, 736, 719, 767, F, F + 32); fronts(shell, '-x', X(692), Z(719), Z(767), F + 3, F + 31, 2); shell.plan('stone', 690, 737, 718, 768, F + 32, F + 33.5);
  shell.at('white', new THREE.TorusGeometry(6, 0.8, 10, 32), X(712), F + 33.8, Z(743), Math.PI / 2); shell.cyl('white', 5.8, 5.8, 0.3, X(712), F + 33.6, Z(743)); shell.cyl('steel', 0.5, 0.5, 7, X(729), F + 37, Z(743)); shell.bar('steel', [X(729), F + 40, Z(743)], [X(718), F + 39, Z(743)], 0.8, 0.8);
  shell.plan('mirror', 736, 736.8, 723, 763, F + 42, F + 66); block(691, 740, 718, 768, F, F + 34);
  const corner = [[666, 801], [701, 772], [737, 772], [737, 846], [666, 846]], pan = new THREE.Shape(corner.map(([x, z]) => new THREE.Vector2(X(x), -Z(z))));
  shell.at('white', new THREE.ExtrudeGeometry(pan, { depth: 4, bevelEnabled: false }), 0, F, 0, -Math.PI / 2);
  for (const [[x0, z0], [x1, z1]] of [[corner[4], corner[0]], [corner[0], corner[1]], [corner[1], corner[2]]]) {
    shell.bar('clear', [X(x0), F + 38, Z(z0)], [X(x1), F + 38, Z(z1)], 0.35, 68); shell.bar('steel', [X(x0), F + 72, Z(z0)], [X(x1), F + 72, Z(z1)], 0.9, 0.9); shell.bar('steel', [X(x0), F + 4.4, Z(z0)], [X(x1), F + 4.4, Z(z1)], 0.9, 0.9);
    shell.box('steel', X(x1) - 0.4, X(x1) + 0.4, F + 4, F + 72, Z(z1) - 0.4, Z(z1) + 0.4);
  }
  shell.cyl('steel', 0.4, 0.4, 26, X(733), F + 56, Z(808)); shell.cyl('steel', 2.4, 1.6, 1, X(724), F + 69, Z(808)); shell.bar('steel', [X(733), F + 69, Z(808)], [X(724), F + 69.4, Z(808)], 0.7, 0.7);
  block(684, 737, 786, 846, F, F + 72); block(666, 684, 801, 846, F, F + 72);

  // pantry [7], refrigerator [6], counter and range [5]
  shell.plan('oak', 675, 737, 850, 876, F, F + 74); fronts(shell, '+z', Z(876), X(675), X(737), F + 3, F + 40, 2, 'oak'); fronts(shell, '+z', Z(876), X(675), X(737), F + 41, F + 73, 2, 'oak'); block(675, 740, 849, 878, F, CEIL);
  shell.plan('steel', 746, 791, 901, 960, F + 1, F + 62, { r: 0.8 }); for (const [y0, y1] of [[F + 2, F + 42], [F + 43, F + 61]]) shell.plan('steel', 743.5, 746.5, 902, 959, y0, y1, { r: 0.6 });
  shell.box('black', X(743.5) - 1.8, X(743.5) - 0.8, F + 22, F + 39, Z(951), Z(953)); shell.box('black', X(743.5) - 1.8, X(743.5) - 0.8, F + 45, F + 55, Z(951), Z(953));
  shell.plan('cab', 743, 791, 900, 961, F + 63, SLIDE_TOP - 1.5); block(743, 796, 899, 962, F, SLIDE_TOP);
  shell.plan('cab', 746, 791, 963, 1028, F, F + 34.5); shell.plan('cab', 746, 791, 1077, 1099, F, F + 34.5); fronts(shell, '-x', X(746), Z(963), Z(1028), F + 4, F + 34, 2); fronts(shell, '-x', X(746), Z(1077), Z(1099), F + 4, F + 34, 1);
  shell.plan('stone', 743, 792, 962, 1028.5, F + 34.5, F + 36); shell.plan('stone', 743, 792, 1076.5, 1100, F + 34.5, F + 36); block(743, 796, 962, 1102, F, F + 36);
  shell.plan('steel', 745, 791, 1029, 1076, F + 1, F + 36.2, { r: 0.4 }); shell.plan('black', 743.6, 745.2, 1032, 1073, F + 7, F + 27); shell.box('steel', X(743.6) - 2, X(743.6) - 1.1, F + 28.2, F + 29.2, Z(1033), Z(1072));
  for (let k = 0; k < 4; k++) shell.cyl('black', 0.8, 0.8, 1.2, X(744), F + 32.8, Z(1036 + k * 11), 0, Math.PI / 2, 12);
  for (const [x, z, r] of [[755, 1053, 3.2], [773, 1041, 3.8], [773, 1065, 3.8]]) { shell.at('black', new THREE.TorusGeometry(r, 0.45, 8, 24), X(x), F + 37, Z(z), Math.PI / 2); shell.cyl('black', r * 0.45, r * 0.5, 0.8, X(x), F + 36.6, Z(z)); for (const a of [0, Math.PI / 2]) shell.at('black', new THREE.BoxGeometry(r * 2.3, 0.4, 0.4), X(x), F + 37.3, Z(z), 0, a); }
  shell.cyl('rust', 4, 3.6, 5, X(773), F + 40, Z(1065)); shell.at('rust', new THREE.SphereGeometry(4, 20, 8, 0, Math.PI * 2, 0, Math.PI / 2.6), X(773), F + 40.9, Z(1065)); shell.cyl('black', 0.7, 0.7, 1, X(773), F + 45, Z(1065)); // a pot
  shell.plan('oak', 760, 763, 1080, 1096, F + 36, F + 48); shell.cyl('clay', 2, 1.6, 3.6, X(778), F + 37.8, Z(1088)); shell.at('leaf', new THREE.IcosahedronGeometry(2.8, 1), X(778), F + 41.6, Z(1088));
  roof.plan('black', 758, 791, 1029, 1076, F + 54, F + 66); fronts(roof, '-x', X(758), Z(1029), Z(1066), F + 55, F + 65.5, 1, 'trim');
  roof.plan('cab', 764, 791, 963, 1028, F + 55.5, SLIDE_TOP - 1.5); fronts(roof, '-x', X(764), Z(963), Z(1028), F + 56, SLIDE_TOP - 2, 2); roof.plan('cab', 764, 791, 1077, 1099, F + 54, SLIDE_TOP - 1.5); fronts(roof, '-x', X(764), Z(1077), Z(1099), F + 54, SLIDE_TOP - 2, 1);

  // island with the kitchen sink [4]
  const half = (grow, y0, h, mat) => {
    const s = new THREE.Shape(), x = X(680) + grow, rx = (680 - 621) / U + grow, rz = (1092 - 936) / 2 / U + grow, cz = -Z(1014);
    s.moveTo(x, cz + rz); s.absellipse(x, cz, rx + grow, rz, Math.PI / 2, Math.PI * 1.5, false); s.lineTo(x, cz + rz);
    s.holes.push(new THREE.Path([[640, 991], [670, 991], [670, 1036], [640, 1036]].map(([a, b]) => new THREE.Vector2(X(a), -Z(b)))));
    shell.at(mat, new THREE.ExtrudeGeometry(s, { depth: h, bevelEnabled: false, curveSegments: 40 }), 0, y0, 0, -Math.PI / 2);
  };
  half(-1, F, 34.5, 'oak'); half(0, F + 34.5, 1.5, 'stone');
  shell.plan('steel', 640, 670, 991, 1036, F + 27, F + 28);
  for (const [a, b, c, d] of [[640, 641, 991, 1036], [669, 670, 991, 1036], [640, 670, 991, 992], [640, 670, 1035, 1036]]) shell.plan('steel', a, b, c, d, F + 28, F + 36.3);
  shell.cyl('steel', 0.6, 0.8, 11, X(634), F + 41.5, Z(1014)); shell.at('steel', new THREE.TorusGeometry(3.2, 0.5, 10, 20, Math.PI), X(634) + 3.2, F + 47, Z(1014)); shell.cyl('steel', 0.5, 0.5, 2, X(634) + 6.4, F + 46, Z(1014));
  fronts(shell, '+x', X(680) - 1, Z(944), Z(1084), F + 4, F + 33, 4, 'oak');
  shell.cyl('linen', 4, 2.4, 2.4, X(655), F + 37.2, Z(962)); for (const [x, z] of [[652, 960], [658, 961], [655, 965]]) shell.at('rust', new THREE.SphereGeometry(1.5, 14, 10), X(x), F + 38.4, Z(z)); // fruit bowl
  block(637, 680, 938, 1090, F, F + 36); block(621, 637, 966, 1062, F, F + 36);

  // sofa, moved forward [9]: built facing +z, then turned to face the kitchen
  sofa.base = new THREE.Matrix4().makeRotationY(Math.PI / 2).setPosition(X(487), F, Z(933.5));
  sofa.box('soft', -31.5, 31.5, 3, 12, -17, 16, { r: 1.6 }); sofa.box('soft', -31.5, 31.5, 8, 31, -17.6, -11, { r: 2 });
  for (const s of [-1, 1]) { sofa.box('soft', s * 25.6, s * 31.8, 6, 23, -17, 16.5, { r: 2.4 }); sofa.box('soft', s * 0.2, s * 25.4, 12, 18.6, -11, 17, { r: 2.4 }); sofa.box('soft', s * 0.6, s * 25, 17.6, 31.5, -12, -5.5, { r: 2.8 }); for (const z of [-14, 13]) sofa.cyl('black', 0.9, 0.7, 3.2, s * 28, 1.6, z); }
  sofa.at('linen', new RoundedBoxGeometry(13, 13, 4.6, 3, 2.2), 17, 24, -3, -0.3, -0.2, 0.08);
  block(448, 526, 864, 1003, F, F + 19); block(448, 464, 864, 1003, F, F + 31);

  // worktable [8]
  shell.plan('oak', 443, 490, 1020, 1166, F + 28.4, F + 30); for (const x of [446, 484]) for (const z of [1023, 1159]) shell.plan('black', x, x + 3.6, z, z + 3.6, F, F + 28.4); shell.plan('black', 447, 449, 1025, 1161, F + 8, F + 10);
  { shell.base = new THREE.Matrix4().makeRotationY(Math.PI / 2 - 0.12).setPosition(X(468), F + 30, Z(1086)); shell.box('steel', -6.5, 6.5, 0, 0.6, -4.5, 4.5); shell.at('steel', new THREE.BoxGeometry(13, 8.6, 0.35), 0, 4.6, -5.8, -0.3); shell.at('black', new THREE.BoxGeometry(12.2, 7.8, 0.1), 0, 4.65, -5.6, -0.3); shell.base = null; }
  shell.cyl('rust', 1.6, 1.4, 3.6, X(480), F + 31.8, Z(1118)); let by = F + 30; for (const [m, h, w] of [['teal', 1.2, 9], ['linen', 1, 8.4], ['rust', 1.5, 7.6]]) { shell.box(m, X(462) - 3, X(462) + 3, by, by + h, Z(1044) - w / 2, Z(1044) + w / 2); by += h; }
  shell.cyl('black', 2.8, 3, 0.8, X(456), F + 30.4, Z(1148)); shell.cyl('black', 0.35, 0.35, 13, X(456), F + 37, Z(1148)); shell.cyl('glow', 2, 4, 4.6, X(456), F + 45, Z(1148));
  block(442, 490, 1020, 1166, F, F + 30);

  // U-shaped rear bench [1] and the table on its four posts [2]
  for (const [x0, x1, z0, z1] of [[530, 736, 1246, 1281], [530, 576, 1196, 1246], [692, 736, 1196, 1246]]) { bench.plan('oak', x0, x1, z0, z1, F, F + 13.6); block(x0, x1, z0, z1, F, F + 18); }
  for (const [x0, x1, z0, z1] of [[530, 576, 1196.5, 1245], [692, 736, 1196.5, 1245], [530, 598, 1245.5, 1281], [599, 668, 1245.5, 1281], [669, 736, 1245.5, 1281]]) bench.plan('soft', x0, x1, z0, z1, F + 13.6, F + 18, { r: 1.5 });
  for (const [x0, x1, z0, z1] of [[530, 539, 1198, 1270], [727, 736, 1198, 1270], [541, 632, 1272, 1281], [634, 725, 1272, 1281]]) bench.plan('soft', x0, x1, z0, z1, F + 18, F + 32, { r: 1.7 });
  bench.at('linen', new RoundedBoxGeometry(12, 12, 4.4, 3, 2), X(568), F + 24, Z(1264), 0.28, 0.35, 0);
  for (const x of [598, 670]) for (const z of [1201, 1230]) { shell.cyl('steel', 1.1, 1.1, 27, X(x), F + 13.5, Z(z)); shell.cyl('steel', 2.6, 2.8, 0.6, X(x), F + 0.3, Z(z)); }
  shell.plan('oak', 588, 680, 1191, 1240, F + 27, F + 28.6, { r: 0.6 }); shell.cyl('clay', 1.5, 1.3, 3.4, X(612), F + 30.3, Z(1212)); shell.cyl('linen', 1.5, 1.3, 3.4, X(652), F + 30.3, Z(1220));
  block(588, 680, 1191, 1240, F, F + 28.6);
  roof.plan('cab', 530, 736, 1254, 1281, F + 61, CEIL); fronts(roof, '-z', Z(1254), X(530), X(736), F + 61.5, CEIL - 0.5, 5); // storage overhead

  // queen bed, 60 × 80 [12], with a cabinet on each side
  bed.plan('oak', 583, 711, 504, 672, F, F + 13); bed.plan('linen', 581, 713, 502, 676, F + 13, F + 23, { r: 3 });
  bed.plan('soft', 579.5, 714.5, 560, 678, F + 15, F + 24.6, { r: 3 }); bed.plan('linen', 579.8, 714.2, 548, 566, F + 17, F + 25.2, { r: 2 });
  for (const x of [614, 680]) bed.at('linen', new RoundedBoxGeometry(25, 6, 15, 4, 2.9), X(x), F + 26, Z(527), 0.22);
  shell.plan('oak', 579, 715, 499, 503, F + 13, F + 44); block(581, 713, 502, 654, F, F + 23);
  for (const [x0, x1, l] of [[530, 578, 552], [716, 736, 726]]) { shell.plan('cab', x0, x1, 502, 553, F, F + 24); fronts(shell, '+z', Z(553), X(x0), X(x1), F + 2, F + 23, 1); shell.plan('oak', x0, x1, 501, 555, F + 24, F + 25.2); block(x0, x1, 500, 555, F, F + 25); shell.cyl('black', 1.8, 2, 0.6, X(l), F + 25.5, Z(520)); shell.cyl('black', 0.3, 0.3, 7, X(l), F + 29, Z(520)); shell.cyl('glow', 1.9, 2.8, 4.4, X(l), F + 33.6, Z(520)); }
  roof.plan('cab', 530, 736, 501, 528, F + 58, CEIL); fronts(roof, '+z', Z(528), X(530), X(736), F + 58.5, CEIL - 0.5, 5);

  // wardrobe slide with mirrored doors [13]
  shell.plan('oak', 485, 518, 607, 736, F, SLIDE_TOP - 1.5);
  for (let i = 0; i < 3; i++) { const z0 = Z(608) + i * 19.4, x = X(518) + (i % 2) * 0.6; shell.box('black', x, x + 0.8, F + 2, SLIDE_TOP - 3, z0, z0 + 19.8); shell.box('mirror', x + 0.8, x + 0.9, F + 3, SLIDE_TOP - 4, z0 + 0.8, z0 + 19); }
  block(483, 522, 605, 737, F, SLIDE_TOP);

  // entry doors: kitchen [3] and bedroom [14]. They swing out and fold back flat, away from slides and windows
  const doors = [[638, 702, 638, 1], [1132, 1195, 1195, -1]].map(([z0, z1, hinge, s]) => {
    const k = new Kit(turn), w = (z1 - z0) / U - 0.6, at = (mat, d0, d1, b0, b1, y0, y1, o) => k.box(mat, d0, d1, y0, y1, Math.min(s * b0, s * b1), Math.max(s * b0, s * b1), o), o = { out: [1, 0] };
    const y0 = F + 0.4, y1 = DOOR_TOP - 0.4, w0 = y0 + 40, w1 = y1 - 7;
    at('skin', -2, 0.3, 0.3, w, y0, w0, o); at('skin', -2, 0.3, 0.3, w, w1, y1, o); at('skin', -2, 0.3, 0.3, 7, w0, w1, o); at('skin', -2, 0.3, w - 7, w, w0, w1, o);
    at('trim', 0.3, 0.8, 6, w - 6, w0 - 1, w0 + 0.6, o); at('trim', 0.3, 0.8, 6, w - 6, w1 - 0.6, w1 + 1, o); at('trim', 0.3, 0.8, 6, 7.4, w0, w1, o); at('trim', 0.3, 0.8, w - 7.4, w - 6, w0, w1, o);
    at('glass', -1, -0.6, 7, w - 7, w0, w1, o); at('rust', 0.3, 0.45, 0.3, w, 45, 50, o); at('teal', 0.3, 0.45, 0.3, w, 51.5, 53, o);
    at('black', 0.3, 1.6, w - 5, w - 1.6, y0 + 32, y0 + 37); at('black', -3.2, -2, w - 5, w - 1.6, y0 + 32, y0 + 37); for (const y of [y0 + 8, y1 - 10]) at('steel', 0, 1.1, -0.4, 1.2, y, y + 3);
    const b = new THREE.Box3(new THREE.Vector3(X(RIGHT) - 2.4, F, Z(z0)), new THREE.Vector3(X(RIGHT), DOOR_TOP, Z(z1)));
    return { parts: k.join(), x: X(RIGHT), z: Z(hinge), swing: s * 2.85, box: b };
  });
  return { shell: shell.join(), roof: roof.join(), sofa: sofa.join(), bench: bench.join(), bed: bed.join(), awning: awning.join(), steps, doors, solids };
}

const built = new Map(); // one set of shapes for each way it can face
const heading = (rot) => ((Math.round((rot || 0) * 1000) % 6283) + 6283) % 6283;

/** variant 1 leaves the roof off, like the drawing. `soft` is the upholstery. */
/** The Mesa's two black steps on their own, with the high one at the back. They stand under a floor `rise` inches up. */
export function buildSteps(rise) {
  const M = materials(), g = new THREE.Group(), k = rise / F;
  const box = (mat, x0, x1, y0, y1, z0, z1) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0), M[mat]);
    m.position.set((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
    m.castShadow = m.receiveShadow = true;
    g.add(m);
  };
  for (const [n, y] of [[0, 20 * k], [1, 10 * k]]) {
    const z = n * 10 - 10.25;
    box('black', -13, 13, y - 1.4, y, z, z + 10.5);
    for (const x of [-13, 12]) box('steel', x, x + 1, 0, y - 1.4, z + 1, z + 9.5);
  }
  return g;
}
export function buildTrailer(p, soft) {
  const q = heading(p.rot), M = materials();
  if (!built.has(q)) built.set(q, construct(p.rot || 0));
  const T = built.get(q), g = new THREE.Group();
  const make = (parts, into) => {
    for (const [mat, geo] of parts) {
      const m = new THREE.Mesh(geo, mat === 'soft' ? soft : M[mat]);
      m.castShadow = !['glass', 'clear', 'name', 'glow'].includes(mat); m.receiveShadow = true;
      into.add(m);
    }
    return into;
  };
  make(T.shell, g);
  const u = g.userData;
  u.roof = make(T.roof, new THREE.Group()); u.parts = {};
  for (const k of ['sofa', 'bench', 'bed']) g.add((u.parts[k] = make(T[k], new THREE.Group())));
  g.add(u.roof);
  g.add((u.awning = make(T.awning, new THREE.Group())), (u.flaps = new THREE.Group()));
  u.steps = T.steps.map((s) => { const o = make(s.parts, new THREE.Group()); g.add(o); return o; });
  u.dock = (state) => dress(u, T, soft, state);
  u.solids = T.solids; u.docked = '';
  u.dock({ steps: [0, 0], awning: true, flaps: [], corners: [] });
  u.doors = T.doors.map((d) => {
    const pivot = make(d.parts, new THREE.Group());
    pivot.position.set(d.x, 0, d.z);
    const door = { pivot, swing: d.swing, box: d.box, open: false, k: 0 };
    pivot.traverse((m) => { m.userData.trailerDoor = door; });
    g.add(pivot);
    return door;
  });
  u.open = p.variant === 1;
  showRoof(g, 0);
  const at = (x, z, y) => new THREE.Vector3(X(x), y, Z(z)), warm = '#ffc98a';
  return {
    group: g, bulbs: [at(752, 712, 91), at(752, 1122, 91)],
    lights: [{ pos: at(610, 1060, CEIL - 26), color: warm, intensity: 13, distance: 6 }, { pos: at(600, 690, CEIL - 24), color: warm, intensity: 8, distance: 4.5 }, { pos: at(650, 768, CEIL - 20), color: warm, intensity: 4, distance: 2.6 }, { pos: at(764, 1122, 91), color: warm, intensity: 5, distance: 5 }],
  };
}
/**
 * Fit a trailer to the racks around it (see dockState). The steps stand on the rack's floor, lower the higher that is, and
 * fold away once it is level with the door. The awning makes room for the rack's roof, and canvas closes the gap between the two.
 */
function dress(u, T, soft, state) {
  const sig = JSON.stringify(state);
  if (u.docked === sig) return;
  u.docked = sig;
  u.solids = [...T.solids];
  u.steps.forEach((o, i) => {
    const up = state.steps[i], k = (F - up) / F;
    o.visible = up < 20;
    o.position.y = up; o.scale.y = Math.max(0.05, k);
    if (o.visible) for (const b of T.steps[i].boxes) u.solids.push(new THREE.Box3(b.min.clone(), b.max.clone().setY(up + b.max.y * k)));
  });
  u.wantAwning = state.awning;
  for (const m of [...u.flaps.children]) { u.flaps.remove(m); m.geometry.dispose(); }
  for (const f of state.flaps) {
    const run = f.to - f.from, drop = f.y1 - f.y0, mid = (f.a + f.b) / 2, m = new THREE.Mesh(new THREE.BoxGeometry(Math.hypot(run, drop), 0.4, f.b - f.a + 1), soft);
    m.position.set((f.from + f.to) / 2, (f.y0 + f.y1) / 2, mid);
    m.rotation.z = Math.atan2(drop, run);
    if (f.along === 'x') { m.position.set(mid, (f.y0 + f.y1) / 2, (f.from + f.to) / 2); m.rotation.set(0, -Math.PI / 2, Math.atan2(drop, run)); }
    m.castShadow = m.receiveShadow = true;
    m.userData.propId = u.propId;
    u.flaps.add(m);
  }
  for (const [a, b, c] of state.corners) {
    const g = new THREE.BufferGeometry(), s = 0.05;
    g.setAttribute('position', new THREE.Float32BufferAttribute([...a, ...b, ...c, ...a, ...c, ...b], 3)); // seen from both sides
    g.setAttribute('uv', new THREE.Float32BufferAttribute([a, b, c, a, c, b].flatMap((p) => [p[0] * s, p[2] * s]), 2));
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, soft);
    m.castShadow = m.receiveShadow = true;
    m.userData.propId = u.propId;
    u.flaps.add(m);
  }
  u.roofOn = undefined; // looked at again on the next frame
}
/** The roof goes away when it is taken off or when you look into the buildings. Mesh by mesh, so outlines follow. */
export function showRoof(g, see) {
  const on = !g.userData.open && see < 0.5;
  if (g.userData.roofOn === on) return;
  g.userData.roofOn = on;
  for (const m of [...g.userData.roof.children, ...g.userData.flaps.children]) m.visible = on;
  for (const m of g.userData.awning.children) m.visible = on && g.userData.wantAwning;
}
export function swingDoors(g, dt) {
  for (const d of g.userData.doors) {
    d.k = THREE.MathUtils.clamp(d.k + (dt / 0.7) * (d.open ? 1 : -1), 0, 1);
    d.pivot.rotation.y = d.k * d.k * (3 - 2 * d.k) * d.swing;
  }
}
/** Places to sit, in the trailer's own space: sofa, bench and the edge of the bed. */
export const TRAILER_SEATS = [
  ...[902, 966].map((z) => ({ x: X(498), y: F + 18.6, z: Z(z), face: Math.PI / 2, part: 'sofa' })),
  ...[565, 633, 702].map((x) => ({ x: X(x), y: F + 18, z: Z(1258), face: Math.PI, part: 'bench' })),
  { x: X(556), y: F + 18, z: Z(1216), face: Math.PI / 2, part: 'bench' }, { x: X(712), y: F + 18, z: Z(1216), face: -Math.PI / 2, part: 'bench' },
  { x: X(590), y: F + 24, z: Z(630), face: -Math.PI / 2, part: 'bed' }, { x: X(647), y: F + 24, z: Z(666), face: 0, part: 'bed' },
];

import * as THREE from 'three';
import { POST, POST_GAUGE, HOLE_START, BEAM_H, BEAM_W, PLY_T, SHEET_L, SHEET_W, PAINTS, levelTop, IN } from './config.js';
import { slotKey } from './design.js';
import { isTea, isRack, frontZ, backZ, lineX, faceOrigin, teaDeckSheets, teaLumber, deckLift, frameOf, turnedBy, STRAIGHT } from './layout.js';
import { hashString } from './rng.js';
import { popUniforms } from './materials.js';
import { markOut, outOf } from './seethrough.js';

// ---------------------------------------------------------------------------
// Geometry accumulator: oriented boxes with custom UVs, vertex colors, pop pivots and pick ranges.
// ---------------------------------------------------------------------------
let CUR_OUT = null; // which way is out, while the sheets of an outside wall are emitted
let CUR_KEY = null; // birth key of the element being emitted (set by StructureBuilder.birth)
let CUR_F = STRAIGHT; // the ground of the building being emitted: turned about where its grid starts
class Accum {
  constructor() { this.pos = []; this.nrm = []; this.uv = []; this.col = []; this.pop = []; this.anim = []; this.out = []; this.idx = []; this.ranges = []; this.vcount = 0; }
  begin(ref) { this._start = this.idx.length / 3; this._ref = ref; this._key = CUR_KEY; }
  end() { const s = this._start, e = this.idx.length / 3; if (e > s && this._ref) this.ranges.push([s, e, this._ref, this._key]); }
  quad(c, n, t1, t2, h1, h2, uvs, color, pop) {
    const b = this.vcount;
    if (CUR_F.a) {
      const dir = (v) => { const q = CUR_F.dir(v.x, v.z); return { x: q[0], y: v.y, z: q[1] }; }, p = CUR_F.out(c.x, c.z);
      c = { x: p[0], y: c.y, z: p[1] }; n = dir(n); t1 = dir(t1); t2 = dir(t2);
    }
    const sg = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
    for (let k = 0; k < 4; k++) {
      const [s1, s2] = sg[k];
      this.pos.push(c.x + t1.x * h1 * s1 + t2.x * h2 * s2, c.y + t1.y * h1 * s1 + t2.y * h2 * s2, c.z + t1.z * h1 * s1 + t2.z * h2 * s2);
      this.nrm.push(n.x, n.y, n.z);
      this.uv.push(uvs[k * 2], uvs[k * 2 + 1]);
      this.col.push(color.r, color.g, color.b);
      this.pop.push(pop[0], pop[1], pop[2], pop[3]);
      this.anim.push(pop[4] || 0, pop[5] || 0, pop[6] || 0);
      this.out.push(CUR_OUT ? CUR_OUT[0] : 0, CUR_OUT ? CUR_OUT[1] : 0);
    }
    this.idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
    this.vcount += 4;
  }
  build(material, opts = {}) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nrm, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setAttribute('aPop', new THREE.Float32BufferAttribute(this.pop, 4));
    g.setAttribute('aAnim', new THREE.Float32BufferAttribute(this.anim, 3));
    g.setAttribute('aOut', new THREE.Float32BufferAttribute(this.out, 2));
    g.setIndex(this.vcount > 65535 ? new THREE.Uint32BufferAttribute(this.idx, 1) : new THREE.Uint16BufferAttribute(this.idx, 1));
    g.computeBoundingSphere();
    g.computeBoundingBox();
    const mesh = new THREE.Mesh(g, material);
    mesh.castShadow = opts.cast !== false;
    mesh.receiveShadow = true;
    if (opts.depth) mesh.customDepthMaterial = opts.depth;
    mesh.userData.ranges = this.ranges;
    mesh.userData.pick = (faceIndex) => {
      const r = this.ranges;
      let lo = 0, hi = r.length - 1;
      while (lo <= hi) {
        const m = (lo + hi) >> 1;
        if (faceIndex < r[m][0]) hi = m - 1; else if (faceIndex >= r[m][1]) lo = m + 1; else return r[m][2];
      }
      return null;
    };
    return mesh;
  }
}

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const AX = V(1, 0, 0), AY = V(0, 1, 0), AZ = V(0, 0, 1);
const WHITE = new THREE.Color(1, 1, 1);
const _n = new THREE.Vector3(), _t1 = new THREE.Vector3(), _t2 = new THREE.Vector3(), _c = new THREE.Vector3();

/**
 * Oriented box. faces: [+x,-x,+y,-y,+z,-z] -> { acc, uv(faceIdx, cornerWorld[], local) } or null to skip.
 * uvFn receives the face index and must return 8 numbers (4 corners in quad order).
 */
function box(c, ax, ay, az, hx, hy, hz, faces, color, pop) {
  const defs = [
    [ax, 1, az, -1, ay, 1, hx, hz, hy],
    [ax, -1, az, 1, ay, 1, hx, hz, hy],
    [ay, 1, ax, 1, az, -1, hy, hx, hz],
    [ay, -1, ax, 1, az, 1, hy, hx, hz],
    [az, 1, ax, 1, ay, 1, hz, hx, hy],
    [az, -1, ax, -1, ay, 1, hz, hx, hy],
  ];
  for (let f = 0; f < 6; f++) {
    const fc = faces[f];
    if (!fc) continue;
    const [n, ns, t1, s1, t2, s2, hn, h1, h2] = defs[f];
    _n.copy(n).multiplyScalar(ns);
    _t1.copy(t1).multiplyScalar(s1);
    _t2.copy(t2).multiplyScalar(s2);
    _c.copy(c).addScaledVector(_n, hn);
    const corners = [];
    const sg = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
    for (const [a, b] of sg) corners.push(V(_c.x + _t1.x * h1 * a + _t2.x * h2 * b, _c.y + _t1.y * h1 * a + _t2.y * h2 * b, _c.z + _t1.z * h1 * a + _t2.z * h2 * b));
    const uvs = fc.uv ? fc.uv(f, corners, h1, h2) : [0, 0, 1, 0, 1, 1, 0, 1];
    fc.acc.quad(_c, _n, _t1, _t2, h1, h2, uvs, fc.color || color, pop);
  }
}

function aabb(x0, y0, z0, x1, y1, z1, faces, color, pop) {
  box(V((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2), AX, AY, AZ, (x1 - x0) / 2, (y1 - y0) / 2, (z1 - z0) / 2, faces, color, pop);
}
const all6 = (fc) => [fc, fc, fc, fc, fc, fc];

// world-space UV helpers
const uvWorld = (fnU, fnV) => (f, cs) => cs.flatMap((p) => [fnU(p), fnV(p)]);

// ---------------------------------------------------------------------------
export class StructureBuilder {
  constructor(design, materials) {
    this.design = design;
    this.M = materials;
    this.group = new THREE.Group();
    this.group.scale.setScalar(IN);
    this.group.name = 'structure';
    this.meshes = [];
    this.doors = [];
    this.births = new Map();
    this.cascade = null; // {origin:{x,z}, t0} for seed reveal
  }

  now() { return popUniforms.uNow.value; }

  /**
   * Birth time + animation for an element. New parts arrive in layers like a real build:
   * uprights grow, then bracing, beams spring on, decks/roofs drop in one by one, then wall sheets tilt up.
   */
  birth(key, own, mode = 0, p1 = 0, p2 = 0) {
    const [wx, wz] = CUR_F.out(own[0], own[2]), pivot = [wx, own[1], wz];
    CUR_KEY = key;
    let b = this.births.get(key);
    if (b === undefined) {
      const kind = key.slice(0, key.indexOf(':'));
      if (this.cascade) {
        const d = Math.hypot(pivot[0] - this.cascade.x, pivot[2] - this.cascade.z) / 12; // feet from centre
        const phase = { post: 0, frame: 0.45, beam: 0.95, deck: 1.7, panel: 2.6 }[kind] || 0;
        const spread = kind === 'deck' ? 0.09 : 0.035; // roofs fall noticeably one after another
        b = this.cascade.t0 + phase + d * spread + (pivot[1] / 12) * (kind === 'deck' ? 0.12 : 0.03);
      } else if (this.firstBuild || this.noPop) b = -100;
      else {
        const phase = { post: 0, frame: 0.12, beam: 0.24, deck: 0.38, panel: 0.5 }[kind] || 0;
        const n = (this._kindCount[kind] = (this._kindCount[kind] || 0) + 1) - 1;
        b = this.now() + phase * Math.min(1, this._newTotal / 4) + Math.min(0.6, n * (kind === 'deck' ? 0.09 : 0.03));
      }
      this.births.set(key, b);
    }
    this._seen.add(key);
    return [pivot[0], pivot[1], pivot[2], b, mode, p1, p2];
  }

  rebuild({ cascade = false } = {}) {
    const d = this.design, M = this.M;
    this.settle();
    if (cascade && cascade !== true) this.cascade = { ...cascade, t0: this.now() + 0.15 }; // a new building next to finished ones
    else if (cascade) {
      this.births.clear();
      const b = d.extents();
      this.cascade = b ? { x: (b.x0 + b.x1) / 2, z: (b.z0 + b.z1) / 2, t0: this.now() + 0.15 } : null;
    }
    this.firstBuild = this.firstBuild === undefined;
    this._seen = new Set();
    this._kindCount = {};
    this._newTotal = this.estimateNew();

    const A = {
      front: new Accum(), side: new Accum(), navy: new Accum(), orange: new Accum(), zinc: new Accum(),
      plyFace: new Accum(), plyEdge: new Accum(), paint: new Accum(), poly: new Accum(),
    };

    // ---------------- posts ----------------
    // one frame per rack row at every beam end; neighbouring bays in the same row hook onto the same frame
    const frames = new Map();
    for (const c of d.cells.values()) {
      if (!isRack(d, c.j)) continue; // open gaps have no steel of their own
      for (const ci of [c.i, c.i + 1]) {
        const k = `${ci},${c.j}`;
        frames.set(k, Math.max(frames.get(k) || 0, c.h));
      }
    }
    const posts = [];
    for (const [k, h] of frames) { const [ci, j] = k.split(',').map(Number); for (const t of [0, 1]) posts.push({ ci, j, h, t }); }
    const hp = POST / 2, g = POST_GAUGE;
    for (const { ci, j, h, t } of posts) {
      const k = `${ci},${j}:${t}`;
      CUR_F = frameOf(d, ci);
      const x = lineX(d, ci), z = t ? backZ(d, j) : frontZ(d, j);
      const ref = { kind: 'post', ci, j };
      const pop = this.birth('post:' + k + ':' + h, [x, 0, z], 2);
      const vY = (p) => (p.y - HOLE_START) / 2 + 0.5;
      const frontFc = { acc: A.front, uv: uvWorld((p) => (p.x - x) / 1.5, vY) };
      const sideFc = { acc: A.side, uv: uvWorld((p) => (p.z - z) / 1.5, vY) };
      const capFc = { acc: A.navy, uv: uvWorld((p) => p.x / 8, (p) => p.z / 8) };
      for (const acc of Object.values(A)) acc.begin(ref);
      // ±Z plates (teardrop faces), ±X plates (round punched)
      aabb(x - hp, 0, z - hp, x + hp, h, z - hp + g, [capFc, capFc, capFc, capFc, frontFc, frontFc], WHITE, pop);
      aabb(x - hp, 0, z + hp - g, x + hp, h, z + hp, [capFc, capFc, capFc, capFc, frontFc, frontFc], WHITE, pop);
      aabb(x - hp, 0, z - hp + g, x - hp + g, h, z + hp - g, [sideFc, sideFc, capFc, capFc, capFc, capFc], WHITE, pop);
      aabb(x + hp - g, 0, z - hp + g, x + hp, h, z + hp - g, [sideFc, sideFc, capFc, capFc, capFc, capFc], WHITE, pop);
      // footplate + anchor bolts, no deeper than the post so racks can stand back to back
      aabb(x - 3.4, 0, z - hp, x + 3.4, 0.3, z + hp, all6(capFc), WHITE, pop);
      const zf = { acc: A.zinc };
      for (const [dx, dz] of [[-2.5, 0], [2.5, 0]]) aabb(x + dx - 0.3, 0.3, z + dz - 0.3, x + dx + 0.3, 0.9, z + dz + 0.3, all6(zf), WHITE, pop);
      for (const acc of Object.values(A)) acc.end();
    }

    // ---------------- frames (bracing) ----------------
    for (const [k, h] of frames) {
      const [ci, j] = k.split(',').map(Number);
      CUR_F = frameOf(d, ci);
      const x = lineX(d, ci), z0 = frontZ(d, j) + hp, z1 = backZ(d, j) - hp;
      const ref = { kind: 'frame', ci, j };
      const pop = this.birth('frame:' + k + ':' + h, [x, 0, (z0 + z1) / 2], 2);
      const fc = { acc: A.navy, uv: uvWorld((p) => p.z / 6, (p) => p.y / 6) };
      A.navy.begin(ref);
      const bw = 0.95, bd = 0.8; // 2 in channel, single struts
      const yb = 6, yt = h - 5;
      aabb(x - bd, yb - bw, z0, x + bd, yb + bw, z1, all6(fc), WHITE, pop);
      aabb(x - bd, yt - bw, z0, x + bd, yt + bw, z1, all6(fc), WHITE, pop);
      const n = Math.max(1, Math.round((yt - yb) / 42));
      // a level rung at every point where two diagonals meet, like the real frames: handy to climb
      for (let s = 1; s < n; s++) { const y = yb + ((yt - yb) * s) / n; aabb(x - bd, y - bw, z0, x + bd, y + bw, z1, all6(fc), WHITE, pop); }
      for (let s = 0; s < n; s++) {
        const ya = yb + ((yt - yb) * s) / n, yb2 = yb + ((yt - yb) * (s + 1)) / n;
        const za = s % 2 === 0 ? z0 : z1, zb = s % 2 === 0 ? z1 : z0;
        const a = V(x, ya, za), b = V(x, yb2, zb);
        const dir = b.clone().sub(a);
        const len = dir.length();
        dir.normalize();
        const side = V(1, 0, 0);
        const up = new THREE.Vector3().crossVectors(side, dir).normalize();
        box(a.clone().add(b).multiplyScalar(0.5), dir, up, side, len / 2, bw * 0.85, bd, all6(fc), WHITE, pop);
      }
      A.navy.end();
    }

    // ---------------- beams + decks ----------------
    const beamSeen = new Set();
    for (const c of d.cells.values()) {
      CUR_F = frameOf(d, c.i);
      const x0 = lineX(d, c.i) + hp, x1 = lineX(d, c.i + 1) - hp;
      c.levels.forEach((lv, li) => {
        const top = levelTop(lv.hole);
        for (const [faceName, zc] of [['front', frontZ(d, c.j)], ['back', backZ(d, c.j)]]) {
          if (!lv[faceName]) continue;
          const bk = `${c.i}:${isTea(d) ? (faceName === 'front' ? c.j : c.j + 1) : c.j + faceName}:${lv.hole}`;
          if (beamSeen.has(bk)) continue;
          beamSeen.add(bk);
          const ref = { kind: 'beam', i: c.i, j: c.j, li, face: faceName };
          const pop = this.birth('beam:' + bk, [(x0 + x1) / 2, top - BEAM_H / 2, zc]);
          const fc = { acc: A.orange, uv: uvWorld((p) => p.x / 8, (p) => (p.y + p.z) / 8) };
          A.orange.begin(ref); A.zinc.begin(ref);
          // step beam body + step ledge
          aabb(x0, top - BEAM_H, zc - BEAM_W / 2, x1, top - 0.6, zc + BEAM_W / 2, all6(fc), WHITE, pop);
          const ledgeZ = faceName === 'front' ? 1 : -1;
          aabb(x0, top - 0.6, zc - BEAM_W / 2 + (ledgeZ > 0 ? 0 : 0.7), x1, top, zc + BEAM_W / 2 - (ledgeZ > 0 ? 0.7 : 0), all6(fc), WHITE, pop);
          // connector plates on both posts (front/back faces of uprights)
          for (const sgn of [1, -1]) {
            const px = lineX(d, sgn > 0 ? c.i : c.i + 1);
            for (const zs of [-1, 1]) {
              const zz = zc + zs * (hp + 0.08);
              aabb(px - 1.5 * (sgn > 0 ? 0 : 1) + (sgn > 0 ? 0 : 0), top - BEAM_H - 0.8, zz - 0.08, px + (sgn > 0 ? 1.5 : 0), top + 0.4, zz + 0.08, all6(fc), WHITE, pop);
              // rivet heads
              for (let r = 0; r < 3; r++) {
                const ry = top - BEAM_H + 0.4 + r * 1.6;
                const rx = px + sgn * 0.75;
                aabb(rx - 0.18, ry - 0.18, zz + zs * 0.08, rx + 0.18, ry + 0.18, zz + zs * 0.22, all6({ acc: A.zinc }), WHITE, pop);
              }
            }
          }
          A.orange.end(); A.zinc.end();
        }
        if (!isTea(d) && lv.deck && lv.front && lv.back) {
          const zm = (frontZ(d, c.j) + backZ(d, c.j)) / 2;
          const ref = { kind: 'deck', i: c.i, j: c.j, li };
          const key = `deck:${c.i},${c.j}:${lv.hole}`;
          const pop = this.birth(key, [(x0 + x1) / 2, top, zm], 1, top);
          this.sheet(A, ref, key, (x0 + x1) / 2, top + PLY_T / 2, zm, 'deck', SHEET_L, SHEET_W, this.deckColor(key), pop);
        }
      });
    }

    if (isTea(d)) {
      for (const s of teaDeckSheets(d)) {
        CUR_F = frameOf(d, s.i);
        const pop = this.birth(s.key, [s.x, s.top, s.z], 1, s.top);
        this.sheet(A, { kind: 'deck', i: s.i, j: s.j, li: s.li }, s.key, s.x, s.top + deckLift(s), s.z, 'deck', s.w, s.h, this.deckColor(s.key), pop);
      }
      const tint = new THREE.Color(1.5, 1.08, 0.62); // golden pine, so they stand out from the plywood
      for (const q of teaLumber(d)) {
        CUR_F = frameOf(d, q.i);
        const g = Math.abs(Math.round(q.x) * 7 + Math.round(q.z0 / 24) * 13 + (q.sister ? 5 : 0)) % 10; // each stick shows another strip of grain, drawn out straight along it
        const fc = { acc: A.plyFace, uv: uvWorld((p) => 0.07 + g * 0.035 + (p.x - q.x + p.y - q.top) / 70, (p) => g * 0.07 + (p.z - q.z0) / 480) };
        for (const r of q.parts) { // one board, but a click on it means the row it was clicked in
          const pop = this.birth(`beam:joist:${q.i},${r.j}:${Math.round(q.x * 2)}:${Math.round(r.z0)}:${q.top}`, [q.x, q.top, (r.z0 + r.z1) / 2]);
          A.plyFace.begin({ kind: 'deck', i: q.i, j: r.j, li: r.li });
          aabb(q.x - 0.75, q.top - 3.5, r.z0 + (r.z0 === q.z0 ? 0.04 : 0), q.x + 0.75, q.top, r.z1, all6(fc), tint, pop);
          A.plyFace.end();
        }
        if (q.sister) for (const s of [-1, 1]) for (const [u, v] of [[5, 0.9], [5, 2.6], [17, 0.9], [17, 2.6]]) { // the screws, half on each board
          const z = (q.z0 + q.z1) / 2 + s * u, side = Math.sign(q.x - lineX(d, q.i) - d.span / 2) > 0 && q.x > lineX(d, q.i) + d.span - 3 ? -1 : 1, x = q.x + side * 0.75;
          A.zinc.begin(); aabb(x - 0.06, q.top - v - 0.2, z - 0.2, x + 0.06, q.top - v + 0.2, z + 0.2, all6({ acc: A.zinc }), WHITE, this.birth(`beam:joist:${q.i},${q.parts[0].j}:${Math.round(q.x * 2)}:${Math.round(q.parts[0].z0)}:${q.top}`, [q.x, q.top, z])); A.zinc.end();
        }
      }
    }

    // ---------------- wall panels / windows / doors ----------------
    const liveDoors = new Set();
    this.sheets = new Map(); // where every wall sheet ended up, for painting on
    for (const p of d.panels.values()) {
      const F = (CUR_F = frameOf(d, p.a));
      const slots = d.faceSlots(p.axis, p.a, p.b);
      const s = slots.find((q) => q.col === p.col && q.tier === p.tier);
      if (!s) continue;
      const key = slotKey(p.axis, p.a, p.b, p.col, p.tier);
      const ref = { kind: 'panel', key };
      const off = p.side * (hp + 0.35 + PLY_T / 2 + s.layer * (PLY_T + 0.05));
      const fo = faceOrigin(d, p.axis, p.a, p.b, p.side);
      let cx, cz, plane;
      if (p.axis === 'z') { cx = fo.x + s.u + s.w / 2; cz = fo.z + off; plane = 'z'; }
      else { cx = fo.x + off; cz = fo.z + s.u + s.w / 2; plane = 'x'; }
      const cy = s.v + s.h / 2 + 0.25;
      // over a raised floor a doorway starts at the floor; what was sawn off closes the wall below it
      const [n0, q0] = d.faceCells(p.axis, p.a, p.b), home = !n0 !== !q0 ? n0 || q0 : null, fl = home && (p.type === 'door' || p.type === 'open') && !p.tier && home.levels.find((l) => d.isFloor(home, l));
      const lift = fl && d.surface(home, fl) > 16 ? d.surface(home, fl) + 0.4 : 0;
      if (lift) {
        const way = outOf(p.axis, n0, q0), col = PAINTS.find((q) => q.id === p.paint);
        CUR_OUT = way && F.dir(...way);
        this.sheet(A, ref, key, cx, (lift - 0.6) / 2 + 0.25, cz, plane, s.w, lift - 0.6, col && col.color ? col.color : null, this.birth('skirt:' + key + ':' + p.side, [cx, s.v, cz], 3, (plane === 'z' ? 0 : Math.PI / 2) + F.a, p.side));
      }
      if (p.type === 'open') continue;
      const way = outOf(p.axis, ...d.faceCells(p.axis, p.a, p.b)), out = way && F.dir(...way);
      if (p.type === 'wall') this.sheets.set(key, { cx, cy, cz, plane, w: s.w, h: s.h, out, f: F });
      if (p.type === 'door') {
        liveDoors.add(key); this.ensureDoor(p, key, cx, cy + lift / 2, cz, plane, { ...s, h: s.h - lift }, lift > 0);
        this.doors.find((q) => q.key === key).pivot.traverse((o) => o.isMesh && markOut(o.geometry, out));
        continue;
      }
      CUR_OUT = out;
      const pop = this.birth('panel:' + key + ':' + p.type + ':' + p.side, [cx, s.v, cz], 3, (plane === 'z' ? 0 : Math.PI / 2) + F.a, p.side);
      if (p.type === 'window') {
        this.sheet(A, ref, key, cx, cy, cz, plane, s.w, s.h, 'poly', pop);
        // battens holding the twin-wall
        const fc = { acc: A.plyEdge, uv: uvWorld((q) => (q.x + q.z) / 24, (q) => q.y / 24) };
        A.plyEdge.begin(ref);
        const t = 1.5, ex = p.side * 0.9;
        if (plane === 'z') {
          aabb(cx - s.w / 2, s.v + 0.25, cz + ex - 0.6, cx + s.w / 2, s.v + 0.25 + t, cz + ex + 0.6, all6(fc), WHITE, pop);
          aabb(cx - s.w / 2, s.v + s.h - t, cz + ex - 0.6, cx + s.w / 2, s.v + s.h, cz + ex + 0.6, all6(fc), WHITE, pop);
        } else {
          aabb(cx + ex - 0.6, s.v + 0.25, cz - s.w / 2, cx + ex + 0.6, s.v + 0.25 + t, cz + s.w / 2, all6(fc), WHITE, pop);
          aabb(cx + ex - 0.6, s.v + s.h - t, cz - s.w / 2, cx + ex + 0.6, s.v + s.h, cz + s.w / 2, all6(fc), WHITE, pop);
        }
        A.plyEdge.end();
      } else {
        const paint = PAINTS.find((q) => q.id === p.paint);
        this.sheet(A, ref, key, cx, cy, cz, plane, s.w, s.h, paint && paint.color ? paint.color : null, pop, s.orient === 'h');
      }
    }
    CUR_OUT = null; CUR_F = STRAIGHT;
    // remove stale doors
    this.doors = this.doors.filter((dr) => {
      if (liveDoors.has(dr.key)) return true;
      this.group.remove(dr.pivot);
      dr.pivot.traverse((o) => o.geometry && o.geometry.dispose());
      return false;
    });

    // ---------------- removed parts dissolve away instead of vanishing ----------------
    if (!this.noPop && !this.cascade && !this.firstBuild) {
      const gone = new Set();
      for (const k of this.births.keys()) if (!this._seen.has(k)) gone.add(k);
      if (gone.size) for (const m of this.meshes) this.spawnGhost(m, gone);
    }
    // ---------------- swap meshes ----------------
    for (const m of this.meshes) { this.group.remove(m); m.geometry.dispose(); }
    this.meshes = [
      A.front.build(M.uprightFront, { depth: M.depthTear }),
      A.side.build(M.uprightSide, { depth: M.depthRound }),
      A.navy.build(M.navy, { depth: M.depthPlain }),
      A.orange.build(M.orange, { depth: M.depthPlain }),
      A.zinc.build(M.zinc, { depth: M.depthPlain }),
      A.plyFace.build(M.plyFace, { depth: M.depthPlain }),
      A.plyEdge.build(M.plyEdge, { depth: M.depthPlain }),
      A.paint.build(M.paint, { depth: M.depthPlain }),
      A.poly.build(M.poly, { cast: false }),
    ];
    this.meshes[8].renderOrder = 2;
    for (const m of this.meshes) { m.userData.pickable = true; this.group.add(m); }
    // forget births of things that no longer exist
    for (const k of this.births.keys()) if (!this._seen.has(k)) this.births.delete(k);
    this.cascade = null;
    let mx = 0; for (const v of this.births.values()) if (v > mx) mx = v; this.lastCascadeEnd = mx;
  }

  deckColor(key) { const q = PAINTS.find((p) => p.id === this.design.deckPaint.get(key)); return (q && q.color) || null; }
  /** Rough count of elements this rebuild will add (drives how spread out the layered arrival is). */
  estimateNew() {
    if (this.firstBuild || this.cascade || this.noPop) return 0;
    const d = this.design;
    let n = 0;
    for (const c of d.cells.values()) if (!this.births.has('frame:' + c.i + ',' + c.j + ':' + c.h)) n += 4;
    return n; // only new bays get the full layered sequence; a single sheet or deck appears at once
  }

  /** Copy the triangles of removed elements into a short-lived mesh that plays the dissolve-out. */
  spawnGhost(mesh, gone) {
    const ranges = mesh.userData.ranges || [];
    const src = mesh.geometry, idx = src.index.array;
    const names = ['position', 'normal', 'uv', 'color', 'aPop', 'aAnim', 'aOut'];
    const out = Object.fromEntries(names.map((n) => [n, []]));
    const now = this.now();
    for (const [s, e, , key] of ranges) {
      if (!gone.has(key)) continue;
      for (let t = s; t < e; t++) for (let c = 0; c < 3; c++) {
        const v = idx[t * 3 + c];
        for (const n of names) {
          const a = src.attributes[n], sz = a.itemSize;
          for (let q = 0; q < sz; q++) out[n].push(a.array[v * sz + q]);
        }
        const L = out.aPop.length; out.aPop[L - 1] = now;
        const LA = out.aAnim.length; out.aAnim[LA - 3] = 9;
      }
    }
    if (!out.position.length) return;
    const g = new THREE.BufferGeometry();
    for (const n of names) g.setAttribute(n, new THREE.Float32BufferAttribute(out[n], src.attributes[n].itemSize));
    g.computeBoundingSphere();
    const ghost = new THREE.Mesh(g, mesh.material);
    ghost.customDepthMaterial = mesh.customDepthMaterial;
    ghost.castShadow = mesh.castShadow;
    ghost.renderOrder = mesh.renderOrder;
    this.group.add(ghost);
    (this.ghosts = this.ghosts || []).push({ mesh: ghost, until: now + 0.6 });
  }

  /** A 4x8 (or given) sheet. plane: 'deck' (lying, length along X), 'z' (wall in XY plane), 'x' (wall in ZY plane). */
  sheet(A, ref, key, cx, cy, cz, plane, w, h, paint, pop, horizontal = false) {
    const hsh = hashString(key);
    const half = (hsh & 1) * 0.5, fu = (hsh >> 1) & 1, fv = (hsh >> 2) & 1;
    const tint = 0.9 + ((hsh >> 3) % 100) / 100 * 0.16;
    let color = new THREE.Color(tint, tint * (0.98 + ((hsh >> 9) % 10) / 300), tint * 0.97);
    let faceAcc = A.plyFace;
    if (paint === 'poly') { faceAcc = A.poly; color = WHITE; }
    else if (paint) {
      faceAcc = A.paint;
      color = new THREE.Color(paint);
      const j = 0.94 + ((hsh >> 4) % 10) / 100;
      color.multiplyScalar(j);
    }
    // local axes: a = along sheet width, b = along sheet length, n = thickness
    let ax, ay, az, hx, hy, hz;
    if (plane === 'deck') { ax = AX; ay = AY; az = AZ; hx = w / 2; hy = PLY_T / 2; hz = h / 2; }
    else if (plane === 'z') { ax = AX; ay = AY; az = AZ; hx = w / 2; hy = h / 2; hz = PLY_T / 2; }
    else { ax = AZ; ay = AY; az = V(-1, 0, 0); hx = w / 2; hy = h / 2; hz = PLY_T / 2; }
    const sheetUV = (f, cs, h1, h2) => {
      // map the large face onto one sheet of the atlas: short side → u (0..0.5), long side → v
      const uvs = [];
      const sg = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
      const longFirst = h1 > h2; // t1 is long axis
      for (const [a, b] of sg) {
        let s = (longFirst ? b : a) * 0.5 + 0.5, t = (longFirst ? a : b) * 0.5 + 0.5;
        if (fu) s = 1 - s; if (fv) t = 1 - t;
        uvs.push(half + s * 0.5, t);
      }
      return uvs;
    };
    const edgeUV = (f, cs, h1, h2) => {
      const L = Math.max(h1, h2) * 2 / 24;
      const longFirst = h1 > h2;
      const sg = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
      return sg.flatMap(([a, b]) => longFirst ? [(a * 0.5 + 0.5) * L, b * 0.5 + 0.5] : [(b * 0.5 + 0.5) * L, a * 0.5 + 0.5]);
    };
    const face = { acc: faceAcc, uv: sheetUV, color };
    const edge = paint === 'poly' ? { acc: A.poly, uv: edgeUV, color } : { acc: A.plyEdge, uv: edgeUV, color };
    let faces;
    if (plane === 'deck') faces = [edge, edge, face, face, edge, edge];
    else faces = [edge, edge, edge, edge, face, face];
    faceAcc.begin(ref); edge.acc.begin(ref);
    box(V(cx, cy, cz), ax, ay, az, hx, hy, hz, faces, color, pop);
    faceAcc.end(); edge.acc.end();
  }

  /** A door swings out over the ground, but `inward` over a raised floor, clear of the steps. */
  ensureDoor(p, key, cx, cy, cz, plane, s, inward = false) {
    let dr = this.doors.find((q) => q.key === key);
    const F = CUR_F, sig = `${cx}|${cy}|${cz}|${p.side}|${p.paint}|${F.a}|${inward}`;
    if (dr && dr.sig === sig) return;
    if (dr) { this.group.remove(dr.pivot); this.doors = this.doors.filter((q) => q !== dr); }
    CUR_F = STRAIGHT; // a door is made at its hinge and stands turned as a whole
    const A = { plyFace: new Accum(), plyEdge: new Accum(), paint: new Accum(), poly: new Accum(), zinc: new Accum() };
    const ref = { kind: 'door', key };
    const paint = PAINTS.find((q) => q.id === p.paint);
    const pop = [0, -s.h / 2, 0, -100];
    this.sheet(A, ref, key, s.w / 2, 0, 0, 'z', s.w - 0.5, s.h - 1, paint && paint.color ? paint.color : null, pop);
    // rails of lumber on both faces, so it reads as a door between plywood walls
    const lumber = all6({ acc: A.plyEdge, uv: uvWorld((q) => (q.x + q.z) / 24, (q) => q.y / 24) }), up = all6({ acc: A.plyEdge, uv: uvWorld((q) => q.y / 24, (q) => (q.x + q.z) / 24) }), T = PLY_T / 2, hw = s.w - 0.5, top = s.h / 2 - 0.5, W = 3.5;
    A.plyEdge.begin(ref);
    for (const f of [-1, 1]) {
      const z0 = f > 0 ? T : -T - 0.6, z1 = z0 + 0.6;
      for (const x of [0.25, hw + 0.25 - W]) aabb(x, -top, z0, x + W, top, z1, up, WHITE, pop);
      for (const y of [-top, -W / 2 - 6, top - W]) aabb(0.25 + W, y, z0, hw + 0.25 - W, y + W, z1, lumber, WHITE, pop);
    }
    A.plyEdge.end();
    // handle + hinges
    A.zinc.begin(ref);
    aabb(s.w - 3, -3, T + 0.6, s.w - 1.8, 3, T + 2.4, all6({ acc: A.zinc }), WHITE, pop);
    aabb(s.w - 3, -3, -T - 2.4, s.w - 1.8, 3, -T - 0.6, all6({ acc: A.zinc }), WHITE, pop);
    for (const hy of [-s.h / 2 + 10, s.h / 2 - 10]) aabb(-0.3, hy - 2, -0.6, 1.2, hy + 2, 0.6, all6({ acc: A.zinc }), WHITE, pop);
    A.zinc.end();
    const pivot = new THREE.Group();
    const inner = new THREE.Group();
    pivot.add(inner);
    const M = this.M;
    for (const [acc, mat] of [[A.plyFace, M.plyFace], [A.plyEdge, M.plyEdge], [A.paint, M.paint], [A.zinc, M.zinc]]) {
      if (!acc.vcount) continue;
      const m = acc.build(mat, { depth: M.depthPlain });
      m.userData.pickable = true;
      inner.add(m);
    }
    // hinge on the left edge of the slot
    if (plane === 'z') { pivot.position.set(cx - s.w / 2, cy, cz); }
    else { pivot.position.set(cx, cy, cz + s.w / 2); pivot.rotation.y = Math.PI / 2; }
    [pivot.position.x, pivot.position.z] = F.out(pivot.position.x, pivot.position.z); pivot.rotation.y += F.a;
    pivot.userData.turn = F.a;
    pivot.userData.baseRot = pivot.rotation.y;
    const prevAngle = dr ? dr.angle : 0;
    dr = { key, sig, pivot, angle: prevAngle, target: dr ? dr.target : 0, side: inward ? -p.side : p.side, born: this.now() };
    this.doors.push(dr);
    this.group.add(pivot);
  }

  toggleDoor(key) {
    const dr = this.doors.find((q) => q.key === key);
    if (!dr) return false;
    dr.target = dr.target ? 0 : 1;
    return dr.target ? 'open' : 'close';
  }

  update(dt) {
    if (this.ghosts && this.ghosts.length) {
      const now = this.now();
      this.ghosts = this.ghosts.filter((g) => {
        if (now < g.until) return true;
        this.group.remove(g.mesh); g.mesh.geometry.dispose();
        return false;
      });
    }
    for (const dr of this.doors) {
      dr.angle += (dr.target - dr.angle) * Math.min(1, dt * 5);
      const swing = -dr.side * dr.angle * 1.75;
      dr.pivot.rotation.y = dr.pivot.userData.baseRot + swing;
      const t = Math.min(1, Math.max(0, (this.now() - dr.born) / 0.5));
      dr.pivot.scale.set(1, t < 1 ? 1 - Math.pow(1 - t, 3) : 1, 1);
    }
  }

  /**
   * Take some parts out of the merged meshes into a group that can slide over the ground. Any rebuild puts everything back
   * where the design says it is, so always finish with one.
   */
  lift(has) {
    const part = new THREE.Group();
    for (const m of this.meshes) {
      const idx = m.geometry.index, stay = [], go = [];
      for (const [s, e, ref] of m.userData.ranges) { const to = has(ref) ? go : stay; for (let i = s * 3; i < e * 3; i++) to.push(idx.getX(i)); }
      if (!go.length) continue;
      const g = new THREE.BufferGeometry();
      for (const [n, a] of Object.entries(m.geometry.attributes)) g.setAttribute(n, a);
      g.setIndex(go); g.computeBoundingSphere();
      m.geometry.setIndex(stay);
      const q = new THREE.Mesh(g, m.material);
      q.castShadow = m.castShadow; q.receiveShadow = true; q.renderOrder = m.renderOrder; q.customDepthMaterial = m.customDepthMaterial;
      part.add(q);
    }
    for (const dr of this.doors) if (has({ kind: 'panel', key: dr.key })) part.add(dr.pivot);
    this.group.add(part);
    this.lifted = part;
    return part;
  }
  settle() {
    if (!this.lifted) return;
    for (const dr of this.doors) if (dr.pivot.parent === this.lifted) this.group.add(dr.pivot);
    this.group.remove(this.lifted);
    this.lifted = null; // the geometry shares its data with meshes that the rebuild throws away
  }

  /** The ground a part stands on: that of its building. */
  frameOfRef(ref) { return frameOf(this.design, ref.key ? +ref.key.split('|')[1] : ref.ci !== undefined ? ref.ci : ref.i); }
  /** Where a door is, as a box on ground turned with its building. */
  doorBox(dr) {
    const p = dr.pivot, a = p.userData.turn, box = new THREE.Box3();
    if (!a) return box.setFromObject(p);
    p.rotation.y -= a; p.updateWorldMatrix(true, true); box.setFromObject(p); p.rotation.y += a; p.updateWorldMatrix(true, true);
    box.f = turnedBy(p.position.x, p.position.z, a);
    return box;
  }
  /** Bounding box (inches) of every placed element, by element key. Measured on its building's own ground, `f`. */
  elementBoxes() {
    if (this._boxesFor === this.meshes) return this._boxes;
    const out = new Map(), v = new THREE.Vector3();
    for (const m of this.meshes) {
      const pos = m.geometry.attributes.position, idx = m.geometry.index;
      for (const [s, e, ref, key] of m.userData.ranges) {
        let it = out.get(key);
        if (!it) out.set(key, (it = { ref, box: new THREE.Box3(), f: this.frameOfRef(ref) }));
        for (let i = s * 3; i < e * 3; i++) {
          v.fromBufferAttribute(pos, idx.getX(i));
          if (it.f.a) [v.x, v.z] = it.f.back(v.x, v.z);
          it.box.expandByPoint(v);
        }
        it.box.f = it.f;
      }
    }
    this._boxes = out; this._boxesFor = this.meshes;
    return out;
  }
  keyAt(mesh, face) {
    const r = (mesh.userData.ranges || []).find(([s, e]) => face >= s && face < e);
    return r ? r[3] : null;
  }

  pickables() {
    const out = [...this.meshes];
    for (const dr of this.doors) dr.pivot.traverse((o) => o.isMesh && out.push(o));
    return out;
  }
}

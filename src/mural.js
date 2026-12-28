import * as THREE from 'three';
import { IN, PLY_T } from './config.js';
import { patchSeeThrough, markOut } from './seethrough.js';

/**
 * Free painting on wall sheets. Every sheet face keeps its own brush strokes ("panel key|side"), in quarter inches from
 * the sheet's lower corner, so a mural is part of the design: it saves, undoes and moves with the sheet.
 */
const RES = 8, Q = 4; // canvas pixels per inch, stored steps per inch

export class MuralLayer {
  constructor(design, builder) {
    this.design = design; this.builder = builder;
    this.group = new THREE.Group(); this.group.scale.setScalar(IN); this.group.name = 'murals';
    this.items = new Map();
    this.showAt = 0;
  }
  rebuild() {
    const d = this.design, sheets = this.builder.sheets;
    for (const [key, strokes] of [...d.murals]) {
      const k = key.slice(0, key.lastIndexOf('|')), p = d.panels.get(k);
      if (!p || p.type !== 'wall' || !strokes.length) { d.murals.delete(key); continue; }
      const s = sheets.get(k);
      if (!s) continue;
      const place = `${s.cx},${s.cy},${s.cz},${s.plane},${s.w},${s.h},${s.f.a}`, it = this.items.get(key);
      if (it) markOut(it.mesh.geometry, s.out);
      if (it && it.place === place && it.strokes === strokes) continue;
      if (it) this.drop(key);
      this.make(key, s, place, strokes);
    }
    for (const key of [...this.items.keys()]) if (!d.murals.has(key)) this.drop(key);
  }
  make(key, s, place, strokes) {
    const f = key.endsWith('|-1') ? -1 : 1, c = document.createElement('canvas');
    c.width = Math.round(s.w * RES); c.height = Math.round(s.h * RES);
    const map = new THREE.CanvasTexture(c); map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 8;
    const off = f * (PLY_T / 2 + 0.06), pos = [], nrm = [];
    for (const [u, v] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      if (s.plane === 'z') { pos.push(s.cx + (u * s.w) / 2, s.cy + (v * s.h) / 2, s.cz + off); nrm.push(0, 0, f); }
      else { pos.push(s.cx + off, s.cy + (v * s.h) / 2, s.cz + (u * s.w) / 2); nrm.push(f, 0, 0); }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2));
    g.setIndex((s.plane === 'z') === f > 0 ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2]);
    markOut(g, s.out);
    const mesh = new THREE.Mesh(g, patchSeeThrough(new THREE.MeshStandardMaterial({ map, transparent: true, roughness: 0.75, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 })));
    const [x, z] = s.f.out(0, 0); // the sheet is described on its building's own ground
    mesh.position.set(x, 0, z); mesh.rotation.y = s.f.a;
    mesh.receiveShadow = true; mesh.renderOrder = 1;
    this.group.add(mesh);
    const it = { mesh, map, ctx: c.getContext('2d'), place, strokes, H: s.h };
    this.items.set(key, it);
    for (const [color, size, pts] of strokes) this.draw(it, color, size, pts.map((v) => v / Q));
    return it;
  }
  draw(it, color, size, p) {
    const g = it.ctx;
    g.globalCompositeOperation = color ? 'source-over' : 'destination-out';
    g.strokeStyle = color || '#000'; g.lineWidth = size * RES; g.lineCap = g.lineJoin = 'round';
    g.beginPath(); g.moveTo(p[0] * RES, (it.H - p[1]) * RES);
    if (p.length === 2) g.lineTo(p[0] * RES + 0.01, (it.H - p[1]) * RES);
    for (let i = 2; i < p.length; i += 2) g.lineTo(p[i] * RES, (it.H - p[i + 1]) * RES);
    g.stroke();
    it.map.needsUpdate = true;
  }
  drop(key) { const it = this.items.get(key); this.group.remove(it.mesh); it.mesh.geometry.dispose(); it.mesh.material.dispose(); it.map.dispose(); this.items.delete(key); }

  /**
   * One brush movement from a to b, in wall coordinates [along, up], on the wall plane `at` = { plane, c, f, turn }.
   * Every sheet the brush touches gets its share, so strokes run across the seams. `open` remembers unfinished strokes.
   */
  dab(at, a, b, color, size, open) {
    const d = this.design, r = size / 2;
    let hit = false;
    for (const [k, s] of this.builder.sheets) {
      if (s.plane !== at.plane || Math.abs((s.plane === 'z' ? s.cz : s.cx) - at.c) > 2 || s.f.a !== at.turn.a || (s.f.a && (s.f.x !== at.turn.x || s.f.z !== at.turn.z))) continue;
      const u0 = (s.plane === 'z' ? s.cx : s.cz) - s.w / 2, v0 = s.cy - s.h / 2;
      if (Math.max(a[0], b[0]) + r < u0 || Math.min(a[0], b[0]) - r > u0 + s.w || Math.max(a[1], b[1]) + r < v0 || Math.min(a[1], b[1]) - r > v0 + s.h) { open.delete(k); continue; }
      const key = `${k}|${at.f}`, q = (p) => [Math.round((p[0] - u0) * Q), Math.round((p[1] - v0) * Q)], A = q(a), B = q(b);
      if (!color && !d.murals.has(key)) continue; // nothing here to rub out
      if (!d.murals.has(key)) d.murals.set(key, []);
      const strokes = d.murals.get(key);
      let st = open.get(k);
      if (!st) { st = [color, size, A]; strokes.push(st); open.set(k, st); }
      if (B[0] !== st[2][st[2].length - 2] || B[1] !== st[2][st[2].length - 1]) st[2].push(...B);
      const it = this.items.get(key);
      if (it) this.draw(it, color, size, [...A, ...B].map((v) => v / Q));
      else this.make(key, s, `${s.cx},${s.cy},${s.cz},${s.plane},${s.w},${s.h},${s.f.a}`, strokes);
      hit = true;
    }
    return hit;
  }
  update() { this.group.visible = this.visible !== false && performance.now() / 1000 > this.showAt; }
}

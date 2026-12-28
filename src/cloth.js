import * as THREE from 'three';
import { patchSeeThrough, markOut, outOf } from './seethrough.js';
import { IN, POST } from './config.js';
import { clothSpot, frameOf } from './layout.js';
import { popUniforms } from './materials.js';
import { hashString } from './rng.js';

/** Colourful fabric on the racks: sleeves around the end frames, curtains under the beams and cloth under the ceiling. */
export const PATTERNS = ['Plain', 'Stripes', 'Block print', 'Zigzag'];
const TILE = 24; // inches of cloth per pattern repeat
const HP = POST / 2, SNUG = 0.32; // snug = as close to the steel as it goes, inside any plywood screwed to the posts

// ---------------------------------------------------------------- cloth materials
const mats = new Map();
function patternMap(M, hex, pattern) {
  const S = 512, c = document.createElement('canvas'); c.width = c.height = S;
  const g = c.getContext('2d'), base = new THREE.Color(hex), hsl = base.getHSL({});
  const css = (q) => '#' + q.getHexString();
  const mix = (to, k) => css(base.clone().lerp(new THREE.Color(to), k));
  const pale = mix('#fff1d6', 0.78), deep = mix('#2a1420', 0.45);
  const pop = css(new THREE.Color().setHSL((hsl.h + 0.09) % 1, Math.min(0.75, hsl.s + 0.1), hsl.l > 0.5 ? hsl.l - 0.2 : hsl.l + 0.22));
  g.fillStyle = css(base); g.fillRect(0, 0, S, S);
  if (pattern === 1) {
    for (const [x, w, col] of [[0, 60, deep], [76, 12, pale], [176, 44, pop], [232, 10, pale], [256, 60, deep], [332, 12, pale], [432, 44, pop], [488, 10, pale]]) { g.fillStyle = col; g.fillRect(x, 0, w, S); }
  } else if (pattern === 2) {
    // hand block print: a flower on every half-drop, with dots between
    for (const [x, y] of [[128, 128], [384, 384]]) {
      g.save(); g.translate(x, y);
      for (let k = 0; k < 8; k++) { g.rotate(Math.PI / 4); g.fillStyle = k % 2 ? pop : pale; g.beginPath(); g.ellipse(0, 56, 17, 40, 0, 0, 7); g.fill(); }
      g.fillStyle = deep; g.beginPath(); g.arc(0, 0, 22, 0, 7); g.fill();
      g.fillStyle = pale; g.beginPath(); g.arc(0, 0, 9, 0, 7); g.fill();
      g.restore();
    }
    for (const [x, y] of [[384, 128], [128, 384]]) for (let k = 0; k < 4; k++) { const a = (k * Math.PI) / 2; g.fillStyle = pale; g.beginPath(); g.arc(x + Math.cos(a) * 34, y + Math.sin(a) * 34, 9, 0, 7); g.fill(); }
  } else if (pattern === 3) {
    const zig = (y, w, col) => { g.strokeStyle = col; g.lineWidth = w; g.beginPath(); for (let x = -128; x <= S + 128; x += 64) g.lineTo(x, y + ((x / 64) % 2 ? 34 : -34)); g.stroke(); };
    for (let y = -128; y <= S + 128; y += 256) { zig(y, 46, deep); zig(y + 60, 14, pale); zig(y + 128, 40, pop); zig(y + 188, 14, pale); }
  }
  // the weave, so it never looks printed on paper
  g.globalCompositeOperation = 'multiply';
  const w = M.textures.fabric.map.image;
  for (let y = 0; y < S; y += 128) for (let x = 0; x < S; x += 128) g.drawImage(w, x, y, 128, 128);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8;
  return t;
}
function sway(m) {
  m.onBeforeCompile = (s) => {
    s.uniforms.uNow = popUniforms.uNow;
    s.vertexShader = 'uniform float uNow;\nattribute float aSway;\n' + s.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      transformed += normal * aSway * (sin(uNow * 1.1 + position.x * 0.05 + position.z * 0.05) + 0.5 * sin(uNow * 1.9 + position.y * 0.06));`);
  };
  m.customProgramCacheKey = () => 'cloth-sway';
  return patchSeeThrough(m);
}
export function clothMaterial(M, hex, pattern = 0) {
  const k = `${hex}|${pattern}`;
  if (!mats.has(k)) {
    if (!M.clothWeave) { M.clothWeave = M.textures.fabric.normal.clone(); M.clothWeave.repeat.set(4, 4); M.clothWeave.needsUpdate = true; }
    mats.set(k, sway(new THREE.MeshPhysicalMaterial({
      map: patternMap(M, hex, pattern), normalMap: M.clothWeave, normalScale: new THREE.Vector2(0.5, 0.5), roughness: 0.95, side: THREE.DoubleSide,
      sheen: 0.7, sheenRoughness: 0.6, sheenColor: new THREE.Color(hex).lerp(new THREE.Color('#ffffff'), 0.3),
      emissive: '#ffffff', emissiveMap: null, emissiveIntensity: 0,
    })));
  }
  return mats.get(k);
}
const ropeMat = (M) => (M.clothRope ||= patchSeeThrough(new THREE.MeshStandardMaterial({ color: '#e9d9b4', roughness: 0.9 })));

// ---------------------------------------------------------------- shapes
/** A sheet of (nu+1) x (nv+1) points. at(u, v) → [x, y, z, sway], uv(u, v) in inches. */
function grid(nu, nv, at, uv, closed = false) {
  const pos = [], uvs = [], sw = [], idx = [];
  for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
    const p = at(i / nu, j / nv), t = uv(i / nu, j / nv);
    pos.push(p[0], p[1], p[2]); sw.push(p[3] || 0); uvs.push(t[0] / TILE, t[1] / TILE);
  }
  for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const a = j * (nu + 1) + i, b = a + nu + 1; idx.push(a, b, a + 1, a + 1, b, b + 1); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.setAttribute('aSway', new THREE.Float32BufferAttribute(sw, 1));
  g.setIndex(idx);
  g.computeVertexNormals();
  if (closed) { // no crease where the loop meets itself
    const n = g.attributes.normal, a = new THREE.Vector3(), b = new THREE.Vector3();
    for (let j = 0; j <= nv; j++) { const p = j * (nu + 1), q = p + nu; a.fromBufferAttribute(n, p); b.fromBufferAttribute(n, q); a.add(b).normalize(); n.setXYZ(p, a.x, a.y, a.z); n.setXYZ(q, a.x, a.y, a.z); }
  }
  return g;
}
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
/** Uneven pleats, 0..1. */
const pleat = (s, ph) => 0.5 + 0.5 * Math.sin(s + 0.7 * Math.sin(s * 0.31 + ph) + ph);

function wrapShape(sp, ph) {
  // walk round the rack: a loop with softly rounded corners. Folds only push outward, and never into a wall sheet.
  const X = HP + SNUG, z0 = -(sp.z1 - sp.z0) / 2 - X, z1 = -z0, H = sp.y1 - sp.y0, R = 1.1, L = z1 - z0;
  const pts = [], line = (ax, az, bx, bz, nx, nz, room, n) => { for (let i = 0; i < n; i++) { const t = i / n; pts.push([ax + (bx - ax) * t, az + (bz - az) * t, nx, nz, room * smooth(0, 0.08, t) * smooth(1, 0.92, t)]); } };
  const turn = (cx, cz, a0) => { for (let i = 0; i < 4; i++) { const a = a0 + (i / 4) * (Math.PI / 2); pts.push([cx + Math.cos(a) * R, cz + Math.sin(a) * R, Math.cos(a), Math.sin(a), 0]); } };
  const open = (side) => (sp.flat[side < 0 ? 0 : 1] ? 0 : 1.5);
  line(X, z0 + R, X, z1 - R, 1, 0, open(1), 64); turn(X - R, z1 - R, 0);
  line(X - R, z1, -X + R, z1, 0, 1, 0, 3); turn(-X + R, z1 - R, Math.PI / 2);
  line(-X, z1 - R, -X, z0 + R, -1, 0, open(-1), 64); turn(-X + R, z0 + R, Math.PI);
  line(-X + R, z0, X - R, z0, 0, -1, 0, 3); turn(X - R, z0 + R, Math.PI * 1.5);
  const n = pts.length, per = 2 * L + 8;
  const tie = 0.6; // a cord round it, a bit above the middle
  const at = (u, v) => {
    const k = Math.round(u * n), p = pts[k % n], y = v * H, s = (k / n) * per;
    const loose = 0.35 + 0.65 * Math.min(1, Math.abs(1 - v - tie) * 5.5) * smooth(0, 0.1, v), f = p[4] * loose * pleat(s * 0.92, ph);
    return [p[0] + p[2] * f, -y, p[1] + p[3] * f, 0];
  };
  const cloth = grid(n, 18, at, (u, v) => [u * Math.round(per / TILE) * TILE, -v * H], true);
  const cord = grid(n, 4, (u, v) => {
    const k = Math.round(u * n), p = pts[k % n], a = v * Math.PI * 2, f = p[4] * 0.42 * pleat((k / n) * per * 0.92, ph) + 0.12, out = (sp.flat[p[2] < 0 ? 0 : 1] && Math.abs(p[2]) > 0.5) || Math.abs(p[3]) > 0.5 ? 0 : 0.3;
    return [p[0] + p[2] * (f + out * Math.cos(a)), -(1 - tie) * H + 0.35 * Math.sin(a), p[1] + p[3] * (f + out * Math.cos(a))];
  }, () => [0, 0], true);
  return { cloth: [cloth], rope: [cord] };
}

function curtainShape(sp, ph, tied) {
  const W = sp.len, H = sp.y1 - sp.y0 - 1.2, cloth = [], rope = [];
  const turnTo = (q) => (sp.axis === 'z' ? q : [q[2], q[1], q[0], q[3]]); // built along x, laid along z where needed
  const make = (nu, nv, at, uv) => cloth.push(grid(nu, nv, (u, v) => turnTo(at(u, v)), uv));
  if (!tied) {
    const n = Math.round(W / 1.1);
    make(n, 12, (u, v) => [(u - 0.5) * (W - 0.6), -0.6 - v * H, (pleat(u * W * 0.85, ph) - 0.5) * (1.5 + v * 1.1) + Math.sin(u * 9 + ph) * 0.25 * v, 0.22 * v * v], (u, v) => [u * W * 1.25, -v * H]);
  } else {
    const T = 0.58, half = W / 2;
    const wide = (v) => (v < T ? 1 - (1 - 0.13) * Math.pow(smooth(0, T, v), 0.8) : 0.13 + 0.09 * smooth(T, 1, v));
    for (const s of [-1, 1]) {
      make(64, 26, (u, v) => {
        const w = wide(v), sag = Math.sin(Math.min(1, v / T) * Math.PI) * u * 5; // the free edge swoops
        return [s * (half - 0.4 - u * (half - 0.4) * w), -0.6 - v * H - sag * (v < T ? 1 : 0), (pleat(u * 26, ph + s) - 0.5) * (1.5 + (1 - w) * 1.5), 0.1 * v * v];
      }, (u, v) => [u * half * 1.25, -v * H]);
      const cx = s * (half - 0.4 - (half - 0.4) * 0.065), rx = (half - 0.4) * 0.075, y = -0.6 - T * H;
      rope.push(grid(24, 6, (u, v) => { const a = u * Math.PI * 2, b = v * Math.PI * 2; return turnTo([cx + Math.cos(a) * (rx + 0.4 * Math.cos(b)), y + 0.45 * Math.sin(b), Math.sin(a) * (1.9 + 0.4 * Math.cos(b))]); }, () => [0, 0], true));
    }
  }
  const rod = new THREE.CylinderGeometry(0.45, 0.45, W, 10); rod.rotateZ(Math.PI / 2); if (sp.axis === 'x') rod.rotateY(Math.PI / 2); rod.translate(0, -0.6, 0);
  return { cloth, rope, rod };
}

function canopyShape(sp, ph) {
  const W = sp.x1 - sp.x0, D = sp.z1 - sp.z0, sag = Math.min(9, D * 0.14);
  const cloth = grid(48, 24, (u, v) => {
    const b = 4 * v * (1 - v), e = 1 - Math.pow(2 * u - 1, 6) * 0.35;
    return [(u - 0.5) * W, -b * e * (sag + 0.8 * Math.sin(u * 19 + ph + v * 2)) - 0.25 * Math.sin(u * 47 + ph) * b, (v - 0.5) * D, 0.18 * b];
  }, (u, v) => [u * W, v * D]);
  return { cloth: [cloth], rope: [] };
}

// ---------------------------------------------------------------- the layer
export class ClothLayer {
  constructor(design, materials) {
    this.design = design; this.M = materials;
    this.group = new THREE.Group();
    this.group.scale.setScalar(IN);
    this.group.name = 'cloth';
    this.items = new Map();
  }
  build(sp, c) {
    const ph = (hashString(sp.key) % 628) / 100;
    const s = sp.kind === 'wrap' ? wrapShape(sp, ph) : sp.kind === 'curtain' ? curtainShape(sp, ph, !!c.variant) : canopyShape(sp, ph);
    const g = new THREE.Group(), add = (geo, mat) => { const m = new THREE.Mesh(geo, mat); m.castShadow = m.receiveShadow = true; g.add(m); };
    for (const q of s.cloth) add(q, clothMaterial(this.M, c.color, c.pattern));
    for (const q of s.rope) add(q, ropeMat(this.M));
    if (s.rod) add(s.rod, this.M.brass);
    const F = this.frame(sp.key), [x, z] = F.out(sp.x, sp.z);
    g.position.set(x, sp.y1, z); g.rotation.y = F.a;
    return g;
  }
  frame(key) { return frameOf(this.design, +key.split('|')[1]); }
  /** Fabric on an outside wall opens up together with the wall. */
  outside(key) {
    const d = this.design, [kind, a, j, t] = key.split('|').map((v, i) => (i ? +v : v));
    if (kind === 'w' || kind === 'g') return outOf('x', d.getCell(a - 1, j), d.getCell(a, j));
    return kind === 'c' ? (t ? outOf('z', d.getCell(a, j), d.getCell(a, j + 1)) : outOf('z', d.getCell(a, j - 1), d.getCell(a, j))) : null;
  }
  rebuild(instant = false) {
    const live = new Set(), now = performance.now() / 1000;
    for (const [key, c] of this.design.cloths) {
      const sp = clothSpot(this.design, key);
      if (!sp) continue;
      live.add(key);
      const F = this.frame(key), o = this.outside(key), out = o && F.dir(...o);
      const shape = JSON.stringify([sp, c.variant, F.a]), sig = shape + c.color + c.pattern, was = this.items.get(key), mark = (g) => g.traverse((m) => m.isMesh && markOut(m.geometry, out));
      if (was) mark(was.group);
      if (was && was.sig === sig) continue;
      if (was) this.drop(key);
      const group = this.build(sp, c);
      mark(group);
      this.group.add(group);
      // a new colour just appears; new cloth unrolls
      this.items.set(key, { group, sig, shape, kind: sp.kind, born: instant || (was && was.shape === shape) ? -100 : now });
    }
    for (const key of [...this.items.keys()]) if (!live.has(key)) this.drop(key);
  }
  drop(key) {
    const it = this.items.get(key);
    this.group.remove(it.group);
    it.group.traverse((m) => m.geometry && m.geometry.dispose());
    this.items.delete(key);
  }
  /** Part of the build-in: every cloth unrolls once the furniture has landed. */
  reveal(at, skip) { let k = 0; for (const [key, it] of this.items) if (!skip || !skip.has(key)) it.born = at + k++ * 0.09; }
  update() {
    const now = performance.now() / 1000;
    for (const it of this.items.values()) {
      const t = (now - it.born) / 0.9, g = it.group;
      g.visible = t > 0;
      if (!g.visible || it.done === it.born) continue;
      const x = Math.min(1, t), k = 1 - Math.pow(1 - x, 3) * Math.cos(x * 7);
      if (it.kind === 'canopy') g.scale.set(Math.min(1, x * 2.5), Math.max(0.02, k), 1); else g.scale.set(1, Math.max(0.02, Math.min(1, k)), 1);
      if (x >= 1) { g.scale.setScalar(1); it.done = it.born; }
    }
  }
}

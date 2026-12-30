import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { FABRICS } from './config.js';
import { mulberry32 } from './rng.js';
import { buildTrailer, buildSteps, TRAILER_SEATS } from './trailer.js';
import { buildSite } from './yard.js';
import { KINDS } from './site.js';
import { TRAILER_W, TRAILER_D } from './config.js';

// All furniture is authored in inches, origin at floor center, facing +Z.
export const PROP_TYPES = {
  couch: { name: 'Couch', icon: '🛋️', w: 84, d: 36 },
  armchair: { name: 'Armchair', icon: '💺', w: 36, d: 34 },
  chair: { name: 'Chair', icon: '🪑', w: 18, d: 18 },
  stool: { name: 'Stool', icon: '🍄', w: 16, d: 16 },
  dining: { name: 'Dining table', icon: '🍽️', w: 108, d: 74 },
  table: { name: 'Work table', icon: '🪵', w: 72, d: 36 },
  bookshelf: { name: 'Bookshelf', icon: '📚', w: 36, d: 12 },
  shelving: { name: 'Open shelving', icon: '🗄️', w: 48, d: 18 },
  sink: { name: 'Sink', icon: '🚰', w: 48, d: 24 },
  fridge: { name: 'Fridge', icon: '🧊', w: 28, d: 28 },
  whiteboard: { name: 'Whiteboard', icon: '📋', w: 76, d: 26 },
  jug: { name: '5-gallon water jug', icon: '💧', w: 11, d: 11 },
  rug: { name: 'Rug', icon: '🧶', w: 96, d: 60 },
  floorchair: { name: 'Floor chair', icon: '🧘', w: 21, d: 26 },
  zafu: { name: 'Meditation cushion', icon: '🪷', w: 28, d: 28 },
  mat: { name: 'Soft mat', icon: '🟫', w: 24, d: 24 },
  lamp: { name: 'Floor lamp', icon: '🛋', w: 18, d: 18 },
  lantern: { name: 'Lantern', icon: '🏮', w: 8, d: 8 },
  firepit: { name: 'Fire pit', icon: '🔥', w: 40, d: 40 },
  stairs: { name: 'Rack stairs', icon: '🪜', w: 36, d: 128 },
  steps: { name: 'Mesa steps', icon: '🪜', w: 26, d: 21 },
  trailer: { name: 'The Mesa trailer', icon: '🚐', w: TRAILER_W, d: TRAILER_D },
};
PROP_TYPES.lamp.icon = '💡';
for (const [id, t] of Object.entries(KINDS)) PROP_TYPES[id] = { name: t.name, icon: '', w: t.w, d: t.d }; // what stands on the real site

const geoCache = new Map();
function rbox(w, h, d, r = 1.5, seg = 3) {
  const k = `rb${w}|${h}|${d}|${r}`;
  if (!geoCache.has(k)) geoCache.set(k, new RoundedBoxGeometry(w, h, d, seg, Math.min(r, w / 2 - 0.01, h / 2 - 0.01, d / 2 - 0.01)));
  return geoCache.get(k);
}
function bx(w, h, d) {
  const k = `b${w}|${h}|${d}`;
  if (!geoCache.has(k)) geoCache.set(k, new THREE.BoxGeometry(w, h, d));
  return geoCache.get(k);
}
function cyl(rt, rb, h, s = 16) {
  const k = `c${rt}|${rb}|${h}|${s}`;
  if (!geoCache.has(k)) geoCache.set(k, new THREE.CylinderGeometry(rt, rb, h, s));
  return geoCache.get(k);
}
function mesh(g, m, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) {
  const o = new THREE.Mesh(g, m);
  o.position.set(x, y, z);
  o.rotation.set(rx, ry, rz);
  o.castShadow = true;
  o.receiveShadow = true;
  return o;
}

const fabricCache = new Map();
function fabric(M, hex) {
  if (!fabricCache.has(hex)) fabricCache.set(hex, M.fabric(hex));
  return fabricCache.get(hex);
}

export const MAT_SIZE = 24, MAT_T = 1.5;
export const COUCH_SHAPES = ['Straight', 'L, right', 'L, left', 'U'];
export const RUG_STYLES = ['Woven 8′ × 5′', 'Round 6′', 'Runner 8′ × 2½′'];
const tapArc = new THREE.TorusGeometry(3, 0.55, 10, 24, Math.PI);
const jugRib = new THREE.TorusGeometry(5.25, 0.22, 8, 40), jugSpout = new THREE.TorusGeometry(2.7, 0.24, 10, 24, Math.PI);
let _jug;
function jugMats() {
  if (_jug) return _jug;
  const std = (o) => new THREE.MeshStandardMaterial(o);
  return (_jug = {
    shell: std({ color: '#9fd0ee', transparent: true, opacity: 0.42, roughness: 0.12, depthWrite: false }),
    water: std({ color: '#4d9fd6', transparent: true, opacity: 0.5, roughness: 0.05, depthWrite: false }),
    cap: std({ color: '#2d6fae', roughness: 0.5 }), black: std({ color: '#1d1f22', roughness: 0.45 }), white: std({ color: '#f2f2ee', roughness: 0.35 }),
    steel: std({ color: '#c9ced2', metalness: 0.9, roughness: 0.22 }), led: std({ color: '#7fd0ff', emissive: '#39a8ff', emissiveIntensity: 1.4 }),
  });
}
/** A dining table comes with its chairs: [table length, table depth, places along each side, a chair at each end]. */
export const DINING_WOOD = '#c8873a';
export const DINING = [['Six chairs', 72, 36, 2, true], ['Four chairs', 72, 36, 2, false], ['Eight chairs', 96, 48, 3, true]];
function diningChairs(variant) {
  const [, L, D, n, ends] = DINING[variant || 0], out = [];
  for (let i = 0; i < n; i++) for (const s of [-1, 1]) out.push({ x: (i - (n - 1) / 2) * (L - 8) / n, z: s * (D / 2 + 9), rot: s < 0 ? 0 : Math.PI });
  if (ends) for (const s of [-1, 1]) out.push({ x: s * (L / 2 + 9), z: 0, rot: s < 0 ? Math.PI / 2 : -Math.PI / 2 });
  return out;
}
/** The ground an item covers, inches: { w, d }. */
export function sizeOf(type, variant) {
  if (type !== 'dining') return PROP_TYPES[type];
  const [, L, D, , ends] = DINING[variant || 0];
  return { w: L + (ends ? 36 : 0), d: D + 38 };
}
/**
 * Where a person can sit on an item, in the item's own space (inches): seat top and the way the sitter faces.
 */
export function seatsOf(p) {
  if (p.type === 'trailer') return TRAILER_SEATS;
  if (KINDS[p.type]) return [];
  if (p.type === 'couch') {
    const shape = p.variant || 0, wings = [1, -1].filter((s) => shape & (s > 0 ? 1 : 2)), n = 3 + wings.length, hw = (84 + 25.6 * wings.length) / 2;
    const out = Array.from({ length: n }, (_, i) => ({ x: (i - (n - 1) / 2) * 25.6, y: 19.2, z: 3, face: 0 }));
    for (const s of wings) for (let i = 0; i < 2; i++) out.push({ x: s * (hw - 19), y: 19.2, z: 28.6 + i * 25.6, face: s > 0 ? -Math.PI / 2 : Math.PI / 2 });
    return out;
  }
  if (p.type === 'dining') return diningChairs(p.variant).map((c) => ({ x: c.x, y: 19.8, z: c.z, face: c.rot }));
  const one = { armchair: [19.2, 3], chair: [18.7, 0], stool: [30.1, 0], floorchair: [3.5, 2], zafu: [6.8, -2] }[p.type];
  return one ? [{ x: 0, y: one[0], z: one[1], face: 0 }] : [];
}
const zafuRim = new THREE.TorusGeometry(6.6, 1.7, 12, 36);

const roundRugs = new Map();
function roundRugTexture(hex) {
  if (roundRugs.has(hex)) return roundRugs.get(hex);
  const c = document.createElement('canvas'); c.width = c.height = 512;
  const ctx = c.getContext('2d'), base = new THREE.Color(hex), cream = new THREE.Color('#efe3c8'), dark = new THREE.Color('#3d2a22');
  for (let r = 256, i = 0; r > 0; r -= 9, i++) {
    const q = base.clone().lerp(i % 7 === 2 ? cream : dark, i % 7 === 2 ? 0.8 : (i % 2) * 0.16);
    ctx.fillStyle = '#' + q.getHexString();
    ctx.beginPath(); ctx.arc(256, 256, r, 0, Math.PI * 2); ctx.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  roundRugs.set(hex, t);
  return t;
}

let boardTex = null;
/** Half-finished thinking in marker pen. */
function makeBoardTexture() {
  const c = document.createElement('canvas'); c.width = 1024; c.height = 600;
  const g = c.getContext('2d'); g.fillStyle = '#fbfbf8'; g.fillRect(0, 0, 1024, 600);
  g.fillStyle = 'rgba(120,130,150,0.06)'; for (let i = 0; i < 7; i++) { g.beginPath(); g.ellipse(140 + i * 130, 140 + ((i * 97) % 330), 130, 34, 0.4 * i, 0, 7); g.fill(); }
  g.lineCap = g.lineJoin = 'round';
  const pen = (col, w = 5) => { g.strokeStyle = g.fillStyle = col; g.lineWidth = w; };
  const path = (...p) => { g.beginPath(); p.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.stroke(); };
  const say = (t, x, y, s) => { g.font = `${s}px "Segoe Print", "Comic Sans MS", cursive`; g.fillText(t, x, y); };
  pen('#1f3f8f'); say('Tea House', 60, 88, 54); path([60, 106], [330, 100]);
  g.strokeRect(70, 170, 330, 320); path([235, 170], [234, 490]);
  pen('#c2342b'); for (const y of [170, 296, 424]) for (const x of [70, 226, 386]) g.strokeRect(x, y, 16, 64);
  say("24'", 210, 540, 36); pen('#2a7f4f'); path([70, 556], [190, 556]); path([290, 556], [400, 556]);
  pen('#1f3f8f'); for (const [i, t] of ['kitchen', 'big couch', 'more fabric!', 'hot water'].entries()) { g.strokeRect(500, 170 + i * 66, 28, 28); say(t, 548, 198 + i * 66, 34); }
  pen('#2a7f4f', 7); path([504, 184], [513, 196], [534, 164]); path([504, 250], [513, 262], [534, 230]);
  pen('#c2342b'); g.beginPath(); g.ellipse(650, 318, 130, 34, -0.03, 0, 7); g.stroke();
  pen('#e08a1e', 6); g.beginPath(); g.arc(890, 110, 44, 0, 7); g.stroke(); for (let k = 0; k < 9; k++) { const a = k * 0.7; path([890 + Math.cos(a) * 58, 110 + Math.sin(a) * 58], [890 + Math.cos(a) * 78, 110 + Math.sin(a) * 78]); }
  pen('#1f3f8f'); path([500, 540], [560, 500], [640, 520], [730, 470], [820, 480], [940, 420]); path([912, 418], [940, 420], [926, 446]);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}
let rugTex = null;
function makeRugTexture() {
  const c = document.createElement('canvas');
  c.width = 512; c.height = 320;
  const ctx = c.getContext('2d');
  const pal = ['#8c3b2a', '#d9a05b', '#2e4a5c', '#efe3c8', '#b4552d', '#3d2a22'];
  ctx.fillStyle = pal[0]; ctx.fillRect(0, 0, 512, 320);
  for (let y = 0; y < 320; y += 20) {
    ctx.fillStyle = pal[(y / 20) % pal.length];
    ctx.fillRect(0, y, 512, 10);
  }
  ctx.fillStyle = pal[3];
  for (let x = 40; x < 512; x += 72) {
    ctx.beginPath(); ctx.moveTo(x, 160); ctx.lineTo(x + 26, 110); ctx.lineTo(x + 52, 160); ctx.lineTo(x + 26, 210); ctx.closePath(); ctx.fill();
    ctx.fillStyle = pal[2]; ctx.beginPath(); ctx.moveTo(x + 14, 160); ctx.lineTo(x + 26, 136); ctx.lineTo(x + 38, 160); ctx.lineTo(x + 26, 184); ctx.closePath(); ctx.fill();
    ctx.fillStyle = pal[3];
  }
  ctx.strokeStyle = pal[5]; ctx.lineWidth = 14; ctx.strokeRect(7, 7, 498, 306);
  // fibre noise
  const img = ctx.getImageData(0, 0, 512, 320);
  for (let i = 0; i < img.data.length; i += 4) { const n = (Math.random() - 0.5) * 26; img.data[i] += n; img.data[i + 1] += n; img.data[i + 2] += n; }
  ctx.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

let _lamp;
/** Shapes and materials every floor lamp shares. */
function lampParts() {
  if (_lamp) return _lamp;
  const lathe = (pts, n = 40) => new THREE.LatheGeometry(pts.map(([x, y]) => new THREE.Vector2(x, y)), n);
  const brass = new THREE.MeshStandardMaterial({ color: '#b98d4e', metalness: 0.45, roughness: 0.38, emissive: '#5a3c18', emissiveIntensity: 0.28 });
  // linen: a fine weave, lit from inside, so it is brightest around the bulb and fades to the rims
  const weave = document.createElement('canvas'), glow = document.createElement('canvas');
  weave.width = weave.height = 256; glow.width = 4; glow.height = 128;
  const w = weave.getContext('2d'); w.fillStyle = '#e9dcc3'; w.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 256; i += 2) {
    w.fillStyle = `rgba(120, 92, 58, ${0.05 + Math.random() * 0.12})`; w.fillRect(i, 0, 1, 256);
    w.fillStyle = `rgba(120, 92, 58, ${0.05 + Math.random() * 0.12})`; w.fillRect(0, i, 256, 1);
  }
  const q = glow.getContext('2d'), f = q.createLinearGradient(0, 0, 0, 128);
  f.addColorStop(0, '#5c4630'); f.addColorStop(0.35, '#c79a63'); f.addColorStop(0.62, '#ffd09a'); f.addColorStop(1, '#8f6a42');
  q.fillStyle = f; q.fillRect(0, 0, 4, 128);
  const map = new THREE.CanvasTexture(weave), emissiveMap = new THREE.CanvasTexture(glow);
  map.colorSpace = emissiveMap.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = map.wrapT = THREE.RepeatWrapping; map.repeat.set(5, 1); map.anisotropy = 4;
  class Bow extends THREE.Curve { getPoint(t, v = new THREE.Vector3()) { const a = t * Math.PI; return v.set(Math.sin(a) * 2.5, 10.6 * t, 0); } }
  const cord = new THREE.CatmullRomCurve3([[0, 0.5, -5], [0, 0.18, -6.4], [1.2, 0.16, -7.4], [3.4, 0.16, -7.8], [5.4, 0.16, -7.2], [7.2, 0.16, -7.6]].map((p) => new THREE.Vector3(...p)));
  return (_lamp = {
    brass, cord: new THREE.TubeGeometry(cord, 40, 0.15, 7),
    base: lathe([[0, 0], [5.5, 0], [5.6, 0.25], [5.5, 0.6], [4.9, 0.8], [2.2, 1.05], [1.1, 1.35], [0.62, 2.1], [0.45, 3]]),
    cup: lathe([[0.42, 0], [0.7, 0.2], [1.15, 0.9], [1.2, 1.1], [0, 1.1]], 24),
    bulb: lathe([[0, 0], [0.5, 0.05], [0.55, 0.6], [0.95, 1.5], [1.22, 2.4], [1.1, 3.2], [0.65, 3.8], [0, 4]], 24),
    harp: new THREE.TubeGeometry(new Bow(), 30, 0.09, 6),
    shade: new THREE.CylinderGeometry(6.6, 8.6, 11, 48, 1, true),
    trim: new THREE.MeshStandardMaterial({ color: '#b39a72', roughness: 0.9 }),
    linen: new THREE.MeshStandardMaterial({ color: '#ffffff', map, emissive: '#ffffff', emissiveMap, emissiveIntensity: 0.8, roughness: 0.95 }),
    lining: new THREE.MeshBasicMaterial({ map: emissiveMap, color: '#ffe2b8', side: THREE.BackSide }), // unlit: the bulb is too close for real light
  });
}

/** Build a prop. Returns { group, lights:[{pos:Vector3(local in), color, intensity, distance, flicker, shadow}], bulbs:[Vector3] } */
export function buildProp(M, p) {
  if (p.type === 'trailer') return buildTrailer(p, fabric(M, p.color || FABRICS[0]));
  if (KINDS[p.type]) return buildSite(p);
  const g = new THREE.Group();
  const lights = [];
  const bulbs = [];
  const col = p.color || FABRICS[0];
  const rnd = mulberry32((p.x * 13 + p.z * 7) | 0);
  switch (p.type) {
    case 'couch': {
      const f = fabric(M, col);
      const shape = p.variant || 0; // bit 1 = right wing, bit 2 = left wing: 0 straight, 1 / 2 L, 3 U
      const wings = [1, -1].filter((s) => shape & (s > 0 ? 1 : 2));
      const n = 3 + wings.length, W = 84 + 25.6 * wings.length, hw = W / 2;
      g.add(mesh(rbox(W, 9, 34, 2), f, 0, 8.5, 0));
      for (let i = 0; i < n; i++) {
        const x = (i - (n - 1) / 2) * 25.6;
        g.add(mesh(rbox(25, 6.5, 25, 2.8, 4), f, x, 16, 3));
        g.add(mesh(rbox(25, 18, 7, 3, 4), f, x, 23, -11.5, -0.18, 0, 0));
      }
      g.add(mesh(rbox(W, 20, 6, 2), f, 0, 21, -15));
      for (const s of [-1, 1]) if (!wings.includes(s)) g.add(mesh(rbox(7.5, 13, 34, 3, 4), f, s * (hw - 3.8), 19, 0));
      for (const [x, z] of [[-hw + 4, -14], [hw - 4, -14], [-hw + 4, 14], [hw - 4, 14]]) g.add(mesh(cyl(1.1, 0.8, 4, 10), M.darkWood, x, 2, z));
      g.userData.wings = {};
      for (const s of wings) {
        const w = new THREE.Group(); // grows forward out of the corner
        w.position.z = 14;
        w.add(mesh(rbox(34, 9, 62, 2), f, s * (hw - 17), 8.5, 31));
        for (let i = 0; i < 2; i++) {
          w.add(mesh(rbox(26, 6.5, 25, 2.8, 4), f, s * (hw - 19), 16, 14.6 + i * 25.6));
          w.add(mesh(rbox(7, 18, 25, 3, 4), f, s * (hw - 9.5), 23, 14.6 + i * 25.6, 0, 0, -s * 0.18));
        }
        w.add(mesh(rbox(6, 20, 72, 2), f, s * (hw - 3), 21, 26));
        w.add(mesh(rbox(34, 13, 7.5, 3, 4), f, s * (hw - 17), 19, 58.2));
        for (const x of [hw - 4, hw - 30]) w.add(mesh(cyl(1.1, 0.8, 4, 10), M.darkWood, s * x, 2, 58));
        g.add(w);
        g.userData.wings[s] = w;
      }
      // throw pillows
      g.add(mesh(rbox(14, 14, 5, 2.4, 4), fabric(M, FABRICS[(FABRICS.indexOf(col) + 3) % FABRICS.length]), -hw + 14, 25, -6, -0.25, 0.4, 0.1));
      break;
    }
    case 'floorchair': {
      // legless padded chair for sitting on the floor
      const f = fabric(M, col);
      g.add(mesh(rbox(21, 3.4, 21, 1.6, 4), f, 0, 1.75, 1));
      g.add(mesh(rbox(21, 11, 3.2, 1.5, 4), f, 0, 7.6, -10.4, -0.28, 0, 0));
      g.add(mesh(rbox(21, 11, 3.2, 1.5, 4), f, 0, 17.8, -13.4, -0.28, 0, 0));
      break;
    }
    case 'zafu': {
      // meditation seat: a round cushion on a square padded mat
      g.add(mesh(rbox(28, 2.4, 28, 1.1, 4), fabric(M, FABRICS[(FABRICS.indexOf(col) + 3) % FABRICS.length]), 0, 1.25, 0));
      const z = mesh(cyl(6.6, 6.6, 3.4, 28), fabric(M, col), 0, 5, -2);
      g.add(z);
      const rim = new THREE.Mesh(zafuRim, fabric(M, col));
      rim.rotation.x = Math.PI / 2; rim.position.set(0, 5, -2); rim.castShadow = rim.receiveShadow = true;
      g.add(rim);
      break;
    }
    case 'mat': {
      g.add(mesh(rbox(23.7, MAT_T, 23.7, 0.7, 3), fabric(M, col), 0, MAT_T / 2, 0));
      break;
    }
    case 'armchair': {
      const f = fabric(M, col);
      g.add(mesh(rbox(34, 9, 32, 2), f, 0, 8.5, 0));
      g.add(mesh(rbox(24, 6.5, 24, 2.8, 4), f, 0, 16, 3));
      g.add(mesh(rbox(24, 19, 7, 3, 4), f, 0, 23, -11, -0.2, 0, 0));
      g.add(mesh(rbox(34, 20, 6, 2), f, 0, 21, -14));
      for (const s of [-1, 1]) g.add(mesh(rbox(6, 13, 32, 3, 4), f, s * 14, 19, 0));
      for (const [x, z] of [[-14, -13], [14, -13], [-14, 13], [14, 13]]) g.add(mesh(cyl(1.1, 0.8, 4, 10), M.darkWood, x, 2, z));
      break;
    }
    case 'chair': {
      const m = p.variant === 1 ? M.wood : M.blackMetal;
      g.add(mesh(rbox(17, 1.4, 16, 0.5), m, 0, 18, 0));
      for (const [x, z] of [[-7.5, -7], [7.5, -7], [-7.5, 7], [7.5, 7]]) g.add(mesh(bx(1.2, 18, 1.2), m, x, 9, z));
      for (const s of [-1, 1]) g.add(mesh(bx(1.2, 16, 1.2), m, s * 7.5, 26, -7.2, -0.08, 0, 0));
      for (let i = 0; i < 3; i++) g.add(mesh(bx(14, 1.6, 0.8), m, 0, 22 + i * 4.5, -7.4 - i * 0.35, -0.08, 0, 0));
      g.add(mesh(bx(14, 1, 1), m, 0, 6, 7)); g.add(mesh(bx(14, 1, 1), m, 0, 6, -7));
      break;
    }
    case 'stool': {
      g.add(mesh(cyl(7.5, 7.5, 2.2, 24), fabric(M, col), 0, 29, 0));
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
        g.add(mesh(cyl(0.6, 0.6, 29, 8), M.wood, Math.cos(a) * 5, 14.2, Math.sin(a) * 5, Math.sin(a) * 0.12, 0, -Math.cos(a) * 0.12));
      }
      const ring = new THREE.Mesh(new THREE.TorusGeometry(5.6, 0.4, 6, 24), M.wood);
      ring.rotation.x = Math.PI / 2; ring.position.y = 10; ring.castShadow = true;
      g.add(ring);
      break;
    }
    case 'dining': {
      const [, L, D] = DINING[p.variant || 0], f = fabric(M, col), chairs = diningChairs(p.variant);
      g.add(mesh(bx(L, 1.5, D), M.wood, 0, 29.5, 0));
      for (const x of [-1, 1]) for (const z of [-1, 1]) g.add(mesh(bx(3, 28.7, 3), M.navy, x * (L / 2 - 4), 14.4, z * (D / 2 - 4)));
      for (const z of [-1, 1]) g.add(mesh(bx(L - 11, 3.2, 1.5), M.orange, 0, 27.1, z * (D / 2 - 4)));
      for (const x of [-1, 1]) g.add(mesh(bx(1.5, 3.2, D - 11), M.orange, x * (L / 2 - 4), 27.1, 0));
      // a cloth down the middle, a pot and a place laid for everyone
      g.add(mesh(bx(L * 0.72, 0.3, 11), f, 0, 30.4, 0));
      g.add(mesh(cyl(3.4, 4.2, 5, 20), M.terracotta, 0, 33, 0)); g.add(mesh(cyl(1, 3.2, 1.4, 16), M.terracotta, 0, 36.2, 0)); g.add(mesh(cyl(0.6, 0.6, 2.6, 8), M.terracotta, 4.6, 34, 0, 0, 0, -0.9));
      for (const c of chairs) {
        const s = new THREE.Group();
        s.position.set(c.x, 0, c.z); s.rotation.y = c.rot;
        s.add(mesh(rbox(17.5, 1.5, 16.5, 0.6), M.wood, 0, 17.6, 0), mesh(rbox(16.4, 1.7, 15.4, 0.8), f, 0, 19, 0));
        for (const [x, z] of [[-7.5, -7], [7.5, -7], [-7.5, 7], [7.5, 7]]) s.add(mesh(bx(1.4, 17, 1.4), M.darkWood, x, 8.5, z));
        for (const x of [-7.5, 7.5]) s.add(mesh(bx(1.4, 18, 1.4), M.darkWood, x, 26.4, -7.8, -0.08));
        for (let i = 0; i < 3; i++) s.add(mesh(bx(15, 2.4, 0.8), M.wood, 0, 24 + i * 4.6, -7.7 - i * 0.37, -0.08));
        g.add(s);
        const end = Math.abs(c.x) > L / 2, px = end ? Math.sign(c.x) * (L / 2 - 8) : c.x, pz = end ? 0 : Math.sign(c.z) * (D / 2 - 7);
        g.add(mesh(cyl(4.6, 3.2, 0.7, 24), M.shade, px, 30.65, pz)); g.add(mesh(cyl(2.4, 1.6, 1.9, 18), M.terracotta, px, 31.9, pz));
      }
      break;
    }
    case 'table': {
      g.add(mesh(bx(72, 1.5, 36), M.wood, 0, 30, 0));
      for (const [x, z] of [[-33, -15], [33, -15], [-33, 15], [33, 15]]) g.add(mesh(bx(2.5, 29.3, 2.5), M.navy, x, 14.6, z));
      for (const z of [-15, 15]) g.add(mesh(bx(66, 3, 1.5), M.orange, 0, 27.5, z));
      g.add(mesh(bx(66, 0.75, 30), M.wood, 0, 7, 0));
      // mugs
      for (let i = 0; i < 3; i++) g.add(mesh(cyl(1.6, 1.4, 3.6, 14), M.terracotta, -20 + i * 14 + rnd() * 6, 32.6, rnd() * 18 - 9));
      break;
    }
    case 'whiteboard': {
      // office whiteboard on castors, 6 ft wide, facing +z
      const alu = M.zinc;
      boardTex = boardTex || new THREE.MeshPhysicalMaterial({ map: makeBoardTexture(), roughness: 0.25, clearcoat: 0.6, clearcoatRoughness: 0.15 });
      const face = new THREE.Mesh(new THREE.PlaneGeometry(70, 41), boardTex); face.position.set(0, 57, 0.72); face.receiveShadow = true; g.add(face);
      g.add(mesh(bx(71, 42, 1.2), M.shade, 0, 57, 0));
      for (const s of [-1, 1]) {
        g.add(mesh(bx(72.5, 1.4, 1.9), alu, 0, 57 + s * 21.4, 0)); g.add(mesh(bx(1.4, 44, 1.9), alu, s * 35.6, 57, 0));
        g.add(mesh(bx(1.6, 74, 1.6), alu, s * 37.1, 41, 0)); g.add(mesh(bx(1.8, 1.8, 24), alu, s * 37.1, 4, 0));
        for (const z of [-11, 11]) g.add(mesh(cyl(1.5, 1.5, 1, 14), M.blackMetal, s * 37.1, 1.5, z, 0, 0, Math.PI / 2));
      }
      g.add(mesh(bx(73, 1.6, 1.4), alu, 0, 12, 0));
      g.add(mesh(bx(40, 0.6, 3.4), alu, 0, 35.2, 2.2));
      for (const [k, c] of ['#1f3f8f', '#c2342b', '#2a7f4f'].entries()) g.add(mesh(cyl(0.4, 0.4, 5, 10), fabric(M, c), -12 + k * 7, 35.9, 2.4, 0, 0, Math.PI / 2));
      g.add(mesh(rbox(5, 1.6, 2.2, 0.4), M.blackMetal, 13, 36.2, 2.3));
      break;
    }
    case 'shelving': {
      // open steel-and-ply storage rack, 4 ft wide, five shelves
      for (const [x, z] of [[-23, -8], [23, -8], [-23, 8], [23, 8]]) g.add(mesh(bx(1.4, 74, 1.4), M.blackMetal, x, 37, z));
      for (let i = 0; i < 5; i++) {
        const y = 5 + i * 16.8;
        g.add(mesh(bx(47, 0.75, 17.4), M.wood, 0, y, 0));
        for (const z of [-8, 8]) g.add(mesh(bx(45, 1.6, 0.8), M.blackMetal, 0, y - 1.2, z));
      }
      for (const s of [-1, 1]) g.add(mesh(bx(0.5, 0.5, 76), M.blackMetal, 0, 38, -8.6, Math.PI / 2 - 0.02, 0, s * 0.62));
      break;
    }
    case 'sink': {
      // plywood kitchen counter with a steel basin and tap
      const body = M.wood, W = 48, D = 24, H = 34;
      g.add(mesh(bx(W - 3, 3.5, D - 5), M.blackMetal, 0, 1.75, -1));
      for (const s of [-1, 1]) g.add(mesh(bx(0.75, H - 3.5, D - 1), body, s * (W / 2 - 0.9), 3.5 + (H - 3.5) / 2, 0));
      g.add(mesh(bx(W - 2, H - 3.5, 0.75), body, 0, 3.5 + (H - 3.5) / 2, -D / 2 + 0.9));
      g.add(mesh(bx(W - 2, 0.75, D - 2), body, 0, 4, 0));
      for (const s of [-1, 1]) {
        g.add(mesh(bx(W / 2 - 1.2, H - 5, 0.8), body, s * (W / 4 - 0.3), 3.8 + (H - 5) / 2, D / 2 - 0.9));
        g.add(mesh(bx(0.7, 6, 0.9), M.brass, s * 2.2, H - 7, D / 2));
      }
      // worktop in four pieces around a 22 x 15 basin opening
      const bx0 = 22, bz0 = 15, top = H + 0.75;
      for (const s of [-1, 1]) g.add(mesh(bx((W + 1 - bx0) / 2, 1.5, D + 1), M.darkWood, s * (bx0 / 2 + (W + 1 - bx0) / 4), top, 0));
      g.add(mesh(bx(bx0, 1.5, (D + 1 - bz0) / 2), M.darkWood, 0, top, bz0 / 2 + (D + 1 - bz0) / 4));
      g.add(mesh(bx(bx0, 1.5, (D + 1 - bz0) / 2), M.darkWood, 0, top, -bz0 / 2 - (D + 1 - bz0) / 4));
      const lip = top + 0.85, deep = 8;
      g.add(mesh(bx(bx0, 0.4, bz0), M.zinc, 0, lip - deep, 0));
      for (const s of [-1, 1]) {
        g.add(mesh(bx(0.5, deep, bz0), M.zinc, s * (bx0 / 2 - 0.25), lip - deep / 2, 0));
        g.add(mesh(bx(bx0, deep, 0.5), M.zinc, 0, lip - deep / 2, s * (bz0 / 2 - 0.25)));
        g.add(mesh(bx(1.4, 0.3, bz0 + 2), M.zinc, s * (bx0 / 2 + 0.3), lip, 0));
        g.add(mesh(bx(bx0 + 2, 0.3, 1.4), M.zinc, 0, lip, s * (bz0 / 2 + 0.3)));
      }
      g.add(mesh(cyl(1.3, 1.3, 0.3, 20), M.blackMetal, 0, lip - deep + 0.35, 0));
      // gooseneck tap
      g.add(mesh(cyl(0.6, 0.75, 9, 14), M.brass, 0, top + 5, -9.6));
      g.add(mesh(tapArc, M.brass, 0, top + 9.4, -6.6, 0, -Math.PI / 2, 0));
      g.add(mesh(cyl(0.55, 0.55, 2.2, 14), M.brass, 0, top + 8.4, -3.6));
      for (const s of [-1, 1]) g.add(mesh(cyl(0.9, 0.9, 1.6, 14), M.brass, s * 4, top + 1.4, -9.6));
      break;
    }
    case 'jug': {
      // 5-gallon bottle, 10.6 in across and 19.5 in tall; variant 1 has a rechargeable electric pump on the neck
      const J = jugMats();
      g.add(mesh(cyl(5.3, 5.1, 13.6, 36), J.shell, 0, 6.8, 0));
      g.add(mesh(cyl(4.95, 4.8, 12.6, 36), J.water, 0, 6.6, 0));
      for (const y of [3.4, 6.8, 10.2]) { const r = mesh(jugRib, J.shell, 0, y, 0, Math.PI / 2, 0, 0); g.add(r); }
      g.add(mesh(cyl(1.35, 5.3, 3.4, 36), J.shell, 0, 15.3, 0));
      g.add(mesh(cyl(1.15, 1.35, 1.9, 24), J.shell, 0, 17.9, 0));
      if (!p.variant) { g.add(mesh(cyl(1.35, 1.35, 1.1, 24), J.cap, 0, 19, 0)); break; }
      g.add(mesh(cyl(1.5, 1.7, 1.5, 28), J.black, 0, 18.7, 0));
      g.add(mesh(cyl(1.45, 1.5, 3.4, 28), J.white, 0, 21.1, 0));
      g.add(mesh(cyl(1.3, 1.45, 0.4, 28), J.black, 0, 23, 0));
      g.add(mesh(cyl(0.5, 0.5, 0.25, 18), J.led, 0, 23.25, 0));
      g.add(mesh(cyl(0.24, 0.24, 3, 12), J.steel, 0, 23.6, 0.95));
      g.add(mesh(jugSpout, J.steel, 0, 25.1, 3.65, 0, Math.PI / 2, 0));
      g.add(mesh(cyl(0.24, 0.24, 1.6, 12), J.steel, 0, 24.3, 6.35));
      // F in walk mode runs it: a thin stream into a cup
      const pour = new THREE.Group();
      pour.add(mesh(cyl(0.16, 0.12, 21.5, 8), J.water, 0, 12.8, 6.35), mesh(cyl(1.5, 1.2, 4.2, 20), J.shell, 0, 2.1, 6.9), mesh(cyl(1.3, 1.1, 2.4, 20), J.water, 0, 1.5, 6.9));
      pour.visible = false;
      g.add(pour);
      g.userData.pour = pour;
      break;
    }
    case 'fridge': {
      // rounded retro fridge: freezer above, fridge below, in the chosen colour lightened toward enamel
      const enamel = new THREE.MeshPhysicalMaterial({ color: new THREE.Color(col).lerp(new THREE.Color('#f3ecda'), 0.55), roughness: 0.3, clearcoat: 0.7, clearcoatRoughness: 0.2 });
      g.add(mesh(rbox(28, 62, 25, 3, 5), enamel, 0, 34, -1.5));
      g.add(mesh(rbox(27.6, 41, 3.4, 1.6, 5), enamel, 0, 24.2, 12.4));
      g.add(mesh(rbox(27.6, 18.6, 3.4, 1.6, 5), enamel, 0, 54.6, 12.4));
      for (const [y, h] of [[36, 12], [51, 7]]) {
        g.add(mesh(rbox(1.1, h, 1.1, 0.5), M.zinc, 11, y, 16));
        for (const s of [-1, 1]) g.add(mesh(bx(0.8, 0.8, 2), M.zinc, 11, y + s * (h / 2 - 1), 15));
      }
      g.add(mesh(bx(6, 1.2, 0.3), M.zinc, -8, 59, 14.2));
      for (const [x, z] of [[-11, -11], [11, -11], [-11, 9], [11, 9]]) g.add(mesh(cyl(1.2, 1, 3.4, 12), M.blackMetal, x, 1.7, z));
      break;
    }
    case 'bookshelf': {
      const w = M.wood;
      g.add(mesh(bx(36, 72, 0.75), w, 0, 36, -5.6));
      for (const s of [-1, 1]) g.add(mesh(bx(0.75, 72, 12), w, s * 17.6, 36, 0));
      for (let i = 0; i < 6; i++) g.add(mesh(bx(35, 0.75, 11.5), w, 0, 0.5 + i * 14.2, 0));
      const pal = ['#7a2e24', '#2d4a63', '#c9a24a', '#3f5b3a', '#e5dcc6', '#5a3a5e', '#a85a32', '#1f2b3a'];
      for (let s = 0; s < 5; s++) {
        let x = -16.5;
        while (x < 15.5) {
          const bw = 0.8 + rnd() * 1.6, bh = 8 + rnd() * 4.5;
          if (rnd() < 0.08) { x += 3; continue; }
          const mat = new THREE.MeshStandardMaterial({ color: pal[Math.floor(rnd() * pal.length)], roughness: 0.8 });
          const lean = x > 13 ? -0.15 : 0;
          g.add(mesh(bx(bw, bh, 8.5), mat, x + bw / 2, 0.9 + s * 14.2 + bh / 2, 0.5, 0, 0, lean));
          x += bw + 0.05;
        }
      }
      break;
    }
    case 'rug': {
      if (p.variant === 1) {
        const m = new THREE.MeshStandardMaterial({ map: roundRugTexture(col), roughness: 1 });
        const o = mesh(cyl(36, 36, 0.5, 56), m, 0, 0.3, 0);
        o.castShadow = false;
        g.add(o);
        break;
      }
      rugTex = rugTex || makeRugTexture();
      const m = new THREE.MeshStandardMaterial({ map: rugTex, roughness: 1, normalMap: M.textures.fabric.normal, normalScale: new THREE.Vector2(0.8, 0.8) });
      const r = mesh(bx(96, 0.4, 60), m, 0, 0.2, 0);
      r.castShadow = false;
      g.add(r);
      if (p.variant === 2) for (const o of g.children) { o.scale.z *= 0.5; o.position.z *= 0.5; }
      break;
    }
    case 'lamp': {
      // a classic floor lamp, 5'2" tall: weighted base, slim pole, linen shade on a wire frame
      const L = lampParts();
      g.add(mesh(L.base, L.brass));
      g.add(mesh(cyl(0.42, 0.42, 48, 16), L.brass, 0, 25.4, 0));
      for (const y of [18, 33.5]) g.add(mesh(cyl(0.62, 0.62, 0.7, 16), L.brass, 0, y, 0)); // where the pole screws together
      g.add(mesh(L.cup, L.brass, 0, 48.6, 0));
      g.add(mesh(cyl(0.7, 0.78, 2.1, 16), M.blackMetal, 0, 50.6, 0)); // socket
      const bulb = mesh(L.bulb, M.bulbGlass, 0, 51.6, 0); bulb.castShadow = false; g.add(bulb);
      for (const t of [0, Math.PI]) { const h = mesh(L.harp, L.brass, 0, 50, 0, 0, t, 0); h.castShadow = false; g.add(h); }
      const shade = mesh(L.shade, L.linen, 0, 55.4, 0); shade.castShadow = false; g.add(shade);
      const lining = mesh(L.shade, L.lining, 0, 55.4, 0); lining.scale.set(0.985, 1, 0.985); lining.castShadow = lining.receiveShadow = false; g.add(lining);
      for (const [r, y] of [[6.6, 60.9], [8.6, 49.9]]) { const ring = mesh(new THREE.TorusGeometry(r, 0.16, 8, 48), L.trim, 0, y, 0, Math.PI / 2); ring.castShadow = false; g.add(ring); }
      for (let k = 0; k < 3; k++) { const a = (k / 3) * Math.PI * 2; g.add(mesh(cyl(0.09, 0.09, 6.6, 6), L.brass, Math.cos(a) * 3.3, 60.7, Math.sin(a) * 3.3, 0, -a, Math.PI / 2)); }
      g.add(mesh(cyl(0.3, 0.5, 0.6, 12), L.brass, 0, 61.2, 0), mesh(new THREE.SphereGeometry(0.5, 14, 10), L.brass, 0, 61.9, 0)); // finial
      g.add(mesh(cyl(0.05, 0.05, 4.6, 5), L.brass, 1.7, 48.4, 0), mesh(new THREE.SphereGeometry(0.24, 10, 8), L.brass, 1.7, 46, 0)); // pull chain
      g.add(mesh(L.cord, M.blackMetal));
      lights.push({ pos: new THREE.Vector3(0, 54, 0), color: '#ffb366', intensity: 22, distance: 9, shadow: true });
      bulbs.push(new THREE.Vector3(0, 54, 0));
      break;
    }
    case 'lantern': {
      g.add(mesh(cyl(3, 3.4, 0.8, 16), M.blackMetal, 0, 0.4, 0));
      g.add(mesh(cyl(2.6, 3, 0.8, 16), M.blackMetal, 0, 9.4, 0));
      const glass = new THREE.Mesh(cyl(2.7, 2.7, 8.4, 16), new THREE.MeshStandardMaterial({ color: '#ffe1b0', emissive: '#ff9a40', emissiveIntensity: 1.6, transparent: true, opacity: 0.55, roughness: 0.1 }));
      glass.position.y = 5;
      g.add(glass);
      g.add(mesh(new THREE.TorusGeometry(1.8, 0.25, 6, 16), M.blackMetal, 0, 11.5, 0));
      lights.push({ pos: new THREE.Vector3(0, 5, 0), color: '#ff9a48', intensity: 6, distance: 5, flicker: 0.25 });
      bulbs.push(new THREE.Vector3(0, 5, 0));
      break;
    }
    case 'firepit': {
      const stone = new THREE.MeshStandardMaterial({ color: '#6b4232', roughness: 0.95 });
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * Math.PI * 2;
        const s = mesh(new THREE.IcosahedronGeometry(4.2 + rnd() * 1.4, 0), stone, Math.cos(a) * 16, 2.5, Math.sin(a) * 16, rnd(), rnd() * 3, rnd());
        s.scale.y = 0.7;
        g.add(s);
      }
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2 + 0.4;
        g.add(mesh(cyl(1.6, 1.8, 22, 10), M.darkWood, Math.cos(a) * 4, 4, Math.sin(a) * 4, Math.PI / 2 - 0.5, a, 0));
      }
      const ember = new THREE.MeshStandardMaterial({ color: '#2a0d04', emissive: '#ff5a14', emissiveIntensity: 5, roughness: 0.9 });
      g.add(mesh(cyl(9, 10, 2, 18), ember, 0, 1, 0));
      const flame = new THREE.Mesh(new THREE.ConeGeometry(5, 16, 12, 1, true), new THREE.MeshBasicMaterial({ color: '#ffb052', transparent: true, opacity: 0.75, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
      flame.position.y = 10;
      flame.userData.flame = true;
      g.add(flame);
      lights.push({ pos: new THREE.Vector3(0, 14, 0), color: '#ff7a2a', intensity: 40, distance: 12, flicker: 0.6, shadow: true });
      bulbs.push(new THREE.Vector3(0, 9, 0));
      break;
    }
    case 'steps': g.add(buildSteps(p.variant || 28)); break;
    case 'stairs': {
      const rise = p.variant ? p.variant : 96;
      const steps = Math.round(rise / 7.5);
      const r = rise / steps, run = 10;
      const L = steps * run;
      const ang = Math.atan2(rise, L);
      const len = Math.hypot(rise, L);
      for (const s of [-1, 1]) {
        const st = mesh(bx(2, 6, len), M.navy, s * 18, rise / 2 - 1, 0, ang, 0, 0);
        g.add(st);
        // landing post
        g.add(mesh(bx(3, rise, 3), M.navy, s * 18, rise / 2, -L / 2 - 1.5));
      }
      for (let i = 0; i < steps; i++) {
        const y = (i + 1) * r;
        const z = L / 2 - (i + 0.5) * run;
        g.add(mesh(bx(36, 1.5, run + 1), M.wood, 0, y - 0.75, z));
      }
      // handrail
      const rail = mesh(bx(1.6, 1.6, len), M.orange, 18, rise / 2 + 34, 0, ang, 0, 0);
      g.add(rail);
      for (let i = 0; i <= 3; i++) {
        const t = i / 3;
        g.add(mesh(bx(1.2, 34, 1.2), M.orange, 18, t * rise + 17, L / 2 - t * L));
      }
      g.userData.footprint = { w: 40, d: L + 3 };
      break;
    }
  }
  return { group: g, lights, bulbs };
}

/** Catenary-ish string of Edison bulbs between two points (inches, world). */
export function buildString(M, s) {
  const g = new THREE.Group();
  const a = new THREE.Vector3(...s.a), b = new THREE.Vector3(...s.b);
  const len = a.distanceTo(b);
  const sag = s.sag ?? Math.min(18, len * 0.06);
  const pts = [];
  const N = 40;
  for (let i = 0; i <= N; i++) {
    const t = i / N;
    const p = a.clone().lerp(b, t);
    p.y -= sag * 4 * t * (1 - t);
    pts.push(p);
  }
  const curve = new THREE.CatmullRomCurve3(pts);
  const cord = new THREE.Mesh(new THREE.TubeGeometry(curve, 60, 0.18, 5, false), M.cord);
  cord.castShadow = true;
  g.add(cord);
  const spacing = 18;
  const count = Math.max(2, Math.floor(len / spacing));
  const bulbs = [];
  const bulbGeo = new THREE.SphereGeometry(1.2, 12, 10);
  bulbGeo.scale(1, 1.4, 1);
  const socketGeo = cyl(0.6, 0.7, 1.6, 8);
  const inst = new THREE.InstancedMesh(bulbGeo, M.bulbGlass, count);
  const sock = new THREE.InstancedMesh(socketGeo, M.cord, count);
  const m = new THREE.Matrix4();
  for (let i = 0; i < count; i++) {
    const t = (i + 0.5) / count;
    const p = curve.getPointAt(t);
    m.makeTranslation(p.x, p.y - 3.2, p.z);
    inst.setMatrixAt(i, m);
    m.makeTranslation(p.x, p.y - 1.4, p.z);
    sock.setMatrixAt(i, m);
    bulbs.push(new THREE.Vector3(p.x, p.y - 3.2, p.z));
  }
  g.add(inst, sock);
  const lights = [];
  const per = 4;
  for (let i = 0; i < count; i += per) {
    const c = new THREE.Vector3();
    let n = 0;
    for (let k = i; k < Math.min(count, i + per); k++) { c.add(bulbs[k]); n++; }
    c.multiplyScalar(1 / n);
    lights.push({ pos: c, color: '#ffb46b', intensity: 2.2 * n, distance: 6 });
  }
  return { group: g, lights, bulbs, curve };
}

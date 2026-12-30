import * as THREE from 'three';
import { patchSeeThrough } from './seethrough.js';
import { Kit, around, canvasTex, grain } from './trailer.js';
import { KINDS, STACKS, campLen } from './site.js';
import { drawChiba } from './chiba.js';

/**
 * Models of what stands at Mars, except the Mesa (trailer.js) and Chiba (chiba.js). All in inches, merged by material and shared
 * between things of the same kind. Trailers point their hitch to -z; stacks and the solar trailer lie along x.
 */
const PLANAR = { ply: 96, sheets: 192, flame: 260, timber: 60, mats: 48, tarp: 90, ribs: 24 }; // inches one tile of the picture covers

let _mats;
function materials() {
  if (_mats) return _mats;
  const std = (o) => new THREE.MeshStandardMaterial(o), wall = (o) => patchSeeThrough(std(o)); // walls open up in see-through view
  const ply = canvasTex(512, 512, (g) => { g.fillStyle = '#c99a66'; g.fillRect(0, 0, 512, 512); grain(g, 0, 0, 512, 512, 260, 0.1); g.fillStyle = 'rgba(60,34,14,0.45)'; for (const v of [0, 256]) g.fillRect(0, v, 512, 1.5); g.fillRect(0, 0, 1.5, 512); });
  const sheets = canvasTex(1024, 1024, (g) => {
    const tint = ['#c98f52', '#d3a067', '#bd8145', '#dcb47d', '#c58a50', '#b87a44', '#d6a872', '#caa06c'];
    for (let r = 0; r < 4; r++) for (let c = 0; c < 2; c++) {
      g.fillStyle = tint[r * 2 + c]; g.fillRect(c * 512, r * 256, 512, 256); grain(g, c * 512, r * 256, 512, 256, 90, 0.1);
      g.fillStyle = 'rgba(50,28,12,0.6)'; g.fillRect(c * 512, r * 256, 512, 3); g.fillRect(c * 512, r * 256, 3, 256);
    }
  });
  const flame = canvasTex(1024, 1024, (g) => { // the orange, red and gold the walls are painted in
    g.fillStyle = '#c8661f'; g.fillRect(0, 0, 1024, 1024);
    let s = 7; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < 26; i++) {
      g.fillStyle = ['#a4301c', '#d6942c', '#b8481d', '#d98a26', '#8f2418'][i % 5]; g.globalAlpha = 0.8;
      const x = rnd() * 1024, y = rnd() * 1024, w = 90 + rnd() * 200, h = 26 + rnd() * 62;
      for (const ox of [-1024, 0, 1024]) for (const oy of [-1024, 0, 1024]) { g.beginPath(); g.ellipse(x + ox, y + oy, w, h, 0, 0, 7); g.ellipse(x + ox + w * 0.6, y + oy + h * 0.7, w * 0.6, h * 0.7, 0, 0, 7); g.fill(); }
    }
    g.globalAlpha = 1; grain(g, 0, 0, 1024, 1024, 200, 0.08);
  });
  const mats = canvasTex(256, 256, (g) => {
    g.fillStyle = '#37302e'; g.fillRect(0, 0, 256, 256);
    for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) { g.save(); g.translate(x * 32 + 16, y * 32 + 16); g.rotate((x + y) % 2 ? 0.8 : -0.8); g.fillStyle = '#4a413d'; g.fillRect(-10, -2, 20, 4); g.restore(); }
    g.fillStyle = '#1f1a19'; g.fillRect(0, 0, 256, 3); g.fillRect(0, 0, 3, 256);
  });
  const cells = canvasTex(512, 256, (g) => {
    g.fillStyle = '#0c0f16'; g.fillRect(0, 0, 512, 256); g.strokeStyle = 'rgba(150,170,200,0.32)'; g.lineWidth = 1.5;
    for (let i = 0; i <= 12; i++) { g.beginPath(); g.moveTo((i * 512) / 12, 0); g.lineTo((i * 512) / 12, 256); g.stroke(); }
    for (let i = 0; i <= 6; i++) { g.beginPath(); g.moveTo(0, (i * 256) / 6); g.lineTo(512, (i * 256) / 6); g.stroke(); }
    g.strokeStyle = '#aab1b8'; g.lineWidth = 8; g.strokeRect(0, 0, 512, 256);
  });
  const holes = canvasTex(64, 64, (g) => { g.fillStyle = '#ffffff'; g.fillRect(0, 0, 64, 64); g.fillStyle = '#1c2622'; for (const y of [16, 48]) { g.beginPath(); g.ellipse(32, y, 8, 10, 0, 0, 7); g.fill(); } });
  const ribs = canvasTex(256, 64, (g) => { for (let i = 0; i < 8; i++) { const k = g.createLinearGradient(0, i * 8, 0, i * 8 + 8); k.addColorStop(0, '#ffffff'); k.addColorStop(0.8, '#e4e4e4'); k.addColorStop(1, '#a9a9a9'); g.fillStyle = k; g.fillRect(0, i * 8, 256, 8); } });
  const word = (w, h, draw) => canvasTex(w, h, draw);
  const sign = word(1024, 320, (g) => {
    g.beginPath(); g.moveTo(20, 316); g.quadraticCurveTo(120, 20, 512, 10); g.quadraticCurveTo(904, 20, 1004, 316); g.closePath(); g.fillStyle = '#9c2417'; g.fill(); g.lineWidth = 10; g.strokeStyle = '#d9a045'; g.stroke();
    g.lineWidth = 6; for (const s of [-1, 1]) for (const k of [0, 34, 68]) { g.beginPath(); g.moveTo(512 + s * (410 - k), 300); g.quadraticCurveTo(512 + s * (330 - k), 110 + k * 0.4, 512 + s * (210 - k * 0.4), 90 + k * 0.6); g.stroke(); }
    g.fillStyle = '#e0a94e'; g.font = '700 170px Georgia, serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('chiba', 512, 196);
  });
  const eye = word(512, 420, (g) => {
    g.fillStyle = '#d9bd94'; g.fillRect(0, 0, 512, 420); grain(g, 0, 0, 512, 420, 120, 0.12);
    g.strokeStyle = '#8e2419'; g.lineCap = 'round';
    g.lineWidth = 11; g.beginPath(); g.moveTo(66, 236); g.quadraticCurveTo(240, 60, 446, 222); g.moveTo(66, 236); g.quadraticCurveTo(250, 330, 446, 222); g.stroke();
    g.lineWidth = 6; g.beginPath(); g.moveTo(70, 176); g.quadraticCurveTo(240, 26, 440, 172); g.stroke();
    g.fillStyle = '#b13a2a'; g.beginPath(); g.arc(254, 194, 62, 0, 7); g.fill(); g.fillStyle = '#5d130d'; g.beginPath(); g.arc(254, 194, 27, 0, 7); g.fill(); g.fillStyle = '#f0dcc0'; g.beginPath(); g.arc(274, 172, 10, 0, 7); g.fill();
    g.lineWidth = 5; for (let i = 0; i < 9; i++) { g.beginPath(); g.moveTo(74 + i * 13, 252 + i * 5); g.lineTo(62 + i * 13, 272 + i * 6); g.stroke(); }
  });
  const flower = word(512, 640, (g) => {
    g.fillStyle = '#cf6a24'; g.fillRect(0, 0, 512, 640); let s = 3; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < 1500; i++) { g.fillStyle = ['#d98b34', '#b9521c', '#e0a04a'][i % 3]; g.beginPath(); g.arc(rnd() * 512, rnd() * 640, 2 + rnd() * 5, 0, 7); g.fill(); }
    g.translate(256, 310); g.lineWidth = 8;
    for (const [n, r, a, b, c] of [[8, 150, 70, 34, '#7d1f18'], [8, 84, 46, 24, '#2f7f86'], [6, 44, 26, 16, '#d9b04a']]) for (let i = 0; i < n; i++) { g.save(); g.rotate((i * Math.PI * 2) / n); g.beginPath(); g.ellipse(0, -r, b, a, 0, 0, 7); g.fillStyle = c; g.fill(); g.strokeStyle = '#e8c15c'; g.stroke(); g.restore(); }
  });
  const dots = word(512, 512, (g) => { g.fillStyle = '#e7e2d8'; g.fillRect(0, 0, 512, 512); g.fillStyle = '#1c1a19'; for (let y = 0; y < 7; y++) for (let x = 0; x <= y; x++) { g.beginPath(); g.ellipse(150 + (x - y / 2) * 34, 330 - y * 26, 11, 9, 0.4, 0, 7); g.fill(); } g.font = '700 60px Georgia, serif'; g.fillText('MARS', 280, 330); });
  const exit = word(256, 100, (g) => { g.fillStyle = '#f3efe6'; g.fillRect(0, 0, 256, 100); g.fillStyle = '#c81f16'; g.font = '900 82px Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('EXIT', 128, 54); });
  const ddm = word(1024, 200, (g) => { g.fillStyle = '#2a1712'; g.fillRect(0, 0, 1024, 200); g.fillStyle = '#e8a04a'; g.font = '900 74px "Arial Black", Arial, sans-serif'; g.textAlign = 'center'; g.fillText('DOOM DEPARTMENT', 512, 88, 960); g.fillText('OF MAKERS', 512, 172, 960); });
  const film = (draw) => { const map = canvasTex(256, 144, draw); return std({ map, emissive: '#ffffff', emissiveMap: map, emissiveIntensity: 0.75, roughness: 0.25 }); };
  const dusk = (g, a, b, c) => { const k = g.createLinearGradient(0, 0, 0, 90); k.addColorStop(0, a); k.addColorStop(1, b); g.fillStyle = k; g.fillRect(0, 0, 256, 90); g.fillStyle = c; g.fillRect(0, 88, 256, 56); };
  return (_mats = {
    ply: wall({ map: ply, roughness: 0.85 }), sheets: std({ map: sheets, roughness: 0.9 }), sheets2: std({ map: sheets, roughness: 0.9, color: '#b4726a' }), flame: wall({ map: flame, roughness: 0.8 }),
    redwall: wall({ color: '#a82a1a', roughness: 0.75 }), whitewall: wall({ color: '#e5dfd3', roughness: 0.85 }), rustwall: wall({ color: '#8a4326', map: ribs, roughness: 0.75, metalness: 0.2 }), palewall: wall({ color: '#d6d2c8', map: ribs, roughness: 0.6 }),
    timber: std({ map: ply, color: '#dda06a', roughness: 0.85 }), plank: std({ color: '#d8c6ae', roughness: 0.9 }), concrete: std({ color: '#a39a8e', roughness: 0.95 }), floor: std({ map: ply, color: '#cfb79f', roughness: 0.9 }),
    green: std({ map: holes, color: '#4d6f62', roughness: 0.55, metalness: 0.25 }), brace: std({ color: '#46655a', roughness: 0.55, metalness: 0.25 }), whitepost: std({ map: holes, color: '#dfe3df', roughness: 0.6 }),
    yellow: std({ color: '#d9a21f', roughness: 0.5, metalness: 0.1 }), orange: std({ color: '#d9531c', roughness: 0.5 }), dark: std({ color: '#41201a', roughness: 0.75 }), lumber: std({ color: '#8f6328', roughness: 0.9 }), stock: std({ color: '#cdb486', roughness: 0.9 }), edge: std({ color: '#7d6238', roughness: 0.95 }),
    mats: std({ map: mats, roughness: 0.95 }), tarp: std({ color: '#1d2c31', roughness: 0.7 }), blue: std({ color: '#2f6f9c', roughness: 0.6 }),
    solar: std({ map: cells, roughness: 0.18, metalness: 0.3 }), steel: std({ color: '#bfc4c7', metalness: 0.75, roughness: 0.32 }), black: std({ color: '#1c1d1f', roughness: 0.6 }), rubber: std({ color: '#181818', roughness: 0.95 }), white: std({ color: '#f0eee7', roughness: 0.55 }), red: std({ color: '#b3231a', roughness: 0.5 }), machine: std({ color: '#e0a616', roughness: 0.45, metalness: 0.1 }), teal: std({ color: '#1f4a44', roughness: 0.6 }), brown: std({ color: '#54402c', roughness: 0.85 }), seat: std({ color: '#c9bda2', roughness: 0.8 }),
    glass: std({ color: '#7f979c', roughness: 0.06, metalness: 0.25, transparent: true, opacity: 0.28, depthWrite: false, side: THREE.DoubleSide }), pane: std({ color: '#141b20', roughness: 0.08, metalness: 0.4 }), clear: std({ color: '#7fb6dc', transparent: true, opacity: 0.6, roughness: 0.15 }),
    sign: std({ map: sign, transparent: true, roughness: 0.7 }), eye: std({ map: eye, roughness: 0.85 }), flower: std({ map: flower, roughness: 0.8 }), dots: std({ map: dots, roughness: 0.85 }), exit: std({ map: exit, emissive: '#ff4030', emissiveMap: exit, emissiveIntensity: 0.35 }), ddm: std({ map: ddm, roughness: 0.8 }),
    film0: film((g) => { dusk(g, '#6b4a5e', '#d98d4d', '#6e3f22'); g.fillStyle = '#3a1d14'; g.fillRect(70, 60, 116, 34); g.fillRect(60, 56, 136, 6); g.fillStyle = '#e8a24a'; g.fillRect(112, 72, 30, 22); }),
    film1: film((g) => { g.fillStyle = '#05060d'; g.fillRect(0, 0, 256, 144); g.strokeStyle = '#8fb4ff'; for (let r = 4; r < 62; r += 5) { g.globalAlpha = 1 - r / 70; g.beginPath(); g.ellipse(128, 72, r * 1.3, r * 0.8, r * 0.08, 0, 5.4); g.stroke(); } g.globalAlpha = 1; }),
    film2: film((g) => { dusk(g, '#5f8fae', '#cfe0dd', '#b9a07a'); g.fillStyle = '#2c2a2a'; g.fillRect(122, 78, 8, 26); g.beginPath(); g.arc(126, 74, 5, 0, 7); g.fill(); }),
    graph: film((g) => { g.fillStyle = '#04130d'; g.fillRect(0, 0, 256, 144); g.strokeStyle = 'rgba(80,190,130,0.3)'; for (let x = 0; x < 256; x += 26) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, 144); g.stroke(); } g.strokeStyle = '#6dffb0'; g.lineWidth = 3; g.beginPath(); for (let x = 0; x < 256; x++) g.lineTo(x, 72 + Math.sin(x * 0.09) * 40 * Math.cos(x * 0.013)); g.stroke(); }),
  });
}
const _paint = new Map();
const paint = (hex) => { if (!_paint.has(hex)) _paint.set(hex, new THREE.MeshStandardMaterial({ color: hex, map: materials().palewall.map, roughness: 0.5 })); return _paint.get(hex); };

// ------------------------------------------------------------------ small parts
export const V = (x, y, z) => new THREE.Vector3(x, y, z);
export const solid = (x0, x1, y0, y1, z0, z1) => new THREE.Box3(V(Math.min(x0, x1), y0, Math.min(z0, z1)), V(Math.max(x0, x1), y1, Math.max(z0, z1)));
/** A wheel with its axle along x. */
function wheel(k, x, z, r, w = 8, hub = 'steel') { k.cyl('rubber', r, r, w, x, r, z, 0, Math.PI / 2, 22); k.cyl(hub, r * 0.5, r * 0.5, w + 0.8, x, r, z, 0, Math.PI / 2, 14); }
/** One upright of a rack: the punched faces repeat every 4 inches. */
export function post(k, x, z, y0, y1, mat = 'green') {
  const g = new THREE.BoxGeometry(3, y1 - y0, 3), uv = g.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setY(i, uv.getY(i) * ((y1 - y0) / 4));
  k.at(mat, g, x, (y0 + y1) / 2, z);
}
/** An upright frame across z, braced. */
export function rackFrame(k, x, z0, z1, y0, y1) {
  post(k, x, z0 + 1.5, y0, y1); post(k, x, z1 - 1.5, y0, y1);
  const n = Math.max(1, Math.round((y1 - y0 - 12) / 44)), s = (y1 - y0 - 12) / n;
  for (let i = 0; i <= n; i++) k.box('brace', x - 0.8, x + 0.8, y0 + 6 + i * s - 0.8, y0 + 6 + i * s + 0.8, z0 + 3, z1 - 3);
  for (let i = 0; i < n; i++) { const a = i % 2 ? z1 - 3 : z0 + 3, b = i % 2 ? z0 + 3 : z1 - 3; k.bar('brace', [x, y0 + 6 + i * s, a], [x, y0 + 6 + (i + 1) * s, b], 1.5, 1.5); }
}
/** A flat plate through a line in the y-z plane, wide along x: a slope of roof or a row of solar panels. */
export function slope(k, mat, x0, x1, [za, ya], [zb, yb], t, opts = {}) {
  if (za > zb) [za, ya, zb, yb] = [zb, yb, za, ya]; // so its top side is always up
  const len = Math.hypot(zb - za, yb - ya), m = new THREE.Matrix4().makeRotationX(-Math.atan2(yb - ya, zb - za)).setPosition((x0 + x1) / 2, (ya + yb) / 2, (za + zb) / 2);
  if (!opts.panels) { k.add(mat, new THREE.BoxGeometry(x1 - x0, t, len).translate(0, t / 2, 0), m); return; }
  const w = (x1 - x0) / opts.panels;
  for (let i = 0; i < opts.panels; i++) {
    const at = new THREE.Matrix4().makeTranslation(-(x1 - x0) / 2 + (i + 0.5) * w, 0, 0).premultiply(m);
    // a frame of four rails with the cells let into it and a sheet behind: no two faces lie close together, so nothing flickers from afar
    const W = w - 1.5, R = 1.3;
    for (const s of [-1, 1]) { k.add('steel', new THREE.BoxGeometry(R, 1.8, len).translate(s * (W - R) / 2, 0.9, 0), at); k.add('steel', new THREE.BoxGeometry(W - 2 * R, 1.8, R).translate(0, 0.9, s * (len - R) / 2), at); }
    k.add(mat, new THREE.PlaneGeometry(len - 2 * R, W - 2 * R).rotateZ(Math.PI / 2).rotateX(-Math.PI / 2).translate(0, 1.2, 0), at);
    k.add('steel', new THREE.PlaneGeometry(W - 2 * R, len - 2 * R).rotateX(Math.PI / 2).translate(0, 0.3, 0), at);
  }
}
/** Hitch: an A of two bars, coupler and jack. */
function hitch(k, w, z, y = 20, len = 34) { for (const s of [-1, 1]) k.bar('black', [s * w * 0.32, y, z], [0, y, z - len + 3], 3, 4); k.box('black', -2.5, 2.5, y - 1, y + 4, z - len, z - len + 12); k.cyl('steel', 1.2, 1.2, y + 8, 0, (y + 8) / 2, z - len + 10); }
function windowOn(k, side, x, z0, z1, y0, y1) { k.box('black', x, x + side * 0.8, y0, y1, z0, z1); k.box('pane', x + side * 0.8, x + side, y0 + 1.5, y1 - 1.5, z0 + 1.5, z1 - 1.5); }

// ------------------------------------------------------------------ the models
const DRAW = {
  camper(k, p) {
    const L = campLen(p), a = -L / 2, b = L / 2, W = 48;
    k.box('body', -W, W, 24, 108, a, b, { r: 4 }); k.box('black', -W + 4, W - 4, 17, 24, a + 6, b - 6); k.box('white', -W - 0.6, W + 0.6, 106.5, 109, a + 1, b - 1, { r: 1 });
    for (const s of [-1, 1]) {
      k.box('dark', s * W, s * (W + 0.25), 44, 47, a + 4, b - 4); k.box('brown', s * W, s * (W + 0.25), 49, 50, a + 4, b - 4);
      for (const q of [L * 0.06, L * 0.06 + 34]) wheel(k, s * (W - 5), q, 13.5);
    }
    const n = Math.max(2, Math.round(L / 110));
    for (let i = 0; i < n; i++) { const z = a + ((i + 0.5) * L) / n; windowOn(k, -1, -W, z - 17, z + 17, 62, 86); if (i !== n - 1) windowOn(k, 1, W, z - 15, z + 15, 62, 86); }
    k.box('white', W, W + 1, 30, 101, b - 66, b - 38); k.box('pane', W + 1, W + 1.2, 74, 94, b - 60, b - 44); k.box('steel', W, W + 14, 18, 20, b - 66, b - 38); k.box('steel', W, W + 24, 9, 11, b - 66, b - 38); // door and steps
    k.box('pane', -22, 22, 66, 88, a - 0.4, a + 1); k.box('pane', -20, 20, 66, 86, b - 1, b + 0.4);
    k.box('white', -14, 14, 109, 120, -12, 20, { r: 3 }); for (const z of [a + L * 0.2, b - L * 0.16]) k.box('seat', -8, 8, 109, 112.5, z - 8, z + 8, { r: 1 });
    hitch(k, 96, a); for (const x of [-7, 7]) k.cyl('white', 6, 6, 18, x, 32, a - 12); k.box('black', -44, 44, 18, 22, b, b + 5); for (const s of [-1, 1]) k.box('red', s * 40 - 4, s * 40 + 4, 36, 46, b, b + 0.8);
  },
  eagle(k) { // a long fifth-wheel style trailer with three roof units and two slides
    const W = 50, a = -186, b = 186;
    k.box('body', -W, W, 24, 112, a, b, { r: 4 }); k.box('black', -W + 4, W - 4, 17, 24, a + 6, b - 6); k.box('white', -W - 0.6, W + 0.6, 110.5, 113, a + 1, b - 1, { r: 1 });
    k.box('body', W - 2, 78, 28, 107, -170, -26, { r: 2 }); k.box('white', W - 2, 79, 106, 108.5, -171, -25, { r: 1 }); k.box('body', W - 2, 74, 28, 107, 92, 150, { r: 2 }); k.box('white', W - 2, 75, 106, 108.5, 91, 151, { r: 1 });
    for (const [x, z0, z1] of [[78, -150, -108], [78, -86, -44], [74, 104, 138], [W, 0, 30]]) windowOn(k, 1, x, z0, z1, 62, 88);
    for (const z of [-140, -60, 20, 110]) windowOn(k, -1, -W, z - 18, z + 18, 62, 88);
    for (const s of [-1, 1]) { k.box('teal', s * W, s * (W + 0.3), 42, 47, s > 0 ? -24 : a + 4, s > 0 ? 90 : b - 4); for (const z of [36, 70]) wheel(k, s * (W - 5), z, 14); }
    k.box('white', W, W + 1, 30, 103, 52, 80); k.box('pane', W + 1, W + 1.2, 74, 95, 58, 74); k.box('steel', W, W + 13, 18, 20, 52, 80); k.box('steel', W, W + 23, 9, 11, 52, 80);
    for (const z of [-120, 0, 110]) k.box('white', -14, 14, 113, 124, z - 16, z + 16, { r: 3 });
    k.box('pane', -26, 26, 66, 90, a - 0.4, a + 1); k.box('pane', -24, 24, 66, 88, b - 1, b + 0.4);
    hitch(k, 100, a, 20, 32); for (const x of [-7, 7]) k.cyl('white', 6, 6, 18, x, 32, a - 12); k.box('black', -46, 46, 18, 22, b, b + 5);
    k.at('name', new THREE.PlaneGeometry(56, 14), -W - 0.4, 100, -20, 0, -Math.PI / 2);
  },
  cargo(k) {
    k.box('body', -46, 46, 22, 100, -104, 104, { r: 3 }); k.box('white', -46.5, 46.5, 98.5, 101, -103, 103, { r: 1 }); k.box('black', -42, 42, 16, 22, -100, 100);
    for (const s of [-1, 1]) for (const z of [8, 42]) { wheel(k, s * 42, z, 13); k.box('black', s * 38, s * 48, 27, 29, z - 17, z + 17); }
    k.box('steel', -44, 44, 26, 96, 104, 104.8); k.box('black', -0.5, 0.5, 26, 96, 104.8, 105.2); k.box('steel', 46, 46.8, 28, 92, -84, -50); hitch(k, 92, -104);
  },
  flatbed(k) {
    k.box('steel', -40, 40, 20, 24, -78, 98); k.box('floor', -38, 38, 24, 25.4, -76, 96); for (const s of [-1, 1]) { k.box('steel', s * 39, s * 41, 34, 36, -78, 98); for (let z = -78; z <= 98; z += 44) k.box('steel', s * 39, s * 41, 20, 36, z - 1, z + 1); wheel(k, s * 38, 16, 13); }
    for (const z of [-78, 97]) k.box('steel', -40, 40, 34, 36, z, z + 1); hitch(k, 80, -78, 20, 22);
  },
  shed(k) {
    k.box('brown', -60, 60, 4, 88, -70, 70); k.box('dark', -61, 61, 0, 4, -71, 71); for (let x = -56; x <= 56; x += 8) { k.box('dark', x - 0.4, x + 0.4, 5, 88, 70, 70.4); k.box('dark', x - 0.4, x + 0.4, 5, 88, -70.4, -70); }
    k.box('lumber', -18, 18, 5, 80, 70, 71.6); slope(k, 'dark', -64, 64, [-75, 88], [75, 104], 2.4); k.box('brown', -60, 60, 88, 102, 66, 70); for (const s of [-1, 1]) k.bar('brown', [s * 59, 88, -70], [s * 59, 101, 68], 2, 14);
  },
  pod(k) {
    k.box('white', -58, 58, 6, 108, -58, 58, { r: 7 }); k.box('black', -54, 54, 0, 6, -54, 54); k.box('concrete', -59, 59, 104, 107, -59, 59, { r: 1 });
    k.box('seat', -16, 16, 8, 90, 58, 59.2); k.box('pane', -9, 9, 60, 82, 59.2, 59.6); for (const s of [-1, 1]) windowOn(k, s, s * 58, -18, 18, 52, 82); k.box('steel', 11, 13, 46, 50, 59.2, 61);
  },
  tank(k) { k.cyl('white', 44, 44, 72, 0, 36, 0, 0, 0, 36); for (const y of [12, 30, 48, 64]) k.at('white', new THREE.TorusGeometry(44, 1.4, 6, 36), 0, y, 0, Math.PI / 2); k.cyl('white', 14, 43, 9, 0, 76.5, 0, 0, 0, 36); k.cyl('black', 9, 9, 3, 0, 82, 0); k.cyl('blue', 1.6, 1.6, 8, 0, 8, 47, Math.PI / 2); },
  solar(k) {
    k.box('steel', -120, 120, 22, 26, -30, 30); k.box('white', -146, -112, 26, 74, -36, 36, { r: 2 }); for (const s of [-1, 1]) { k.at('rubber', new THREE.CylinderGeometry(13, 13, 8, 22), 10, 13, s * 34, Math.PI / 2); k.at('steel', new THREE.CylinderGeometry(6, 6, 8.6, 14), 10, 13, s * 34, Math.PI / 2); }
    slope(k, 'solar', -108, 146, [-52, 92], [52, 46], 1.4, { panels: 4 }); for (const x of [-90, 20, 126]) { k.box('steel', x - 1.5, x + 1.5, 26, 78, -22, -19); k.box('steel', x - 1.5, x + 1.5, 26, 58, 22, 25); } for (const x of [-100, 100]) for (const s of [-1, 1]) k.box('black', x - 2, x + 2, 0, 24, s * 30 - 2, s * 30 + 2);
  },
  cart(k) {
    k.box('white', -23, 23, 12, 24, -52, 52, { r: 3 }); k.box('white', -22, 22, 22, 36, -54, -36, { r: 4 }); k.box('white', -22, 22, 22, 34, 8, 40, { r: 3 }); k.box('black', -20, 20, 11, 13, -36, 50);
    k.box('seat', -20, 20, 32, 37, -2, 18, { r: 2 }); k.box('seat', -20, 20, 40, 54, 16, 20, { r: 2 }); k.box('white', -25, 25, 74, 76, -40, 46, { r: 1 });
    for (const s of [-1, 1]) { for (const z of [-36, 34]) wheel(k, s * 20, z, 9.5, 7, 'white'); k.bar('black', [s * 21, 34, -40], [s * 21, 74, -28], 1.2, 1.2); k.bar('black', [s * 21, 34, 36], [s * 21, 74, 32], 1.2, 1.2); }
    k.bar('black', [-9, 30, -36], [-9, 46, -22], 1.2, 1.2); k.at('black', new THREE.TorusGeometry(6, 0.7, 8, 20), -9, 47, -21, -0.6);
  },
  rover(k) {
    k.box('red', -28, 28, 16, 28, -64, 66, { r: 3 }); k.box('red', -26, 26, 26, 38, -68, -34, { r: 5 }); k.box('black', -26, 26, 27, 29, -32, 62);
    for (const s of [-1, 1]) { for (const z of [-46, 48]) wheel(k, s * 31, z, 15, 10); for (const z of [-8, 32]) { k.box('seat', s * 14 - 10, s * 14 + 10, 28, 34, z - 10, z + 10, { r: 2 }); k.box('seat', s * 14 - 10, s * 14 + 10, 32, 52, z + 8, z + 13, { r: 2 }); } k.bar('black', [s * 27, 28, -34], [s * 24, 60, -18], 2, 2); k.box('black', s * 24 - 1, s * 24 + 1, 59, 61, -18, 52); k.bar('black', [s * 27, 28, 58], [s * 24, 60, 52], 2, 2); }
    k.box('black', -24, 24, 59, 61, -19, -17); k.box('black', -24, 24, 59, 61, 51, 53);
  },
  tractor(k, p) {
    const v = p.variant || 0;
    if (v === 1) { // mini loader
      k.box('machine', -22, 22, 12, 44, -20, 50, { r: 3 }); k.box('black', -18, 18, 44, 76, -10, 34, { r: 2 }); k.box('pane', -15, 15, 48, 72, -10.5, -9.5); k.box('machine', -20, 20, 75, 79, -14, 38, { r: 1 });
      for (const s of [-1, 1]) { for (const z of [-4, 34]) wheel(k, s * 24, z, 13, 9, 'machine'); k.bar('machine', [s * 25, 44, 46], [s * 25, 22, -40], 4, 6); } k.box('black', -29, 29, 4, 24, -62, -40, { r: 1 }); return;
    }
    const c = v === 2 ? 'red' : 'machine';
    k.box(c, -20, 20, 30, 62, -84, -20, { r: 4 }); k.box('black', -14, 14, 34, 58, -88, -84); k.box(c, -26, 26, 24, 44, -24, 62, { r: 3 }); k.box('pane', -25, 25, 44, 92, -18, 38, { r: 2 }); k.box(c, -29, 29, 91, 96, -24, 44, { r: 2 }); k.cyl('black', 2, 2, 30, 12, 76, -52);
    for (const s of [-1, 1]) { wheel(k, s * 30, -62, 19, 12, c); wheel(k, s * 32, 34, 28, 16, c); k.bar(c, [s * 24, 50, -30], [s * 24, 18, -112], 5, 8); for (const q of [[-18, 44], [38, 44]]) k.bar('black', [s * 25.4, q[1], q[0]], [s * 25.4, 92, q[0]], 2, 2); }
    k.box(c, -44, 44, 4, 30, -132, -112, { r: 1 }); k.box('black', -44, 44, 3, 5, -136, -112);
    if (v === 0) { k.bar(c, [0, 40, 62], [0, 106, 84], 9, 11); k.bar(c, [0, 106, 84], [0, 46, 124], 7, 9); k.box('black', -13, 13, 22, 46, 112, 134, { r: 2 }); for (const s of [-1, 1]) k.bar('black', [s * 14, 34, 60], [s * 40, 2, 72], 5, 5); } else { k.bar(c, [0, 48, 60], [0, 70, 122], 9, 10); k.box('black', -20, 20, 8, 60, 108, 122); }
  },
  stack(k, p) {
    const v = p.variant || 0, [, L, W, H] = STACKS[v], mat = ['stock', 'lumber', 'dark', 'orange', 'yellow', 'green', 'stock'][v];
    if (v === 5) { for (const [i, z] of [[0, 0], [1, 6]]) { const y = 1.5 + i * 3.4; for (const s of [-1, 1]) k.box('brace', -L / 2, L / 2, y, y + 3, z + s * 19 - 1.5, z + s * 19 + 1.5); for (let n = 0; n < 5; n++) { const x = -L / 2 + 10 + n * ((L - 20) / 4); k.box('brace', x - 0.8, x + 0.8, y + 0.6, y + 2.2, z - 18, z + 18); if (n < 4) k.bar('brace', [x, y + 1.4, z - 18], [x + (L - 20) / 4, y + 1.4, z + 18], 1.4, 1.4); } } return; }
    for (const x of [-L * 0.36, 0, L * 0.36]) k.box('edge', x - 2, x + 2, 0, 4, -W / 2, W / 2);
    if (v === 0 || v === 6) { for (let y = 4, i = 0; y < H - 1; y += 4.4, i++) k.box(i % 2 ? 'edge' : mat, -L / 2 + (i * 7) % 3, L / 2 - (i * 5) % 3, y, Math.min(H, y + 4), -W / 2 + (i * 3) % 2, W / 2 - (i * 11) % 2); return; }
    const w = v === 1 ? 7.6 : 5, h = v === 1 ? 3.4 : 4.6, rows = Math.floor((H - 4) / (h + 0.3)), cols = Math.floor(W / (w + 0.5));
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols - (r === rows - 1 ? 2 : 0); c++) { const z = -W / 2 + c * (w + 0.5), o = ((r * 7 + c * 5) % 5) * 1.6 - 3; k.box((r + c) % 4 === 3 && v === 1 ? 'edge' : mat, -L / 2 + 4 + o, L / 2 - 4 + o, 4 + r * (h + 0.3), 4 + r * (h + 0.3) + h, z, z + w); }
  },
  dome(k) { // a geodesic lattice: the upper half of a ball of triangles
    const R = 196, g = new THREE.IcosahedronGeometry(R, 2), P = g.attributes.position, seen = new Set(), at = (i) => [P.getX(i), P.getY(i), P.getZ(i)], key = (a) => a.map((v) => Math.round(v)).join(',');
    const tip = Math.atan(2 / (1 + Math.sqrt(5))), spin = ([x, y, z]) => [x * Math.cos(tip) - y * Math.sin(tip), x * Math.sin(tip) + y * Math.cos(tip), z];
    const ends = new Set();
    for (let i = 0; i < P.count; i += 3) for (const [m, n] of [[0, 1], [1, 2], [2, 0]]) {
      let a = spin(at(i + m)), b = spin(at(i + n)); if (a[1] < -R * 0.24 || b[1] < -R * 0.24) continue;
      a = [a[0], Math.max(1.5, a[1]), a[2]]; b = [b[0], Math.max(1.5, b[1]), b[2]];
      const id = [key(a), key(b)].sort().join('|'); if (seen.has(id)) continue; seen.add(id);
      const p = V(...a), q = V(...b), len = p.distanceTo(q); if (len < 2) continue;
      k.add('lumber', new THREE.CylinderGeometry(1.3, 1.3, len, 7), new THREE.Matrix4().compose(p.clone().add(q).multiplyScalar(0.5), new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), q.clone().sub(p).normalize()), V(1, 1, 1)));
      for (const e of [a, b]) if (!ends.has(key(e))) { ends.add(key(e)); k.at('steel', new THREE.SphereGeometry(2.4, 8, 6), ...e); }
    }
  },
};

/** The workshop: a tall shed, open on the side toward Chiba (-x), with racks and benches to work at. */
function drawWorkshop(k, roof) {
  const X = 168, Z = 222, H = 176, solids = [], S = (...a) => solids.push(solid(...a));
  k.box('concrete', -X, X, 0, 2, -Z, Z); S(-X, X, 0, 2, -Z, Z);
  const side = (along, at, dir, a0, a1, holes) => {
    const out = along === 'z' ? [dir, 0] : [0, dir], put = (m, d0, d1, b0, b1, y0, y1) => (along === 'z' ? k.box(m, at + dir * d0, at + dir * d1, y0, y1, b0, b1, { out }) : k.box(m, b0, b1, y0, y1, at + dir * d0, at + dir * d1, { out }));
    for (const [b0, b1, y0, y1] of around(a0, a1, 0, 96, holes)) { put('palewall', -0.8, 0, b0, b1, y0, y1); put('ply', -1.8, -0.8, b0, b1, y0, y1); if (along === 'z') S(at, at - dir * 1.8, y0, y1, b0, b1); else S(b0, b1, y0, y1, at, at - dir * 1.8); }
    for (const [b0, b1, y0, y1] of around(a0, a1, 96, H, holes)) { put(along === 'z' && dir < 0 ? 'flame' : 'rustwall', -0.8, 0, b0, b1, y0, y1); put('ply', -1.8, -0.8, b0, b1, y0, y1); if (y0 < 110) (along === 'z' ? S(at, at - dir * 1.8, y0, y1, b0, b1) : S(b0, b1, y0, y1, at, at - dir * 1.8)); }
  };
  side('z', -X, -1, -Z, Z, [{ a0: -170, a1: 40, y0: 2, y1: 132 }, { a0: 96, a1: 134, y0: 2, y1: 84 }]);
  side('z', X, 1, -Z, Z, [{ a0: -60, a1: 36, y0: 52, y1: 88 }]); side('x', -Z, -1, -X, X, [{ a0: -50, a1: 46, y0: 52, y1: 88 }]); side('x', Z, 1, -X, X, []);
  k.box('glass', X - 1, X - 0.6, 52, 88, -60, 36); k.box('glass', -50, 46, 52, 88, -Z + 0.6, -Z + 1);
  k.at('ddm', new THREE.PlaneGeometry(200, 34), -X - 0.4, 153, -65, 0, -Math.PI / 2);
  for (const z of [-216, -72, 72, 216]) for (const x of [-X + 6, 0, X - 6]) { if (x === 0 && Math.abs(z) === 72) continue; post(k, x, z, 2, H); S(x - 2, x + 2, 2, H, z - 2, z + 2); }
  for (const x of [-X + 6, 0, X - 6]) roof.box('yellow', x - 1.4, x + 1.4, H - 6, H, -216, 216);
  for (let z = -210; z <= 210; z += 42) roof.box('timber', -X, X, H, H + 5.5, z - 0.8, z + 0.8);
  roof.box('ply', -X - 6, X + 6, H + 5.5, H + 6.5, -Z - 6, Z + 6); roof.box('plank', -X - 6, X + 6, H + 6.5, H + 7, -Z - 6, Z + 6); // pale sheets, two of them bare
  roof.box('lumber', -130, -62, H + 7, H + 7.6, -190, -112); roof.box('lumber', -120, -50, H + 7, H + 7.6, 40, 118);
  // racks of parts at the back, benches down the sides
  for (const z of [-216, -122, -28]) rackFrame(k, 142, z, z + 2 + 0.01 + 40, 2, 122);
  for (const y of [40, 80, 118]) { for (const x of [128, 158]) k.box('orange', x - 1.2, x + 1.2, y - 4, y, -214, 12); k.box('floor', 126, 160, y, y + 0.8, -214, 12); }
  for (const [x, y, z, c, h] of [[143, 40.8, -190, 'black', 14], [143, 40.8, -150, 'blue', 12], [143, 40.8, -96, 'yellow', 10], [143, 80.8, -170, 'red', 14], [143, 80.8, -110, 'black', 12], [143, 80.8, -30, 'teal', 16], [143, 40.8, -20, 'black', 14]]) k.box(c, x - 11, x + 11, y, y + h, z - 14, z + 14, { r: 1.5 });
  S(126, 162, 2, 122, -218, 16);
  const bench = (x0, x1, z0, z1) => { k.box('ply', x0, x1, 34, 36, z0, z1); for (const x of [x0 + 3, x1 - 3]) for (const z of [z0 + 3, z1 - 3]) k.box('timber', x - 1.8, x + 1.8, 2, 34, z - 1.8, z + 1.8); k.box('ply', x0 + 2, x1 - 2, 12, 13, z0 + 2, z1 - 2); S(x0, x1, 2, 36, z0, z1); };
  bench(-120, 100, 190, 219); bench(-110, 30, -219, -190); bench(-50, 46, 40, 88);
  k.box('timber', -110, 90, 60, 100, 219.4, 220.2); for (let i = 0; i < 12; i++) { const x = -100 + i * 16; k.box(i % 3 ? 'steel' : 'orange', x - 0.8, x + 0.8, 66 + (i % 4) * 3, 92, 218, 219.4); k.box('black', x - 2, x + 2, 90, 94, 217.6, 219.4); }
  k.box('machine', -92, -66, 36, 56, 196, 214, { r: 2 }); k.cyl('steel', 5, 5, 1, -40, 40, 204, Math.PI / 2); k.box('black', -50, -30, 36, 40, 196, 212); k.box('orange', 10, 26, 36, 46, 198, 212, { r: 2 }); k.box('blue', -90, -64, 36, 50, -214, -198, { r: 1 }); k.box('black', -30, 0, 36, 40, 54, 74, { r: 1 }); k.box('steel', 14, 30, 36, 43, 58, 70, { r: 1 });
  k.box('dark', 40, 100, 2, 7, 120, 168); k.box('stock', 42, 98, 7, 24, 122, 166); S(40, 100, 2, 24, 120, 168); // sheet goods
  return { solids, lights: [{ pos: V(-60, 150, -90), color: '#ffd9a8', intensity: 16, distance: 8 }, { pos: V(-20, 150, 120), color: '#ffd9a8', intensity: 14, distance: 8 }], bulbs: [V(-60, 156, -90), V(-20, 156, 120)] };
}

const built = new Map();
const SKY = new Set(['glass', 'sign', 'exit', 'clear']);
/** Build one of the things in site.js. Same shape as buildProp. */
export function buildSite(p) {
  const M = materials(), inside = KINDS[p.type].inside, id = `${p.type}|${p.type === 'chiba' || p.type === 'workshop' ? (p.rot || 0).toFixed(3) : p.variant || 0}`;
  if (!built.has(id)) {
    const k = new Kit(inside ? p.rot || 0 : 0, { ...PLANAR, sheets2: 192, floor: 96, rustwall: 24, palewall: 24, body: 40, timber: 60 }), roof = new Kit(inside ? p.rot || 0 : 0, k.planar);
    const extra = p.type === 'chiba' ? drawChiba(k, roof) : p.type === 'workshop' ? drawWorkshop(k, roof) : (DRAW[p.type](k, p), null);
    const h = KINDS[p.type].h(p), solids = extra ? extra.solids : p.type === 'dome' ? [] : KINDS[p.type].parts(p).map((q) => solid(q.x0, q.x1, 0, h, q.z0, q.z1));
    built.set(id, { shell: k.join(), roof: roof.join(), solids, lights: [], bulbs: [], ...(extra && { lights: extra.lights, bulbs: extra.bulbs }) });
  }
  const T = built.get(id), g = new THREE.Group(), body = p.color ? paint(p.color) : M.white;
  const make = (parts, into) => { for (const [mat, geo] of parts) { const m = new THREE.Mesh(geo, mat === 'body' ? body : mat === 'name' ? eagleName() : M[mat]); m.castShadow = !SKY.has(mat); m.receiveShadow = true; into.add(m); } return into; };
  make(T.shell, g);
  g.userData.solids = T.solids;
  if (T.roof.length) { g.add((g.userData.roof = make(T.roof, new THREE.Group()))); g.userData.open = p.variant === 1; }
  return { group: g, lights: T.lights, bulbs: T.bulbs };
}
let _eagle;
const eagleName = () => _eagle || (_eagle = new THREE.MeshStandardMaterial({ transparent: true, roughness: 0.6, depthWrite: false, map: canvasTex(512, 128, (g) => { g.fillStyle = '#1f4a44'; g.font = 'italic 900 104px Georgia, serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('EAGLE', 256, 68, 490); }) }));
/** The roof of a building goes away when it is taken off or when you look into the buildings. */
export function liftRoof(g, see) {
  const u = g.userData; if (!u.roof) return;
  const on = !u.open && see < 0.5;
  if (u.roofOn !== on) { u.roofOn = on; for (const m of u.roof.children) m.visible = on; }
}

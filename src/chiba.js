import * as THREE from 'three';
import { V, post, rackFrame, slope, solid } from './yard.js';
import { around } from './trailer.js';

/**
 * Chiba, from photos and the drone picture. It runs east-west: the porch with the couches and the sign at the east end (+x),
 * then the inside part (kitchen on the north side, hang room and electronics on the south side), a breezeway right through,
 * and the hall of screens to the west. A tall middle aisle of pallet racks, with a lower roof sloping off on each side.
 * Inches, middle of the building at 0, 0. Loose furniture is not here: it is ordinary things, listed in site.js.
 */
const W = -740, G = -152, E = 588, P = 740, N = -372, S = 290, GAP = -312, NEAR = -228; // west wall, hall's east wall, front wall, porch edge, north, south, the notch between the wings
const UP = 32, HALL = 14, LOW = 1.2; // floors
const ROOF = 142;
/** Underside of the roof over a line that runs east-west. */
const under = (z) => (z < -96 ? 132 + ((z + 96) * 26) / 284 : z > 96 ? 130 - ((z - 96) * 30) / 204 : ROOF);

export function drawChiba(k, roof) {
  const solids = [], block = (...a) => solids.push(solid(...a));

  // ---------------------------------------------------------------- walls
  /** along 'z': a wall at x = at, facing dir. Its top follows the roof. holes: { a0, a1, y0, y1 } */
  const wall = (along, at, dir, a0, a1, holes, skin, lining = 'ply') => {
    const s = new THREE.Shape(), z = along === 'z', out = z ? [dir, 0] : [0, dir], top = (a) => (z ? under(a) : under(at)), cut = z ? [-96.01, -96, 96, 96.01].filter((v) => v > a0 && v < a1) : [];
    s.moveTo(a0, 0); s.lineTo(a1, 0); for (const a of [a1, ...cut.reverse(), a0]) s.lineTo(a, top(a));
    s.closePath();
    for (const h of holes) s.holes.push(new THREE.Path([[h.a0, h.y0], [h.a0, h.y1], [h.a1, h.y1], [h.a1, h.y0]].map(([a, y]) => new THREE.Vector2(a, y))));
    for (const [mat, d0, d1] of [[skin, -0.8, 0], [lining, -1.8, -0.8]]) {
      const g = new THREE.ExtrudeGeometry(s, { depth: d1 - d0, bevelEnabled: false }), lo = Math.min(at + dir * d0, at + dir * d1), hi = Math.max(at + dir * d0, at + dir * d1);
      const m = z ? new THREE.Matrix4().makeBasis(V(0, 0, 1), V(0, 1, 0), V(-1, 0, 0)).setPosition(hi, 0, 0) : new THREE.Matrix4().makeTranslation(0, 0, lo);
      k.add(mat, g, m, out);
    }
    for (const [b0, b1, y0, y1] of around(a0, a1, 0, Math.min(top(a0), top(a1)), holes)) if (z) block(at, at - dir * 1.8, y0, y1, b0, b1); else block(b0, b1, y0, y1, at, at - dir * 1.8);
  };
  const hole = (a0, a1, y0, y1) => ({ a0, a1, y0, y1 });
  /** Sliding glass in a hole: n panes side by side; the open one has slid behind its neighbour. */
  const slider = (along, at, dir, { a0, a1, y0, y1 }, n, open, frame = 'white') => {
    const z = along === 'z', put = (m, d0, d1, b0, b1, v0, v1) => (z ? k.box(m, at + dir * d0, at + dir * d1, v0, v1, b0, b1) : k.box(m, b0, b1, v0, v1, at + dir * d0, at + dir * d1)), w = (a1 - a0) / n;
    put(frame, -2.4, 0.8, a0 - 1, a0 + 1.4, y0, y1); put(frame, -2.4, 0.8, a1 - 1.4, a1 + 1, y0, y1); put(frame, -2.4, 0.8, a0, a1, y1 - 1.4, y1 + 1); put(frame, -2.4, 0.8, a0, a1, y0 - 0.6, y0 + 0.4);
    for (let i = 0; i < n; i++) {
      const j = i === open ? (i ? i - 1 : 1) : i, d = i === open ? -2 : -1, b0 = a0 + j * w + (i === open ? 4 : 0), b1 = b0 + w;
      put('glass', d - 0.1, d + 0.1, b0 + 2, Math.min(a1, b1) - 2, y0 + 3, y1 - 3);
      for (const [q0, q1, v0, v1] of [[b0, b0 + 2, y0, y1], [Math.min(a1, b1) - 2, Math.min(a1, b1), y0, y1], [b0, Math.min(a1, b1), y0, y0 + 3], [b0, Math.min(a1, b1), y1 - 3, y1]]) put(frame, d - 0.4, d + 0.4, q0, q1, v0, v1);
      if (i !== open) { if (z) block(at, at - dir * 2, y0, y1, a0 + i * w, a0 + (i + 1) * w); else block(a0 + i * w, a0 + (i + 1) * w, y0, y1, at, at - dir * 2); }
    }
  };
  const FRONT = hole(-50, 50, UP + 0.6, 114), BAND = hole(-244, -104, 86, 110), CORNER = hole(130, 270, 2, 84); // the front, as in the photo
  wall('z', E, 1, N, S, [FRONT, BAND, CORNER], 'flame');
  slider('z', E, 1, FRONT, 3, 2, 'black'); slider('z', E, 1, CORNER, 3, 2, 'black');
  k.box('glass', E - 1, E - 0.8, 86, 110, -244, -104); for (const z of [-244, -174, -104]) k.box('timber', E - 2, E + 0.8, 86, 110, z - 1, z + 1);
  k.at('sign', new THREE.PlaneGeometry(108, 27), E + 1.2, 127.5, 0, 0, Math.PI / 2);
  wall('x', N, -1, 0, P, [], 'flame', 'ply'); k.box('flame', E, P, UP, under(N) - 1, N + 1.8, N + 2.4);
  const SUN = hole(460, 572, 2, 84), SIDE = hole(236, 318, 2, 84);
  wall('x', S, 1, 0, E, [SUN, SIDE], 'flame'); slider('x', S, 1, SUN, 3, 1); slider('x', S, 1, SIDE, 2, 0, 'black');
  k.at('dots', new THREE.PlaneGeometry(94, 94), 388, 50, S + 0.4);
  const IN = hole(-80, 30, UP + 0.6, 112), LOWER = hole(140, 250, 2, 84);
  wall('z', 0, -1, N, S, [IN, LOWER], 'ply'); slider('z', 0, -1, IN, 2, 1); slider('z', 0, -1, LOWER, 3, 0);
  k.box('redwall', -0.9, -0.3, 114, 134, -90, 90); // painted red over the door
  const SCREENS = hole(-80, 30, HALL + 0.6, 98);
  wall('z', G, 1, NEAR, S, [SCREENS], 'ply'); slider('z', G, 1, SCREENS, 2, 1);
  wall('x', S, 1, W, G, [], 'ply');
  const WEST = hole(110, 200, 2, 86);
  wall('z', W, -1, N, S, [WEST], 'redwall'); slider('z', W, -1, WEST, 2, 0, 'black'); k.at('flower', new THREE.PlaneGeometry(80, 98), W - 0.4, 50, 247, 0, -Math.PI / 2);
  wall('x', N, -1, W, GAP, [], 'redwall'); wall('z', GAP, 1, N, NEAR, [], 'ply');
  const EXIT = hole(-292, -214, 2, 84);
  wall('x', NEAR, -1, GAP, G, [EXIT], 'ply'); k.at('exit', new THREE.PlaneGeometry(15, 6), -253, 90, NEAR + 2); for (const x of [-293, -213]) k.box('timber', x - 1.5, x + 1.5, 2, 86, NEAR - 0.6, NEAR + 2.4);

  // ---------------------------------------------------------------- floors
  k.box('floor', 1.8, P, UP - 1.2, UP, N + 1.8, 96); block(0, P, 0, UP, N, 96);
  for (const z of [N + 4, -98, -54, 54, 95]) for (const x of [E, P]) k.box('yellow', x === E ? 2 : E, x, UP - 5.6, UP - 1.2, z - 1.2, z + 1.2);
  for (let x = 640; x <= P; x += 48) k.box('timber', x - 0.8, x + 0.8, UP - 5, UP - 1.2, N, 96);
  for (const z of [N + 6, -240]) post(k, P - 3, z, 0, UP - 1.2);
  k.box('timber', P - 1, P + 0.6, UP - 5.6, UP, N, 96);
  k.box('ply', 1.8, E - 1.8, 0, UP, 95, 96); // the knee wall down to the hang room
  k.box('floor', W + 1.8, G - 1.8, HALL - 1.2, HALL, -96, 96); block(W, G, 0, HALL, -96, 96); for (const z of [-96, 96]) k.box('ply', W + 1.8, G - 1.8, 0, HALL - 1.2, z - 0.6, z + 0.6);
  const mat = (x0, x1, z0, z1, h = 0.9) => k.box('mats', x0, x1, 0, h, z0, z1);
  mat(1.8, E - 1.8, 96, S - 1.8, LOW); mat(G, 0, NEAR - 60, S + 40); mat(-270, -56, N, NEAR - 60);
  k.box('tarp', W + 1.8, G - 1.8, 0, 0.7, 96, S - 1.8); k.box('tarp', W + 1.8, GAP - 1.8, 0, 0.7, N + 1.8, -96); k.box('tarp', GAP - 1.8, G - 1.8, 0, 0.7, NEAR + 1.8, -96); k.box('blue', -520, -400, 0.7, 1, -190, -104);
  mat(E, P + 60, 100, S + 24); mat(P + 4, P + 100, -54, 100); mat(0, E, S, S + 46); mat(-700, -560, N - 40, N); mat(60, 200, N - 44, N); mat(P + 4, P + 60, -330, -190); mat(W - 70, W, 90, 220);
  // front steps of old planks
  for (const [i, x] of [[0, 764], [1, 752], [2, 742]]) { const y = 8 + i * 8, z = 54 - i * 3; k.box('plank', x - 2, x + 12, y - 1.6, y, -z, z); for (const q of [-40, 0, 40]) k.box('dark', x + 1, x + 9, 0, y - 1.6, q - 0.8, q + 0.8); }
  block(764, 778, 0, 8, -50, 50); block(752, 764, 0, 16, -50, 50); block(740, 752, 0, 24, -50, 50); k.box('plank', P + 0.6, P + 1.8, UP - 7, UP, -62, 52);
  // the bench in the hang room is also the step up to the kitchen floor
  for (let i = 0; i < 4; i++) k.box('timber', 452, 540, 15.6, 17, 98 + i * 5, 102 + i * 5); for (const x of [456, 534]) k.box('timber', x - 1.6, x + 1.6, LOW, 15.6, 99, 116); block(452, 540, 0, 17, 96, 118);
  // stairs in the breezeway, up from both ends to the landing at the door
  k.box('dark', -44, -0.9, UP - 1.4, UP, -82, 32); block(-44, 0, 0, UP, -82, 32);
  for (let i = 0; i < 3; i++) for (const [z0, z1] of [[-82 - (i + 1) * 13, -82 - i * 13], [32 + i * 13, 32 + (i + 1) * 13]]) { const y = 24 - i * 8; k.box('dark', -44, -0.9, y - 1.4, y, z0, z1); k.box('brown', -43, -1.5, y - 8, y - 1.4, (z0 + z1) / 2 - 0.5, (z0 + z1) / 2 + 0.5); block(-44, 0, 0, y, z0, z1); }
  for (const z of [-80, 30]) k.box('timber', -44, -40, 0, UP - 1.4, z - 1.8, z + 1.8);
  const rail = (z) => (z < -82 ? UP + (z + 82) * 0.615 : z > 32 ? UP - (z - 32) * 0.615 : UP);
  for (let z = -120; z <= 70; z += 5) k.box('white', -44, -43, Math.max(0, rail(z)) + 3, rail(z) + 36, z - 0.5, z + 0.5);
  for (const [a, b] of [[-121, -82], [-82, 32], [32, 71]]) for (const y of [3, 36]) k.bar('white', [-43.5, rail(a) + y, a], [-43.5, rail(b) + y, b], 1.8, 1.8);
  for (const z of [-121, -82, 32, 71]) k.box('white', -45, -42, Math.max(0, rail(z) - 24), rail(z) + 38, z - 1.5, z + 1.5); block(-45, -42, 0, UP + 36, -122, 72);
  k.box('timber', G + 1, G + 15, 6, 7.4, -60, 20); for (const z of [-54, 14]) k.box('timber', G + 2, G + 13, 0, 6, z - 1, z + 1);
  block(G, G + 15, 0, 7.4, -60, 20);

  // ---------------------------------------------------------------- racks and roof
  const LINES = [-734, -588, -442, -296, -158, 6, 150, 296, 440, 582, 734], hall = (x) => x < G, outside = (x) => x > E;
  for (const x of LINES) for (const [z0, z1] of [[-96, -54], [54, 96]]) {
    const y0 = outside(x) ? 0 : x > 0 ? UP : HALL; rackFrame(k, x, z0, z1, y0, ROOF - 6);
    block(x - 2, x + 2, y0, ROOF - 6, z0, z0 + 3); block(x - 2, x + 2, y0, ROOF - 6, z1 - 3, z1); if (outside(x) || hall(x)) block(x - 1.5, x + 1.5, y0, y0 + 60, z0, z1);
  }
  for (const z of [-95, -55, 55, 95]) for (let i = 0; i + 1 < LINES.length; i++) k.box('yellow', LINES[i] + 1.5, LINES[i + 1] - 1.5, ROOF - 11, ROOF - 6, z - 1.3, z + 1.3);
  for (const x of [E + 4, P - 4]) k.box('timber', x - 1.6, x + 1.6, under(S) - 8, under(S) - 1, 96, S);
  for (const [x, z] of [[P - 4, S - 4], [P - 4, 190], [P - 4, -240], [P - 4, N + 6]]) { k.box('timber', x - 1.8, x + 1.8, z < 0 ? UP : 0, under(z) - 1, z - 1.8, z + 1.8); block(x - 2, x + 2, 0, 100, z - 2, z + 2); }
  // timbers: across the middle, and down each slope
  for (let x = W + 8; x <= P + 24; x += 48) {
    roof.box('timber', x - 0.8, x + 0.8, ROOF - 5.6, ROOF, -108, 78);
    if (x < P) roof.bar('timber', [x, under(97) - 3, 97], [x, under(S + 8) - 3, S + 8], 1.6, 5.4);
    if (x < P && (x < GAP || x > 0 || true)) { const end = x > GAP && x < 0 ? NEAR - 4 : N - 8; roof.bar('timber', [x, under(-97) - 3, -97], [x, under(end) - 3, end], 1.6, 5.4); }
  }
  const T = 0.9, at = (z) => [z, under(z)];
  roof.box('sheets', W - 6, P + 34, ROOF, ROOF + T, -110, 80);
  slope(roof, 'sheets', W - 8, P - 4, [S + 12, under(S + 12)], at(96.01), T);
  slope(roof, 'sheets2', W - 6, GAP + 6, at(-96.01), [N - 10, under(N - 10)], T); slope(roof, 'sheets', 0, P + 8, at(-96.01), [N - 10, under(N - 10)], T); slope(roof, 'sheets', GAP + 6, 0, at(-96.01), [NEAR - 6, under(NEAR - 6)], T);
  for (const [x0, x1, z0, z1, m] of [[582, 700, -350, -290, 'red'], [470, 520, 150, 240, 'plank'], [250, 340, 140, 200, 'whitewall'], [-180, -90, 130, 180, 'concrete'], [650, 730, 190, 280, 'plank'], [300, 420, -330, -230, 'plank']]) slope(roof, m, x0, x1, [Math.max(z0, z1), under(Math.max(z0, z1)) + 1], [Math.min(z0, z1), under(Math.min(z0, z1)) + 1], 0.7); // patches
  for (const [z0, z1, m] of [[-110, -94, 'ply'], [78, 82, 'ply']]) roof.box(m, W, P, z0 < 0 ? 132 : 138, ROOF, z0 < 0 ? -97 : 80, z0 < 0 ? -96 : 81);
  slope(roof, 'solar', W, P - 16, [114, 129], [76, 158], 1.4, { panels: 13 }); // the long strip that closes the step in the roof
  for (const x of [W + 2, -250, 240, P - 18]) { roof.bar('timber', [x, ROOF + 1, 78], [x, 156, 78], 1.6, 3); }
  slope(roof, 'solar', -290, 466, [6, 146], [-24, 175], 1.4, { panels: 7 }); for (const x of [-289, 89, 465]) { roof.bar('whitewall', [x, ROOF + 1, -58], [x, 173, -24], 1, 4); }
  slope(roof, 'whitewall', -290, 466, [-26, 174], [-60, 143], 0.7);
  roof.cyl('black', 1.4, 1.4, 74, 520, 178, 66); roof.at('steel', new THREE.SphereGeometry(17, 22, 8, 0, Math.PI * 2, 0, 0.75), 526, 199, 66, 0, 0, 1.2 + Math.PI);
  // headroom, so a jump stays under the roof
  for (const [z0, z1] of [[-372, -300], [-300, -228], [-228, -160], [-160, -96], [-96, 96], [96, 160], [160, 226], [226, 290]]) { const y = Math.min(under(z0), under(z1)) - 2; block(z1 <= NEAR ? 0 : W, P, y, y + 6, z0, z1); if (z1 <= NEAR) block(W, GAP, y, y + 6, z0, z1); }
  // the little porch on the south side
  for (const x of [306, 526]) { k.box('timber', x - 1.8, x + 1.8, 0, 92, 384, 387.6); block(x - 2, x + 2, 0, 92, 383, 388); k.bar('timber', [x, 95, S], [x, 90, 388], 1.6, 5.4); } k.box('timber', 304, 528, 86, 92, 384, 386); slope(roof, 'sheets', 300, 532, [392, 93], [S + 1, 98], T);

  // ---------------------------------------------------------------- the solar array leaning at the southwest
  slope(k, 'solar', -735, -335, [370, 14], [306, 94], 1.4, { panels: 8 });
  for (let x = -732; x <= -334; x += 57) { k.bar('timber', [x, 12, 368], [x, 94, 303], 1.6, 3.4); k.bar('timber', [x, 90, 305], [x, 0, 300], 1.6, 3.4); k.bar('timber', [x, 6, 372], [x, 6, 302], 1.6, 3.4); k.box('timber', x - 1, x + 1, 0, 12, 366, 369); } for (const [y, z] of [[4, 371], [40, 344], [70, 320]]) k.box('timber', -738, -332, y, y + 3.4, z - 1, z + 1);
  block(-738, -332, 0, 90, 296, 374);

  // ---------------------------------------------------------------- the front
  k.at('eye', new THREE.PlaneGeometry(50, 41), P + 1.5, 114, 76, 0, Math.PI / 2); k.box('ply', P, P + 1.2, 93.5, 134.5, 51, 101);
  k.cyl('red', 3.2, 3.2, 15, P - 8, UP + 7.5, -46); k.cyl('black', 1.2, 1.8, 4, P - 8, UP + 17, -46);
  for (const [z, y] of [[-150, 34], [-192, 34]]) post(k, P + 24, z, 0, y + 14, 'whitepost'); for (const y of [8, 36]) k.box('white', P + 23, P + 25, y, y + 1.8, -191, -151); k.bar('white', [P + 24, 9, -190], [P + 24, 36, -152], 1.4, 1.4); block(P + 22, P + 26, 0, 48, -194, -148);
  for (const s of [-1, 1]) for (const q of [-9, 9]) k.bar('steel', [690 + s * 20, 0, 250 + q], [690 + s * 3, 76, 250 + q * 0.6], 1.4, 2.6); for (let i = 1; i < 6; i++) k.box('steel', 690 + 21 - i * 3.1 - 3, 690 + 21 - i * 3.1, i * 12, i * 12 + 1.2, 242, 258); block(668, 712, 0, 76, 240, 260);

  // ---------------------------------------------------------------- the kitchen's shelves, stove and things on the counter
  for (const y of [82, 92]) { k.box('timber', 130, 480, y, y + 1.2, N + 1.8, N + 12); for (let x = 134; x <= 476; x += 57) k.box('timber', x - 0.8, x + 0.8, y - 5, y, N + 1.8, N + 10); }
  for (const [x, y, m, r, h] of [[150, 83.2, 'white', 4, 3], [164, 83.2, 'white', 4, 3], [190, 83.2, 'steel', 3, 5], [236, 83.2, 'orange', 2.4, 6], [246, 83.2, 'teal', 2.4, 6], [300, 83.2, 'white', 5, 2.4], [330, 83.2, 'steel', 4, 5], [380, 83.2, 'clear', 3, 7], [420, 83.2, 'seat', 3, 6], [440, 83.2, 'red', 3, 5], [160, 93.2, 'black', 5, 6], [260, 93.2, 'steel', 5, 6], [350, 93.2, 'yellow', 4, 5]]) k.cyl(m, r, r * 0.8, h, x, y + h / 2, N + 7);
  k.box('black', 404, 440, UP + 26, UP + 32, -222, -202, { r: 1.5 }); for (const x of [408, 436]) for (const z of [-219, -205]) k.box('black', x - 0.6, x + 0.6, UP, UP + 26, z - 0.6, z + 0.6); for (const x of [413, 431]) k.at('steel', new THREE.TorusGeometry(4, 0.5, 6, 18), x, UP + 32.8, -212, Math.PI / 2); k.cyl('steel', 4.6, 5, 6, 413, UP + 36, -212); k.cyl('white', 6, 6, 15, 456, UP + 7.5, -212); block(404, 462, UP, UP + 33, -222, -202); // camp stove and gas
  k.box('black', 236, 264, UP + 30, UP + 44, -226, -210, { r: 1.5 }); k.box('redwall', 235, 265, UP + 43, UP + 46, -227, -209, { r: 1 });

  // ---------------------------------------------------------------- electronics bay: the bench along the wall by the breezeway
  k.box('ply', 60, 226, 32, 33.4, 262, 288); for (const x of [64, 143, 222]) for (const z of [265, 285]) k.box('timber', x - 1.6, x + 1.6, LOW, 32, z - 1.6, z + 1.6); k.box('timber', 60, 226, 58, 59.2, 276, 288); for (const x of [61, 143, 225]) k.box('timber', x - 0.8, x + 0.8, 33.4, 58, 276, 288); block(60, 226, 0, 60, 262, 290);
  for (const [x, w, h, m] of [[92, 27, 16, 'film0'], [122, 27, 16, 'graph'], [176, 22, 13, 'film1']]) { k.box('black', x - w / 2, x + w / 2, 38, 38 + h, 280, 281.6); k.at(m, new THREE.PlaneGeometry(w - 1.4, h - 1.4), x, 38 + h / 2, 279.8, 0, Math.PI); k.box('black', x - 1.2, x + 1.2, 33.4, 40, 281.6, 282.6); k.box('black', x - 6, x + 6, 33.4, 34, 277, 285); k.box('black', x - 9, x + 9, 33.4, 34.4, 266, 272, { r: 0.4 }); }
  k.box('seat', 196, 216, 33.4, 43, 268, 284, { r: 0.8 }); k.at('graph', new THREE.PlaneGeometry(9, 6.4), 201.6, 38.4, 267.8, 0, Math.PI); for (let i = 0; i < 4; i++) k.cyl('black', 0.7, 0.7, 0.8, 209 + (i % 2) * 3.6, 36 + (i >> 1) * 3.6, 267.8, Math.PI / 2, 0, 10); // oscilloscope
  k.box('blue', 148, 158, 33.4, 38, 266, 276, { r: 0.6 }); k.cyl('yellow', 0.5, 0.3, 6, 162, 37, 270, 0.7); k.at('steel', new THREE.TorusGeometry(2, 0.3, 6, 16), 162, 34, 274, Math.PI / 2); // soldering station
  for (let i = 0; i < 9; i++) { const x = 72 + i * 17; k.box(['blue', 'red', 'yellow', 'teal', 'orange'][i % 5], x - 6.5, x + 6.5, 59.2, 65 + (i % 3) * 1.6, 277, 287, { r: 0.6 }); }

  // ---------------------------------------------------------------- the hall of screens
  LINES.filter((x) => x < -200 && x > -700).forEach((x, i) => [-75, 75].forEach((z, j) => {
    const y0 = HALL + 36, y1 = HALL + 82;
    for (const s of [-1, 1]) { k.box('whitewall', x + s * 6, x + s * 6.8, y0, y1, z - 27, z + 27); k.box('ply', x - 6, x + 6, y0, y1, z + s * 26.2, z + s * 27); k.add('whitewall', new THREE.BoxGeometry(13, 0.8, 62), new THREE.Matrix4().makeRotationZ(-s * 0.62).setPosition(x + s * 5.4, y1 + 3.4, z)); }
    const s = j ? -1 : 1, faces = [[-1, (i + j) % 3], [1, (i + j + 1) % 3]];
    for (const [f, n] of faces) {
      k.box('black', x + f * 6.8, x + f * 8.4, y0 + 15, y0 + 32, z - 14, z + 14); k.at(`film${n}`, new THREE.PlaneGeometry(26.6, 15.6), x + f * 8.5, y0 + 23.5, z, 0, (f * Math.PI) / 2);
      k.at('black', new THREE.TorusGeometry(4, 0.25, 5, 18), x + f * 7.2, y0 + 9, z + s * 4, 0, Math.PI / 2); k.at('black', new THREE.TorusGeometry(5, 0.25, 5, 18, 4), x + f * 7.2, y0 + 10, z - s * 8, 0, Math.PI / 2);
    }
    block(x - 7, x + 7, HALL, y1 + 6, z - 27, z + 27);
  }));
  for (const [x, w] of [[-650, 90], [-540, 90], [-430, 90]]) k.box('white', x - w / 2, x + w / 2, 22, 88, N + 3, N + 4.2); for (const x of [-640, -500, -360]) k.box('white', x - 45, x + 45, 24, 84, S - 4.2, S - 3); // panels to project on
  for (const [x, z, lid, y] of [[-250, 20, 'yellow', HALL], [-232, -22, 'black', HALL], [-210, 42, 'black', HALL], [-364, -112, 'black', 0.7], [-470, 116, 'yellow', 0.7], [-540, -130, 'black', 0.7]]) { k.box('black', x - 13, x + 13, y, y + 15, z - 9, z + 9, { r: 1.5 }); k.box(lid, x - 14, x + 14, y + 15, y + 16.6, z - 10, z + 10, { r: 0.7 }); block(x - 14, x + 14, y, y + 16, z - 10, z + 10); }
  for (let i = 0; i < 12; i++) k.at('black', new THREE.TorusGeometry(5 + (i % 4), 0.35, 5, 18), -400 + ((i * 37) % 13), HALL + 1.4 + i * 0.3, -30 + ((i * 53) % 13), Math.PI / 2 + ((i % 5) - 2) * 0.16, 0); // a heap of cable
  // the breezeway: folding table by the wall and a bin
  k.box('white', G + 3, G + 31, 28, 29.4, 130, 200, { r: 0.6 }); for (const z of [136, 194]) for (const x of [G + 6, G + 28]) k.box('black', x - 0.6, x + 0.6, 0.9, 28, z - 0.6, z + 0.6); block(G, G + 31, 0, 30, 130, 200); k.box('red', G + 10, G + 20, 29.4, 34, 158, 168, { r: 1 });
  k.cyl('concrete', 11, 9, 28, G + 16, 14, -150); k.cyl('black', 11.6, 11.4, 5, G + 16, 27, -150); block(G + 4, G + 28, 0, 30, -162, -138);

  const warm = '#ffb873', rose = '#ff9d8a', L = (x, y, z, color, intensity, distance) => ({ pos: V(x, y, z), color, intensity, distance });
  return { solids, bulbs: [], lights: [L(664, 118, 0, rose, 12, 7), L(664, 96, -240, rose, 9, 6), L(290, 118, -10, warm, 14, 8), L(290, 94, -230, warm, 14, 8), L(300, 84, 195, warm, 13, 8), L(130, 78, 230, '#ffe0b8', 7, 4), L(-76, 104, 10, warm, 10, 7), L(-300, 112, 0, rose, 12, 8), L(-600, 112, 0, rose, 12, 8)] };
}

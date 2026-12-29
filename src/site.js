/**
 * Mars as it stands: the real camp, read off the drone picture. North is up in that picture and is -z here; east is +x.
 * This file is only data. The models are in yard.js and chiba.js.
 */
const SCALE = 4.5, OX = 800, OZ = 660; // inches to a pixel of the picture, and the pixel that is the middle of the map
export const px = (x, y) => [(x - OX) * SCALE, (y - OZ) * SCALE];

const box = (x0, x1, z0, z1) => ({ x0, x1, z0, z1 }), slab = (w, d) => [box(-w / 2, w / 2, -d / 2, d / 2)];
/** Stacks in the yard: [name, length, depth, height]. */
export const STACKS = [['Plywood stack', 98, 50, 30], ['Lumber stack', 236, 44, 26], ['Dark beam stack', 196, 34, 22], ['Orange beam stack', 150, 46, 24], ['Yellow beam stack', 150, 46, 24], ['Rack frames', 150, 44, 9], ['Long plywood stack', 236, 50, 24]];
const TRACTORS = [['Backhoe', 90, 270, 110], ['Mini loader', 60, 130, 80], ['Telehandler', 92, 250, 96]];

/** Things of the camp. Measures in inches in their own space; trailers point their hitch to -z. `fixed` ones stay where they are. */
export const KINDS = {
  chiba: { name: 'Chiba', fixed: true, big: true, inside: true, w: 1520, d: 660, h: () => 176, parts: () => [box(-740, 740, -96, 290), box(0, 740, -372, -96), box(-740, -312, -372, -96), box(-312, 0, -228, -96), box(740, 778, -50, 50), box(-740, -330, 290, 374), box(300, 532, 290, 390)] },
  workshop: { name: 'Doom Department of Makers', fixed: true, big: true, inside: true, w: 336, d: 444, h: () => 200, parts: () => slab(340, 448) },
  dome: { name: 'The Thunderdome', fixed: true, w: 396, d: 396, h: () => 198, parts: () => [box(-198, 198, -82, 82), box(-82, 82, -198, 198), box(-145, 145, -145, 145)] },
  eagle: { name: 'The Eagle', big: true, w: 130, d: 402, h: () => 124, parts: () => [box(-50, 50, -186, 186), box(50, 78, -170, -26), box(50, 74, 92, 150), box(-6, 6, -218, -186)] },
  camper: { name: 'Trailer', big: true, w: 98, d: 380, h: () => 120, parts: (p) => [box(-49, 49, -campLen(p) / 2, campLen(p) / 2), box(-6, 6, -campLen(p) / 2 - 34, -campLen(p) / 2)] },
  cargo: { name: 'Cargo trailer', big: true, w: 92, d: 220, h: () => 104, parts: () => [box(-46, 46, -104, 104), box(-6, 6, -138, -104)] },
  flatbed: { name: 'Utility trailer', w: 84, d: 200, h: () => 40, parts: () => slab(84, 200) },
  shed: { name: 'Shed', big: true, w: 128, d: 150, h: () => 108, parts: () => slab(128, 150) },
  pod: { name: 'Pod', big: true, w: 120, d: 120, h: () => 112, parts: () => slab(120, 120) },
  tank: { name: 'Water tank', w: 92, d: 92, h: () => 84, parts: () => slab(92, 92) },
  solar: { name: 'Solar trailer', w: 300, d: 112, h: () => 96, parts: () => slab(300, 112) },
  cart: { name: 'Golf cart', w: 52, d: 112, h: () => 76, parts: () => slab(52, 112) },
  rover: { name: 'Buggy', w: 76, d: 160, h: () => 62, parts: () => slab(76, 160) },
  tractor: { name: 'Machine', w: 92, d: 270, h: (p) => TRACTORS[p.variant || 0][3], parts: (p) => slab(TRACTORS[p.variant || 0][1], TRACTORS[p.variant || 0][2]) },
  stack: { name: 'Stack', w: 150, d: 46, h: (p) => STACKS[p.variant || 0][3], parts: (p) => slab(STACKS[p.variant || 0][1], STACKS[p.variant || 0][2]) },
};
/** A trailer's variant is its length in feet. */
export const campLen = (p) => (p.variant || 30) * 12;
export const kindName = (p) => (p.type === 'trailer' ? 'The Mesa' : p.type === 'stack' ? STACKS[p.variant || 0][0] : p.type === 'tractor' ? TRACTORS[p.variant || 0][0] : (KINDS[p.type] || {}).name);
/** Is this something that stands on the site, rather than furniture? */
export const isSite = (p) => p.type === 'trailer' || !!KINDS[p.type];
export const isFixed = (p) => !!(KINDS[p.type] || {}).fixed;

// ------------------------------------------------------------------ the map
const RAD = Math.PI / 180;
export const CHIBA = px(742.5, 691);
/** Parked from a hitch to a rear end, both pixels. */
const parked = (type, hx, hy, rx, ry, o = {}) => { const [x, z] = px((hx + rx) / 2, (hy + ry) / 2); return { type, x, z, rot: Math.atan2(rx - hx, ry - hy), ...o }; };
/** Lying with its long side at an angle, degrees clockwise from east. */
const laid = (type, x, y, deg, o = {}) => { const [a, b] = px(x, y); return { type, x: a, z: b, rot: -deg * RAD, ...o }; };
const CREAM = '#ece4cc', SAND = '#dccfa8', SAGE = '#a9b5a6';

function camp() {
  const out = [
    { type: 'chiba', x: CHIBA[0], z: CHIBA[1], rot: 0 },
    laid('workshop', 962, 878, 39.7), laid('dome', 790, 1128, 12),
    laid('trailer', 906, 553, -35.5, { color: '#c8873a' }), laid('eagle', 918, 450, 54.5), // square to each other
    parked('camper', 731, 335, 645, 335, { color: CREAM, variant: 32 }), parked('camper', 629, 360, 630, 440, { color: CREAM, variant: 30 }),
    parked('camper', 617, 460, 531, 460, { color: CREAM, variant: 32 }), parked('camper', 527, 481, 529, 563, { color: CREAM, variant: 31 }), parked('camper', 485, 525, 486, 645, { color: '#f2eddb', variant: 44 }),
    parked('camper', 615, 563, 661, 517, { color: SAND, variant: 23 }), parked('camper', 663, 512, 709, 466, { color: SAND, variant: 23 }), parked('camper', 712, 461, 757, 416, { color: SAND, variant: 23 }),
    parked('camper', 702, 570, 746, 524, { color: SAND, variant: 22 }), parked('camper', 751, 517, 795, 471, { color: SAND, variant: 22 }),
    parked('camper', 790, 375, 830, 306, { color: '#eed79c', variant: 30 }), parked('camper', 809, 455, 845, 403, { color: '#c9b488', variant: 22 }),
    parked('cargo', 871, 378, 904, 330, { color: SAGE }), parked('cargo', 846, 518, 803, 556, { color: SAGE }), parked('flatbed', 1148, 252, 1192, 252),
    laid('shed', 751, 292, 10),
    ...[[1217, 0], [1197, 60], [1155, 137], [1099, 180]].map(([x, y]) => laid('pod', x, y, 16)), laid('pod', 1435, 927, -6), laid('pod', 101, 510, 32), laid('pod', 114, 537, 32),
    laid('tank', 1397, 142, 0), laid('tank', 872, 591, 0),
    laid('solar', 901, 1019, 12), laid('cart', 722, 830, 45), laid('cart', 683, 865, -28), laid('rover', 134, 1110, -8),
    laid('tractor', 1250, 690, 28, { variant: 0 }), laid('tractor', 1280, 717, 34, { variant: 1 }), laid('tractor', 1328, 717, 50, { variant: 2 }),
  ];
  const pile = (variant, list) => { for (const [x, y, deg] of list) out.push(laid('stack', x, y, deg, { variant })); };
  pile(0, [[1101, 483, -72], [1239, 465, -72], [1290, 650, 24], [1088, 967, 32], [306, 729, 88], [316, 795, -86], [353, 802, 78], [340, 835, 50], [317, 852, 32], [360, 859, 56], [372, 893, 62], [412, 833, 62], [448, 865, 62], [492, 785, 38], [523, 823, 28], [404, 932, 58], [451, 999, 36], [466, 1101, 34], [521, 1149, -40], [503, 1180, 44], [568, 1089, 24], [601, 1107, 22], [635, 1103, 18], [809, 1070, 5]]);
  pile(1, [[1303, 310, -70], [1281, 362, -70], [1347, 391, -68], [1318, 458, -68], [1315, 607, 32], [1103, 915, 42], [1068, 995, 42], [498, 910, 38], [626, 1212, 38]]);
  pile(2, [[368, 626, -80], [1306, 635, 25], [1034, 950, 50], [427, 973, 50], [488, 1034, 32], [503, 1115, 40], [557, 1190, 42]]);
  pile(3, [[1092, 541, 40], [1253, 572, 20], [1247, 592, 20], [1237, 611, 20], [1254, 426, -72], [978, 1138, -12], [938, 818, -40]]);
  pile(4, [[1115, 518, 40], [637, 1037, 12]]);
  pile(5, [[1190, 570, 22], [1190, 592, 22], [1117, 631, 32], [1165, 652, 28], [1197, 669, 28], [1187, 887, 50], [1245, 955, 48], [834, 885, -28]]);
  pile(6, [[1283, 815, 84]]);
  return out;
}

/** Furniture that is in Chiba now, in the building's own space: [type, x, floor, z, rot, colour, variant]. */
const E = Math.PI / 2, KIT = 32, LOW = 1.2, STAGE = 14;
const INSIDE = [
  // the front porch
  ['couch', 672, KIT, -335, 0, '#b9a58a'], ['couch', 612, KIT, -248, E, '#5a3a30'], ['couch', 612, KIT, -154, E, '#b9a58a'], ['couch', 612, KIT, -64, E, '#9c4a34'],
  ['table', 668, KIT, -118, E], ['chair', 700, KIT, -190, -2.2], ['chair', 706, KIT, -70, -1.9], ['jug', 722, KIT, 38, 0], ['couch', 800, 0, 104, E, '#5b7fb0'],
  // the kitchen
  ['sink', 210, KIT, -342, 0], ['table', 275, KIT, -339, 0], ['table', 350, KIT, -339, 0], ['shelving', 420, KIT, -346, 0], ['table', 250, KIT, -215, 0], ['table', 325, KIT, -215, 0],
  ['fridge', 20, KIT, -118, E], ['fridge', 20, KIT, -152, E], ['jug', 22, KIT, 58, 0, null, 1], ['jug', 36, KIT, 66, 0], ['jug', 24, KIT, 74, 0], ['jug', 48, KIT, 78, 0], ['bookshelf', 470, KIT, -346, 0], ['table', 556, KIT, -170, E], ['stool', 250, KIT, -178, 0, '#b9a58a'], ['stool', 325, KIT, -178, 0, '#b9a58a'],
  // the hang area by the front door
  ['rug', 400, KIT, 0, 0, '#8a4b3c'], ['armchair', 330, KIT, 26, 1.2, '#6f7d4f'],
  // the electronics bay, down at ground level
  ['rug', 200, LOW, 190, 0, '#8a4b3c'], ['rug', 310, LOW, 190, 0, '#9c4a34'], ['rug', 420, LOW, 190, 0, '#8a4b3c'],
  ['table', 180, LOW, 205, 0], ['table', 254, LOW, 205, 0], ['table', 328, LOW, 205, 0], ['table', 402, LOW, 205, 0], ['shelving', 40, LOW, 258, Math.PI], ['whiteboard', 120, LOW, 114, 0],
  ['chair', 180, LOW, 238, Math.PI], ['chair', 260, LOW, 238, Math.PI], ['chair', 345, LOW, 240, Math.PI], ['chair', 405, LOW, 238, Math.PI], ['chair', 215, LOW, 168, 0.2], ['chair', 300, LOW, 166, -0.3],
  // the hall of screens
  ['chair', -560, STAGE, 30, E], ['stool', -420, STAGE, -20, 0, '#5a3a30'], ['stool', -280, STAGE, 24, 0, '#5a3a30'],
];
/** String lights in Chiba: ends in its own space, and sag. */
const STRINGS = [[[735, 134, 92], [735, 134, -92], 8], [[730, 102, -350], [592, 124, -110], 6], [[596, 132, -100], [10, 132, -100], 14], [[580, 102, -330], [20, 102, -330], 6], [[580, 134, 90], [10, 134, 90], 14], [[580, 98, 260], [20, 98, 260], 5], [[-74, 114, -200], [-74, 124, 0], 6], [[-74, 124, 0], [-74, 98, 262], 6], [[-155, 132, -90], [-725, 132, -90], 14], [[-155, 132, 90], [-725, 132, 90], 14]];

/** The whole camp as things for a design. */
export function marsSite() {
  const [cx, cz] = CHIBA, props = camp().map((p) => ({ y: 0, color: null, variant: 0, ...p }));
  for (const [type, x, y, z, rot, color = null, variant = 0] of INSIDE) props.push({ type, x: cx + x, y, z: cz + z, rot, color, variant });
  const at = ([x, y, z]) => [cx + x, y, cz + z];
  return { props, strings: STRINGS.map(([a, b, sag]) => ({ a: at(a), b: at(b), sag, color: null })) };
}
/** 24 × 24 tea house frames north and east of the Eagle, as on the camp plan: middle, and degrees clockwise. Racks like any other, so they can be edited. */
export const HOUSES = [['Colab Communal', ...px(990, 366), -8], ['Dojo', ...px(1090, 373), 9], ['Steeping Space', ...px(1006, 250), 0]].map(([name, x, z, deg]) => ({ name, x, z, deg }));
/** Open ground east of Chiba, where a building grown from a seed stands. */
export const PLOT = px(1200, 800);
/** The centre of Mars, on Chiba's long axis just past its east end: middle and radius of the compass circle. */
export const CENTER = { x: 1080, z: CHIBA[1], r: 600 };
/** The quadrant north-east of the centre that may stay open: how far it reaches to the east and to the north. */
export const OPEN_ZONE = { w: 1764, d: 1780 };
/** What the opening view and the frame button show: the middle of the camp. */
export const MIDDLE = { x0: px(520, 0)[0], x1: px(1175, 0)[0], z0: px(0, 400)[1], z1: px(0, 1000)[1], h: 176 };
/** Where you start walking: in front of Chiba's steps, facing them. */
export const DOORSTEP = { x: CHIBA[0] + 900, z: CHIBA[1] + 20, yaw: Math.PI / 2 };

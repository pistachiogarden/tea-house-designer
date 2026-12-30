import { RNG } from './rng.js';
import { holeFromTop, levelTop, PAINTS, FABRICS, CLOTHS, PLY_T, JOIST } from './config.js';
import { newId } from './design.js';
import { pitchOf, lineX, rowRange, cellAtPoint, faceOrigin, clothSpots, clothSpot } from './layout.js';
import { MAT_SIZE, MAT_T, PROP_TYPES, DINING_WOOD, sizeOf } from './furniture.js';

/**
 * Seed + layout → a finished tea house, 24 ft deep. The frame never changes (racks, equal gaps, seamless walls);
 * the layout fixes where the rooms are, and the seed shuffles everything inside that.
 * `four*3` asks for the layout on a building three 12 ft bays wide; without a star it is two bays, 24 ft.
 *
 * `four*2x32` is two bays wide and 32 ft deep. 24 ft is the usual depth and is left out.
 *
 * Bays: i = -1 (left), 0 (right) when two wide, otherwise as many as fit around 0. Even rows are racks, odd ones the open gaps. The front is at the last row, R.
 * Side walls are N modules of 4 ft; the second one from the back and from the front always falls in a gap, so those can be doors.
 */
const VERSION = 't1';
const NAMES = { open: 'one big room', four: 'four rooms', ell: 'L-shape + one room', halves: 'two halves' };
export const LAYOUTS = {
  1: { open: 'One room', halves: 'Two rooms' },
  2: { open: 'One big room', halves: 'Two halves', ell: 'L-shape + room', four: 'Four rooms' },
  3: { open: 'One big room', cols: 'Three rooms', grid: 'Six rooms' },
  4: { open: 'One big room', cols: 'Four rooms', grid: 'Eight rooms' },
};
/** Depths in feet, with the number of racks that carry them. The gaps between the racks come out equal. */
export const DEPTHS_FT = { 16: 2, 24: 3, 32: 4, 40: 4 };
/** The layouts a size can have. 16 ft has no rack in the middle, so nothing to hang a wall between front and back on. */
export function layoutsFor(w, len = 24) {
  if (len > 16) return LAYOUTS[w];
  return { 1: { open: 'One room' }, 2: { open: 'One big room', halves: 'Two halves' }, 3: { open: 'One big room', cols: 'Three rooms' }, 4: { open: 'One big room', cols: 'Four rooms' } }[w];
}

/** `rooms` is the ticked list ('kitchen,desk'), or undefined for a free choice (seeds from before the tick boxes). */
export function generateTea(d, seed, layout = 'any', rooms) {
  if (rooms === undefined) return attempt(d, seed, layout, null, 0).name;
  // some shuffles are too tight for everything asked for: try the next one until it all fits, or keep the best
  const want = new Set(rooms.split(',').filter(Boolean));
  let best = null;
  for (let k = 0; k < 40; k++) {
    const r = attempt(d, seed, layout, want, k);
    if (!best || r.missing.length < best.missing.length) best = { ...r, k };
    if (!r.missing.length) return r.name;
  }
  attempt(d, seed, layout, want, best.k);
  return `${best.name} (no space left for: ${best.missing.map((m) => (m === 'board' ? 'whiteboard' : m)).join(', ')})`;
}
/** How a plan writes a size: nothing for the usual 24 × 24, else '*3' or '*2x32'. */
export const sizeTag = (w, len = 24) => (len === 24 ? (w === 2 ? '' : '*' + w) : `*${w}x${len}`);
function attempt(d, seed, layout, want, k) {
  const size = (layout.split('*')[1] || '2').split('x'), width = +size[0], depth = +(size[1] || 24), racks = DEPTHS_FT[depth];
  const names = depth > 16 ? (width === 2 ? NAMES : LAYOUTS[width]) : layoutsFor(width, depth);
  const rng = new RNG(`tea:${VERSION}:${layout}:${seed}${k ? '#' + k : ''}`);
  layout = layout.split('*')[0];
  if (!names[layout]) layout = rng.pick(Object.keys(names));
  d.clear();
  d.seed = seed; d.layout = 'tea'; d.span = 144; d.depth = 48;
  if (depth !== 24) d.plots.set(0, { x: 0, z: 0, len: depth, racks });
  const R = racks * 2 - 2, N = depth / 4, DOOR_MODULE = { back: 1, front: N - 2 }, mid = racks > 3 ? 3 : 2;
  const rackRows = Array.from({ length: racks }, (_, n) => n * 2), allModules = Array.from({ length: N }, (_, n) => n);
  const modulesOf = (j) => { const [z0, z1] = rowRange(d, j); return allModules.filter((b) => b * 48 - 1.5 < z1 - 0.1 && b * 48 + 46.5 > z0 + 0.1); };

  const B = Array.from({ length: width }, (_, n) => n - Math.floor(width / 2)), first = B[0], last = B[width - 1];
  const plan = { layout, bays: B, lines: B.slice(1), side: rng.pick([-1, 1]), line: rng.pick([mid, mid + 1]), R, DOOR_MODULE, doors: DOOR_MODULE, xWalls: [], zWalls: [], inner: [], sideDoors: [], front: {}, rooms: [] };
  const dividerIn = (i) => plan.lines.includes(plan.side < 0 ? i + 1 : i); // does a left | right divider stand in this bay?
  const front = (...w) => rng.weighted(w);
  const entry = () => front(['open', 3], ['door', 2]);
  const any = () => front(['open', 2], ['door', 2], ['glass', 3]);
  const half = (which) => (which === 'back' ? [0, plan.line - 1] : [plan.line, R]);

  if (width !== 2) {
    // rooms side by side, or front and back, or both
    const split = layout === 'grid' || layout === 'halves', apart = layout !== 'open' && width > 1;
    for (const i of B) plan.front[i] = apart && !split ? entry() : any();
    if (!B.some((i) => plan.front[i] !== 'glass')) plan.front[rng.pick(B)] = entry();
    if (apart) plan.xWalls = allModules;
    if (split) plan.zWalls = [...B];
    for (const i of apart ? B : [null]) for (const rows of split ? [half('back'), half('front')] : [[0, R]]) plan.rooms.push({ bays: i === null ? [...B] : [i], rows });
    // every room gets a way in: from outside where it can, else from the room beside or in front of it
    if (split) for (const i of B) {
      if (i === first || i === last) plan.sideDoors.push([i, 'back', width > 1 ? undefined : rng.pick([0, 1])]);
      else plan.inner.push(['z', i, 'open']);
      if (plan.front[i] === 'glass') { if (width > 1) plan.inner.push(['x', DOOR_MODULE.front, 'open', i === first ? i + 1 : i]); else plan.front[i] = entry(); }
    } else if (apart) { for (const a of plan.lines) if (rng.chance(0.5)) plan.inner.push(['x', DOOR_MODULE[rng.pick(['back', 'front'])], 'open', a]); }
    else for (const h of ['back', 'front']) if (rng.chance(0.3)) plan.sideDoors.push([rng.pick([first, last]), h, width > 1 ? undefined : rng.pick([0, 1])]);
  } else if (layout === 'open') {
    plan.front = { [-1]: any(), 0: any() };
    if (plan.front[-1] === 'glass' && plan.front[0] === 'glass') plan.front[rng.pick([-1, 0])] = entry();
    for (const i of [-1, 0]) for (const h of ['back', 'front']) if (rng.chance(0.25)) plan.sideDoors.push([i, h]);
    plan.rooms = [{ bays: [-1, 0], rows: [0, R] }];
  } else if (layout === 'four') {
    plan.xWalls = allModules; plan.zWalls = [-1, 0];
    plan.front = { [-1]: any(), 0: any() };
    for (const i of [-1, 0]) for (const h of ['back', 'front']) { plan.sideDoors.push([i, h]); plan.rooms.push({ bays: [i], rows: half(h) }); }
    for (const h of ['back', 'front']) if (rng.chance(0.4)) plan.inner.push(['x', DOOR_MODULE[h], 'open']);
  } else if (layout === 'ell') {
    const i = rng.pick([-1, 0]), h = rng.pick(['back', 'front']), o = -1 - i;
    const at = ((plan.line % 2 ? rowRange(d, plan.line - 1)[1] : rowRange(d, plan.line)[0]) + 1.5) / 48; // the cross wall, in modules
    plan.xWalls = allModules.filter((b) => (h === 'back' ? b < at : b + 1 > at));
    plan.zWalls = [i];
    plan.inner.push(['x', DOOR_MODULE[h], 'door']);
    if (rng.chance(0.5)) plan.sideDoors.push([i, h]);
    plan.front = { [o]: entry(), [i]: h === 'front' ? any() : any() };
    if (rng.chance(0.4)) plan.sideDoors.push([o, rng.pick(['back', 'front'])]);
    plan.rooms = [{ bays: [i], rows: half(h) }, { bays: [i], rows: half(h === 'back' ? 'front' : 'back'), arm: true }, { bays: [o], rows: [0, R], arm: true }];
  } else if (rng.chance(0.5) || racks < 3) { // left | right
    plan.xWalls = allModules;
    plan.front = { [-1]: entry(), 0: entry() };
    if (rng.chance(0.6)) plan.inner.push(['x', DOOR_MODULE[rng.pick(['back', 'front'])], 'open']);
    for (const i of [-1, 0]) { if (rng.chance(0.4)) plan.sideDoors.push([i, 'back']); plan.rooms.push({ bays: [i], rows: [0, R] }); }
  } else { // front | back
    plan.zWalls = [-1, 0];
    plan.front = { [-1]: any(), 0: entry() };
    plan.sideDoors.push([rng.pick([-1, 0]), 'back']);
    if (rng.chance(0.6)) plan.inner.push(['z', rng.pick([-1, 0]), 'open']);
    plan.rooms = [{ bays: [-1, 0], rows: half('back') }, { bays: [-1, 0], rows: half('front') }];
  }

  // ---------- frame: floor, ceiling, shelves ----------
  let deskOff = false;
  const ceil = rng.weighted([[66, 5], [62, 2], [56, 1]]), split = rng.chance(0.2) ? 56 : ceil;
  const ceilOf = {};
  for (const i of B) ceilOf[i] = i < 0 || width === 1 ? ceil : split;
  if (want && !want.has('desk')) deskOff = true;
  const level = (hole) => ({ hole, deck: true, front: true, back: true });
  const shelves = [];
  const roomOf = (i, j) => plan.rooms.find((r) => r.bays.includes(i) && j >= r.rows[0] && j <= r.rows[1]);
  for (const i of B) for (const j of rackRows) {
    const divided = dividerIn(i) && modulesOf(j).some((b) => plan.xWalls.includes(b)); // sheets stand where the beam ends would be
    const room = roomOf(i, j), passage = j > 0 && j < R && room.rows[0] < j && room.rows[1] > j;
    const doorway = j === plan.line - (plan.line % 2) && plan.inner.some(([ax, k]) => ax === 'z' && k === i);
    if (divided || passage || doorway || (j === R && plan.front[i] !== 'glass')) continue;
    if (!rng.chance(0.62)) continue;
    const up = want ? rng.weighted([[30, 7], [36, 2], [42, 3]]) : rng.weighted([[30, 5], [36, 3], [42, 2]]);
    if (deskOff || (want && shelves.length >= width)) continue; // keep the floor free for the rooms that were asked for
    shelves.push({ i, j, up, hole: holeFromTop(levelTop(0) + JOIST + up), high: rng.chance(0.45) ? holeFromTop(levelTop(0) + JOIST + 76) : null });
  }
  for (const j of [...rackRows, ...rackRows.slice(1).map((j) => j - 1)]) for (const i of B) {
    const s = shelves.find((q) => q.i === i && q.j === j);
    d.addCell(i, j, 144, [level(0), ...(s ? [level(s.hole)] : []), ...(s && s.high ? [level(s.high)] : []), level(ceilOf[i])]);
  }

  // ---------- walls ----------
  const glass = rng.pick([0.08, 0.18, 0.32]);
  const paintMode = rng.weighted([['natural', 4], ['accent', 3], ['patchwork', 2]]);
  const accent = rng.pick(PAINTS.filter((p) => p.color)).id;
  const paintFor = (face) => (paintMode === 'accent' ? (face === 'front' || rng.chance(0.12) ? accent : 'natural') : paintMode === 'patchwork' && rng.chance(0.5) ? rng.pick(PAINTS).id : 'natural');
  const hang = (axis, a, b, s, type, face, side) => d.setPanel(axis, a, b, s.col, s.tier, { type, side: side || d.defaultSide(axis, a, b), paint: type === 'window' || type === 'open' ? 'natural' : paintFor(face) });
  const skin = (s, k = 1) => (!s.cover && rng.chance(glass * k * (s.tier ? 1.7 : 1)) ? 'window' : 'wall');

  for (const i of B) {
    for (const a of [...(i === first ? [i] : []), ...(i === last ? [i + 1] : [])]) for (const b of allModules) for (const s of d.faceSlots('x', a, b)) {
      const door = s.tier === 0 && plan.sideDoors.some(([q, h, at]) => q === i && DOOR_MODULE[h] === b && (at === undefined || a === i + at));
      hang('x', a, b, s, door ? 'door' : skin(s), 'side');
    }
    for (const s of d.faceSlots('z', i, 0)) hang('z', i, 0, s, skin(s), 'back');
    const mode = plan.front[i], corner = (s) => (i === first && s.col === 0) || (i === last && s.col === (s.tier ? 1 : 2));
    for (const s of d.faceSlots('z', i, R + 1)) {
      if (s.cover) { if (mode !== 'open' && plan.front[i + 1] !== 'open') hang('z', i, R + 1, s, 'wall', 'front'); continue; }
      if (mode === 'open') { if (corner(s)) hang('z', i, R + 1, s, 'wall', 'front'); continue; }
      if (mode === 'glass') { hang('z', i, R + 1, s, s.tier === 0 || rng.chance(0.5) ? 'window' : 'wall', 'front'); continue; }
      hang('z', i, R + 1, s, s.tier === 0 && s.col === 1 ? 'door' : skin(s, 1.6), 'front');
    }
  }
  // room dividers: whole sheets standing on the floor
  for (const a of plan.lines) for (const b of plan.xWalls) for (const s of d.faceSlots('x', a, b)) {
    const door = plan.inner.find(([ax, k, , at = 0]) => ax === 'x' && k === b && at === a);
    hang('x', a, b, s, door ? door[2] : 'wall', 'inside', plan.side);
  }
  const zSide = plan.line % 2 ? 1 : -1; // on the gap side of the middle racks
  for (const i of plan.zWalls) for (const s of d.faceSlots('z', i, plan.line)) {
    if (s.cover && plan.xWalls.length && dividerIn(i)) continue; // already meets the centre divider
    const door = !s.cover && s.col === 1 && plan.inner.find(([ax, k]) => ax === 'z' && k === i);
    hang('z', i, plan.line, s, door ? door[2] : 'wall', 'inside', zSide);
  }

  const missing = furnish(d, rng, plan, shelves, ceilOf, want);
  if (!want || want.has('fabric')) dress(d, new RNG(`cloth:${layout}${sizeTag(width, depth)}:${seed}`), plan, !!want);
  return { name: `tea house, ${(width === 2 ? NAMES[layout] : names[layout].toLowerCase())}`, missing };
}

/** Fabric on the racks. It has its own dice, so older seeds keep the rooms and furniture they had. */
function dress(d, rng, plan, always) {
  const mode = rng.weighted([['wraps', 5], ['middle', 3], ...(always ? [] : [['none', 2]])]);
  if (mode === 'none') return;
  const looks = [0, 1].map(() => ({ color: rng.pick(CLOTHS), pattern: rng.weighted([[0, 3], [1, 2], [2, 3], [3, 2]]) }));
  const put = (key, variant = 0) => d.cloths.set(key, { ...rng.pick(looks), variant });
  for (const sp of clothSpots(d, 'wrap')) if (mode === 'wraps' ? rng.chance(0.8) : plan.bays.length === 1 || plan.lines.some((a) => sp.x === lineX(d, a))) put(sp.key);
  for (const i of plan.bays) if (plan.front[i] === 'open' && rng.chance(0.5)) put(`c|${i}|${plan.R}|1`, 1);
  if (rng.chance(0.45)) { const i = rng.pick(plan.bays), look = rng.pick(looks); for (let j = 0; j <= plan.R; j++) d.cloths.set(`n|${i}|${j}`, { ...look, variant: 0 }); }
}

/**
 * New furniture for one room of a finished building. Walls, floor, ceiling and lights stay as they are.
 * `cells` are the bays of the room; `rooms` is the ticked list. Returns what did not fit.
 * For the room at the Mesa: `keeps(r)` is more floor to keep clear, `closed` means it has no open front, `set` asks for a dining table with its chairs.
 */
export function redesignRoom(d, cells, seed, rooms, { keeps: more = () => [], closed = false, set = false } = {}) {
  const want = new Set(rooms.split(',').filter(Boolean)), has = (i, j) => cells.some((c) => c.i === i && c.j === j);
  const inside = (p) => { const c = p.y >= 1 && cellAtPoint(d, p.x, p.z); return !!c && has(c.i, c.j); };
  d.props = d.props.filter((p) => !inside(p));
  // racks used as desks go when no desk is asked for
  if (!want.has('desk')) for (const c of cells) c.levels = c.levels.filter((l, k) => k === 0 || k === c.levels.length - 1);
  const shelves = [], runs = [];
  for (const c of cells) {
    const mid = c.levels.slice(1, -1).find((l) => l.deck && levelTop(l.hole) < 60);
    if (mid) shelves.push({ i: c.i, j: c.j, hole: mid.hole, up: Math.round((levelTop(mid.hole) - levelTop(c.levels[0].hole) - JOIST) / 6) * 6 });
  }
  for (const c of [...cells].sort((p, q) => p.i - q.i || p.j - q.j)) {
    const r = runs[runs.length - 1];
    if (r && r.bays[0] === c.i && r.rows[1] === c.j - 1) r.rows[1] = c.j; else runs.push({ bays: [c.i], rows: [c.j, c.j] });
  }
  // openings into the room must stay walkable; in a small room the clear path gets narrower (`r` inches deep)
  const paths = (r) => {
  const keeps = [...more(r)], near = (axis, a, b) => d.faceCells(axis, a, b).some((c) => c && has(c.i, c.j));
  for (const p of d.panels.values()) {
    if (p.tier || (p.type !== 'door' && p.type !== 'open') || !near(p.axis, p.a, p.b)) continue;
    const s = d.faceSlots(p.axis, p.a, p.b).find((q) => q.col === p.col && !q.tier), o = faceOrigin(d, p.axis, p.a, p.b);
    if (!s) continue;
    if (p.axis === 'x') keeps.push([o.x - r, o.x + r, o.z + s.u + (42 - r) / 2, o.z + s.u + s.w - (42 - r) / 2]);
    else keeps.push([o.x + s.u + (42 - r) / 2, o.x + s.u + s.w - (42 - r) / 2, o.z - r, o.z + r]);
  }
  if (!closed) for (const c of cells) for (const b of [c.j, c.j + 1]) { // an open front
    if (d.faceCells('z', c.i, b).filter(Boolean).length === 2 || d.getPanel('z', c.i, b, 1, 0)) continue;
    const o = faceOrigin(d, 'z', c.i, b); keeps.push([o.x + 42, o.x + 102, o.z - r, o.z + r]);
  }
  return keeps;
  };
  const plan = { rooms: runs, bays: [...new Set(cells.map((c) => c.i))], sideDoors: [], inner: [], front: {} };
  let best = null;
  const before = d.props, floor = Math.max(...cells.map((c) => { const l = c.levels.find((q) => d.isFloor(c, q)); return l ? d.surface(c, l) : 0; })); // it may be raised
  for (let k = 0; k < 40; k++) {
    d.props = [...before];
    const missing = furnish(d, new RNG(`room:${seed}${k ? '#' + k : ''}`), plan, shelves, {}, want, { keeps: paths(k < 12 ? 42 : 26), small: k >= 24, set, floor });
    if (!best || missing.length < best.missing.length) best = { missing, props: d.props };
    if (!missing.length) break;
  }
  d.props = best.props;
  // cloth that hangs in this room
  const rng = new RNG(`roomcloth:${seed}`), look = { color: rng.pick(CLOTHS), pattern: rng.weighted([[0, 3], [1, 2], [2, 3], [3, 2]]) };
  const here = (sp) => (sp.kind === 'canopy' ? has(...sp.key.split('|').slice(1).map(Number)) : cells.some((c) => sp.x > lineX(d, c.i) - 2 && sp.x < lineX(d, c.i + 1) + 2 && sp.z > rowRange(d, c.j)[0] - 3 && sp.z < rowRange(d, c.j)[1] + 3));
  for (const k of [...d.cloths.keys()]) { const sp = clothSpot(d, k); if (sp && here(sp)) d.cloths.delete(k); }
  if (want.has('fabric')) for (const sp of clothSpots(d, 'wrap')) if (here(sp) && rng.chance(0.8)) d.cloths.set(sp.key, { ...look, variant: 0 });
  return best.missing;
}

// ---------------------------------------------------------------------------
function furnish(d, rng, plan, shelves, ceilOf, want, only = null) {
  const FY = (only && only.floor) || levelTop(0) + JOIST + PLY_T; // the plywood everything stands on
  const fabrics = [rng.pick(FABRICS), rng.pick(FABRICS), rng.pick(FABRICS)], cloth = () => rng.pick(fabrics);
  const add = (type, x, z, rot = 0, { y = FY, color = null, variant = 0 } = {}) => d.props.push({ id: newId(), type, x, y, z, rot, color, variant });
  const taken = [];
  const clash = (r, pad = 0) => taken.some((t) => r.x0 < t.x1 + pad && r.x1 > t.x0 - pad && r.z0 < t.z1 + pad && r.z1 > t.z0 - pad);
  const keep = (x0, x1, z0, z1) => taken.push({ x0: Math.min(x0, x1), x1: Math.max(x0, x1), z0, z1 });
  const clear = (i) => [lineX(d, i) + 4, lineX(d, i + 1) - 4];

  // keep doorways walkable
  if (only) for (const k of only.keeps) keep(...k);
  const doorZ = (b) => [b * 48 - 1.5, b * 48 + 46.5];
  const first = plan.bays[0], last = plan.bays[plan.bays.length - 1];
  for (const [i, h, at] of plan.sideDoors) { const [x0, x1] = clear(i), left = at === undefined ? i === first : !at; keep(left ? x0 : x1, left ? x0 + 42 : x1 - 42, ...doorZ(plan.doors[h])); }
  for (const [ax, k, , at = 0] of plan.inner) {
    if (ax === 'x') keep(lineX(d, at) - 38, lineX(d, at) + 38, ...doorZ(k));
    else { const z = plan.line % 2 ? rowRange(d, plan.line - 1)[1] : rowRange(d, plan.line)[0], x = (lineX(d, k) + lineX(d, k + 1)) / 2; keep(x - 27, x + 27, z - 38, z + 38); }
  }
  const frontZ = only ? 0 : rowRange(d, plan.R)[1];
  if (!only) for (const i of plan.bays) if (plan.front[i] !== 'glass') { const x = (lineX(d, i) + lineX(d, i + 1)) / 2; keep(x - 30, x + 30, frontZ - 48, frontZ); }

  // desks and counters come with a seat, and something on top
  for (const s of shelves) {
    const [z0, z1] = rowRange(d, s.j), room = plan.rooms.find((r) => r.bays.includes(s.i) && s.j >= r.rows[0] && s.j <= r.rows[1]);
    const toFront = s.j === room.rows[0] || (s.j !== plan.R && room.rows[1] > s.j);
    const top = levelTop(s.hole) + PLY_T, mid = (z0 + z1) / 2, [x0] = clear(s.i);
    keep(x0, x0 + 136, z0, z1);
    for (const x of rng.chance(0.4) ? [42, 98] : [rng.pick([48, 70, 92])]) {
      const r = { x: x0 + x, z: toFront ? z1 + 11 : z0 - 11 };
      const box = { x0: r.x - 11, x1: r.x + 11, z0: r.z - 11, z1: r.z + 11 };
      if (clash(box, -0.5)) continue;
      add(s.up === 42 ? 'stool' : 'chair', r.x, r.z, toFront ? Math.PI : 0, { color: cloth(), variant: rng.int(0, 1) });
      taken.push(box);
    }
    if (s.up >= 36) add('jug', x0 + rng.pick([14, 122]), mid + (toFront ? 10 : -10), toFront ? 0 : Math.PI, { y: top, variant: 1 });
    else add('lantern', x0 + rng.pick([12, 124]), mid, 0, { y: top });
  }

  // open floor, one zone per bay and room
  const zones = [];
  for (const r of plan.rooms) for (const i of r.bays) {
    let run = null;
    for (let j = r.rows[0]; j <= r.rows[1] + 1; j++) {
      const free = j <= r.rows[1] && !shelves.some((s) => s.i === i && s.j === j);
      if (free) { run = run || { i, x0: clear(i)[0], x1: clear(i)[1], z0: rowRange(d, j)[0] + 4 }; run.z1 = rowRange(d, j)[1] - 4; }
      else if (run) { if (run.z1 - run.z0 > 40) zones.push(run); run = null; }
    }
  }

  /** Try to stand an item against a wall (or in the middle) of a zone; slides along until it fits. */
  const fit = (q, type, where, o = {}) => {
    if (type === 'floorchair') o = { d: 32, oz: -3.5, ...o }; // its backrest leans out behind
    const w = o.w || PROP_TYPES[type].w, dp = o.d || PROP_TYPES[type].d, oz = o.oz || 0;
    const turned = where === 'left' || where === 'right';
    const hx = (turned ? dp : w) / 2, hz = (turned ? w : dp) / 2, cx = (q.x0 + q.x1) / 2, cz = (q.z0 + q.z1) / 2;
    const rot = o.rot !== undefined ? o.rot : { back: 0, front: Math.PI, left: Math.PI / 2, right: -Math.PI / 2, mid: 0 }[where];
    const slide = [0]; for (let k = 6; k <= 140; k += 6) slide.push(k, -k);
    for (const k of o.end && want ? [...slide].sort((p, r) => (r - p) * o.end) : o.end ? slide.map((v) => v + o.end * 200).filter((v) => Math.abs(v) < 150).sort((a, b) => (b - a) * o.end) : slide) {
      const x = where === 'left' ? q.x0 + hx : where === 'right' ? q.x1 - hx : cx + k;
      const z = where === 'back' ? q.z0 + hz : where === 'front' ? q.z1 - hz : where === 'mid' ? cz + (o.dz || 0) : cz + k;
      const b = { x0: x - hx, x1: x + hx, z0: z - hz, z1: z + hz };
      if (b.x0 < q.x0 - 0.1 || b.x1 > q.x1 + 0.1 || b.z0 < q.z0 - 0.1 || b.z1 > q.z1 + 0.1 || clash(b)) continue;
      taken.push(b);
      const fx = Math.sin(rot), fz = Math.cos(rot);
      add(type, x - fx * oz, z - fz * oz, rot, { color: cloth(), variant: o.variant || 0, y: FY });
      return { x, z, rot, fx, fz, hx, hz };
    }
    return null;
  };
  const wallsBy = (q) => (q.z1 - q.z0 > 100 ? ['back', 'front', 'left', 'right'] : ['back', 'front']);
  const someWall = (q, type, o) => { const w = wallsBy(q), n = rng.int(0, w.length - 1); for (let k = 0; k < w.length; k++) { const r = fit(q, type, w[(n + k) % w.length], o); if (r) return r; } return null; };
  const corner = (q, type) => someWall(q, type, { end: rng.pick([-1, 1]) });

  const PROGRAMS = {
    lounge(q) {
      const big = q.z1 - q.z0 > 112, ell = big && rng.chance(0.6);
      const c = ell ? someWall(q, 'couch', { w: 110, d: 95, oz: 29, variant: rng.int(1, 2) }) || someWall(q, 'couch') : someWall(q, 'couch');
      if (!c && only && only.small) { // no wall long enough for a couch: chairs around a rug
        const a = someWall(q, 'armchair');
        if (!a) return false;
        add('rug', Math.max(q.x0 + 36, Math.min(q.x1 - 36, a.x + a.fx * 40)), Math.max(q.z0 + 36, Math.min(q.z1 - 36, a.z + a.fz * 40)), 0, { variant: 1, color: cloth() });
        someWall(q, 'armchair'); someWall(q, 'floorchair'); corner(q, 'lamp');
        return true;
      }
      if (!c) return false;
      const depth = c.rot % Math.PI === 0 ? c.hz : c.hx, rx = c.x + c.fx * (ell ? 0 : depth + 12), rz = c.z + c.fz * (ell ? 0 : depth + 12);
      add('rug', Math.max(q.x0 + 36, Math.min(q.x1 - 36, rx)), Math.max(q.z0 + 36, Math.min(q.z1 - 36, rz)), 0, { variant: 1, color: cloth() });
      someWall(q, rng.pick(['armchair', 'floorchair']));
      corner(q, 'lamp');
      return true;
    },
    meditation(q) {
      const nx = 4, nz = Math.min(4, Math.floor((q.z1 - q.z0 - 4) / MAT_SIZE)), cx = (q.x0 + q.x1) / 2;
      let cz = (q.z0 + q.z1) / 2, b = null;
      for (const s of [0, 12, -12, 24, -24, 36, -36, 48, -48]) for (const sx of [0, 12, -12, 20, -20]) {
        const t = { x0: cx + sx - nx * 12, x1: cx + sx + nx * 12, z0: cz + s - nz * 12, z1: cz + s + nz * 12 };
        if (!b && t.x0 >= q.x0 && t.x1 <= q.x1 && t.z0 >= q.z0 && t.z1 <= q.z1 && !clash(t)) b = t;
      }
      if (!b || nz < 2) return false;
      taken.push(b);
      const c1 = cloth(), c2 = cloth();
      for (let p = 0; p < nx; p++) for (let r = 0; r < nz; r++) add('mat', b.x0 + (p + 0.5) * MAT_SIZE, b.z0 + (r + 0.5) * MAT_SIZE, 0, { color: (p + r) % 2 ? c1 : c2 });
      const seats = nz >= 3 ? [[20, 18, 0.6], [76, 18, -0.6], [48, nz * 24 - 18, Math.PI]] : [[20, 24, Math.PI / 2], [76, 24, -Math.PI / 2]];
      for (const [x, z, rot] of seats) add('zafu', b.x0 + x, b.z0 + z, rot, { y: FY + MAT_T, color: cloth() });
      corner(q, 'lantern');
      return true;
    },
    dining(q) {
      if (only && only.set) {
        for (const v of [0, 1]) { // six chairs, or four where it is tight
          const size = sizeOf('dining', v), way = [0, Math.PI / 2];
          for (const rot of way) for (const dz of [0, 12, -12, 24, -24, 36, -36, 54, -54, 72, -72]) {
            const turned = rot > 0, t = fit(q, 'dining', 'mid', { w: turned ? size.d : size.w, d: turned ? size.w : size.d, dz, rot, variant: v });
            if (t) { d.props[d.props.length - 1].color = DINING_WOOD; return true; }
          }
        }
        return false;
      }
      const t = fit(q, 'table', 'mid', { w: 76, d: 84, dz: 0 }) || fit(q, 'table', 'back', { w: 76, d: 62, rot: 0 });
      if (!t) return false;
      const reach = t.hz > 40 ? 28 : 24;
      for (const s of [-1, 1]) for (const x of [-18, 18]) add('chair', t.x + x, t.z + s * reach, s < 0 ? 0 : Math.PI, { variant: rng.int(0, 1) });
      corner(q, 'lamp');
      return true;
    },
    kitchen(q) {
      const s = someWall(q, 'sink', { end: rng.pick([-1, 1]) });
      if (!s) return false;
      someWall(q, 'fridge', { end: rng.pick([-1, 1]) });
      someWall(q, 'shelving');
      someWall(q, 'jug', { variant: 1, w: 16, d: 20 });
      return true;
    },
    /** Whiteboard at one end, rows of seats facing it. */
    board(q) {
      const cx = (q.x0 + q.x1) / 2, cz = (q.z0 + q.z1) / 2, dirs = [[0, 1], [0, -1], [1, 0], [-1, 0]], n = rng.int(0, 3);
      for (const rows of [3, 2, 1]) for (let t = 0; t < 4; t++) {
        const [fx, fz] = dirs[(n + t) % 4], long = fx ? q.x1 - q.x0 : q.z1 - q.z0, wide = fx ? q.z1 - q.z0 : q.x1 - q.x0;
        const D = 26 + 34 + rows * 28, W = 80;
        if (D > long || W > wide) continue;
        for (let s = 0; s <= (wide - W) / 2; s += 6) for (const sg of s ? [1, -1] : [1]) {
          // u runs from the board toward the audience, v across
          const at = (u, v) => [fx ? cx + fx * (u - long / 2) : cx + v + s * sg, fz ? cz + fz * (u - long / 2) : cz + v + s * sg];
          const [xa, za] = at(0, -W / 2), [xb, zb] = at(D, W / 2);
          const b = { x0: Math.min(xa, xb), x1: Math.max(xa, xb), z0: Math.min(za, zb), z1: Math.max(za, zb) };
          if (clash(b)) continue;
          taken.push(b);
          const face = Math.atan2(fx, fz), [bx, bz] = at(13, 0);
          add('whiteboard', bx, bz, face);
          const style = rng.int(0, 1), c = cloth();
          for (let r = 0; r < rows; r++) for (const v of [-26, 0, 26]) {
            const [x, z] = at(26 + 34 + 14 + r * 28 - Math.abs(v) * 0.12, v), back = r === 2;
            add(back ? 'stool' : 'chair', x, z, Math.atan2(bx - x, bz - z), { variant: style, color: c });
          }
          return true;
        }
      }
      return false;
    },
    /** A work table against a wall, with a chair and somewhere to put things. */
    desk(q) {
      const r = someWall(q, 'table', { d: 62, oz: 13 });
      if (!r) return false;
      const out = (r.rot % Math.PI === 0 ? r.hz : r.hx) - 13, x = r.x + r.fx * out, z = r.z + r.fz * out;
      add('chair', x, z, r.rot + Math.PI, { variant: rng.int(0, 1) });
      add('lantern', r.x - r.fx * 16 + r.fz * 26, r.z - r.fz * 16 - r.fx * 26, 0, { y: FY + 30.8 });
      someWall(q, rng.pick(['bookshelf', 'shelving']));
      return true;
    },
    reading(q) {
      const a = someWall(q, 'armchair');
      if (!a) return false;
      someWall(q, 'bookshelf'); corner(q, 'lamp'); someWall(q, 'floorchair');
      return true;
    },
  };
  /** A long zone holds two or more things, one behind the other. */
  const pieces = (q) => {
    const L = q.z1 - q.z0, n = L > 200 ? Math.max(2, Math.round(L / 150)) : 1, at = (k) => (q.z0 * (n - k) + q.z1 * k) / n;
    return Array.from({ length: n }, (_, k) => ({ ...q, z0: k ? at(k) + 6 : q.z0, z1: k < n - 1 ? at(k + 1) - 6 : q.z1 }));
  };
  const missing = [];
  if (want) {
    const areas = zones.flatMap(pieces).map((q) => ({ q, n: 0 }));
    const mix = (a) => { for (let k = a.length - 1; k > 0; k--) { const n = rng.int(0, k); [a[k], a[n]] = [a[n], a[k]]; } return a; };
    const asked = ['board', ...mix(['lounge', 'dining', 'meditation', 'kitchen']), 'reading', 'desk'].filter((k) => want.has(k) && !(k === 'desk' && shelves.length));
    for (const k of asked) {
      const spot = mix([...areas]).sort((a, b) => a.n - b.n).find((a) => PROGRAMS[k](a.q));
      if (spot) spot.n++; else missing.push(k);
    }
    const again = asked.filter((k) => k !== 'kitchen' && k !== 'board'); // empty rooms get another of what was asked for
    if (again.length) for (const a of areas) if (!a.n) mix([...again]).some((k) => PROGRAMS[k](a.q));
  }
  let deck = [];
  const next = () => { if (!deck.length) { deck = ['lounge', 'meditation', 'dining', 'kitchen', 'reading']; for (let k = deck.length - 1; k > 0; k--) { const n = rng.int(0, k); [deck[k], deck[n]] = [deck[n], deck[k]]; } } return deck.pop(); };
  if (!want) zones.sort((a, b) => (b.z1 - b.z0) - (a.z1 - a.z0));
  if (!want) for (const q of zones) {
    for (const h of pieces(q)) for (let k = 0; k < 5; k++) if (PROGRAMS[next()](h)) break;
  }

  if (only) return missing; // its lights and the fire outside stay

  // lights under the ceiling, one or two strands per bay
  for (const i of plan.bays) {
    const y = levelTop(ceilOf[i]) - 6, [x0, x1] = clear(i);
    const D = frontZ;
    for (const z of rng.chance(0.5) ? (D < 200 ? [94] : D < 300 ? [82, 202] : [D * 0.25, D * 0.75]) : [D < 200 ? 94 : D < 300 ? 142 : D * 0.5]) d.strings.push({ id: newId(), a: [x0, y, z - 14], b: [x1, y, z + 14], sag: rng.int(10, 18), color: null });
  }
  // a fire outside the front
  const fx = (lineX(d, first) + lineX(d, last + 1)) / 2 + rng.float(-50, 50), fz = frontZ + rng.float(130, 180);
  add('firepit', fx, fz, 0, { y: 0 });
  for (let k = 0; k < 4; k++) { const a = (k / 4) * Math.PI * 2 + 0.6; add(k % 2 ? 'stool' : 'chair', fx + Math.cos(a) * 55, fz + Math.sin(a) * 55, -a - Math.PI / 2, { y: 0, color: cloth(), variant: 1 }); }
  return missing;
}

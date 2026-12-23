import { Design, cellKey, slotKey } from './design.js';
import { generate } from './generator.js';
import { isTea, pitchOf, rowRange, gapOf } from './layout.js';

/**
 * Several buildings in one design. They all stand on the same rack grid, so every tool keeps working on all of them;
 * a building is simply a group of bays that touch. Along x they can start at any bay. Along z the 4 ft wall sheets only
 * line up with the racks every fourth row (20 ft), so that is the step.
 */
export const SIZES = [1, 2, 3, 4].map((w) => ({ w, name: `${w * 12}′ × 24′` }));
const ROWS = 5, STEP = 4;

/** All bays connected to this one. */
export function buildingAt(d, i, j) {
  const start = d.getCell(i, j);
  if (!start) return null;
  const out = new Set([start]), todo = [start];
  while (todo.length) {
    const c = todo.pop();
    for (const [p, q] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const n = d.getCell(c.i + p, c.j + q); if (n && !out.has(n)) { out.add(n); todo.push(n); } }
  }
  return [...out];
}
/** The room around a bay: everything reachable without passing a wall or going through a doorway. */
export function roomAt(d, i, j) {
  const start = d.getCell(i, j);
  if (!start) return null;
  const wall = new Set();
  for (const p of d.panels.values()) {
    const [n, q] = d.faceCells(p.axis, p.a, p.b);
    if (n && q) wall.add(`${n.i},${n.j}|${q.i},${q.j}`);
  }
  const out = new Set([start]), todo = [start];
  while (todo.length) {
    const c = todo.pop();
    for (const [p, q] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const n = d.getCell(c.i + p, c.j + q);
      if (!n || out.has(n) || wall.has(`${c.i},${c.j}|${n.i},${n.j}`) || wall.has(`${n.i},${n.j}|${c.i},${c.j}`)) continue;
      out.add(n); todo.push(n);
    }
  }
  return [...out];
}
/** Where a building stands and how wide it is, if it still has one of the standard shapes. */
export function shapeOf(d, cells) {
  const is = cells.map((c) => c.i), js = cells.map((c) => c.j), i = Math.min(...is), j = Math.min(...js), w = Math.max(...is) - i + 1;
  return isTea(d) && d.depth === 48 && d.span === 144 && w <= 4 && Math.max(...js) - j === ROWS - 1 && cells.length === w * ROWS && ((j % STEP) + STEP) % STEP === 0 ? { i, j, w } : null;
}
export function listBuildings(d) {
  const seen = new Set(), out = [];
  for (const c of d.cells.values()) if (!seen.has(c)) { const b = buildingAt(d, c.i, c.j); b.forEach((q) => seen.add(q)); out.push(b); }
  return out;
}
/** Outside corner to outside corner, inches. */
export function boxOf(d, cells) {
  const PX = pitchOf(d), is = cells.map((c) => c.i), js = cells.map((c) => c.j);
  return { x0: Math.min(...is) * PX - 1.5, x1: (Math.max(...is) + 1) * PX + 1.5, z0: rowRange(d, Math.min(...js))[0], z1: rowRange(d, Math.max(...js))[1], h: Math.max(...cells.map((c) => c.h)) };
}
export const cellsOf = (i, j, w) => Array.from({ length: w * ROWS }, (_, n) => ({ i: i + (n % w), j: j + Math.floor(n / w), h: 144 }));

/** The free place nearest to a point on the ground (inches) for a building w bays wide. `without` is being replaced. */
export function findSpot(d, x, z, w, without = []) {
  const PX = pitchOf(d), row = (d.depth + gapOf(d)) / 2, skip = new Set(without);
  const free = (i, j) => { for (let a = i - 1; a <= i + w; a++) for (let b = j - 1; b <= j + ROWS; b++) { const c = d.getCell(a, b); if (c && !skip.has(c)) return false; } return true; };
  const i0 = Math.round(x / PX - w / 2), j0 = STEP * Math.round((z - 142.5) / (STEP * row));
  let best = null;
  for (let di = -12; di <= 12; di++) for (let dj = -6; dj <= 6; dj++) {
    const i = i0 + di, j = j0 + dj * STEP, dist = Math.hypot((i + w / 2) * PX - x, j * row + 142.5 - z);
    if ((!best || dist < best.dist) && free(i, j)) best = { i, j, w, dist };
  }
  return best;
}

/** Take a building away with everything in it and around its fire. */
export function removeBuilding(d, cells) {
  const b = boxOf(d, cells), gone = new Set(cells), PX = pitchOf(d);
  const other = (x, z) => [...d.cells.values()].some((c) => !gone.has(c) && x > c.i * PX && x < (c.i + 1) * PX && z > rowRange(d, c.j)[0] && z < rowRange(d, c.j)[1]);
  const mine = (x, y, z) => (x > b.x0 - 6 && x < b.x1 + 6 && z > b.z0 - 6 && z < b.z1 + 6) || (y < 1 && x > (b.x0 + b.x1) / 2 - 125 && x < (b.x0 + b.x1) / 2 + 125 && z > b.z1 && z < b.z1 + 260 && !other(x, z));
  d.props = d.props.filter((p) => !mine(p.x, p.y, p.z));
  d.strings = d.strings.filter((s) => !mine((s.a[0] + s.b[0]) / 2, 50, (s.a[2] + s.b[2]) / 2));
  for (const c of cells) d.cells.delete(cellKey(c.i, c.j));
  for (const k of [...d.deckPaint.keys()]) { const m = /^deck:(-?\d+),(-?\d+)/.exec(k); if (m && cells.some((c) => c.i === +m[1] && c.j === +m[2])) d.deckPaint.delete(k); }
  d.prunePanels();
}

/** Generate a building and stand it at bay (i, j). Returns its name, as the generator reports it. */
/** An open fire stands on bare ground, its edge at least 6 feet from every rack (inches, from its middle). */
export const FIRE_GAP = 72 + 20;
export function fireOk(d, x, z, y = 0) {
  if (y > 1) return false;
  const PX = pitchOf(d);
  for (const c of d.cells.values()) { const [z0, z1] = rowRange(d, c.j); if (Math.hypot(Math.max(c.i * PX - x, 0, x - (c.i + 1) * PX), Math.max(z0 - z, 0, z - z1)) < FIRE_GAP) return false; }
  return true;
}
export function addBuilding(d, seed, plan, spot) {
  const t = new Design(), name = generate(t, seed, plan);
  if (!d.cells.size) { d.layout = 'tea'; d.span = t.span; d.depth = t.depth; }
  const di = spot.i - Math.min(...[...t.cells.values()].map((c) => c.i)), dj = spot.j, db = (dj * 5) / 4, dx = di * pitchOf(d), dz = (dj * (d.depth + gapOf(d))) / 2;
  const blocked = (x, z) => [...d.cells.values()].some((c) => { const [z0, z1] = rowRange(d, c.j), PX = pitchOf(d); return x > c.i * PX - 24 && x < (c.i + 1) * PX + 24 && z > z0 - 24 && z < z1 + 24; });
  const yard = t.props.filter((p) => p.y < 1).some((p) => blocked(p.x + dx, p.z + dz) || (p.type === 'firepit' && !fireOk(d, p.x + dx, p.z + dz))); // no room for the fire outside
  for (const p of t.props) if (!(yard && p.y < 1)) d.props.push({ ...p, x: p.x + dx, z: p.z + dz });
  for (const c of t.cells.values()) d.cells.set(cellKey(c.i + di, c.j + dj), { ...c, i: c.i + di, j: c.j + dj });
  d.props = d.props.filter((p) => p.type !== 'firepit' || fireOk(d, p.x, p.z)); // an older fire now too close
  for (const p of t.panels.values()) { const q = { ...p, a: p.a + di, b: p.b + (p.axis === 'x' ? db : dj) }; d.panels.set(slotKey(q.axis, q.a, q.b, q.col, q.tier), q); }
  for (const s of t.strings) d.strings.push({ ...s, a: [s.a[0] + dx, s.a[1], s.a[2] + dz], b: [s.b[0] + dx, s.b[1], s.b[2] + dz] });
  for (const [k, c] of t.cloths) { const [kind, a, j, ...rest] = k.split('|'); d.cloths.set([kind, +a + di, +j + dj, ...rest].join('|'), c); }
  return name;
}
export const canAdd = (d) => !d.cells.size || (isTea(d) && d.depth === 48 && d.span === 144);

import { Design, cellKey, slotKey, newId } from './design.js';
import { generate } from './generator.js';
import { TRAILER_W, TRAILER_D } from './config.js';
import { DEPTHS_FT } from './teaGenerator.js';
import { isTea, pitchOf, lineX, lineZ, rowRange, gapOf, buildTeaHouse, BAND, bandOf, plotAt } from './layout.js';
import { standBuilding, moveKey } from './resize.js';

/**
 * Several buildings in one design. A building is a group of bays that touch, and each can stand on a rack grid of its own
 * (see layout.js), so it can be moved anywhere. Sizes go by the material: 12 ft beams one way, 8 ft sheets the other.
 */
export const WIDTHS = [1, 2, 3, 4], LENGTHS = Object.keys(DEPTHS_FT).map(Number);
export const sizeName = (w, len) => `${w * 12}′ × ${len}′`;
const PX = 147;
/** Ground a building of a size covers, outside corner to outside corner, inches. */
export const sizeRect = (x0, z0, w, len) => ({ x0, x1: x0 + w * PX + 3, z0, z1: z0 + len * 12 });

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
/** Where a building stands and its size, if it still has one of the standard shapes. */
export function shapeOf(d, cells) {
  if (!isTea(d) || d.depth !== 48 || d.span !== 144) return null;
  const is = cells.map((c) => c.i), js = cells.map((c) => c.j), i = Math.min(...is), j = Math.min(...js), w = Math.max(...is) - i + 1, rows = Math.max(...js) - j + 1;
  if (w > 4 || cells.length !== w * rows || Math.abs(j % 2) === 1) return null;
  const len = LENGTHS.find((l) => DEPTHS_FT[l] * 2 - 1 === rows && Math.abs((l * 12 - DEPTHS_FT[l] * 48) / (DEPTHS_FT[l] - 1) - gapOf(d, j)) < 0.01), from = (lineZ(d, j) - plotAt(d, bandOf(j)).z) / 48;
  if (!len || Math.abs(from - Math.round(from)) > 0.01) return null; // its wall sheets start at another corner
  const b = boxOf(d, cells);
  return { i, j, w, len, x0: b.x0, z0: b.z0 };
}
export function listBuildings(d) {
  const seen = new Set(), out = [];
  for (const c of d.cells.values()) if (!seen.has(c)) { const b = buildingAt(d, c.i, c.j); b.forEach((q) => seen.add(q)); out.push(b); }
  return out;
}
/** Outside corner to outside corner, inches. */
export function boxOf(d, cells) {
  const is = cells.map((c) => c.i), js = cells.map((c) => c.j);
  return { x0: lineX(d, Math.min(...is)) - 1.5, x1: lineX(d, Math.max(...is) + 1) + 1.5, z0: rowRange(d, Math.min(...js))[0], z1: rowRange(d, Math.max(...js))[1], h: Math.max(...cells.map((c) => c.h)) };
}

/** The ground a parked trailer covers, inches. It stands in quarter turns, like the racks. */
export function trailerRect(p) {
  const turned = Math.abs(Math.sin(p.rot || 0)) > 0.7, hx = (turned ? TRAILER_D : TRAILER_W) / 2, hz = (turned ? TRAILER_W : TRAILER_D) / 2;
  return { x0: p.x - hx, x1: p.x + hx, z0: p.z - hz, z1: p.z + hz };
}
const touch = (a, b, gap) => a.x0 < b.x1 + gap && a.x1 > b.x0 - gap && a.z0 < b.z1 + gap && a.z1 > b.z0 - gap;
export const trailers = (d) => d.props.filter((p) => p.type === 'trailer');
const cellRect = (d, c) => { const [z0, z1] = rowRange(d, c.j), x0 = lineX(d, c.i); return { x0, x1: x0 + pitchOf(d), z0, z1 }; };
/** A trailer needs open ground: clear of racks, other trailers and fires. */
export function trailerOk(d, p) {
  if (p.y > 1) return false;
  const r = trailerRect(p);
  if ([...d.cells.values()].some((c) => touch(r, cellRect(d, c), 12))) return false;
  return !d.props.some((q) => q !== p && q.id !== p.id && ((q.type === 'trailer' && touch(r, trailerRect(q), 12)) || (q.type === 'firepit' && touch(r, { x0: q.x, x1: q.x, z0: q.z, z1: q.z }, FIRE_GAP))));
}
/** The nearest open ground to a point, or null. */
export function trailerSpot(d, x, z, rot) {
  for (let r = 0; r <= 720; r += 24) for (let a = 0; a < (r ? 24 : 1); a++) { const p = { x: Math.round((x + Math.cos((a * Math.PI) / 12) * r) / 6) * 6, y: 0, z: Math.round((z + Math.sin((a * Math.PI) / 12) * r) / 6) * 6, rot }; if (trailerOk(d, p)) return p; }
  return null;
}
/** Would a rack bay here stand in a trailer? */
export const trailerOnBay = (d, i, j) => trailers(d).some((p) => touch(trailerRect(p), cellRect(d, { i, j }), 2));
/** Would it stand in a building on another grid? On its own grid bays simply join up. */
export const bayTaken = (d, i, j) => { const r = cellRect(d, { i, j }); return [...d.cells.values()].some((c) => bandOf(c.i) !== bandOf(i) && touch(r, cellRect(d, c), 6)); };
/** Park the Mesa beside the buildings, its doors facing them across an 8 ft yard. */
export function parkTrailer(d) {
  const e = d.extents();
  if (!e || trailers(d).length) return false;
  for (let gap = 96; gap < 700; gap += 24) {
    const p = { x: e.x0 - gap - TRAILER_W / 2, y: 0, z: (e.z0 + e.z1) / 2, rot: 0 }, r = trailerRect(p);
    if (!trailerOk(d, p) || d.props.some((q) => q.y < 1 && q.x > r.x0 - 20 && q.x < r.x1 + 20 && q.z > r.z0 - 20 && q.z < r.z1 + 20)) continue;
    d.props.push({ id: newId(), type: 'trailer', ...p, color: '#c8873a', variant: 0 });
    return true;
  }
  return false;
}
/** Racks and trailers together, inches. */
export function siteExtents(d) {
  let e = d.extents();
  for (const p of trailers(d)) { const r = trailerRect(p); e = e ? { x0: Math.min(e.x0, r.x0), x1: Math.max(e.x1, r.x1), z0: Math.min(e.z0, r.z0), z1: Math.max(e.z1, r.z1), h: Math.max(e.h, 122) } : { ...r, h: 122 }; }
  return e;
}

/** What keeps a building from covering this ground, in words, or null. `skip` are its own bays, `own` its own things. */
export function clearFor(d, r, skip = new Set(), own = new Set(), { gap = 12, fires = true } = {}) {
  if ([...d.cells.values()].some((c) => !skip.has(c) && touch(r, cellRect(d, c), gap))) return 'another building is in the way';
  if (trailers(d).some((p) => touch(trailerRect(p), r, gap))) return 'the trailer is in the way';
  if (fires && d.props.some((p) => p.type === 'firepit' && !own.has(p) && touch(r, { x0: p.x, x1: p.x, z0: p.z, z1: p.z }, FIRE_GAP))) return 'a fire pit is too close';
  return null;
}
/** Whole feet, unless an edge or the middle nearly lines up with another building or a trailer: then exactly in line. */
export function lineUp(d, r, skip = new Set(), step = 12) {
  const others = [...listBuildings(d).filter((b) => !skip.has(b[0])).map((b) => boxOf(d, b)), ...trailers(d).map(trailerRect)];
  const by = (a, b) => {
    let best = null;
    for (const o of others) for (const q of [o[a] - r[a], o[b] - r[b], (o[a] + o[b] - r[a] - r[b]) / 2]) if (Math.abs(q) < 7 && (best === null || Math.abs(q) < Math.abs(best))) best = q;
    return best === null || step < 6 ? Math.round(r[a] / step) * step - r[a] : best;
  };
  return [by('x0', 'x1'), by('z0', 'z1')];
}
/** The free place nearest to a point on the ground (inches) for a building of a size. `without` is being replaced. */
export function findSpot(d, x, z, w, len, without = []) {
  const skip = new Set(without), W = w * PX + 3, D = len * 12, home = sizeRect(x - W / 2, z - D / 2, w, len), [ax, az] = lineUp(d, home, skip);
  for (let far = 0; far <= 1800; far += 24) for (let a = 0; a < (far ? 32 : 1); a++) {
    const r = sizeRect(home.x0 + ax + Math.round((Math.cos((a * Math.PI) / 16) * far) / 12) * 12, home.z0 + az + Math.round((Math.sin((a * Math.PI) / 16) * far) / 12) * 12, w, len);
    if (!clearFor(d, r, skip, undefined, { gap: 36, fires: false })) return { ...r, w, len };
  }
  return null;
}

/** Everything that belongs to a building: what is in it or on it, and the fire with its seats out front. */
export function contentsOf(d, cells) {
  const b = boxOf(d, cells), gone = new Set(cells), cx = (b.x0 + b.x1) / 2;
  const other = (x, z) => [...d.cells.values()].some((c) => { if (gone.has(c)) return false; const r = cellRect(d, c); return x > r.x0 && x < r.x1 && z > r.z0 && z < r.z1; });
  const indoors = (x, z) => x > b.x0 - 6 && x < b.x1 + 6 && z > b.z0 - 6 && z < b.z1 + 6;
  const yard = (p) => p.y < 1 && Math.abs(p.x - cx) < 125 && p.z > b.z1 && p.z < b.z1 + 260 && !other(p.x, p.z);
  const loose = d.props.filter((p) => p.type !== 'trailer'), fire = loose.some((p) => p.type === 'firepit' && yard(p));
  return { indoors, props: loose.filter((p) => indoors(p.x, p.z) || (fire && yard(p))), strings: d.strings.filter((s) => indoors((s.a[0] + s.b[0]) / 2, (s.a[2] + s.b[2]) / 2)) };
}
/** Take a building away with everything in it and around its fire. */
export function removeBuilding(d, cells) { freePlot(d, cells); }
export function freePlot(d, cells) {
  const { props, strings } = contentsOf(d, cells), away = new Set([...props, ...strings]);
  d.props = d.props.filter((p) => !away.has(p));
  d.strings = d.strings.filter((s) => !away.has(s));
  for (const c of cells) d.cells.delete(cellKey(c.i, c.j));
  for (const k of [...d.deckPaint.keys()]) { const m = /^deck:(-?\d+),(-?\d+)/.exec(k); if (m && cells.some((c) => c.i === +m[1] && c.j === +m[2])) d.deckPaint.delete(k); }
  d.prunePanels();
  for (const k of [...d.murals.keys()]) if (!d.panels.has(k.slice(0, k.lastIndexOf('|')))) d.murals.delete(k);
}
/** Give a building a grid of its own, if it shares one. Nothing moves; only the numbers of its bays change. */
function ownPlot(d, cells) {
  const from = bandOf(cells[0].i), mine = new Set(cells), P = { ...plotAt(d, from) };
  if ([...d.cells.values()].every((c) => bandOf(c.i) !== from || mine.has(c))) { d.plots.set(from, P); return P; }
  const has = (i, j) => mine.has(d.getCell(i, j)), take = (map, own) => { const out = [...map].filter(([k]) => own(k)); for (const [k] of out) map.delete(k); return out; };
  const face = (axis, a, b) => d.faceCells(axis, +a, +b).some((c) => c && mine.has(c));
  const murals = take(d.murals, (k) => face(...k.split('|'))), panels = take(d.panels, (k) => face(...k.split('|')));
  const cloths = take(d.cloths, (k) => { const [kind, a, j] = k.split('|'); return has(+a, +j) || ('wg'.includes(kind) && has(+a - 1, +j)); });
  const paint = take(d.deckPaint, (k) => { const m = /^deck:(-?\d+),(-?\d+)/.exec(k); return !!m && has(+m[1], +m[2]); });
  const D = (d.newPlot(P) - from) * BAND;
  for (const c of cells) d.cells.delete(cellKey(c.i, c.j));
  for (const c of cells) { c.i += D; c.j += D; d.cells.set(cellKey(c.i, c.j), c); }
  for (const [, p] of panels) { p.a += D; p.b += D; d.panels.set(slotKey(p.axis, p.a, p.b, p.col, p.tier), p); }
  for (const [map, list] of [[d.murals, murals], [d.cloths, cloths], [d.deckPaint, paint]]) for (const [k, v] of list) map.set(moveKey(k, D), v);
  return P;
}
/** Slide a whole building over the ground, with everything that belongs to it. */
export function moveBuilding(d, cells, dx, dz) {
  const { props, strings } = contentsOf(d, cells), P = ownPlot(d, cells);
  P.x += dx; P.z += dz;
  for (const p of props) { p.x += dx; p.z += dz; }
  for (const s of strings) { s.a = [s.a[0] + dx, s.a[1], s.a[2] + dz]; s.b = [s.b[0] + dx, s.b[1], s.b[2] + dz]; }
}

/** An open fire stands on bare ground, its edge at least 6 feet from every rack (inches, from its middle). */
export const FIRE_GAP = 72 + 20;
export function fireOk(d, x, z, y = 0) {
  if (y > 1) return false;
  for (const p of trailers(d)) { const r = trailerRect(p); if (Math.hypot(Math.max(r.x0 - x, 0, x - r.x1), Math.max(r.z0 - z, 0, z - r.z1)) < FIRE_GAP) return false; }
  for (const c of d.cells.values()) { const r = cellRect(d, c); if (Math.hypot(Math.max(r.x0 - x, 0, x - r.x1), Math.max(r.z0 - z, 0, z - r.z1)) < FIRE_GAP) return false; }
  return true;
}
/** Generate a building and stand it at a spot from findSpot. Returns its name, as the generator reports it, and its bays. */
export function addBuilding(d, seed, plan, spot) {
  const t = new Design(), name = generate(t, seed, plan);
  if (!d.cells.size) { d.layout = 'tea'; d.span = t.span; d.depth = t.depth; }
  const all = [...t.cells.values()], dx = spot.x0 + 1.5 - lineX(t, Math.min(...all.map((c) => c.i))), dz = spot.z0 + 1.5;
  const blocked = (x, z) => [...d.cells.values()].some((c) => touch({ x0: x, x1: x, z0: z, z1: z }, cellRect(d, c), 24));
  const yard = t.props.filter((p) => p.y < 1).some((p) => blocked(p.x + dx, p.z + dz) || (p.type === 'firepit' && !fireOk(d, p.x + dx, p.z + dz))); // no room for the fire outside
  if (yard) t.props = t.props.filter((p) => p.y >= 1);
  const cells = standBuilding(d, t, spot);
  d.props = d.props.filter((p) => p.type !== 'firepit' || fireOk(d, p.x, p.z)); // an older fire now too close
  return { name, cells };
}
/** A second structure for a new site: a plain 12 × 24 frame beside the first building, across an 8 ft yard. */
export function addAnnex(d) {
  const b = listBuildings(d).map((c) => boxOf(d, c)).sort((p, q) => q.x1 - p.x1)[0], r = b && sizeRect(b.x1 + 96, b.z0, 1, 24);
  if (!r || !canAdd(d) || clearFor(d, r)) return false;
  const t = new Design();
  buildTeaHouse(t, 1);
  standBuilding(d, t, r);
  return true;
}
export const canAdd = (d) => !d.cells.size || (isTea(d) && d.depth === 48 && d.span === 144);

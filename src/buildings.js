import { Design, cellKey, slotKey, newId } from './design.js';
import { generate } from './generator.js';
import { TRAILER_W, TRAILER_D } from './config.js';
import { DEPTHS_FT } from './teaGenerator.js';
import { isTea, pitchOf, lineX, lineZ, rowRange, gapOf, buildTeaHouse, BAND, bandOf, plotAt, frameOf, turned, turnedBy, TURN } from './layout.js';
import { standBuilding, moveKey } from './resize.js';
import { trailerParts, raiseFloor, DOOR_HOLE, ANNEX, annexCells, annexHome, nearCorner, docked, settleAnnex, isStep } from './dock.js';
import { KINDS, isSite, kindName, MIDDLE, HOUSES, PLOT } from './site.js';

/**
 * Several buildings in one design. A building is a group of bays that touch, and each can stand on a rack grid of its own
 * (see layout.js), so it can be moved anywhere. Sizes go by the material: 12 ft beams one way, 8 ft sheets the other.
 */
export const WIDTHS = [1, 2, 3, 4], LENGTHS = Object.keys(DEPTHS_FT).map(Number);
export const sizeName = (w, len) => `${w * 12}′ × ${len}′`;
const PX = 147;
/** Ground a building of a size covers, outside corner to outside corner, inches. */
export const sizeRect = (x0, z0, w, len) => ({ x0, x1: x0 + w * PX + 3, z0, z1: z0 + len * 12 });

// ---------- ground areas: { x0, x1, z0, z1 }, turned by the frame `f` if there is one
const out = (r, x, z) => (r.f ? r.f.out(x, z) : [x, z]), back = (r, x, z) => (r.f ? r.f.back(x, z) : [x, z]);
const isTurned = (r) => !!r.f && r.f.a !== 0;
export const cornersOf = (r) => [out(r, r.x0, r.z0), out(r, r.x1, r.z0), out(r, r.x1, r.z1), out(r, r.x0, r.z1)];
/** The middle of an area in the world. */
export const middleOf = (r) => { const [x, z] = out(r, (r.x0 + r.x1) / 2, (r.z0 + r.z1) / 2); return { x, z }; };
/** The straight area around a turned one. */
const around = (r) => { if (!isTurned(r)) return r; const c = cornersOf(r), xs = c.map((p) => p[0]), zs = c.map((p) => p[1]); return { x0: Math.min(...xs), x1: Math.max(...xs), z0: Math.min(...zs), z1: Math.max(...zs), h: r.h }; };
/** How far a point in the world is from an area; 0 inside. */
const farFrom = (r, wx, wz) => { const [x, z] = back(r, wx, wz); return Math.hypot(Math.max(r.x0 - x, 0, x - r.x1), Math.max(r.z0 - z, 0, z - r.z1)); };
export const within = (r, wx, wz, pad = 0) => { const [x, z] = back(r, wx, wz); return x > r.x0 - pad && x < r.x1 + pad && z > r.z0 - pad && z < r.z1 + pad; };
/** Are two areas closer than a gap? */
function touch(a, b, gap) {
  if (!isTurned(a) && !isTurned(b)) return a.x0 < b.x1 + gap && a.x1 > b.x0 - gap && a.z0 < b.z1 + gap && a.z1 > b.z0 - gap;
  const A = cornersOf(a), B = cornersOf(b);
  for (const r of [a, b]) for (const [ux, uz] of [[1, 0], [0, 1]].map(([x, z]) => (r.f ? r.f.dir(x, z) : [x, z]))) {
    const on = (ps) => ps.map(([x, z]) => x * ux + z * uz), p = on(A), q = on(B);
    if (Math.min(...p) >= Math.max(...q) + gap || Math.max(...p) <= Math.min(...q) - gap) return false;
  }
  return true;
}
/** The shortest line between two areas that do not overlap: { far, a, b }. */
export function shortest(r, q) {
  let best = null;
  for (const [ps, es] of [[cornersOf(r), cornersOf(q)], [cornersOf(q), cornersOf(r)]]) for (const [x, z] of ps) es.forEach(([ax, az], k) => {
    const [bx, bz] = es[(k + 1) % 4], dx = bx - ax, dz = bz - az, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz))), p = [ax + dx * t, az + dz * t], far = Math.hypot(p[0] - x, p[1] - z);
    if (!best || far < best.far) best = { far, a: [x, z], b: p };
  });
  return best;
}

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
  return { i, j, w, len, x0: b.x0, z0: b.z0, f: b.f };
}
export function listBuildings(d) {
  const seen = new Set(), out = [];
  for (const c of d.cells.values()) if (!seen.has(c)) { const b = buildingAt(d, c.i, c.j); b.forEach((q) => seen.add(q)); out.push(b); }
  return out;
}
/** Outside corner to outside corner, inches, on the building's own ground; `f` turns it. */
export function boxOf(d, cells) {
  const is = cells.map((c) => c.i), js = cells.map((c) => c.j);
  return { x0: lineX(d, Math.min(...is)) - 1.5, x1: lineX(d, Math.max(...is) + 1) + 1.5, z0: rowRange(d, Math.min(...js))[0], z1: rowRange(d, Math.max(...js))[1], h: Math.max(...cells.map((c) => c.h)), f: frameOf(d, cells[0].i) };
}

/** The ground a parked trailer covers, inches. */
export function trailerRect(p) {
  if (Math.abs(Math.sin(2 * (p.rot || 0))) > 1e-3) return { x0: p.x - TRAILER_W / 2, x1: p.x + TRAILER_W / 2, z0: p.z - TRAILER_D / 2, z1: p.z + TRAILER_D / 2, f: turnedBy(p.x, p.z, p.rot) };
  const turned = Math.abs(Math.sin(p.rot || 0)) > 0.7, hx = (turned ? TRAILER_D : TRAILER_W) / 2, hz = (turned ? TRAILER_W : TRAILER_D) / 2;
  return { x0: p.x - hx, x1: p.x + hx, z0: p.z - hz, z1: p.z + hz };
}
export const trailers = (d) => d.props.filter((p) => p.type === 'trailer');
/** Everything that stands on the site: the Mesa, and the camp around it (see site.js). */
export const parked = (d) => d.props.filter(isSite);
const cellRect = (d, c) => { const [z0, z1] = rowRange(d, c.j), x0 = lineX(d, c.i); return { x0, x1: x0 + pitchOf(d), z0, z1, f: frameOf(d, c.i) }; };
/** A trailer needs open ground: clear of racks, other trailers and fires. */
export function trailerOk(d, p) {
  if (p.y > 1) return false;
  const mine = trailerParts(p), r = p.type === 'trailer' ? trailerRect(p) : mine[0];
  if (mine.some((q) => [...d.cells.values()].some((c) => touch(q, cellRect(d, c), 0.5)))) return false;
  if (d.props.some((q) => q !== p && q.id !== p.id && isSite(q) && (q.type !== 'trailer' || p.type !== 'trailer') && trailerParts(q).some((a) => mine.some((b) => touch(a, b, 0))))) return false;
  return !d.props.some((q) => q !== p && q.id !== p.id && ((q.type === 'trailer' && p.type === 'trailer' && touch(r, trailerRect(q), 12)) || (q.type === 'firepit' && touch(r, { x0: q.x, x1: q.x, z0: q.z, z1: q.z }, FIRE_GAP))));
}
/** The nearest open ground to a point, or null. */
export function trailerSpot(d, x, z, rot, like = {}) {
  for (let r = 0; r <= 720; r += 24) for (let a = 0; a < (r ? 24 : 1); a++) { const p = { type: 'trailer', ...like, x: Math.round((x + Math.cos((a * Math.PI) / 12) * r) / 6) * 6, y: 0, z: Math.round((z + Math.sin((a * Math.PI) / 12) * r) / 6) * 6, rot }; if (trailerOk(d, p)) return p; }
  return null;
}
/** Would a rack bay here stand in a trailer? */
export const trailerOnBay = (d, i, j) => parked(d).some((p) => trailerParts(p).some((q) => touch(q, cellRect(d, { i, j }), 0.5)));
/** Would it stand in a building on another grid? On its own grid bays simply join up. */
export const bayTaken = (d, i, j) => { const r = cellRect(d, { i, j }); return [...d.cells.values()].some((c) => bandOf(c.i) !== bandOf(i) && touch(r, cellRect(d, c), 6)); };
/** Park the Mesa beside the buildings, its doors facing them across an 8 ft yard. */
export function parkTrailer(d) {
  const e = d.extents();
  if (!e || trailers(d).length) return false;
  for (let gap = 96; gap < 700; gap += 24) {
    const p = { type: 'trailer', x: e.x0 - gap - TRAILER_W / 2, y: 0, z: (e.z0 + e.z1) / 2, rot: 0 }, r = trailerRect(p);
    if (!trailerOk(d, p) || d.props.some((q) => q.y < 1 && q.x > r.x0 - 20 && q.x < r.x1 + 20 && q.z > r.z0 - 20 && q.z < r.z1 + 20)) continue;
    d.props.push({ id: newId(), type: 'trailer', ...p, color: '#c8873a', variant: 0 });
    return true;
  }
  return false;
}
/** Racks and trailers together, inches. On the real site: the middle of the camp, and whatever was built. */
export function siteExtents(d) {
  let e = d.extents();
  if (d.site) return e ? { x0: Math.min(e.x0, MIDDLE.x0), x1: Math.max(e.x1, MIDDLE.x1), z0: Math.min(e.z0, MIDDLE.z0), z1: Math.max(e.z1, MIDDLE.z1), h: Math.max(e.h, MIDDLE.h) } : { ...MIDDLE };
  for (const p of trailers(d)) { const r = around(trailerRect(p)); e = e ? { x0: Math.min(e.x0, r.x0), x1: Math.max(e.x1, r.x1), z0: Math.min(e.z0, r.z0), z1: Math.max(e.z1, r.z1), h: Math.max(e.h, 122) } : { ...r, h: 122 }; }
  return e;
}

/** What keeps a building from covering this ground, in words, or null. `skip` are its own bays, `own` its own things. With `dock` it may stand right against a trailer. */
export function clearFor(d, r, skip = new Set(), own = new Set(), { gap = 12, fires = true, dock = false } = {}) {
  if ([...d.cells.values()].some((c) => !skip.has(c) && touch(r, cellRect(d, c), gap))) return 'another building is in the way';
  if (trailers(d).some((p) => (dock ? trailerParts(p).some((q) => touch(q, r, 0.5)) : touch(trailerRect(p), r, gap)))) return 'the trailer is in the way';
  const thing = parked(d).find((p) => p.type !== 'trailer' && trailerParts(p).some((q) => touch(q, r, dock ? 0.5 : gap)));
  if (thing) return `${kindName(thing).replace(/^The /, 'the ')} is in the way`;
  if (fires && d.props.some((p) => p.type === 'firepit' && !own.has(p) && touch(r, { x0: p.x, x1: p.x, z0: p.z, z1: p.z }, FIRE_GAP))) return 'a fire pit is too close';
  return null;
}
/** How far to shift an area so it stands on whole feet, unless an edge or the middle nearly lines up with another building or a trailer: then exactly in line. */
export function lineUp(d, r, skip = new Set(), step = 12) {
  const others = [...listBuildings(d).filter((b) => !skip.has(b[0])).map((b) => boxOf(d, b)), ...trailers(d).map(trailerRect), ...parked(d).filter((p) => (KINDS[p.type] || {}).big).map((p) => trailerParts(p)[0])], a0 = (r.f ? r.f.a : 0);
  // seen along the sides of what is being placed: only things at the same angle, or square to it, can be in line
  const side = others.filter((o) => Math.abs(Math.sin(2 * ((o.f ? o.f.a : 0) - a0))) < 2e-3).map((o) => { const c = cornersOf(o).map(([x, z]) => back(r, x, z)), xs = c.map((p) => p[0]), zs = c.map((p) => p[1]); return { x0: Math.min(...xs), x1: Math.max(...xs), z0: Math.min(...zs), z1: Math.max(...zs) }; });
  const m = middleOf(r), feet = (v) => Math.round(v / step) * step - v, whole = isTurned(r) ? r.f.undir(feet(m.x), feet(m.z)) : [feet(r.x0), feet(r.z0)];
  const by = (a, b, k) => {
    let best = null;
    for (const o of side) for (const q of [o[a] - r[a], o[b] - r[b], (o[a] + o[b] - r[a] - r[b]) / 2]) if (Math.abs(q) < 7 && (best === null || Math.abs(q) < Math.abs(best))) best = q;
    return best === null || step < 6 ? whole[k] : best;
  };
  const s = [by('x0', 'x1', 0), by('z0', 'z1', 1)];
  return isTurned(r) ? r.f.dir(...s) : s;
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
  const other = (x, z) => [...d.cells.values()].some((c) => !gone.has(c) && within(cellRect(d, c), x, z));
  const indoors = (x, z) => within(b, x, z, 6);
  const yard = (p) => { const [x, z] = b.f.back(p.x, p.z); return p.y < 1 && Math.abs(x - cx) < 125 && z > b.z1 && z < b.z1 + 260 && !other(p.x, p.z); };
  const loose = d.props.filter((p) => !isSite(p)), fire = loose.some((p) => p.type === 'firepit' && yard(p));
  return { indoors, props: loose.filter((p) => indoors(p.x, p.z) || (fire && yard(p)) || (isStep(p) && within(b, p.x, p.z, 40) && !other(p.x, p.z))), strings: d.strings.filter((s) => indoors((s.a[0] + s.b[0]) / 2, (s.a[2] + s.b[2]) / 2)) };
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
  if (P.name) { // the bigger part keeps the name
    if (cells.length * 2 >= [...d.cells.values()].filter((c) => bandOf(c.i) === from).length) delete plotAt(d, from).name; else delete P.name;
  }
  const D = (d.newPlot(P) - from) * BAND;
  for (const c of cells) d.cells.delete(cellKey(c.i, c.j));
  for (const c of cells) { c.i += D; c.j += D; d.cells.set(cellKey(c.i, c.j), c); }
  for (const [, p] of panels) { p.a += D; p.b += D; d.panels.set(slotKey(p.axis, p.a, p.b, p.col, p.tier), p); }
  for (const [map, list] of [[d.murals, murals], [d.cloths, cloths], [d.deckPaint, paint]]) for (const [k, v] of list) map.set(moveKey(k, D), v);
  return P;
}
/** Where a point goes when it is turned `n` steps about a middle and then shifted. */
export const carrier = (mid, n, dx, dz) => { const f = turned(mid.x, mid.z, n); return (x, z) => { const q = f.out(x, z); return [q[0] + dx, q[1] + dz]; }; };
/** Slide a whole building over the ground and turn it by steps of 15°, with everything that belongs to it. */
export function moveBuilding(d, cells, dx, dz, n = 0, mid = middleOf(boxOf(d, cells))) {
  const { props, strings } = contentsOf(d, cells), P = ownPlot(d, cells), to = carrier(mid, n, dx, dz);
  [P.x, P.z] = to(P.x, P.z); P.rot = ((((P.rot || 0) + n) % 24) + 24) % 24;
  for (const p of props) { [p.x, p.z] = to(p.x, p.z); p.rot = (p.rot || 0) + n * TURN; }
  const end = ([x, y, z]) => { const q = to(x, z); return [q[0], y, q[1]]; };
  for (const s of strings) { s.a = end(s.a); s.b = end(s.b); }
}
/** The ground a building would cover after such a move. */
export function movedRect(d, cells, dx, dz, n) {
  const b = boxOf(d, cells), P = plotAt(d, bandOf(cells[0].i)), [x, z] = carrier(middleOf(b), n, dx, dz)(P.x, P.z);
  return { x0: b.x0 - P.x + x, x1: b.x1 - P.x + x, z0: b.z0 - P.z + z, z1: b.z1 - P.z + z, h: b.h, f: turned(x, z, (P.rot || 0) + n) };
}
const AWAY = 1e6;
/** Work on a turned building as if it stood straight: it is taken far away from everything, and put back as it was. */
export function straightened(d, cells, work) {
  const f = frameOf(d, cells[0].i);
  if (!f.a) return work();
  moveBuilding(d, cells, AWAY, 0, -f.n, { x: f.x, z: f.z });
  const res = work();
  moveBuilding(d, cells, -AWAY, 0, f.n, { x: f.x + AWAY, z: f.z });
  return res;
}
/** The same, but it stays away: for a building that is about to be replaced. */
export function takeAway(d, cells) { const f = frameOf(d, cells[0].i); if (f.a) moveBuilding(d, cells, AWAY, 0, -f.n, { x: f.x, z: f.z }); }

/** An open fire stands on bare ground, its edge at least 6 feet from every rack (inches, from its middle). */
export const FIRE_GAP = 72 + 20;
export function fireOk(d, x, z, y = 0) {
  if (y > 1) return false;
  for (const p of parked(d)) if (p.type === 'trailer' ? farFrom(trailerRect(p), x, z) < FIRE_GAP : trailerParts(p).some((q) => farFrom(q, x, z) < FIRE_GAP)) return false;
  for (const c of d.cells.values()) if (farFrom(cellRect(d, c), x, z) < FIRE_GAP) return false;
  return true;
}
/** Generate a building and stand it at a spot from findSpot. Returns its name, as the generator reports it, and its bays. */
export function addBuilding(d, seed, plan, spot) {
  const t = new Design(), name = generate(t, seed, plan);
  if (!d.cells.size) { d.layout = 'tea'; d.span = t.span; d.depth = t.depth; }
  const all = [...t.cells.values()], dx = spot.x0 + 1.5 - lineX(t, Math.min(...all.map((c) => c.i))), dz = spot.z0 + 1.5, at = (p) => out(spot, p.x + dx, p.z + dz);
  const blocked = (x, z) => [...d.cells.values()].some((c) => touch({ x0: x, x1: x, z0: z, z1: z }, cellRect(d, c), 24));
  const yard = t.props.filter((p) => p.y < 1).some((p) => blocked(...at(p)) || (p.type === 'firepit' && !fireOk(d, ...at(p)))); // no room for the fire outside
  if (yard) t.props = t.props.filter((p) => p.y >= 1);
  const cells = standBuilding(d, t, spot);
  d.props = d.props.filter((p) => p.type !== 'firepit' || fireOk(d, p.x, p.z)); // an older fire now too close
  return { name, cells };
}
/** The name a building carries, like the Dojo's, or ''. */
export const labelOf = (d, cells) => { const { name } = plotAt(d, bandOf(cells[0].i)); return ANNEX.includes(name) ? ANNEX[new Set(cells.map((c) => c.i)).size > 1 ? 1 : 0] : name || ''; };
export function setLabel(d, cells, name) { if (name && d.plots.has(bandOf(cells[0].i))) d.plots.get(bandOf(cells[0].i)).name = name; }
/** Every named building once: its name and the area it covers. Of the parts on one grid the biggest counts. */
export function namedBuildings(d) {
  const best = new Map();
  if ([...d.plots.values()].some((p) => p.name)) for (const b of listBuildings(d)) { const k = bandOf(b[0].i); if (labelOf(d, b) && b.length > (best.get(k) || []).length) best.set(k, b); }
  return [...best.values()].map((b) => ({ name: labelOf(d, b), box: boxOf(d, b) }));
}
/** The plain 24 × 24 frames that stand at the real camp, see site.js. */
export function standHouses(d) {
  for (const { name, x, z, deg } of HOUSES) {
    const t = new Design(), r = sizeRect(0, 0, 2, 24);
    buildTeaHouse(t);
    const cells = standBuilding(d, t, sizeRect(x - r.x1 / 2, z - r.z1 / 2, 2, 24));
    moveBuilding(d, cells, 0, 0, -deg / 15);
    setLabel(d, cells, name);
  }
  standDiningCar(d);
}
/** The Dining Car: 12 × 24 in the corner at the Mesa's kitchen door, its floor level with the door and a door of its own at the far end. */
function standDiningCar(d) {
  if (!trailers(d)[0]) return;
  const t = new Design();
  buildTeaHouse(t, 1);
  const cells = standBuilding(d, t, sizeRect(9000, 9000, 1, 24));
  setLabel(d, cells, ANNEX[0]);
  joinMesa(d);
  raiseFloor(d, cells, DOOR_HOLE, contentsOf(d, cells));
  settleAnnex(d);
}
/** Stand the room at the Mesa where it belongs, unless something is in the way. */
function joinMesa(d) {
  const M = trailers(d)[0], cells = annexCells(d);
  if (!cells.length || docked(d, M, cells)) return;
  const n = (((M.rot / TURN - 6 - (plotAt(d, bandOf(cells[0].i)).rot || 0)) % 24) + 24) % 24, f = turned(...Object.values(middleOf(boxOf(d, cells))), n), [x, z] = f.out(...nearCorner(d, cells)), [hx, hz] = annexHome(M);
  if (!clearFor(d, movedRect(d, cells, hx - x, hz - z, n), new Set(cells), new Set(contentsOf(d, cells).props), { dock: true })) moveBuilding(d, cells, hx - x, hz - z, n);
}
/** Older saves had the Clubhouse with an open back and no doors. */
Design.upgrade = (d) => { if (annexCells(d).length) { joinMesa(d); settleAnnex(d); } };
/** Grow a furnished building from a seed on open ground in the camp. Returns its name, or null when there is no room. */
export function growAtCamp(d, seed, plan) {
  const t = new Design();
  generate(t, seed, plan);
  const { w, len } = shapeOf(t, listBuildings(t)[0]) || { w: 2, len: 24 }, spot = findSpot(d, ...PLOT, w, len);
  return spot && addBuilding(d, seed, plan, spot).name;
}
/** A second structure for a new site: a plain 12 × 24 frame beside the first building, across an 8 ft yard. */
export function addAnnex(d) {
  const b = listBuildings(d).map((c) => around(boxOf(d, c))).sort((p, q) => q.x1 - p.x1)[0], r = b && sizeRect(b.x1 + 96, b.z0, 1, 24);
  if (!r || !canAdd(d) || clearFor(d, r)) return false;
  const t = new Design();
  buildTeaHouse(t, 1);
  standBuilding(d, t, r);
  return true;
}
export const canAdd = (d) => !d.cells.size || (isTea(d) && d.depth === 48 && d.span === 144);

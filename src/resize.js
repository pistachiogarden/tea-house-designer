import { Design, cellKey, slotKey } from './design.js';
import { levelTop } from './config.js';
import { BAND, bandOf, isRack, lineX, lineZ, plotAt, rowRange, teaDeckSheets, cellAtPoint, STRAIGHT } from './layout.js';
import { DEPTHS_FT } from './teaGenerator.js';
import { inAnnex, isStep, fitSteps, settleAnnex } from './dock.js';
import { shapeOf, contentsOf, clearFor, freePlot, sizeRect, fireOk, takeAway } from './buildings.js';

const PX = 147;
const copy = (l) => ({ ...l });
/** Floor and ceiling only: what a rack gets that was not there before. */
export const bare = (c) => c.levels.filter((l, k) => k === 0 || (k === c.levels.length - 1 && levelTop(l.hole) - levelTop(c.levels[0].hole) > 50)).map(copy);

/**
 * Give a building another size and keep what it was: the bays that are still there keep their walls, doors, shelves, paint,
 * fabric and furniture. The back and the front travel apart or together, and what stood by them goes along.
 * Everything is worked out counted from the back left corner; only then does it find its place on the ground.
 * Returns null when there is no room for the new size, else { cells, lost }: the new bays and how many things did not fit.
 */
export function resizeBuilding(d, cells, w, len) {
  let old = shapeOf(d, cells);
  if (!old || !DEPTHS_FT[len] || (old.w === w && old.len === len)) return null;
  let inside = contentsOf(d, cells);
  const f = old.f, skip = new Set(cells), own = new Set(inside.props);
  // grow to the right and to the front; where something is in the way, to the left or the back
  let place = null;
  const joined = inAnnex(d, cells[0]); // at the Mesa it keeps hold of the door: wider past the bumper, longer away from it
  for (const left of joined ? [0] : [0, 1]) for (const back of joined ? [1] : [0, 1]) {
    const r = sizeRect(old.x0 - (left ? (w - old.w) * PX : 0), old.z0 - (back ? (len - old.len) * 12 : 0), w, len);
    if (!place && !clearFor(d, { ...r, f }, skip, own, { dock: true })) place = { r: { ...r, f }, left };
  }
  if (!place) return null;
  if (f.a) { takeAway(d, cells); old = shapeOf(d, cells); inside = contentsOf(d, cells); } // a turned building is measured standing straight

  const ox = place.left ? w - old.w : 0, n0 = DEPTHS_FT[old.len], n1 = DEPTHS_FT[len], R0 = n0 * 2 - 2, R1 = n1 * 2 - 2, N0 = old.len / 4, N1 = len / 4;
  const L0 = old.len * 12, L1 = len * 12;
  const t = new Design();
  t.layout = 'tea'; t.span = d.span; t.depth = d.depth;
  t.plots.set(0, { x: 1.5, z: 1.5, len, racks: n1 }); // corner at 0, 0
  const was = (c, j) => d.getCell(old.i + c, old.j + j), clamp = (v, hi) => Math.max(0, Math.min(hi, v));
  /** The old rack a new one continues, and the other way round. -1: there is none. */
  const link = (k, from, to) => (k === 0 ? 0 : k === from - 1 ? to - 1 : k < to - 1 ? k : -1);
  const rackBack = (k) => link(k, n1, n0), rackOn = (k) => link(k, n0, n1);

  for (let j = 0; j <= R1; j++) for (let c = 0; c < w; c++) {
    const c0 = c - ox, kept = c0 >= 0 && c0 < old.w, rack = j % 2 === 0, k = rack ? rackBack(j / 2) : Math.min((j - 1) / 2, n0 - 2);
    const src = was(clamp(c0, old.w - 1), rack ? Math.max(0, k) * 2 : k * 2 + 1);
    t.cells.set(cellKey(c, j), { i: c, j, h: src.h, levels: kept && (!rack || k >= 0) ? src.levels.map(copy) : bare(src) });
  }

  // ---------- walls
  const used = new Set();
  const hang = (axis, a, b, s, from, exact) => {
    if (!from) return;
    let { type } = from;
    if (type === 'door' || type === 'open') { const ok = !s.cover && t.doorConflicts(axis, a, b, s.tier, s.col); if (!exact || !ok || !ok.ok || ok.remove.length) type = 'wall'; }
    t.setPanel(axis, a, b, s.col, s.tier, { type, side: t.defaultSide(axis, a, b, from.side), paint: type === 'window' ? 'natural' : from.paint });
    const key = slotKey(from.axis, from.a, from.b, from.col, from.tier);
    if (exact && type === 'wall' && !used.has(key)) for (const f of [1, -1]) { const m = d.murals.get(`${key}|${f}`); if (m) { used.add(key); t.murals.set(`${slotKey(axis, a, b, s.col, s.tier)}|${f}`, m); } }
  };
  /** One bay of a wall across the building, sheet by sheet from the old one: by where it hangs, since the ends are laid out differently. */
  const across = (c, b1, b0) => {
    const c0 = c - ox, from = clamp(c0, old.w - 1), kept = c0 === from, a0 = old.i + from, B0 = old.j + b0;
    const have = d.faceSlots('z', a0, B0).map((s) => ({ s, p: d.getPanel('z', a0, B0, s.col, s.tier) })), sheets = have.filter((q) => !q.s.cover);
    const open = b0 === R0 + 1 && sheets.filter((q) => q.p && q.p.type !== 'open').length * 2 < sheets.length + 1; // an open front has sheets at the corners only
    for (const s of t.faceSlots('z', c, b1)) {
      const mid = s.u + s.w / 2, same = have.find((q) => q.s.col === s.col && q.s.tier === s.tier && Math.abs(q.s.u - s.u) < 4 && q.s.w === s.w && !!q.s.cover === !!s.cover);
      if (open && !(c === 0 && mid < 50) && !(c === w - 1 && mid > 94)) continue;
      if (open && (s.cover ? w !== 1 : w === 1 && s.tier === 0 && mid > 94)) continue; // a lone bay: the sheet that is flush with its right corner
      const near = same || have.filter((q) => q.s.tier === s.tier && !!q.p && mid >= q.s.u - 4 && mid <= q.s.u + q.s.w + 4)[0];
      hang('z', c, b1, s, near && near.p, kept && !!same);
    }
  };
  for (let c = 0; c < w; c++) { across(c, 0, 0); across(c, R1 + 1, R0 + 1); }
  for (let b = 1; b <= R0; b++) { // walls between front and back rooms
    const k = rackOn(Math.floor(b / 2));
    if (k >= 0) for (let c = 0; c < w; c++) if (c - ox >= 0 && c - ox < old.w) across(c, k * 2 + (b % 2), b);
  }
  const M0 = bandOf(old.j) * BAND + Math.round((lineZ(d, old.j) - plotAt(d, bandOf(old.j)).z) / 48); // the first wall module of the old building
  const along = (a1, a0) => {
    for (let b = 0; b < N1; b++) {
      const front = b >= N1 / 2, b0 = front ? Math.max(0, N0 - (N1 - b)) : Math.min(b, N0 - 1), one = front ? N1 - b <= N0 / 2 : b < N0 / 2;
      for (const s of t.faceSlots('x', a1, b)) {
        const p = d.getPanel('x', a0, M0 + b0, s.col, s.tier) || (s.tier && d.getPanel('x', a0, M0 + (b0 ? b0 - 1 : 1), s.col, s.tier));
        hang('x', a1, b, s, p, one && p && p.b === M0 + b0);
      }
    }
  };
  along(0, old.i); along(w, old.i + old.w);
  for (let c = 1; c < old.w; c++) if (c + ox > 0 && c + ox < w) along(c + ox, old.i + c); // walls between rooms side by side

  // ---------- paint on floors, ceilings and shelves
  const painted = d.deckPaint.size ? teaDeckSheets(d).filter((s) => d.deckPaint.has(s.key) && skip.has(d.getCell(s.i, s.j))) : [];
  if (painted.length) for (const s of teaDeckSheets(t)) {
    const near = painted.filter((q) => q.hole === s.hole && q.i - old.i === clamp(s.i - ox, old.w - 1)).map((q) => [Math.abs((q.z - old.z0) / L0 - s.z / L1) + Math.abs(q.x - lineX(d, q.i) - (s.x - lineX(t, s.i))) / 200, q]).sort((p, q) => p[0] - q[0])[0];
    if (near && near[0] < 0.5) t.deckPaint.set(s.key, d.deckPaint.get(near[1].key));
  }

  // ---------- what stands inside
  const desks = cells.filter((c) => isRack(d, c.j) && c.levels.length > 2);
  let lost = 0;
  /** How far something moves with its part of the building (counted from the corner), or null when its place is gone. */
  const shift = (x, z) => {
    const lx = x - old.x0, lz = z - old.z0, bay = Math.floor((lx - 1.5) / PX) + ox;
    if (bay < 0 || bay >= w) return null;
    const at = cellAtPoint(d, x, z), desk = at && desks.find((c) => c.i === at.i && c.j !== old.j && c.j !== old.j + R0 && z > rowRange(d, c.j)[0] - 26 && z < rowRange(d, c.j)[1] + 26);
    let dz;
    if (desk) { const k = rackOn((desk.j - old.j) / 2); if (k < 0) return null; dz = rowRange(t, k * 2)[0] - (rowRange(d, desk.j)[0] - old.z0); }
    else { const front = lz > L0 / 2; if (L1 < L0 && (front ? L0 - lz : lz) > L1 / 2) return null; dz = front ? L1 - L0 : 0; }
    return [ox * PX, dz];
  };
  for (const p of inside.props) {
    if (isStep(p) && !inside.indoors(p.x, p.z)) continue; // steps are set at the doors again
    const m = inside.indoors(p.x, p.z) ? shift(p.x, p.z) : [0, L1 - L0]; // a fire in the yard keeps its distance from the front
    if (!m) { lost++; continue; }
    t.props.push({ ...p, x: p.x - old.x0 + m[0], z: p.z - old.z0 + m[1] });
  }
  for (const s of inside.strings) {
    const m = shift((s.a[0] + s.b[0]) / 2, (s.a[2] + s.b[2]) / 2), at = (q) => [q[0] - old.x0 + m[0], q[1], q[2] - old.z0 + m[1]];
    if (m) t.strings.push({ ...s, a: at(s.a), b: at(s.b) }); else lost++;
  }
  for (const [key, c] of d.cloths) {
    const [kind, a, j, ...rest] = key.split('|'), ends = kind === 'w' || kind === 'g', mine = [d.getCell(+a, +j), ends && d.getCell(+a - 1, +j)].some((q) => q && skip.has(q));
    if (!mine) continue;
    const c1 = +a - old.i + ox, q = +j - old.j, k = q % 2 ? ((q - 1) / 2 < n1 - 1 ? q : -1) : rackOn(q / 2) * 2;
    if (c1 >= 0 && c1 <= w - (ends ? 0 : 1) && k >= 0) t.cloths.set([kind, c1, k, ...rest].join('|'), c);
  }

  // ---------- on the ground
  const { name } = plotAt(d, bandOf(cells[0].i));
  freePlot(d, cells);
  const stood = standBuilding(d, t, place.r);
  if (name) d.plots.get(bandOf(stood[0].i)).name = name;
  if (joined) settleAnnex(d); else fitSteps(d, stood);
  const before = d.props.length;
  d.props = d.props.filter((p) => p.type !== 'firepit' || fireOk(d, p.x, p.z)); // a fire that ended up too close
  return { cells: stood, lost: lost + before - d.props.length };
}

/** Put a building made on a design of its own (standing on that design's grid 0) into this one, on a grid of its own. */
export function standBuilding(d, t, { x0, z0, f = STRAIGHT }) {
  const all = [...t.cells.values()], i0 = Math.min(...all.map((c) => c.i)), j0 = Math.min(...all.map((c) => c.j)), P = plotAt(t, 0);
  const dx = x0 + 1.5 - lineX(t, i0), dz = z0 + 1.5 - lineZ(t, j0), at = (x, z) => f.out(x + dx, z + dz), end = ([x, y, z]) => { const q = at(x, z); return [q[0], y, q[1]]; };
  const [px, pz] = at(P.x, P.z), k = d.newPlot({ x: px, z: pz, rot: f.n, len: P.len, racks: P.racks }), D = k * BAND, out = [];
  for (const c of all) { const q = { ...c, i: c.i + D, j: c.j + D }; d.cells.set(cellKey(q.i, q.j), q); out.push(q); }
  for (const p of t.panels.values()) { const q = { ...p, a: p.a + D, b: p.b + D }; d.panels.set(slotKey(q.axis, q.a, q.b, q.col, q.tier), q); }
  for (const p of t.props) { const [x, z] = at(p.x, p.z); d.props.push({ ...p, x, z, rot: (p.rot || 0) + f.a }); }
  for (const s of t.strings) d.strings.push({ ...s, a: end(s.a), b: end(s.b) });
  for (const [key, v] of t.cloths) d.cloths.set(moveKey(key, D), v);
  for (const [key, v] of t.murals) d.murals.set(moveKey(key, D), v);
  for (const [key, v] of t.deckPaint) d.deckPaint.set(moveKey(key, D), v);
  return out;
}
/** Panel, mural, cloth and deck keys all name a bay: the same thing on a grid D further. */
export function moveKey(key, D) {
  const deck = /^deck:(-?\d+),(-?\d+)(.*)$/.exec(key);
  if (deck) return `deck:${+deck[1] + D},${+deck[2] + D}${deck[3]}`;
  const [kind, a, b, ...rest] = key.split('|');
  return [kind, +a + D, +b + D, ...rest].join('|');
}

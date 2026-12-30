import { ftIn, SHEET_L } from './config.js';
import { Design, slotKey, LAP } from './design.js';
import { DEPTHS_FT } from './teaGenerator.js';
import { isTea, isRack, lineX, plotAt, rowRange, bandOf, teaDeckSheets, inSheets, BAND, frameOf, pitchOf } from './layout.js';
import { isSite } from './site.js';
import { boxOf, buildingAt, fireOk, trailerOnBay, bayTaken, within, clearFor, lineUp, sizeRect } from './buildings.js';
import { bare, standBuilding } from './resize.js';
import { inAnnex, isStep, fitSteps, settleAnnex } from './dock.js';

/**
 * Growing a building a section at a time. Along the beams a section is one 12 ft bay. Across them it is an open gap and the
 * next rack, 8 ft together, so plywood goes on in whole sheets. Each comes with its floor and ceiling.
 */
export const SIDES = { front: [0, 1], back: [0, -1], left: [-1, 0], right: [1, 0] };

/** The outer sides a clicked part belongs to. Empty when it is somewhere in the middle. */
export function sidesOf(d, ref) {
  const out = [], z = (i, j) => { if (!d.getCell(i, j + 1)) out.push('front'); if (!d.getCell(i, j - 1)) out.push('back'); };
  if (ref.kind === 'post' || ref.kind === 'frame') {
    const L = d.getCell(ref.ci - 1, ref.j), R = d.getCell(ref.ci, ref.j);
    if (!L) out.push('left'); if (!R) out.push('right');
    z((L || R || ref).i, ref.j);
  } else if (ref.kind === 'beam') {
    if (ref.face === 'front' ? !d.getCell(ref.i, ref.j - 1) : !d.getCell(ref.i, ref.j + 1)) out.push(ref.face === 'front' ? 'back' : 'front'); // the 'front' of a rack is its first beam line
  } else if (ref.key) {
    const [axis, a, b] = ref.key.split('|'), [n, p] = d.faceCells(axis, +a, +b);
    if (!n !== !p) out.push(axis === 'x' ? (n ? 'right' : 'left') : n ? 'front' : 'back');
  }
  return out;
}

/** The unbroken stretch of racks and gaps a bay is part of: its first and last row. */
function stretch(i, j, has) { let lo = j, hi = j; while (has(i, lo - 1)) lo--; while (has(i, hi + 1)) hi++; return [lo, hi]; }
const even = (inches) => Math.abs(inches / SHEET_L - Math.round(inches / SHEET_L)) < 0.005;
/** Is a stretch made of whole 8 ft sheets, in line with those of the rest of its building? */
function whole(d, [lo, hi]) { const z = rowRange(d, lo)[0]; return even(rowRange(d, hi)[1] - z) && even(z - rowRange(d, bandOf(lo) * BAND)[0]); }

/** What can be added to a building on some of its sides, counted from one of its bays: [{ side, cells, size }]. */
export function sectionsFor(d, cell, sides = Object.keys(SIDES)) {
  const out = [], tea = isTea(d), mine = buildingAt(d, cell.i, cell.j) || [];
  const add = (side, cells) => {
    if (!cells.length || out.some((o) => o.side === side && o.cells.length === cells.length)) return;
    const o = { side, cells }, r = rectOf(d, o);
    out.push({ ...o, size: `${Math.round((r.x1 - r.x0) / (d.span + 3)) * Math.round(d.span / 12)}′ × ${ftIn(r.z1 - r.z0)}` });
  };
  for (const side of sides) {
    const [dx, dz] = SIDES[side];
    let { i, j } = cell;
    while (d.hasCell(i + dx, j + dz)) { i += dx; j += dz; }
    if (dz) {
      const next = (c) => {
        if (!tea) return [[c, j + dz]];
        const upTo = (n) => { const q = []; for (let k = 1; k <= n * 2; k++) if (!d.hasCell(c, j + k * dz)) q.push([c, j + k * dz]); return q; };
        // one section, or as many as it takes until the floor is whole sheets again
        for (let n = 1; n < 5; n++) if (inSheets(d, j) && whole(d, stretch(c, j, (a, b) => (b - j) * dz >= 0 && (b - j) * dz <= n * 2 || d.hasCell(a, b)))) return upTo(n);
        const one = upTo(1), r = rectOf(d, { cells: one });
        return !inSheets(d, j) || even(r.z1 - r.z0) ? one : [];
      };
      const edge = (c) => d.hasCell(c, j) && !d.hasCell(c, j + dz) && !(tea && d.hasCell(c, j + 2 * dz));
      if (!edge(i)) continue;
      let lo = i, hi = i;
      while (edge(lo - 1)) lo--; while (edge(hi + 1)) hi++;
      if (next(i).length) add(side, next(i));
      const all = []; for (let c = lo; c <= hi; c++) all.push(...next(c));
      add(side, all);
    } else {
      // the stretch of this side that has nothing beside it
      const edge = (r) => d.hasCell(i, r) && !d.hasCell(i + dx, r);
      let lo = j, hi = j;
      while (edge(lo - 1)) lo--; while (edge(hi + 1)) hi++;
      const run = (a, b) => { const q = []; for (let r = a; r <= b; r++) q.push([i + dx, r]); return q; };
      if (tea) {
        const has = (r) => d.hasCell(i + dx, r);
        while (lo <= hi && !isRack(d, lo) && !has(lo - 1)) lo++; while (hi >= lo && !isRack(d, hi) && !has(hi + 1)) hi--;
        // the shortest piece of it at the clicked spot that is whole 8 ft sheets, and the longest
        const fits = [];
        for (let a = lo; a <= hi; a++) for (let b = a; b <= hi; b++) {
          if ((!isRack(d, a) && !has(a - 1)) || (!isRack(d, b) && !has(b + 1))) continue;
          if (whole(d, stretch(i + dx, a, (q, r) => (r >= a && r <= b) || d.hasCell(q, r)))) fits.push([a, b, a <= j && b >= j ? 0 : 1]);
        }
        fits.sort((p, q) => p[2] - q[2] || p[1] - p[0] - q[1] + q[0]);
        if (fits.length) { add(side, run(fits[0][0], fits[0][1])); const [a, b] = fits.sort((p, q) => q[1] - q[0] - p[1] + p[0])[0]; add(side, run(a, b)); }
        else if (!inSheets(d, j)) add(side, run(lo, hi));
        continue;
      }
      if (hi > lo) add(side, run(j, j));
      add(side, run(lo, hi));
    }
  }
  return mine.length ? out : [];
}
/** The ground a section covers, on its building's own ground. */
export function rectOf(d, { cells }) {
  const is = cells.map((c) => c[0]), js = cells.map((c) => c[1]);
  return { x0: lineX(d, Math.min(...is)), x1: lineX(d, Math.max(...is) + 1), z0: rowRange(d, Math.min(...js))[0], z1: rowRange(d, Math.max(...js))[1] };
}

/**
 * Hang the walls of a new section like the ones next to it: the same sheets, windows and paint, or nothing where the building is
 * open. Doors are not repeated. Dividers between rooms go on as well.
 */
function matchWalls(d, side, cells) {
  const [dx, dz] = SIDES[side], tea = isTea(d), fresh = new Set(cells.map((c) => c.join())), isNew = (c) => !!c && fresh.has(`${c.i},${c.j}`), annex = inAnnex(d, d.getCell(...cells[0]));
  const hang = (axis, a, b, s, from) => {
    if (!from || d.getPanel(axis, a, b, s.col, s.tier)) return;
    const type = from.type === 'window' && !s.cover ? 'window' : 'wall';
    d.setPanel(axis, a, b, s.col, s.tier, { type, side: d.defaultSide(axis, a, b, from.side), paint: from.paint || 'natural' });
  };
  /** The nearest face of the building as it was, `step` at a time, that is a wall of the same kind: outside or between rooms. */
  const beside = (axis, a, b, step) => {
    const now = d.faceCells(axis, a, b);
    for (let k = 1; k < 24; k++) {
      const p = axis === 'x' ? a : a - dx * step * k, q = axis === 'x' ? b - dz * step * k : b, was = d.faceCells(axis, p, q);
      if (!was.some(Boolean)) return null;
      if (was.some(isNew)) continue;
      return !was[0] === !now[0] && !was[1] === !now[1] ? [p, q] : null;
    }
    return null;
  };
  const old = [...d.panels.values()].filter((p) => p.col < LAP - 200 && d.faceCells(p.axis, p.a, p.b).filter(Boolean).length === 1 && !d.faceCells(p.axis, p.a, p.b).some(isNew) && bandOf(p.a) === bandOf(cells[0][0]));
  /** In a corner no wall runs on: then the nearest one outside, with its sheets laid the same way. */
  const nearest = (axis, a, b) => {
    if (d.faceCells(axis, a, b).every(Boolean)) return null;
    const far = (p) => (Math.abs(p.a - a) + Math.abs(p.b - b)) * 2 + (axis === 'x' && tea && (p.b - b) % 2 ? 1000 : 0), p = old.filter((q) => q.axis === axis).sort((q, r) => far(q) - far(r))[0];
    return p ? [p.a, p.b] : null;
  };
  const is = [...new Set(cells.map((c) => c[0]))], js = [...new Set(cells.map((c) => c[1]))];
  if (dz) {
    const k = bandOf(js[0]) * BAND, at = (z) => k + Math.round((z - plotAt(d, bandOf(js[0])).z) / 48), zs = js.flatMap((j) => rowRange(d, j));
    const bs = tea ? Array.from({ length: at(Math.max(...zs)) - at(Math.min(...zs)) + 5 }, (_, n) => at(Math.min(...zs)) - 2 + n) : js;
    for (const a of new Set(is.flatMap((i) => [i, i + 1]))) for (const b of bs) {
      if (!d.faceCells('x', a, b).some(isNew)) continue;
      const src = beside('x', a, b, tea ? 2 : 1) || nearest('x', a, b); // sheets repeat every 8 ft
      if (src) for (const s of d.faceSlots('x', a, b)) hang('x', a, b, s, d.getPanel('x', src[0], src[1], s.col, s.tier));
    }
    return;
  }
  const front = Math.max(...js) + 1;
  for (const b of new Set(js.flatMap((j) => [j, j + 1]))) {
    if (annex && b === front) continue; // that side is closed against the Mesa
    for (const a of dx > 0 ? is.sort((p, q) => p - q) : is.sort((p, q) => q - p)) {
      if (!d.faceCells('z', a, b).some(isNew)) continue;
      const src = beside('z', a, b, 1) || nearest('z', a, b);
      if (!src) continue;
      const have = d.faceSlots('z', src[0], b).map((s) => ({ s, p: d.getPanel('z', src[0], b, s.col, s.tier) })), sheets = have.filter((q) => !q.s.cover), outer = (s) => (dx > 0 ? s.u + s.w > d.span - 6 : s.u < 6);
      const open = sheets.filter((q) => q.p && q.p.type !== 'open').length * 2 < sheets.length + 1, last = !d.hasCell(a + dx, b) && !d.hasCell(a + dx, b - 1);
      for (const s of d.faceSlots('z', a, b)) {
        const mid = s.u + s.w / 2;
        if (open && (s.cover || !last || !outer(s))) continue; // an open side has its sheets at the corners only
        const near = have.find((q) => q.p && q.s.col === s.col && q.s.tier === s.tier && Math.abs(q.s.u - s.u) < 4 && !q.s.cover === !s.cover) || have.find((q) => q.p && q.s.tier === s.tier && mid >= q.s.u - 4 && mid <= q.s.u + q.s.w + 4) || (s.cover && have.find((q) => q.p && q.s.tier === s.tier));
        hang('z', a, b, s, near && near.p);
      }
      if (open && last) { for (const q of have) if (q.p && q.p.type === 'wall' && outer(q.s)) d.panels.delete(slotKey('z', src[0], b, q.s.col, q.s.tier)); }
      else if (!open) for (const q of have) if (!q.p) { // where the old corner was, the sheets are laid out for a joint now
        const by = have.filter((o) => o.p && o.s.tier === q.s.tier && Math.abs(o.s.u - q.s.u) < 50);
        if (q.s.cover ? by.length : by.length > 1) hang('z', src[0], b, q.s, by[0].p);
      }
    }
  }
}
/**
 * Add a section. The walls that stood on that side move out to the new edge, so the rooms join; so does a fire out front.
 * The other walls of the section match the ones beside them.
 * Returns null when it is done, or what is in the way.
 */
export function extendBuilding(d, { side, cells }) {
  if (cells.some(([i, j]) => trailerOnBay(d, i, j))) return 'something is parked in the way';
  if (cells.some(([i, j]) => bayTaken(d, i, j))) return 'another building is in the way';
  const [dx, dz] = SIDES[side], from = d.getCell(cells[0][0] - dx, cells[0][1] - dz) || d.getCell(cells[0][0] - dx, cells[0][1] + 1 - dz), own = buildingAt(d, from.i, from.j), r = rectOf(d, { cells });
  const ends = boxOf(d, own), steps = d.props.filter((p) => isStep(p) && within(ends, p.x, p.z, 40) && !within(ends, p.x, p.z));
  d.props = d.props.filter((p) => !steps.includes(p)); // they go back to the doors at the end
  const painted = d.deckPaint.size ? teaDeckSheets(d).filter((s) => d.deckPaint.has(s.key)) : [];
  const outside = [...d.panels.values()].filter((p) => { const [n, q] = d.faceCells(p.axis, p.a, p.b); return !n !== !q; });

  for (const [i, j] of cells) {
    let c = null;
    for (let k = 1; !c && k < 3; k++) c = d.getCell(i - dx * k, j - dz * k); // floor and ceiling go on at the height they have
    const levels = c && c.levels.length > 1 ? bare(c).map((l) => ({ ...l, deck: true, front: true, back: true })) : null;
    d.addCell(i, j, c ? c.h : 144, levels && levels.length > 1 ? levels : null);
  }

  // ---------- walls that are inside now travel out to the new edge
  const inside = outside.filter((p) => d.faceCells(p.axis, p.a, p.b).every(Boolean));
  for (const p of inside) {
    const key = slotKey(p.axis, p.a, p.b, p.col, p.tier);
    d.panels.delete(key);
    if (p.col >= LAP - 200) continue; // a sheet over a joint that is gone
    const step = p.axis === 'x' ? dx || p.side : dz || p.side;
    let { a, b } = p;
    while (d.faceCells(p.axis, a, b).every(Boolean)) { if (p.axis === 'x') a += step; else b += step; }
    const slots = d.faceSlots(p.axis, a, b).filter((s) => s.tier === p.tier && !d.getPanel(p.axis, a, b, s.col, s.tier));
    const s = slots.find((q) => q.col === p.col) || slots[0];
    if (!s) continue;
    let { type } = p;
    if (type === 'door' || type === 'open') { const ok = d.doorConflicts(p.axis, a, b, s.tier, s.col); if (!ok.ok || ok.remove.length) type = 'wall'; }
    d.setPanel(p.axis, a, b, s.col, s.tier, { type, side: d.defaultSide(p.axis, a, b, p.side), paint: p.paint });
    d.moveMural(key, slotKey(p.axis, a, b, s.col, s.tier), false);
  }
  d.syncGaps();
  matchWalls(d, side, cells);

  // ---------- painted floors and ceilings: the sheets lie where they were, but are counted anew
  if (painted.length) {
    const colors = painted.map((s) => [s, d.deckPaint.get(s.key)]);
    for (const s of painted) d.deckPaint.delete(s.key);
    const now = teaDeckSheets(d);
    for (const [s, color] of colors) {
      const same = now.filter((q) => q.i === s.i && q.hole === s.hole).sort((p, q) => Math.hypot(p.x - s.x, p.z - s.z) - Math.hypot(q.x - s.x, q.z - s.z))[0];
      if (same && Math.hypot(same.x - s.x, same.z - s.z) < 30) d.deckPaint.set(same.key, color);
    }
  }

  // ---------- the fire and its seats keep their distance
  const F = boxOf(d, own).f, near = () => d.props.find((p) => p.type === 'firepit' && !fireOk(d, p.x, p.z)), [mx, mz] = F.dir(dx * 48, dz * 48);
  for (let k = 0, fire; k < 8 && (fire = near()); k++) {
    const around = d.props.filter((p) => p.y < 1 && !isSite(p) && Math.hypot(p.x - fire.x, p.z - fire.z) < 90);
    for (const p of around) { p.x += mx; p.z += mz; }
  }
  if (near()) return 'a fire pit is too close';
  const ground = { ...r, f: F };
  if (d.props.some((p) => p.y < 1 && !isSite(p) && within(ground, p.x, p.z))) return 'something stands on the ground there';
  if (inAnnex(d, from)) settleAnnex(d); else if (steps.length) fitSteps(d, buildingAt(d, from.i, from.j));
  return null;
}

/**
 * Bays asked for by hand, with what they need: a gap gets the racks beside it, a rack next to another one gets the gap
 * between them, and every stretch is filled up until its floor is made of whole 8 ft sheets.
 */
export function completed(d, list, sheets = true) {
  const want = new Map(list.map((c) => [c.join(), c]));
  if (!isTea(d)) return list;
  const has = (i, j) => want.has(`${i},${j}`) || d.hasCell(i, j), add = (i, j) => { if (!has(i, j)) want.set(`${i},${j}`, [i, j]); };
  for (const [i, j] of list) if (!isRack(d, j)) { add(i, j - 1); add(i, j + 1); }
  for (const [i, j] of [...want.values()]) if (isRack(d, j)) for (const s of [-1, 1]) if (has(i, j + 2 * s) && bandOf(j + 2 * s) === bandOf(j)) add(i, j + s);
  if (sheets) for (const [i, j] of [...want.values()]) if (inSheets(d, j) && !whole(d, stretch(i, j, has))) {
    const [lo, hi] = stretch(i, j, has);
    search: for (let n = 1; n < 8; n++) for (let back = 0; back <= n; back++) {
      const a = lo - 2 * back, b = hi + 2 * (n - back), more = (q, r) => (q === i && r >= a && r <= b) || has(q, r);
      if (!whole(d, stretch(i, j, more))) continue;
      for (let r = a; r <= b; r++) add(i, r);
      break search;
    }
  }
  return [...want.values()];
}

/**
 * What the rack tool would build. Beside a building: more bays of it, { cells }. On open ground: a frame of its own,
 * { spot, w, len, why }, as big as what was dragged. 16 ft is the least that has racks at both ends and whole 8 ft sheets.
 */
export function groundPlan(d, list, from, to, step = 12) {
  const beside = ([i, j]) => [[i, j], [i + 1, j], [i - 1, j], [i, j + 1], [i, j - 1]].some(([a, b]) => d.hasCell(a, b));
  if (d.depth !== 48 || d.span !== 144 || (d.cells.size && !isTea(d)) || completed(d, list, false).some(beside)) return { cells: completed(d, list) };
  const f = frameOf(d, list[0][0]), [ax, az] = f.back(from.x, from.z), [bx, bz] = f.back(to.x, to.z), swept = from !== to;
  const w = Math.max(1, Math.min(4, Math.round(Math.abs(bx - ax) / pitchOf(d)))), len = Math.max(16, Math.min(40, Math.round(Math.abs(bz - az) / SHEET_L) * 8));
  const at = (a, b, size) => (swept ? (b < a ? a - size : a) : a - size / 2);
  const r = { ...sizeRect(at(ax, bx, w * pitchOf(d) + 3), at(az, bz, len * 12), w, len), f }, [dx, dz] = f.undir(...lineUp(d, r, undefined, step));
  const spot = { ...r, x0: r.x0 + dx, x1: r.x1 + dx, z0: r.z0 + dz, z1: r.z1 + dz };
  return { spot, w, len, why: clearFor(d, spot, undefined, undefined, { dock: true }) };
}
/** Stand a bare frame, floor and ceiling only, on a grid of its own. */
export function standFrame(d, { spot, w, len }, h) {
  const t = new Design(), racks = DEPTHS_FT[len];
  t.layout = 'tea'; t.span = 144; t.depth = 48;
  if (!d.cells.size) { d.layout = 'tea'; d.span = 144; d.depth = 48; }
  t.plots.set(0, { x: 1.5, z: 1.5, len, racks });
  for (let i = 0; i < w; i++) for (let j = 0; j < racks * 2 - 1; j++) t.addCell(i, j, h);
  return standBuilding(d, t, spot);
}

import { PLY_T, JOIST, POST, SHEET_L, SHEET_W, levelTop } from './config.js';
import { slotKey, newId, LAP } from './design.js';
import { KINDS, isSite } from './site.js';
import { bandOf, cellAtPoint, faceOrigin, frameOf, lineX, pitchOf, plotAt, rowRange, turnedBy } from './layout.js';

/**
 * Racks against the Mesa. The trailer is not one big block: its slides stand out, and the corner behind the kitchen slide is
 * open ground right at the kitchen door. A frame can stand flush in there. Its floor can then be raised to the door.
 * Measures are inches in the trailer's own space (see trailer.js): x to the door side, z to the bumper.
 */
const SIDE = 57.1, ROAD = -42.9, NOSE = -174.2, REAR = 195.2;
const PARTS = [ // [x0, x1, z0, z1, roof height]. The fold-out steps are left out: they give way
  { x0: ROAD, x1: SIDE + 0.5, z0: NOSE, z1: REAR, top: 111.2, x: true },
  { x0: ROAD - 40.6, x1: ROAD, z0: -1.8, z1: 144.3, top: 106.4 }, { x0: ROAD - 21.4, x1: ROAD, z0: -118.4, z1: -54.9, top: 106.4 }, // sofa and wardrobe slides
  { x0: SIDE, x1: 83.5, z0: 16.4, z1: 113.1, top: 106.4 }, // kitchen slide
  { x0: ROAD + 1, x1: SIDE - 1, z0: REAR, z1: 201.5 }, // bumper and ladder
  { x0: -5.5, x1: 20, z0: -201.5, z1: NOSE }, // hitch
  { x0: ROAD + 1, x1: SIDE - 1, z0: NOSE - 7.5, z1: NOSE }, // rounded nose
];
/** Middle of each door along the side, and the height of its sill. */
export const DOORS = [{ id: 'bedroom', z: -87.4 }, { id: 'kitchen', z: 139 }], SILL = 30;
/** The hole that brings plywood level with the sill, almost two inches short so the door swings over it. */
export const DOOR_HOLE = 9;

const frame = (p) => turnedBy(p.x, p.z, p.rot || 0);
const world = (p, x, z) => frame(p).out(p.x + x, p.z + z);
const local = (p) => (p.type === 'trailer' ? PARTS : KINDS[p.type].parts(p));
/** What a trailer, or anything else that stands on the site, really covers in the world. For the Mesa: body, slides, nose, hitch and bumper. */
export function trailerParts(p) {
  if (Math.abs(Math.sin(2 * (p.rot || 0))) > 1e-3) { const f = frame(p); return local(p).map((q) => ({ x0: p.x + q.x0, x1: p.x + q.x1, z0: p.z + q.z0, z1: p.z + q.z1, f })); }
  return local(p).map((q) => { const [a, b] = world(p, q.x0, q.z0), [c, e] = world(p, q.x1, q.z1); return { x0: Math.min(a, c), x1: Math.max(a, c), z0: Math.min(b, e), z1: Math.max(b, e) }; });
}
/** A bay as the trailer sees it, or null when the two stand at an odd angle. */
function seen(d, p, c) {
  const f = frameOf(d, c.i);
  if (Math.abs(Math.sin(2 * (f.a - (p.rot || 0)))) > 2e-3) return null;
  const [z0, z1] = rowRange(d, c.j), x0 = lineX(d, c.i), at = (x, z) => { const q = frame(p).back(...f.out(x, z)); return [q[0] - p.x, q[1] - p.z]; };
  const [a, b] = at(x0 - POST / 2, z0), [e, g] = at(x0 + pitchOf(d) + POST / 2, z1);
  return { x0: Math.min(a, e), x1: Math.max(a, e), z0: Math.min(b, g), z1: Math.max(b, g) };
}

/**
 * What the buildings around a trailer do to it: { steps: [ground height under each door], awning, flaps, corners }.
 * A flap is a canvas that keeps the rain out where a rack ceiling meets the trailer's roof.
 */
export function dockState(d, p) {
  const steps = DOORS.map((q) => {
    const c = cellAtPoint(d, ...world(p, SIDE + 10, q.z)), fl = c && c.levels[0];
    return fl && d.isFloor(c, fl) ? d.surface(c, fl) : 0;
  });
  let awning = true;
  const flaps = [];
  for (const c of d.cells.values()) {
    const r = seen(d, p, c);
    if (!r || r.x0 > 200 || r.x1 < -200 || r.z0 > 330 || r.z1 < -330) continue;
    if (r.x0 < SIDE + 8 && r.x1 > SIDE && r.z0 < 182 && r.z1 > -63) awning = false; // the frame's roof takes its place
    const lv = [...c.levels].reverse().find((l) => l.deck), y = lv ? d.surface(c, lv) : 0;
    for (const q of PARTS) {
      if (!q.top || y < q.top + 3 || y > q.top + 70) continue;
      for (const [u, v] of [['x', 'z'], ['z', 'x']]) for (const s of [1, -1]) {
        const edge = s > 0 ? r[`${u}0`] : r[`${u}1`], wall = s > 0 ? q[`${u}1`] : q[`${u}0`], far = (edge - wall) * s;
        const a = Math.max(r[`${v}0`], q[`${v}0`]), b = Math.min(r[`${v}1`], q[`${v}1`]);
        if (far < -1 || far > 6 || b - a < 8) continue;
        const reach = Math.min(30, (q[`${u}1`] - q[`${u}0`]) - 2);
        flaps.push({ along: v, a, b, from: edge + s * 3, y0: y + 0.3, to: wall - s * reach, y1: q.top + 0.6 });
      }
    }
  }
  // where two canvases meet in a corner, a third one between them; an open end gets a cheek down to the trailer's roof
  const corners = [], met = new Set();
  for (const f of flaps) for (const g of flaps) if (f.along === 'z' && g.along === 'x') for (const z of [f.a, f.b]) for (const x of [g.a, g.b]) {
    if (Math.abs(z - g.from) < 5 && Math.abs(x - f.from) < 5) { corners.push([[f.from, f.y0, g.from], [f.to, f.y1, z], [x, g.y1, g.to]]); met.add(`${flaps.indexOf(f)}|${z}`).add(`${flaps.indexOf(g)}|${x}`); }
  }
  flaps.forEach((f, k) => { for (const e of [f.a, f.b]) if (!met.has(`${k}|${e}`)) { const at = (u, y) => (f.along === 'z' ? [u, y, e] : [e, y, u]); corners.push([at(f.from, f.y0), at(f.from, f.y1), at(f.to, f.y1)]); } });
  return { steps, awning, flaps, corners };
}

const big = (p) => p.type === 'trailer' || KINDS[p.type].big;
/** How far to turn, in radians, so an area stands square to a trailer or building right beside it: at most half a step of 15°. */
export function dockTurn(d, r, near = 60) {
  const a = r.f ? r.f.a : 0, mid = r.f ? r.f.out((r.x0 + r.x1) / 2, (r.z0 + r.z1) / 2) : [(r.x0 + r.x1) / 2, (r.z0 + r.z1) / 2], half = Math.max(r.x1 - r.x0, r.z1 - r.z0) / 2;
  let best = null;
  for (const p of d.props) {
    if (!isSite(p) || !big(p)) continue;
    const [x, z] = frame(p).back(...mid), far = Math.min(...local(p).map((q) => Math.hypot(Math.max(p.x + q.x0 - x, 0, x - p.x - q.x1), Math.max(p.z + q.z0 - z, 0, z - p.z - q.z1)))) - half;
    const by = (p.rot || 0) - a, turn = by - Math.round(by / (Math.PI / 2)) * (Math.PI / 2);
    if (far < near && Math.abs(turn) <= Math.PI / 24 + 1e-6 && (!best || far < best.far)) best = { far, turn };
  }
  return best ? best.turn : 0;
}
/**
 * How far to shift an area so it stands flush against a trailer or building it nearly touches: [dx, dz], or null.
 * In a corner it lines up with both walls at once.
 */
export function dockShift(d, r, near = 24) {
  const ra = r.f ? r.f.a : 0, out = r.f ? r.f.out : (x, z) => [x, z], c0 = out(r.x0, r.z0), c1 = out(r.x1, r.z1);
  let best = null;
  for (const p of d.props) {
    if (!isSite(p) || !big(p) || Math.abs(Math.sin(2 * (ra - (p.rot || 0)))) > 2e-3) continue;
    const F = frame(p), [a, b] = F.back(...c0), [c, e] = F.back(...c1), A = { x0: Math.min(a, c) - p.x, x1: Math.max(a, c) - p.x, z0: Math.min(b, e) - p.z, z1: Math.max(b, e) - p.z };
    if (Math.hypot(A.x0 + A.x1, A.z0 + A.z1) / 2 > 1200) continue;
    const parts = local(p), over = (q, dx, dz, g) => A.x0 + dx < q.x1 + g && A.x1 + dx > q.x0 - g && A.z0 + dz < q.z1 + g && A.z1 + dz > q.z0 - g;
    const options = (u) => [0, ...parts.flatMap((q) => [q[`${u}1`] + 0.6 - A[`${u}0`], q[`${u}0`] - 0.6 - A[`${u}1`]]).filter((v) => Math.abs(v) <= near)];
    for (const dx of options('x')) for (const dz of options('z')) {
      if ((!dx && !dz) || parts.some((q) => over(q, dx, dz, 0.5))) continue;
      const walls = [dx && parts.some((q) => over(q, dx, dz, 0.7) && A.z0 + dz < q.z1 - 6 && A.z1 + dz > q.z0 + 6), dz && parts.some((q) => over(q, dx, dz, 0.7) && A.x0 + dx < q.x1 - 6 && A.x1 + dx > q.x0 + 6)];
      if ((dx && !walls[0]) || (dz && !walls[1])) continue;
      const score = Math.hypot(dx, dz) - (dx && dz ? near : 0);
      if (!best || score < best.score) best = { score, at: F.dir(dx, dz) };
    }
  }
  return best && best.at;
}

/** Bring a building's floor to another height with everything on it. The ceiling stays. Returns what is in the way, or null. */
export function raiseFloor(d, cells, hole, inside) {
  const floors = cells.map((c) => ({ c, lv: c.levels.find((l) => d.isFloor(c, l)) })).filter((q) => q.lv);
  if (!floors.length) return 'there is no floor';
  const was = Math.max(...floors.map((q) => q.lv.hole)), by = hole - was;
  if (!by) return null;
  for (const { c, lv } of floors) {
    const up = c.levels.filter((l) => l !== lv), top = up[up.length - 1], shelves = up.slice(0, -1);
    if (!top) continue;
    if (levelTop(top.hole) - levelTop(hole) < 82) return 'the ceiling would be too low';
    if (shelves.some((l) => l.hole + by > top.hole - 3)) return 'a shelf would hit the ceiling';
  }
  const roof = new Map(), old = levelTop(was) + JOIST + PLY_T;
  for (const { c, lv } of floors) {
    const top = c.levels.length > 1 ? c.levels[c.levels.length - 1] : null;
    roof.set(bandOf(c.i), Math.min(roof.get(bandOf(c.i)) ?? Infinity, top ? levelTop(top.hole) - 6 : Infinity));
    for (const l of by > 0 ? [...c.levels].reverse() : c.levels) if (l !== top && l !== lv) { d.movePaint([c], l.hole, l.hole + by); l.hole += by; }
    d.movePaint([c], lv.hole, hole);
    lv.hole = hole;
    if (hole > 6) lv.raised = true; else delete lv.raised;
  }
  const lid = Math.min(...roof.values());
  for (const p of inside.props) if (p.y >= old - 1.5 && p.y < lid) p.y += by * 2;
  d.prunePanels();
  if (hole > 0) for (const p of d.panels.values()) {
    // a doorway goes up with the floor. Close it if a shelf crosses
    if ((p.type !== 'door' && p.type !== 'open') || !d.faceCells(p.axis, p.a, p.b).some((c) => c && cells.includes(c))) continue;
    const q = d.doorConflicts(p.axis, p.a, p.b, p.tier, p.col), type = q.ok && !q.remove.length ? p.type : 'wall';
    if (p.type !== type) { p.type = type; inside.doors = (inside.doors || 0) + 1; }
  }
  return null;
}

// ------------------------------------------------------------------ the room at the Mesa's kitchen door
/** Its name goes by its width: 12 ft is the Dining Car, wider is the Clubhouse. */
export const ANNEX = ['Dining Car', 'Clubhouse'];
export const inAnnex = (d, cell) => ANNEX.includes(plotAt(d, bandOf(cell.i)).name);
/** Every bay of it, or an empty list when it is gone or there is no Mesa. */
export function annexCells(d) {
  const k = [...(d.plots || [])].find(([, P]) => ANNEX.includes(P.name));
  return k && d.props.some((p) => p.type === 'trailer') ? [...d.cells.values()].filter((c) => bandOf(c.i) === k[0]) : [];
}
/** The Mesa stays where it is while a room is joined to it. */
export const isHeld = (d, p) => p.type === 'trailer' && annexCells(d).length > 0;
/** Where its corner beside the kitchen slide belongs, in the trailer's own space. It grows from there: wider past the bumper, longer away from the trailer. */
const HOME_X = SIDE + 1.1;
export const HOME_Z = 113.7;
export const annexHome = (p) => world(p, HOME_X, HOME_Z);
/** That corner of a building: the low end of its beams, at the front. */
const nearCorner = (d, cells) => frameOf(d, cells[0].i).out(lineX(d, Math.min(...cells.map((c) => c.i))) - POST / 2, rowRange(d, Math.max(...cells.map((c) => c.j)))[1]);
export function docked(d, p, cells) {
  const [x, z] = nearCorner(d, cells), [hx, hz] = annexHome(p), a = frameOf(d, cells[0].i).a - (p.rot || 0) + Math.PI / 2;
  return Math.hypot(x - hx, z - hz) < 3 && Math.abs(Math.sin(a / 2)) < 0.01;
}
export { nearCorner };

/** The ways in from outside through a building's walls: { p, up: height of the floor there, at: a point so far out, rot: the way out }. */
export function entrances(d, cells) {
  const mine = new Set(cells), out = [];
  for (const p of d.panels.values()) {
    if ((p.type !== 'door' && p.type !== 'open') || p.tier) continue;
    const [n, q] = d.faceCells(p.axis, p.a, p.b), c = n || q;
    if (!n === !q || !mine.has(c)) continue;
    const s = d.faceSlots(p.axis, p.a, p.b).find((k) => k.col === p.col && !k.tier);
    if (!s) continue;
    const f = frameOf(d, c.i), side = n ? 1 : -1, o = faceOrigin(d, p.axis, p.a, p.b, side), u = s.u + s.w / 2, z = p.axis === 'z', fl = c.levels.find((l) => d.isFloor(c, l));
    const at = (far) => (z ? f.out(o.x + u, o.z + side * far) : f.out(o.x + side * far, o.z + u));
    const [ox, oz] = at(12);
    if (d.props.some((t) => t.type === 'trailer' && trailerParts(t).some((r) => { const [x, y] = r.f ? r.f.back(ox, oz) : [ox, oz]; return x > r.x0 && x < r.x1 && y > r.z0 && y < r.z1; }))) continue; // it leads into the trailer
    out.push({ p, up: fl ? d.surface(c, fl) : 0, at, rot: f.a + (z ? (side > 0 ? 0 : Math.PI) : side * Math.PI / 2) });
  }
  return out;
}
/** Short steps that stand on the ground, as they do at a door. */
export const isStep = (p) => (p.type === 'stairs' || p.type === 'steps') && p.y < 1 && p.variant > 0 && p.variant <= 40;
/**
 * Stand steps at every outside door of a raised floor. With `tidy` they go away again once the floor is down.
 * At the Mesa they are its own black ones: with the floor up nobody needs them at the trailer's door, so they move to the entrance.
 */
export function fitSteps(d, cells, tidy = false) {
  for (const e of entrances(d, cells)) {
    const [mx, mz] = e.at(24), old = d.props.filter((p) => isStep(p) && Math.hypot(p.x - mx, p.z - mz) < 32);
    if (e.up < 16) { if (tidy) d.props = d.props.filter((p) => !old.includes(p)); continue; }
    const rise = Math.floor(e.up), type = inAnnex(d, cells[0]) ? 'steps' : 'stairs', [x, z] = e.at(type === 'steps' ? 13.5 : Math.round(rise / 7.5) * 5 + 4);
    if (old.length) { Object.assign(old[0], { type, x, z, rot: e.rot, variant: rise }); d.props = d.props.filter((p) => !old.includes(p) || p === old[0]); }
    else d.props.push({ id: newId(), type, x, y: 0, z, rot: e.rot, color: null, variant: rise });
  }
}

/** The black steps stand at its entrances and nowhere else: when a door goes, they go to the next one. */
export function placeSteps(d, cells = annexCells(d)) {
  if (!cells.length) return;
  fitSteps(d, cells, true);
  const doors = entrances(d, cells).filter((e) => e.up >= 16).map((e) => e.at(13.5));
  d.props = d.props.filter((p) => p.type !== 'steps' || doors.some(([x, z]) => Math.hypot(p.x - x, p.z - z) < 30));
}

/** It always has a wooden door to the outside. Returns true when one had to be put back, in the far end if there is room. */
export function keepDoor(d, cells = annexCells(d)) {
  if (!cells.length || entrances(d, cells).some((e) => e.p.type === 'door')) return false;
  const back = Math.min(...cells.map((c) => c.j)), is = [...new Set(cells.filter((c) => c.j === back).map((c) => c.i))].sort((a, b) => a - b);
  for (const [axis, a, b] of is.map((i) => ['z', i, back])) for (const col of [1, 0, 2]) {
    const s = d.faceSlots(axis, a, b).find((q) => q.col === col && !q.tier), ok = s && !s.cover && d.doorConflicts(axis, a, b, 0, col);
    if (!ok || !ok.ok || ok.remove.length) continue;
    const was = d.getPanel(axis, a, b, col, 0);
    d.setPanel(axis, a, b, col, 0, { type: 'door', side: d.defaultSide(axis, a, b), paint: (was && was.type === 'wall' && was.paint) || 'natural' });
    return true;
  }
  return false;
}
/**
 * Close the side that faces the Mesa. Behind the trailer it stays open, its own wall is the wall there. From the outer corner
 * whole sheets are hung toward it, and one more laps over what is left, right up to the trailer's back corner.
 */
function sealFront(d, M, cells) {
  const b = Math.max(...cells.map((c) => c.j)) + 1, is = [...new Set(cells.filter((c) => c.j === b - 1).map((c) => c.i))], x1 = lineX(d, Math.max(...is) + 1) + POST / 2;
  const edge = lineX(d, Math.min(...is)) - POST / 2 + REAR - HOME_Z; // the trailer's back corner, along the beams
  const hung = [...d.panels.values()].filter((p) => p.axis === 'z' && p.b === b && is.includes(p.a)), old = hung.find((p) => p.type === 'wall') || {}, paint = old.paint || 'natural';
  for (const p of hung) if (p.col >= LAP - 200) d.panels.delete(slotKey('z', p.a, b, p.col, p.tier));
  const all = is.flatMap((a) => d.faceSlots('z', a, b).map((s) => ({ a, s, x0: faceOrigin(d, 'z', a, b).x + s.u }))), H = Math.max(...is.map((a) => d.faceHeight('z', a, b)));
  for (let tier = 0; tier * SHEET_L < H - SHEET_W + 1; tier++) {
    const row = all.filter((q) => q.s.tier === tier), use = new Set();
    let at = x1;
    while (at - edge > SHEET_W - 2) {
      const q = row.filter((k) => k.x0 > edge - 1 && k.x0 < at - 1 && k.x0 + k.s.w > at - 1).sort((p, k) => p.x0 - k.x0)[0];
      if (!q) break;
      use.add(q); at = q.x0;
    }
    for (const q of row) {
      const was = d.getPanel('z', q.a, b, q.s.col, tier), key = slotKey('z', q.a, b, q.s.col, tier);
      if (!use.has(q)) d.panels.delete(key);
      else if (!was || (was.type !== 'wall' && was.type !== 'window')) d.setPanel('z', q.a, b, q.s.col, tier, { type: 'wall', side: d.defaultSide('z', q.a, b), paint });
    }
    if (at - edge > 0.5) { const a = Math.min(...is), u = Math.ceil(edge + 0.2 - faceOrigin(d, 'z', a, b).x); d.setPanel('z', a, b, LAP + u, tier, { type: 'wall', side: d.defaultSide('z', a, b), paint }); }
  }
}
/** Bring everything around the room at the Mesa in order: its closed back, its door, and steps where the floor asks for them. */
export function settleAnnex(d) {
  const cells = annexCells(d), M = d.props.find((p) => p.type === 'trailer');
  if (!cells.length) return false;
  if (docked(d, M, cells)) sealFront(d, M, cells);
  const added = keepDoor(d, cells);
  placeSteps(d, cells);
  return added;
}

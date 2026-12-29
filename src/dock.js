import { PLY_T, JOIST, POST, levelTop } from './config.js';
import { KINDS, isSite } from './site.js';
import { bandOf, cellAtPoint, frameOf, lineX, pitchOf, rowRange, turnedBy } from './layout.js';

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
  // where two canvases meet in a corner, a third one between them
  const corners = [];
  for (const f of flaps) for (const g of flaps) if (f.along === 'z' && g.along === 'x') for (const z of [f.a, f.b]) for (const x of [g.a, g.b]) {
    if (Math.abs(z - g.from) < 5 && Math.abs(x - f.from) < 5) corners.push([[f.from, f.y0, g.from], [f.to, f.y1, z], [x, g.y1, g.to]]);
  }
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
    // a door sheet stands on the ground and would swing through a raised floor: leave the way open, or close it if a shelf crosses
    if ((p.type !== 'door' && p.type !== 'open') || !d.faceCells(p.axis, p.a, p.b).some((c) => c && cells.includes(c))) continue;
    const q = d.doorConflicts(p.axis, p.a, p.b, p.tier, p.col), type = q.ok && !q.remove.length ? 'open' : 'wall';
    if (p.type !== type) { p.type = type; inside.doors = (inside.doors || 0) + 1; }
  }
  return null;
}

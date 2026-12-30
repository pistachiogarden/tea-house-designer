import { isRack, lineX, frontZ, backZ } from './layout.js';

/** What a level is for: 'floor', 'ceiling' or 'shelf' (a desk counts as a shelf). */
export function roleOf(d, i, j, li) {
  const c = d.getCell(i, j), lv = c && c.levels[li];
  return !lv ? 'shelf' : d.isFloor(c, lv) ? 'floor' : d.onJoists(c, lv) ? 'ceiling' : 'shelf';
}
export const boardRole = (d, q) => roleOf(d, q.i, q.parts[0].j, q.parts[0].li);

/**
 * Structural screws with washers: through every upright into the 2x4 that runs past it, along both edges of each floor and
 * ceiling section. { x: post centre, y, z, to: the side the 2x4 is on, role }
 */
export function structuralScrews(d, boards) {
  const out = [];
  for (const q of boards) {
    if (!q.edge || q.sister) continue;
    const role = boardRole(d, q);
    if (role === 'shelf') continue;
    for (const r of q.parts) {
      const x = lineX(d, q.edge < 0 ? q.i : q.i + 1);
      if (isRack(d, r.j)) for (const z of [frontZ(d, r.j), backZ(d, r.j)]) if (z > q.z0 && z < q.z1) out.push({ x, y: q.top - 1.75, z, to: -q.edge, role });
    }
  }
  return out;
}

/** T25 wood screws: three along every 2x4 a sheet lies on, near both ends and in the middle. { x, y, z, role } */
export function deckScrews(d, sheets, boards, lift) {
  const out = [];
  for (const s of sheets) {
    const x0 = s.x - s.w / 2, x1 = s.x + s.w / 2, role = roleOf(d, s.i, s.j, s.li);
    const lines = new Set(boards.filter((q) => !q.sister && q.i === s.i && Math.abs(q.top - s.top) < 0.1 && q.z1 > s.z - s.h / 2 + 2 && q.z0 < s.z + s.h / 2 - 2
      && Math.min(x1, q.x + 0.75) - Math.max(x0, q.x - 0.75) > 0.3).map((q) => q.x));
    for (const x of lines) for (const k of [-1, 0, 1]) out.push({ x: Math.max(x0 + 0.4, Math.min(x1 - 0.4, x)), y: s.top + lift(s), z: s.z + k * (s.h / 2 - 2), role });
  }
  return out;
}

/** Screws that hold a sister: four into each of the two boards, from its open side. */
export function sisterScrews(boards) {
  const out = [];
  for (const q of boards) if (q.sister) for (const s of [-1, 1]) for (const [u, v] of [[5, 0.9], [5, 2.6], [17, 0.9], [17, 2.6]]) out.push({ x: q.x + q.out * 0.75, y: q.top - v, z: (q.z0 + q.z1) / 2 + s * u, to: -q.out, q });
  return out;
}

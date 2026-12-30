import { RNG } from './rng.js';
import { PAINTS, POST, JOIST, levelTop } from './config.js';
import { newId } from './design.js';
import { bandOf, isRack, lineX, plotAt, rowRange, BAND } from './layout.js';
import { redesignRoom } from './teaGenerator.js';
import { boxOf, clearFor, contentsOf, labelOf, removeBuilding, setLabel, sizeRect, straightened } from './buildings.js';
import { standFrame } from './extend.js';
import { bare } from './resize.js';
import { annexCells, isStep, raiseFloor, settleAnnex, HOME_Z, DOORS } from './dock.js';

/**
 * A new design for the room at the Mesa. It is not built anew like other buildings: it stays joined, at the height and size it
 * has, with the Mesa's own door at one end. What changes is its walls, its rooms, its furniture and where its entrance is.
 */
export const ANNEX_LAYOUTS = { any: 'Surprise me', open: 'One room', rooms: 'Two rooms' };
export const ENTRANCES = { any: 'Surprise me', far: 'Far end', side: 'Side', both: 'Both' };

/** Floor to keep clear at the Mesa's door, `r` inches deep, measured on the building's own ground while it stands straight. */
export function mesaClear(d, cells) {
  const all = annexCells(d), x0 = lineX(d, Math.min(...all.map((c) => c.i))) - POST / 2, z1 = rowRange(d, Math.max(...all.map((c) => c.j)))[1], u = x0 + DOORS[1].z - HOME_Z;
  return cells.some((c) => c.j === Math.max(...all.map((q) => q.j))) ? (r) => [[u - 20, u + 20, z1 - r - 6, z1 + 6]] : () => [];
}
/** What a room of it needs when it is furnished: the way to the Mesa stays clear, and a dining table comes with its chairs. */
export const annexRoom = (d, cells) => ({ keeps: mesaClear(d, cells), closed: true, set: true });

/**
 * After it was extended by hand it has no standard size, so it cannot simply grow or shrink. Then a new frame of the asked size
 * goes up in the same corner, with the floor at the same height, and it is designed anew. Returns null when there is no room.
 */
export function remakeAnnex(d, w, len, seed, opts) {
  const cells = annexCells(d), b = boxOf(d, cells), spot = { ...sizeRect(b.x0, b.z1 - len * 12, w, len), f: b.f }, floor = cells[0].levels[0].hole, inside = contentsOf(d, cells);
  if (clearFor(d, spot, new Set(cells), new Set(inside.props), { dock: true })) return null;
  const name = labelOf(d, cells), h = cells[0].h;
  removeBuilding(d, cells);
  const stood = standFrame(d, { spot, w, len }, h);
  setLabel(d, stood, name);
  if (floor > 6) raiseFloor(d, stood, floor, contentsOf(d, stood));
  return redesignAnnex(d, seed, opts);
}
/** Returns { cells, missing }: what did not fit. */
export function redesignAnnex(d, seed, { layout = 'any', way = 'any', rooms = '' } = {}) {
  const cells = annexCells(d), rng = new RNG(`annex:${seed}:${layout}:${way}`);
  if (!cells.length) return { cells, missing: [] };
  const around = contentsOf(d, cells).props;
  d.props = d.props.filter((p) => !isStep(p) || !around.includes(p)); // they find the new entrance at the end
  const missing = straightened(d, cells, () => {
    const mine = new Set(cells), is = [...new Set(cells.map((c) => c.i))].sort((a, b) => a - b), js = cells.map((c) => c.j), back = Math.min(...js), end = Math.max(...js) + 1, last = is[is.length - 1];
    for (const c of cells) c.levels = bare(c); // desks and shelves go
    // ---------- walls. The side against the Mesa stays closed as it is
    const paintMode = rng.weighted([['natural', 4], ['accent', 3], ['patchwork', 2]]), accent = rng.pick(PAINTS.filter((p) => p.color)).id, glass = rng.pick([0.12, 0.22, 0.34]);
    const paint = (face) => (paintMode === 'accent' ? (face === 'far' || rng.chance(0.12) ? accent : 'natural') : paintMode === 'patchwork' && rng.chance(0.5) ? rng.pick(PAINTS).id : 'natural');
    for (const [key, p] of [...d.panels]) {
      if (!d.faceCells(p.axis, p.a, p.b).some((c) => mine.has(c)) || (p.axis === 'z' && p.b === end)) continue;
      d.panels.delete(key);
      for (const f of [1, -1]) d.murals.delete(`${key}|${f}`);
    }
    const hang = (axis, a, b, s, type, face) => d.setPanel(axis, a, b, s.col, s.tier, { type, side: d.defaultSide(axis, a, b), paint: type === 'wall' || type === 'door' ? paint(face) : 'natural' });
    const skin = (s) => (!s.cover && rng.chance(glass * (s.tier ? 1.5 : 1)) ? 'window' : 'wall');
    const k = bandOf(back) * BAND, at = (z) => k + Math.round((z - plotAt(d, bandOf(back)).z) / 48), mods = [];
    for (let b = at(rowRange(d, back)[0]) - 1; b <= at(rowRange(d, end - 1)[1]) + 1; b++) if (mine.has(d.faceCells('x', is[0], b)[1])) mods.push(b);
    for (const a of [is[0], last + 1]) for (const b of mods) for (const s of d.faceSlots('x', a, b)) hang('x', a, b, s, skin(s), 'side');
    for (const i of is) for (const s of d.faceSlots('z', i, back)) hang('z', i, back, s, skin(s), 'far');

    // ---------- the entrance: a wooden door, always in the open at the far end or on the side toward the middle of Mars
    const shuffled = (list) => { const a = [...list]; for (let n = a.length - 1; n > 0; n--) { const m = rng.int(0, n); [a[n], a[m]] = [a[m], a[n]]; } return a; };
    const door = (spots, type = 'door') => {
      for (const [axis, a, b, col] of spots) {
        const s = d.faceSlots(axis, a, b).find((q) => q.col === col && !q.tier && !q.cover), ok = s && d.doorConflicts(axis, a, b, 0, col);
        if (!ok || !ok.ok || ok.remove.length) continue;
        const was = d.getPanel(axis, a, b, col, 0);
        d.setPanel(axis, a, b, col, 0, { type, side: (was && was.side) || d.defaultSide(axis, a, b), paint: 'natural' });
        return true;
      }
      return false;
    };
    const wayIn = way === 'any' ? rng.weighted([['far', 5], ['side', 3], ['both', 1]]) : way;
    const far = () => door(shuffled(is).flatMap((i) => [1, 0, 2].map((c) => ['z', i, back, c])));
    const side = () => door(shuffled(mods.slice(0, -2)).map((b) => ['x', last + 1, b, 0]));
    if (wayIn !== 'side') far();
    if (wayIn !== 'far') side() || (wayIn === 'side' && far());

    // ---------- one room, or a second one at the entrance with an open way between them
    let halves = [cells];
    const racks = [...new Set(js)].filter((j) => isRack(d, j)).sort((a, b) => a - b), two = racks.length > 2 && (layout === 'rooms' || (layout === 'any' && rng.chance(0.35)));
    if (two) {
      const line = racks[Math.floor(racks.length / 2)] + rng.int(0, 1), to = line % 2 ? 1 : -1; // it hangs on the gap side of a rack
      for (const i of is) for (const s of d.faceSlots('z', i, line)) d.setPanel('z', i, line, s.col, s.tier, { type: 'wall', side: to, paint: 'natural' });
      const kind = rng.pick(['open', 'open', 'door']), spots = shuffled(is).flatMap((i) => [1, 0, 2].map((c) => ['z', i, line, c]));
      if (door(spots, kind)) halves = [cells.filter((c) => c.j >= line), cells.filter((c) => c.j < line)];
      else for (const i of is) for (const s of d.faceSlots('z', i, line)) d.panels.delete(['z', i, line, s.col, s.tier].join('|'));
    }
    for (const p of d.panels.values()) if (p.axis === 'z' && p.b === end && is.includes(p.a) && p.type === 'wall') p.paint = paint('mesa');

    // ---------- furniture. Eating and cooking belong at the Mesa's kitchen, sitting down at the entrance
    const want = rooms.split(',').filter(Boolean), cloth = want.includes('fabric'), asked = want.filter((r) => r !== 'fabric'), furnish = (part, list) => redesignRoom(d, part, seed, [...list, ...(cloth ? ['fabric'] : [])].join(','), annexRoom(d, part));
    let left = [];
    if (halves.length === 1) left = furnish(cells, asked);
    else {
      const lists = [asked.filter((r) => ['dining', 'kitchen', 'desk'].includes(r)), asked.filter((r) => !['dining', 'kitchen', 'desk'].includes(r))];
      for (const n of [0, 1]) if (!lists[n].length && lists[1 - n].length > 1) lists[n].push(lists[1 - n].pop());
      const out = halves.map((part, n) => furnish(part, lists[n]));
      out.forEach((gone, n) => { for (const r of gone) { // it may fit in the other room
        const o = 1 - n, more = [...lists[o].filter((q) => !out[o].includes(q)), r];
        if (furnish(halves[o], more).length) { furnish(halves[o], lists[o]); left.push(r); } else lists[o] = more;
      } });
    }
    // ---------- lights under the ceiling
    const x0 = lineX(d, is[0]), x1 = lineX(d, last + 1), z0 = rowRange(d, back)[0], z1 = rowRange(d, end - 1)[1];
    d.strings = d.strings.filter((s) => { const x = (s.a[0] + s.b[0]) / 2, z = (s.a[2] + s.b[2]) / 2; return x < x0 || x > x1 || z < z0 || z > z1; });
    const top = levelTop(Math.min(...cells.map((c) => c.levels[c.levels.length - 1].hole))) - JOIST - 2, n = Math.max(2, Math.round((z1 - z0) / 140));
    for (const i of is) for (let q = 0; q < n; q++) { const z = z0 + ((q + 0.5) / n) * (z1 - z0); d.strings.push({ id: newId(), a: [lineX(d, i) + 4, top, z - 14], b: [lineX(d, i + 1) - 4, top, z + 14], sag: rng.int(8, 14), color: null }); }
    return left;
  });
  settleAnnex(d);
  return { cells: annexCells(d), missing };
}

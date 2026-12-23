import { RNG } from './rng.js';
import { holeFromTop, maxHole, levelTop, PAINTS, FABRICS, POST } from './config.js';
import { defaultLevels, newId } from './design.js';
import { pitchOf } from './layout.js';
import { generateTea } from './teaGenerator.js';

/**
 * Seed → starter compound.
 * Seeds follow the convention of seeded-world games (Minecraft, Valheim, Factorio):
 *  - the seed string is hashed with a generator version tag, so a seed always yields the same world for v1;
 *  - the seed only defines the *starting* world (site terrain + starter build); player edits are stored
 *    on top as a save / design code and never change the seed.
 */
export const GENERATOR_VERSION = 'v1';

const ARCHETYPES = [
  ['hall', 3], ['loft', 3], ['amphitheater', 2], ['courtyard', 2], ['compound', 2],
];

/** What Generate can make. `plan` is stored with the design, so the same seed and plan always rebuild the same place. */
export const PLANS = [
  ['tea:any', 'Tea house, any layout'],
  ['tea:open', 'Tea house, one big room'],
  ['tea:four', 'Tea house, four rooms'],
  ['tea:ell', 'Tea house, L-shape + room'],
  ['tea:halves', 'Tea house, two halves'],
  ['random', 'Random building'],
];

/** Tick boxes for tea houses: a ticked room is always there, an unticked one never. They travel in the plan: 'tea:four+kitchen,desk'. */
export const ROOMS = [
  ['lounge', 'Couch lounge'], ['kitchen', 'Kitchen'], ['desk', 'Desk area'], ['board', 'Whiteboard'],
  ['dining', 'Dining table'], ['meditation', 'Meditation'], ['reading', 'Reading nook'], ['fabric', 'Fabrics'],
];

export function generate(design, seed, plan = 'tea:any') {
  const name = plan.startsWith('tea:') ? generateTea(design, seed, ...plan.slice(4).split('+')) : generateRandom(design, seed);
  design.plan = plan;
  design.emit('load');
  return name;
}

function generateRandom(design, seed) {
  const rng = new RNG(`mrd:${GENERATOR_VERSION}:${seed}`);
  design.clear();
  design.seed = seed;
  design.layout = 'classic';
  design.span = 96;
  design.depth = 48;
  const arch = rng.weighted(ARCHETYPES);
  const ctx = { rng, design, arch, rooms: [] };

  if (arch === 'hall') hall(ctx, 0, 0, rng.int(3, 5), rng.int(2, 3), rng.pick([144, 144, 192]));
  if (arch === 'loft') loft(ctx, 0, 0, rng.int(3, 5), rng.int(2, 4));
  if (arch === 'amphitheater') amphitheater(ctx, 0, 0, rng.int(3, 4), rng.int(3, 5));
  if (arch === 'courtyard') courtyard(ctx);
  if (arch === 'compound') {
    hall(ctx, 0, 0, rng.int(2, 4), 2, 144);
    loft(ctx, rng.int(-1, 1), rng.int(4, 5), rng.int(2, 3), 2);
    if (rng.chance(0.6)) hall(ctx, -rng.int(3, 4), rng.int(1, 3), 2, rng.int(1, 2), 96);
  }
  // re-center around origin
  const b = design.bounds();
  if (b) {
    const di = -Math.floor((b.minI + b.maxI + 1) / 2), dj = -Math.floor((b.minJ + b.maxJ + 1) / 2);
    shift(design, di, dj);
    for (const r of ctx.rooms) { r.i0 += di; r.i1 += di; r.j0 += dj; r.j1 += dj; }
  }
  walls(ctx);
  furnish(ctx);
  return arch;
}

function shift(d, di, dj) {
  const cells = [...d.cells.values()];
  d.cells.clear();
  for (const c of cells) { c.i += di; c.j += dj; d.cells.set(`${c.i},${c.j}`, c); }
}

function rect(ctx, i0, j0, w, h, height, levelsFn) {
  for (let i = i0; i < i0 + w; i++) for (let j = j0; j < j0 + h; j++) {
    if (ctx.design.hasCell(i, j)) continue;
    ctx.design.addCell(i, j, height, levelsFn ? levelsFn(i, j) : defaultLevels(height));
  }
  const room = { i0, j0, i1: i0 + w - 1, j1: j0 + h - 1, height };
  ctx.rooms.push(room);
  return room;
}

function hall(ctx, i0, j0, w, h, height) {
  const r = rect(ctx, i0, j0, w, h, height);
  r.kind = 'hall';
  return r;
}

function loft(ctx, i0, j0, w, h) {
  const { rng } = ctx;
  const height = rng.pick([192, 192, 240]);
  const mezz = holeFromTop(96);
  const mezzRows = new Set([j0 + h - 1]);
  if (h > 2 && rng.chance(0.5)) mezzRows.add(j0 + h - 2);
  const r = rect(ctx, i0, j0, w, h, height, (i, j) => {
    const lv = [{ hole: 2, deck: true, front: true, back: true }];
    if (mezzRows.has(j)) lv.push({ hole: mezz, deck: true, front: true, back: true });
    lv.push({ hole: maxHole(height), deck: true, front: true, back: true });
    return lv;
  });
  r.kind = 'loft'; r.mezzRows = mezzRows; r.mezz = levelTop(mezz);
  return r;
}

/** Stepped seating like the Mars College gathering hall: each row's floor deck climbs ~18". */
function amphitheater(ctx, i0, j0, w, rows) {
  const height = 192;
  const r = rect(ctx, i0, j0, w, rows, height, (i, j) => {
    const step = j - j0;
    const floorTop = 10 + step * 18;
    const lv = [{ hole: holeFromTop(floorTop), deck: true, front: true, back: true }];
    if (step === rows - 1) lv.push({ hole: holeFromTop(96), deck: true, front: true, back: true });
    lv.push({ hole: maxHole(height), deck: true, front: true, back: true });
    return lv;
  });
  r.kind = 'amphitheater';
  return r;
}

function courtyard(ctx) {
  const { rng } = ctx;
  const W = rng.int(4, 5), D = rng.int(4, 5);
  const ht = rng.pick([144, 192]);
  hall(ctx, 0, 0, W, 1, ht);
  hall(ctx, 0, 1, 1, D - 1, ht);
  hall(ctx, W - 1, 1, 1, D - 1, ht);
  if (rng.chance(0.5)) hall(ctx, 1, D - 1, W - 2, 1, 96);
}

function walls(ctx) {
  const { rng, design: d } = ctx;
  const paintMode = rng.weighted([['natural', 4], ['accent', 3], ['patchwork', 2]]);
  const accent = rng.pick(PAINTS.filter((p) => p.color));
  const openSide = rng.pick(['front', 'back', 'none', 'front']);
  const doorsWanted = rng.int(1, 3);
  let doors = 0;
  // collect exterior faces
  const faces = [];
  for (const c of d.cells.values()) {
    if (!d.hasCell(c.i, c.j - 1)) faces.push(['z', c.i, c.j, 'front']);
    if (!d.hasCell(c.i, c.j + 1)) faces.push(['z', c.i, c.j + 1, 'back']);
    if (!d.hasCell(c.i - 1, c.j)) faces.push(['x', c.i, c.j, 'left']);
    if (!d.hasCell(c.i + 1, c.j)) faces.push(['x', c.i + 1, c.j, 'right']);
  }
  const b = d.bounds();
  for (const [axis, a, bb, dir] of faces) {
    const isOpen = (dir === 'front' && openSide === 'front' && bb === b.minJ) || (dir === 'back' && openSide === 'back' && bb === b.maxJ + 1);
    const slots = d.faceSlots(axis, a, bb);
    const side = d.defaultSide(axis, a, bb);
    // Mars builds leave plenty of rack exposed: decide per face how much to clad
    const mode = isOpen ? 'open' : rng.weighted([['full', 3], ['lower', 4], ['upper', 1], ['open', 2]]);
    for (const s of slots) {
      if (mode === 'open') continue;
      if (mode === 'lower' && s.tier > 0) continue;
      if (mode === 'upper' && s.tier === 0) continue;
      let type = 'wall';
      if (s.tier === 0 && axis === 'z' && doors < doorsWanted && rng.chance(0.18)) {
        const conf = d.doorConflicts(axis, a, bb, 0);
        if (conf.ok) {
          for (const r of conf.remove) r.lv[r.faceName] = false;
          type = rng.chance(0.6) ? 'door' : 'open';
          doors++;
        }
      } else if (rng.chance(s.tier === 0 ? 0.12 : 0.28)) type = 'window';
      let paint = 'natural';
      if (type !== 'window') {
        if (paintMode === 'accent' && (dir === 'front' || rng.chance(0.15))) paint = accent.id;
        if (paintMode === 'patchwork' && rng.chance(0.55)) paint = rng.pick(PAINTS).id;
      }
      d.setPanel(axis, a, bb, s.col, s.tier, { type, side, paint });
    }
  }
  // clean up levels that lost both beams
  for (const c of d.cells.values()) c.levels = c.levels.filter((l) => l.front || l.back);
}

function furnish(ctx) {
  const { rng, design: d } = ctx;
  const PX = pitchOf(d), PZ = d.depth;
  const add = (type, x, y, z, rot, extra = {}) => d.props.push({ id: newId(), type, x, y, z, rot, color: extra.color || null, variant: extra.variant || 0 });
  const fabric = () => rng.pick(FABRICS);
  for (const r of ctx.rooms) {
    const cx = ((r.i0 + r.i1 + 1) / 2) * PX, cz = ((r.j0 + r.j1 + 1) / 2) * PZ;
    const floorY = (i, j) => { const c = d.getCell(i, j); return c ? levelTop(c.levels[0].hole) + 0.75 : 0; };
    const fy = floorY(r.i0, r.j0);
    const w = (r.i1 - r.i0 + 1) * PX, dd = (r.j1 - r.j0 + 1) * PZ;
    if (r.kind === 'amphitheater') {
      for (let j = r.j0; j <= r.j1; j++) for (let i = r.i0; i <= r.i1; i++) if (rng.chance(0.35)) add('rug', (i + 0.5) * PX, floorY(i, j), (j + 0.5) * PZ, 0);
      add('lamp', r.i0 * PX + 20, floorY(r.i0, r.j0), r.j0 * PZ + 20, 0);
    } else {
      if (dd >= 96) {
        add('rug', cx, fy, cz, rng.chance(0.5) ? 0 : Math.PI / 2);
        add('couch', cx, fy, cz - 34, 0, { color: fabric() });
        if (rng.chance(0.7)) add('armchair', cx + 62, fy, cz + 4, -Math.PI / 2, { color: fabric() });
        if (rng.chance(0.6)) add('lamp', cx - 56, fy, cz - 30, 0);
      }
      if (w >= 3 * PX && rng.chance(0.75)) {
        const tx = r.i0 * PX + PX * 0.6;
        add('table', tx, fy, cz, Math.PI / 2);
        for (const s of [-1, 1]) for (const k of [-1, 1]) add(rng.chance(0.5) ? 'chair' : 'stool', tx + s * 26, fy, cz + k * 20, s > 0 ? -Math.PI / 2 : Math.PI / 2, { color: fabric(), variant: rng.int(0, 1) });
      }
      if (rng.chance(0.7)) add('bookshelf', r.i1 * PX + PX * 0.5, fy, (r.j1 + 1) * PZ - 10, Math.PI);
      rng.chance(0.6); // was a cactus; the roll stays so every other part of an old seed is unchanged
      if (r.kind === 'loft') {
        const sj = r.j0;
        add('stairs', r.i0 * PX + 30, fy, (sj + 1) * PZ + 4, Math.PI, { variant: Math.round(r.mezz - fy) });
      }
    }
    // string lights zig-zag under the roof, like the Mars hall
    const c0 = d.getCell(r.i0, r.j0);
    const roof = levelTop(c0.levels[c0.levels.length - 1].hole) - 5;
    const strands = rng.int(1, Math.max(1, r.j1 - r.j0 + 1));
    for (let s = 0; s < strands; s++) {
      const z = (r.j0 + (s + 0.5) * ((r.j1 - r.j0 + 1) / strands)) * PZ;
      d.strings.push({ id: newId(), a: [r.i0 * PX + 4, roof, z - 10], b: [(r.i1 + 1) * PX - 4, roof, z + 10], sag: 16 + rng.float(0, 10), color: null });
    }
  }
  // outdoor fire pit + cacti
  const b = d.bounds();
  const fx = ((b.minI + b.maxI + 1) / 2) * PX + rng.float(-60, 60), fz = (b.minJ) * PZ - rng.float(150, 220);
  add('firepit', fx, 0, fz, 0);
  for (let k = 0; k < 4; k++) {
    const a = (k / 4) * Math.PI * 2 + rng.float(0, 0.5);
    add(k % 2 ? 'stool' : 'chair', fx + Math.cos(a) * 55, 0, fz + Math.sin(a) * 55, -a - Math.PI / 2, { color: rng.pick(FABRICS), variant: 1 });
  }
  add('lantern', fx + 70, 0, fz + 10, 0);
}

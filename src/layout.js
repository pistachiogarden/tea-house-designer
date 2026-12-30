import { POST, SHEET_L, SHEET_W, PLY_T, BEAM_H, JOIST, levelTop } from './config.js';

/**
 * Two ways of placing racks. All distances are inches.
 * Bays in one line share the single upright frame between them, with beams hooked on from both sides (as at Mars College).
 * Racks standing back to back are separate: each has its own posts and its own beams.
 *
 *  classic : rows stand back to back (random buildings).
 *  tea     : the Mars College tea house. Separate racks with equal open gaps between them, so that three racks
 *            measure exactly 24'-0" outside corner to outside corner:  gap = (288 - 3 * frame depth) / 2.
 *            Longer and shorter buildings spread more or fewer racks the same way, see plotAt.
 *            Rows alternate: even j = rack, odd j = open gap (bridged by lumber joists).
 *
 * Z lines are post *centres*. z = -POST/2 is the outside face of the first rack.
 */
const HP = POST / 2;
const mod2 = (j) => ((j % 2) + 2) % 2;

/**
 * Every building can stand on a rack grid of its own, so it can be any size and be moved anywhere. Grid k owns the bays
 * numbered around k * BAND in both directions (and the wall modules around k * BAND), so bays on two grids never count
 * as neighbours. A plot says where its grid starts and how its racks are spread: `racks` racks over `len` feet.
 * A building can grow past its racks in sections of 8 ft: a 4 ft gap and a 4 ft rack, so whole sheets still fit. Only designs
 * from before that, if they went on with their usual gaps, are marked `even` and stay as they were.
 * Without an entry a grid starts at 0 and has three racks over 24 ft, as every design did before there were plots.
 */
export const BAND = 400;
export const bandOf = (n) => Math.round(n / BAND);
const HOME = { x: 0, z: 0, len: 24, racks: 3 };
export const plotAt = (d, k) => (d.plots && d.plots.get(k)) || HOME;

/**
 * A grid can also be turned, in steps of 15°, about the point where it starts. Everything in this file that speaks of x and z
 * means the grid's own, unturned ground ("own" coordinates); a frame carries points and directions between that and the world.
 */
export const TURN = Math.PI / 12;
const same = (x, z) => [x, z];
export const STRAIGHT = { a: 0, n: 0, x: 0, z: 0, out: same, back: same, dir: same, undir: same };
/** A frame turned by any angle about a point. Same sense as rotation.y in three.js. */
export function turnedBy(x0, z0, a, n = 0) {
  const c = Math.cos(a), s = Math.sin(a), dir = (x, z) => [x * c + z * s, z * c - x * s], undir = (x, z) => [x * c - z * s, x * s + z * c];
  return { a, n, x: x0, z: z0, dir, undir, out: (x, z) => { const q = dir(x - x0, z - z0); return [x0 + q[0], z0 + q[1]]; }, back: (x, z) => { const q = undir(x - x0, z - z0); return [x0 + q[0], z0 + q[1]]; } };
}
/** The same in whole steps of 15°. */
export const turned = (x, z, n) => { n = ((n % 24) + 24) % 24; return n ? turnedBy(x, z, n * TURN, n) : STRAIGHT; };
/** The frame of the grid that owns this bay, line or wall module number. */
export const frameOf = (d, n) => { const P = plotAt(d, bandOf(n)); return P.rot ? turned(P.x, P.z, P.rot) : STRAIGHT; };

export const isTea = (d) => d.layout === 'tea';
const gapIn = (d, P) => (isTea(d) ? (P.len * 12 - P.racks * d.depth) / (P.racks - 1) : 0);
const sections = (d, P) => d.depth === SHEET_W && !P.even;
/** Do the buildings on the grid of row j grow by whole 8 ft sheets? */
export const inSheets = (d, j) => isTea(d) && sections(d, plotAt(d, bandOf(j)));
/** Where rack n starts, counted from the outside of rack 0. */
function rackStart(d, P, n) {
  if (!sections(d, P) || (n >= 0 && n < P.racks)) return n * (d.depth + gapIn(d, P));
  return n < 0 ? n * SHEET_L : P.len * 12 + SHEET_W + (n - P.racks) * SHEET_L;
}
/** The open space in front of the rack in row j, or of the gap row j itself. */
export function gapOf(d, j = 0) {
  const k = bandOf(j), P = plotAt(d, k), n = Math.floor((j - k * BAND) / 2);
  return isTea(d) ? rackStart(d, P, n + 1) - rackStart(d, P, n) - d.depth : 0;
}
export const isRack = (d, j) => !isTea(d) || mod2(j) === 0;

/** Frame to frame along the beams, centre to centre. */
export const pitchOf = (d) => d.span + POST;
/** Post centre line of beam end i. */
export const lineX = (d, i) => { const k = bandOf(i); return plotAt(d, k).x + (i - k * BAND) * pitchOf(d); };
/** Post centre lines at the front and back of row j. */
export const frontZ = (d, j) => (isTea(d) ? lineZ(d, j) : lineZ(d, j) + HP);
export const backZ = (d, j) => (isTea(d) ? lineZ(d, j + 1) : lineZ(d, j + 1) - HP);

/** Tea: centre of post line j (the front line of row j). Classic: the plane where rows j - 1 and j touch. */
export function lineZ(d, j) {
  const k = bandOf(j), P = plotAt(d, k), q = j - k * BAND;
  if (!isTea(d)) return P.z + q * d.depth;
  return P.z + rackStart(d, P, Math.floor(q / 2)) + (mod2(q) ? d.depth - POST : 0);
}
/** Floor area a row covers: racks run outside face to outside face, gaps fill what is left between them. */
export function rowRange(d, j) {
  if (!isTea(d)) return [lineZ(d, j), lineZ(d, j + 1)];
  return isRack(d, j) ? [lineZ(d, j) - HP, lineZ(d, j + 1) + HP] : [lineZ(d, j) + HP, lineZ(d, j + 1) - HP];
}
export const rowMid = (d, j) => (lineZ(d, j) + lineZ(d, j + 1)) / 2;
/** Row on grid k for a distance from where that grid starts. */
function rowIn(d, k, z) {
  if (!isTea(d)) return k * BAND + Math.floor(z / d.depth);
  const P = plotAt(d, k), y = z + HP, L = P.len * 12, out = sections(d, P);
  const n = out && y < 0 ? Math.floor(y / SHEET_L) : out && y >= L ? P.racks - 1 + Math.floor((y - L + SHEET_W) / SHEET_L) : Math.floor(y / (d.depth + gapIn(d, P)));
  return k * BAND + n * 2 + (y - rackStart(d, P, n) < d.depth ? 0 : 1);
}
const bayIn = (d, k, wx, wz) => { const P = plotAt(d, k), [x, z] = frameOf(d, k * BAND).back(wx, wz); return { i: k * BAND + Math.floor((x - P.x) / pitchOf(d)), j: rowIn(d, k, z - P.z) }; };
const grids = (d) => new Set([0, ...(d.plots ? d.plots.keys() : [])]);
/** The bay that stands at a point in the world, or undefined. */
export function cellAtPoint(d, x, z) {
  for (const k of grids(d)) { const b = bayIn(d, k, x, z), c = d.getCell(b.i, b.j); if (c) return c; }
  return undefined;
}
/** The bay a point falls in, standing or not: on the grid of the building there or close by, else on the first grid. */
export function bayAt(d, wx, wz, grid = null) {
  if (grid !== null) return bayIn(d, grid, wx, wz);
  const c = cellAtPoint(d, wx, wz);
  if (c) return { i: c.i, j: c.j };
  let best = 170, at = 0;
  for (const c of d.cells.values()) {
    const [z0, z1] = rowRange(d, c.j), x0 = lineX(d, c.i), [x, z] = frameOf(d, c.i).back(wx, wz), far = Math.hypot(Math.max(x0 - x, 0, x - x0 - pitchOf(d)), Math.max(z0 - z, 0, z - z1));
    if (far < best) { best = far; at = bandOf(c.i); }
  }
  return bayIn(d, at, wx, wz);
}

/**
 * Position of u = 0 on a face, on its own grid. Between two back-to-back racks a sheet screws to the posts of the rack on its own side,
 * so the plane depends on which side it hangs; without a side you get the middle (used for picking).
 */
export function faceOrigin(d, axis, a, b, side = 0) {
  const [n, p] = d.faceCells(axis, a, b);
  const s = n && !p ? -1 : p && !n ? 1 : side;
  if (axis === 'z') return { x: lineX(d, a) + HP, z: lineZ(d, b) + (isTea(d) ? 0 : s * HP) };
  // tea: x-faces are 4 ft wall modules counted from the outside corner, independent of the rack rows
  return { x: lineX(d, a), z: isTea(d) ? moduleZ(d, b) : lineZ(d, b) };
}
/** The rack/gap row behind a tea-house wall module. */
export const moduleRow = (d, b) => { const k = bandOf(b); return rowIn(d, k, (b - k * BAND) * SHEET_W - HP + SHEET_W / 2); };
/** Where wall module b starts. */
export const moduleZ = (d, b) => { const k = bandOf(b); return plotAt(d, k).z + (b - k * BAND) * SHEET_W - HP; };

/** Every face a sheet can hang on. */
export function allFaces(d) {
  const set = new Map();
  const put = (axis, a, b) => set.set(`${axis}|${a}|${b}`, { axis, a, b });
  for (const c of d.cells.values()) {
    put('z', c.i, c.j); put('z', c.i, c.j + 1);
    if (!isTea(d)) { put('x', c.i, c.j); put('x', c.i + 1, c.j); continue; }
    const [z0, z1] = rowRange(d, c.j);
    const k = bandOf(c.j);
    for (let b = k * BAND + Math.floor((z0 - plotAt(d, k).z + HP) / SHEET_W); moduleZ(d, b) < z1; b++) {
      if (moduleRow(d, b) === c.j) { put('x', c.i, b); put('x', c.i + 1, b); }
    }
  }
  return [...set.values()];
}

/** Uncut sheet positions on a tea-house face (u along the face, v up). */
export function teaSlots(d, axis, a, b, H) {
  const slots = [];
  const [cn, cp] = d.faceCells(axis, a, b);
  if (cn && cp) {
    // room divider: whole sheets stand on the floor, open above (a second row would run into the ceiling)
    const v = Math.max(...[cn, cp].map((c) => Math.max(0, ...c.levels.filter((l) => d.isFloor(c, l)).map((l) => d.surface(c, l)))));
    const put = (col, u, layer = 0, extra = {}) => slots.push({ col, tier: 0, u, v, w: SHEET_W, h: SHEET_L, layer, orient: 'v', ...extra });
    if (axis === 'x') { put(0, 0); return slots; }
    const L = !!d.faceHeight('z', a - 1, b), R = !!d.faceHeight('z', a + 1, b), n = Math.max(1, Math.floor(d.span / SHEET_W + 1e-6));
    const u0 = R && !L ? -POST : L && !R ? POST : 0;
    for (let c = 0; c < n; c++) put(c, u0 + c * SHEET_W);
    // sheets start at the outside walls; one more laps over what is left at the middle posts
    if (R && !L) put(n, d.span + POST + 0.2 - SHEET_W, 2, { cover: true, pick: [d.span - 4, d.span + POST] });
    if (L && !R) put(n, -POST - 0.2, 1, { cover: true, pick: [-POST, POST] });
    return slots;
  }
  const tiers = Math.floor(H / SHEET_L + 1e-6);
  const band = H - tiers * SHEET_L >= SHEET_W - 1e-6; // 4 ft left over at the top
  const stand = (col, tier, u, v, layer = 0, extra = {}) => slots.push({ col, tier, u, v, w: SHEET_W, h: SHEET_L, layer, orient: 'v', ...extra });
  const flat = (col, tier, u, v) => slots.push({ col, tier, u, v, w: SHEET_L, h: SHEET_W, layer: 0, orient: 'h' });

  if (axis === 'x') {
    // 24'-0" wall: 4 ft modules butt edge to edge, with 8 ft sheets laid flat along the top band. No seams overlap.
    for (let t = 0; t < tiers; t++) stand(0, t, 0, t * SHEET_L);
    if (band) {
      let start = b; // pairs count from the building's own corner
      while (d.faceHeight('x', a, start - 1) === H) start--;
      const first = b - ((b - start) % 2);
      if (d.faceHeight('x', a, first) === H && d.faceHeight('x', a, first + 1) === H) { if (b === first) flat(0, tiers, 0, tiers * SHEET_L); }
      else stand(0, tiers, 0, H - SHEET_L, 1);
    }
    return slots;
  }

  // 24'-9" beam wall: sheets start flush with each outside corner. The slack lands on the middle post,
  // where one more whole sheet laps over the joint.
  const left = !d.faceHeight('z', a - 1, b), right = !d.faceHeight('z', a + 1, b);
  const cols = Math.max(1, Math.floor(d.span / SHEET_W + 1e-6));
  const u0 = left ? -POST : right ? POST : 0;
  const cu = !right ? d.span + HP - SHEET_W / 2 : left ? d.span + POST - SHEET_W : null;
  if (cu !== null) {
    const pick = !right ? [d.span - 5, d.span + 8] : [d.span - 5, d.span + POST];
    for (let t = 0; t < tiers; t++) stand(cols, t, cu, t * SHEET_L, 2, { cover: true, pick });
    if (band) stand(cols, tiers, cu, H - SHEET_L, 3, { cover: true, pick });
  }
  for (let t = 0; t < tiers; t++) for (let c = 0; c < cols; c++) stand(c, t, u0 + c * SHEET_W, t * SHEET_L);
  if (band) {
    const y = tiers * SHEET_L;
    if (cols === 3) {
      // the long flat sheet goes at the outside corner
      if (right && !left) { stand(0, tiers, u0, H - SHEET_L, 1); flat(1, tiers, u0 + SHEET_W, y); }
      else { flat(0, tiers, u0, y); stand(1, tiers, u0 + SHEET_L, H - SHEET_L, 1); }
    } else if (cols === 2) flat(0, tiers, u0, y);
    else for (let c = 0; c < cols; c++) stand(c, tiers, u0 + c * SHEET_W, H - SHEET_L, 1);
  }
  return slots;
}

/**
 * Whole plywood sheets needed to cover the decked rows of a tea house. Consecutive decked rows are tiled together;
 * where a length is not a multiple of a sheet, sheets overlap instead of being cut.
 * The exception is a top on a single 12 ft rack (desk, counter, shelf): it has to be one level surface, so it is
 * one 4x8 plus one 4x4 half sheet, exactly 12 ft x 4 ft. Two of those tops share one sheet cut in half.
 */
export function teaDeckSheets(d) {
  const runs = [];
  const seen = new Set();
  const decked = (i, j, hole) => {
    const c = d.getCell(i, j);
    const li = c ? c.levels.findIndex((l) => l.hole === hole && l.deck && l.front && l.back) : -1;
    return li < 0 ? null : { c, li, top: levelTop(hole) + (d.onJoists(c, c.levels[li]) ? JOIST : 0) };
  };
  for (const c of [...d.cells.values()].sort((p, q) => p.i - q.i || p.j - q.j)) for (const lv of c.levels) {
    if (seen.has(`${c.i}|${c.j}|${lv.hole}`) || !decked(c.i, c.j, lv.hole)) continue;
    const rows = [];
    for (let j = c.j, r; (r = decked(c.i, j, lv.hole)); j++) { rows.push({ j, li: r.li, top: r.top }); seen.add(`${c.i}|${j}|${lv.hole}`); }
    runs.push({ i: c.i, hole: lv.hole, rows, top: Math.max(...rows.map((r) => r.top)) });
  }
  const out = [];
  for (const r of runs) {
    const z0 = rowRange(d, r.rows[0].j)[0], z1 = rowRange(d, r.rows[r.rows.length - 1].j)[1];
    const L = z1 - z0, W = d.span, x0 = lineX(d, r.i) + HP;
    if (r.rows.length === 1 && isRack(d, r.rows[0].j) && Math.abs(W - 144) < 0.01) {
      const { j, li } = r.rows[0], z = (z0 + z1) / 2;
      for (const [p, x, w] of [[0, x0 + 48, SHEET_L], [1, x0 + 120, SHEET_W]]) {
        out.push({ i: r.i, j, li, hole: r.hole, x, z, w, h: SHEET_W, half: w === SHEET_W, layer: 0, top: r.top, key: `deck:${r.i},${j}-1:${r.hole}:${p},0` });
      }
      continue;
    }
    const along = L >= SHEET_L - 1e-6; // long side runs across the racks
    const w = along ? SHEET_W : SHEET_L, h = along ? SHEET_L : SHEET_W;
    const nx = Math.max(1, Math.ceil(W / w - 1e-6)), nz = Math.max(1, Math.ceil(L / h - 1e-6));
    const sx = nx > 1 ? (W - w) / (nx - 1) : 0, sz = nz > 1 ? (L - h) / (nz - 1) : 0;
    const lapX = nx > 1 && sx < w - 0.01, lapZ = nz > 1 && sz < h - 0.01;
    for (let q = 0; q < nz; q++) for (let p = 0; p < nx; p++) {
      const x = x0 + (nx > 1 ? p * sx + w / 2 : W / 2), z = z0 + (nz > 1 ? q * sz + h / 2 : L / 2);
      const row = r.rows.find((k) => z < rowRange(d, k.j)[1]) || r.rows[r.rows.length - 1];
      out.push({ i: r.i, j: row.j, li: row.li, hole: r.hole, x, z, w, h, layer: (lapX ? p % 2 : 0) + (lapZ ? (q % 2) * (lapX ? 2 : 1) : 0), top: r.top, key: `deck:${r.i},${r.rows[0].j}-${r.rows.length}:${r.hole}:${p},${q}` });
    }
  }
  return out;
}
export const deckLift = (s) => PLY_T / 2 + s.layer * PLY_T;

/** Which 2x4s make up a line this long, in feet: 16s first, then an 8, then a 4. 24 ft is a 16 and an 8, with nothing cut. */
export function stockFor(len) {
  let ft = Math.max(1, Math.ceil((len - 3) / 48)) * 4;
  const out = [];
  for (const L of [16, 8, 4]) while (ft >= L) { out.push(L); ft -= L; }
  return out;
}
/**
 * 2x4s on edge at 24" centres. Under floors and ceilings they lie across the beams in one line from the front of the building
 * to the back: boards butt end to end, and a 4 ft sister on the side is screwed into both. The joints alternate between the
 * two ends from one line to the next. Under desks and shelves single boards fit in between, flush with the beams.
 * Each board: { ft, x, z0, z1, top, sister, edge: -1 or 1 along the side of a section, out: the open side of a sister, i, parts: the rows it passes, [{ j, li, z0, z1 }] }.
 */
export function teaLumber(d) {
  const out = [], n = Math.round(d.span / 24);
  const rowAt = (i, j, hole) => {
    const c = d.getCell(i, j), li = c ? c.levels.findIndex((l) => l.hole === hole && l.deck && l.front && l.back) : -1;
    return li >= 0 && d.onJoists(c, c.levels[li]) ? { j, li } : null;
  };
  const lay = (i, rows, z0, z1, top) => {
    const x0 = lineX(d, i) + HP, stock = stockFor(z1 - z0);
    const put = (ft, x, a, b, sister, edge, side = 0) => out.push({ ft, x, z0: a, z1: b, top, sister, edge, out: side, i, parts: rows.map((r, q) => ({ ...r, z0: q ? Math.max(a, lineZ(d, r.j)) : a, z1: q < rows.length - 1 ? Math.min(b, lineZ(d, r.j + 1)) : b })).filter((r) => r.z1 - r.z0 > 0.01) });
    for (let k = 0; k <= n; k++) {
      const x = Math.min(x0 + d.span - 1.25, Math.max(x0 + 1.25, x0 + k * 24)), order = k % 2 ? [...stock].reverse() : stock;
      let z = z0;
      order.forEach((ft, q) => {
        const e = q === order.length - 1 ? z1 : Math.min(z1, z + ft * 12);
        const edge = k === 0 ? -1 : k === n ? 1 : 0, side = k === n ? -1 : 1;
        put(ft, x, z, e, false, edge);
        if (q) put(4, x + side * 1.5, Math.max(z0, z - 24), Math.min(z1, z + 24), true, edge, side);
        z = e;
      });
    }
  };
  for (const c of d.cells.values()) c.levels.forEach((lv, li) => {
    if (!lv.deck || !lv.front || !lv.back) return;
    if (!d.onJoists(c, lv)) { lay(c.i, [{ j: c.j, li }], lineZ(d, c.j) + 0.9, lineZ(d, c.j + 1) - 0.9, levelTop(lv.hole)); return; }
    if (rowAt(c.i, c.j - 1, lv.hole)) return; // part of the line that starts further forward
    const rows = [];
    for (let j = c.j, r; (r = rowAt(c.i, j, lv.hole)); j++) rows.push(r);
    lay(c.i, rows, lineZ(d, c.j) - HP, lineZ(d, rows[rows.length - 1].j + 1) + HP, levelTop(lv.hole) + JOIST);
  });
  return out;
}

/** The starting tea house, 24 ft deep: two 12 ft beam bays (or `w`), three racks, floor + roof, both 24 ft walls, back wall, front corners. */
export function buildTeaHouse(d, w = 2) {
  d.clear();
  d.layout = 'tea'; d.span = 144; d.depth = 48;
  const first = -Math.floor(w / 2), last = first + w - 1;
  for (const j of [0, 2, 4, 1, 3]) for (let i = first; i <= last; i++) d.addCell(i, j, 144);
  const hang = (axis, a, b, keep = () => true) => {
    for (const s of d.faceSlots(axis, a, b)) if (keep(s)) d.setPanel(axis, a, b, s.col, s.tier, { type: 'wall', side: d.defaultSide(axis, a, b) });
  };
  for (let b = 0; b < 6; b++) { hang('x', first, b); hang('x', last + 1, b); }   // the two seamless 24'-0" walls
  for (let i = first; i <= last; i++) hang('z', i, 0);                          // back wall, flush to both corners
  hang('z', first, 5, (s) => s.col === 0 && !s.cover);                          // front stays open between its corner sheets
  hang('z', last, 5, (s) => (w === 1 ? !!s.cover || (s.tier === 1 && s.col === 1) : (s.tier === 0 ? s.col === 2 : s.col === 1) && !s.cover)); // a lone bay: the sheet that is flush with its right corner
}

// ---------------------------------------------------------------- fabric
/** Clear height of a bay: finished floor up to the underside of the first ceiling. */
function roomHeight(d, c) {
  const f = c.levels.find((l) => d.isFloor(c, l)), y0 = f ? d.surface(c, f) : 0;
  const up = c.levels.filter((l) => l.deck && levelTop(l.hole) - BEAM_H - y0 >= 60).map((l) => levelTop(l.hole) - BEAM_H);
  return [y0, up.length ? Math.min(...up) : c.h - 6];
}
/**
 * Where a piece of fabric goes, or null if its rack is gone. Keys:
 *   w|ci|j   a sleeve around the end frame ci of rack row j
 *   c|i|j|t  a curtain under the front (t 0) or back (t 1) beams of rack bay i, j
 *   g|ci|j   a curtain across the open gap j between two racks, on beam-end line ci
 *   n|i|j    cloth hung under the ceiling of bay i, row j
 */
export function clothSpot(d, key) {
  const [kind, A, B, T] = key.split('|'), a = +A, j = +B;
  const near = (...cs) => cs.filter(Boolean);
  if (kind === 'w' || kind === 'g') {
    const cells = near(d.getCell(a - 1, j), d.getCell(a, j));
    if (!cells.length || isRack(d, j) !== (kind === 'w')) return null;
    const hs = cells.map((c) => roomHeight(d, c)), y0 = Math.max(...hs.map((h) => h[0])) + 0.3, y1 = Math.max(...hs.map((h) => h[1])), x = lineX(d, a);
    const z0 = frontZ(d, j), z1 = backZ(d, j), z = (z0 + z1) / 2;
    if (kind === 'g') return { key, kind: 'curtain', axis: 'x', x, z, len: z1 - z0 - POST - 0.4, y0, y1: Math.min(...hs.map((h) => h[1])) };
    const flat = [false, false]; // sides where plywood is screwed to this frame
    for (const p of d.panels.values()) {
      if (p.axis !== 'x' || p.a !== a || p.type === 'open') continue;
      const s = d.faceSlots('x', a, p.b).find((q) => q.col === p.col && q.tier === p.tier);
      const zs = s && faceOrigin(d, 'x', a, p.b).z + s.u;
      if (s && zs < z1 && zs + s.w > z0) flat[p.side < 0 ? 0 : 1] = true;
    }
    return { key, kind: 'wrap', x, z, z0, z1, y0, y1, flat };
  }
  const c = d.getCell(a, j);
  if (!c) return null;
  const [f, top] = roomHeight(d, c), x = (lineX(d, a) + lineX(d, a + 1)) / 2;
  if (kind === 'n') return { key, kind: 'canopy', x, z: rowMid(d, j), x0: lineX(d, a) + HP, x1: lineX(d, a + 1) - HP, z0: frontZ(d, j), z1: backZ(d, j), y1: top + 0.4 };
  if (kind !== 'c' || !isRack(d, j)) return null;
  const t = +T, face = t ? 'back' : 'front', out = t ? 1 : -1;
  // hang it straight under the ceiling beam, or just clear of any desk or shelf beams lower down
  const busy = c.levels.some((l) => l[face] && levelTop(l.hole) > f + 6 && levelTop(l.hole) < top);
  const off = busy ? (d.getCell(a, j + out) ? out : -out) * (HP + 1.6) : 0;
  return { key, kind: 'curtain', axis: 'z', x, z: (t ? backZ(d, j) : frontZ(d, j)) + off, len: d.span - 0.4, y0: f + 0.3, y1: top };
}
/** Every place a kind of fabric can go. */
export function clothSpots(d, kind) {
  const keys = new Set();
  for (const c of d.cells.values()) {
    const rack = isRack(d, c.j);
    if (kind === 'wrap' && rack) { keys.add(`w|${c.i}|${c.j}`); keys.add(`w|${c.i + 1}|${c.j}`); }
    if (kind === 'curtain') for (const k of rack ? [`c|${c.i}|${c.j}|0`, `c|${c.i}|${c.j}|1`] : [`g|${c.i}|${c.j}`, `g|${c.i + 1}|${c.j}`]) keys.add(k);
    if (kind === 'canopy') keys.add(`n|${c.i}|${c.j}`);
  }
  return [...keys].map((k) => clothSpot(d, k)).filter(Boolean);
}
/** Outline of a spot, inches. */
export function clothBox(sp) {
  if (sp.kind === 'canopy') return { min: [sp.x0, sp.y1 - 8, sp.z0], max: [sp.x1, sp.y1, sp.z1] };
  const hx = sp.kind === 'wrap' ? 2.4 : sp.axis === 'z' ? sp.len / 2 : 1.6, hz = sp.kind === 'wrap' ? (sp.z1 - sp.z0) / 2 + 2 : sp.axis === 'z' ? 1.6 : sp.len / 2;
  return { min: [sp.x - hx, sp.y0, sp.z - hz], max: [sp.x + hx, sp.y1, sp.z + hz] };
}

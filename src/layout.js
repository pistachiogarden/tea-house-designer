import { POST, SHEET_L, SHEET_W, PLY_T, BEAM_H, levelTop } from './config.js';

/**
 * Two ways of placing racks. All distances are inches.
 * Bays in one line share the single upright frame between them, with beams hooked on from both sides (as at Mars College).
 * Racks standing back to back are separate: each has its own posts and its own beams.
 *
 *  classic : rows stand back to back (random buildings).
 *  tea     : the Mars College tea house. Separate racks with equal open gaps between them, so that three racks
 *            measure exactly 24'-0" outside corner to outside corner:  gap = (288 - 3 * frame depth) / 2.
 *            Rows alternate: even j = rack, odd j = open gap (bridged by lumber joists).
 *
 * Z lines are post *centres*. z = -POST/2 is the outside face of the first rack.
 */
export const TEA_WALL = 288;
const HP = POST / 2;
const mod2 = (j) => ((j % 2) + 2) % 2;

export const isTea = (d) => d.layout === 'tea';
export const gapOf = (d) => (isTea(d) ? (TEA_WALL - 3 * d.depth) / 2 : 0);
export const isRack = (d, j) => !isTea(d) || mod2(j) === 0;

/** Frame to frame along the beams, centre to centre. */
export const pitchOf = (d) => d.span + POST;
/** Post centre lines at the front and back of row j. */
export const frontZ = (d, j) => (isTea(d) ? lineZ(d, j) : j * d.depth + HP);
export const backZ = (d, j) => (isTea(d) ? lineZ(d, j + 1) : (j + 1) * d.depth - HP);

/** Tea: centre of post line j (the front line of row j). Classic: the plane where rows j - 1 and j touch. */
export function lineZ(d, j) {
  if (!isTea(d)) return j * d.depth;
  return Math.floor(j / 2) * (d.depth + gapOf(d)) + (mod2(j) ? d.depth - POST : 0);
}
/** Floor area a row covers: racks run outside face to outside face, gaps fill what is left between them. */
export function rowRange(d, j) {
  if (!isTea(d)) return [lineZ(d, j), lineZ(d, j + 1)];
  return isRack(d, j) ? [lineZ(d, j) - HP, lineZ(d, j + 1) + HP] : [lineZ(d, j) + HP, lineZ(d, j + 1) - HP];
}
export const rowMid = (d, j) => (lineZ(d, j) + lineZ(d, j + 1)) / 2;
export function rowAt(d, z) {
  if (!isTea(d)) return Math.floor(z / d.depth);
  const period = d.depth + gapOf(d), k = Math.floor((z + HP) / period);
  return k * 2 + (z + HP - k * period < d.depth ? 0 : 1);
}
export const colAt = (d, x) => Math.floor(x / pitchOf(d));

/**
 * World position of u = 0 on a face. Between two back-to-back racks a sheet screws to the posts of the rack on its own side,
 * so the plane depends on which side it hangs; without a side you get the middle (used for picking).
 */
export function faceOrigin(d, axis, a, b, side = 0) {
  const PX = pitchOf(d), [n, p] = d.faceCells(axis, a, b);
  const s = n && !p ? -1 : p && !n ? 1 : side;
  if (axis === 'z') return { x: a * PX + HP, z: lineZ(d, b) + (isTea(d) ? 0 : s * HP) };
  // tea: x-faces are 4 ft wall modules counted from the outside corner, independent of the rack rows
  return { x: a * PX, z: isTea(d) ? b * SHEET_W - HP : b * d.depth };
}
/** The rack/gap row behind a tea-house wall module. */
export const moduleRow = (d, b) => rowAt(d, b * SHEET_W - HP + SHEET_W / 2);

/** Every face a sheet can hang on. */
export function allFaces(d) {
  const set = new Map();
  const put = (axis, a, b) => set.set(`${axis}|${a}|${b}`, { axis, a, b });
  for (const c of d.cells.values()) {
    put('z', c.i, c.j); put('z', c.i, c.j + 1);
    if (!isTea(d)) { put('x', c.i, c.j); put('x', c.i + 1, c.j); continue; }
    const [z0, z1] = rowRange(d, c.j);
    for (let b = Math.floor((z0 + HP) / SHEET_W); b * SHEET_W - HP < z1; b++) {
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
    const v = Math.max(...[cn, cp].map((c) => Math.max(0, ...c.levels.filter((l) => d.isFloor(c, l)).map((l) => levelTop(l.hole) + PLY_T))));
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
  const runs = [], PX = pitchOf(d);
  const seen = new Set();
  const decked = (i, j, hole) => {
    const c = d.getCell(i, j);
    const li = c ? c.levels.findIndex((l) => l.hole === hole && l.deck && l.front && l.back) : -1;
    return li < 0 ? null : { c, li };
  };
  for (const c of [...d.cells.values()].sort((p, q) => p.i - q.i || p.j - q.j)) for (const lv of c.levels) {
    if (seen.has(`${c.i}|${c.j}|${lv.hole}`) || !decked(c.i, c.j, lv.hole)) continue;
    const rows = [];
    for (let j = c.j, r; (r = decked(c.i, j, lv.hole)); j++) { rows.push({ j, li: r.li }); seen.add(`${c.i}|${j}|${lv.hole}`); }
    runs.push({ i: c.i, hole: lv.hole, rows });
  }
  const out = [];
  for (const r of runs) {
    const z0 = rowRange(d, r.rows[0].j)[0], z1 = rowRange(d, r.rows[r.rows.length - 1].j)[1];
    const L = z1 - z0, W = d.span, x0 = r.i * PX + HP;
    if (r.rows.length === 1 && isRack(d, r.rows[0].j) && Math.abs(W - 144) < 0.01) {
      const { j, li } = r.rows[0], z = (z0 + z1) / 2;
      for (const [p, x, w] of [[0, x0 + 48, SHEET_L], [1, x0 + 120, SHEET_W]]) {
        out.push({ i: r.i, j, li, hole: r.hole, x, z, w, h: SHEET_W, half: w === SHEET_W, layer: 0, top: levelTop(r.hole), key: `deck:${r.i},${j}-1:${r.hole}:${p},0` });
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
      out.push({ i: r.i, j: row.j, li: row.li, hole: r.hole, x, z, w, h, layer: (lapX ? p % 2 : 0) + (lapZ ? (q % 2) * (lapX ? 2 : 1) : 0), top: levelTop(r.hole), key: `deck:${r.i},${r.rows[0].j}-${r.rows.length}:${r.hole}:${p},${q}` });
    }
  }
  return out;
}
export const deckLift = (s) => PLY_T / 2 + s.layer * PLY_T;

/** 2x4 joists at 24" centres under each decked row, spanning post line to post line, flush with the beam tops. */
export function teaJoists(d) {
  const out = [], PX = pitchOf(d);
  for (const c of d.cells.values()) c.levels.forEach((lv, li) => {
    if (!lv.deck || !lv.front || !lv.back) return;
    const x0 = c.i * PX + HP, n = Math.round(d.span / 24);
    for (let k = 0; k <= n; k++) {
      const x = Math.min(x0 + d.span - 1.25, Math.max(x0 + 1.25, x0 + k * 24));
      out.push({ i: c.i, j: c.j, li, x, z0: lineZ(d, c.j) + 0.9, z1: lineZ(d, c.j + 1) - 0.9, top: levelTop(lv.hole) });
    }
  });
  return out;
}

/** The starting tea house: two 12 ft beam bays, three racks, floor + roof, both 24 ft walls, back wall, front corners. */
export function buildTeaHouse(d) {
  d.clear();
  d.layout = 'tea'; d.span = 144; d.depth = 48;
  for (const j of [0, 2, 4, 1, 3]) for (const i of [-1, 0]) d.addCell(i, j, 144);
  const hang = (axis, a, b, keep = () => true) => {
    for (const s of d.faceSlots(axis, a, b)) if (keep(s)) d.setPanel(axis, a, b, s.col, s.tier, { type: 'wall', side: d.defaultSide(axis, a, b) });
  };
  for (let b = 0; b < 6; b++) { hang('x', -1, b); hang('x', 1, b); }   // the two seamless 24'-0" walls
  hang('z', -1, 0); hang('z', 0, 0);                                    // back wall, flush to both corners
  hang('z', -1, 5, (s) => s.col === 0 && !s.cover);                     // front stays open between its corner sheets
  hang('z', 0, 5, (s) => (s.tier === 0 ? s.col === 2 : s.col === 1) && !s.cover);
}

// ---------------------------------------------------------------- fabric
/** Clear height of a bay: finished floor up to the underside of the first ceiling. */
function roomHeight(d, c) {
  const f = c.levels.find((l) => d.isFloor(c, l)), y0 = f ? levelTop(f.hole) + PLY_T : 0;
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
  const [kind, A, B, T] = key.split('|'), a = +A, j = +B, PX = pitchOf(d);
  const near = (...cs) => cs.filter(Boolean);
  if (kind === 'w' || kind === 'g') {
    const cells = near(d.getCell(a - 1, j), d.getCell(a, j));
    if (!cells.length || isRack(d, j) !== (kind === 'w')) return null;
    const hs = cells.map((c) => roomHeight(d, c)), y0 = Math.max(...hs.map((h) => h[0])) + 0.3, y1 = Math.max(...hs.map((h) => h[1])), x = a * PX;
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
  const [f, top] = roomHeight(d, c), x = a * PX + PX / 2;
  if (kind === 'n') return { key, kind: 'canopy', x, z: rowMid(d, j), x0: a * PX + HP, x1: (a + 1) * PX - HP, z0: frontZ(d, j), z1: backZ(d, j), y1: top + 0.4 };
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

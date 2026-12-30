import { SHEET_L, SHEET_W, maxHole, levelTop, holeFromTop, BEAM_H, POST, JOIST, PLY_T } from './config.js';
import { isTea, isRack, lineZ, frontZ, backZ, pitchOf, moduleRow, moduleZ, teaSlots, gapOf, clothSpot, lineX, bandOf, frameOf, plotAt, cellAtPoint, BAND } from './layout.js';

export const cellKey = (i, j) => `${i},${j}`;
export const faceKey = (axis, a, b) => `${axis}|${a}|${b}`;
export const slotKey = (axis, a, b, col, tier) => `${axis}|${a}|${b}|${col}|${tier}`;

/** Columns around this number are sheets lapped over a joint: they start at `col - LAP` inches, wherever the joint is (see dock.js). */
export const LAP = 1000;
const PANEL_TYPES = ['wall', 'window', 'door', 'open'];

let _id = 1;
export const newId = () => `p${Date.now().toString(36)}${(_id++).toString(36)}`;

export function defaultLevels(h) {
  const lv = [{ hole: 2, deck: true, front: true, back: true }];
  const top = maxHole(h);
  if (h >= 192) lv.push({ hole: holeFromTop(96), deck: true, front: true, back: true });
  lv.push({ hole: top, deck: true, front: true, back: true });
  return lv;
}

export class Design {
  constructor() {
    this.layout = 'classic'; // or 'tea', see layout.js
    this.span = 96;
    this.depth = 48;
    this.plots = new Map(); // grids of their own for buildings, see layout.js: number → { x, z, len, racks, rot, even }
    this.cells = new Map();
    this.panels = new Map();
    this.props = [];
    this.strings = [];
    this.murals = new Map(); // free painting, see mural.js: 'panel key|side' → [[color or null = eraser, size, points]]
    this.deckPaint = new Map(); // painted floor / ceiling sheets: deck key → paint id
    this.cloths = new Map(); // fabric on the racks: spot key (see clothSpot) → { color, pattern, variant }
    this.seed = '';
    this.site = ''; // 'mars' stands on the real camp, see site.js
    this.plan = ''; // what the generator was asked for, see generator.js
    this.listeners = new Set();
    this.undoStack = [];
    this.redoStack = [];
  }

  // ---------- cells ----------
  getCell(i, j) { return this.cells.get(cellKey(i, j)); }
  hasCell(i, j) { return this.cells.has(cellKey(i, j)); }
  addCell(i, j, h = 144, levels = null) {
    const k = cellKey(i, j);
    if (this.cells.has(k)) return false;
    this.cells.set(k, { i, j, h, levels: levels || this.stockLevels(h) });
    return true;
  }
  /** The tea house floor sits on the lowest hole, close to the ground. */
  stockLevels(h) {
    const lv = defaultLevels(h);
    if (isTea(this)) { lv[0].hole = 0; lv[lv.length - 1].hole -= 2; } // the ceiling plywood, up on its 2x4s, stays behind the walls
    return lv;
  }
  /** Tea house: a gap can only be bridged while a rack stands on both sides. Returns how many gaps were dropped. */
  syncGaps() {
    if (!isTea(this)) return 0;
    let n = 0;
    for (const c of [...this.cells.values()]) {
      if (isRack(this, c.j)) continue;
      const p = this.getCell(c.i, c.j - 1), q = this.getCell(c.i, c.j + 1);
      if (!p || !q) { this.cells.delete(cellKey(c.i, c.j)); n++; continue; }
      const h = Math.min(p.h, q.h);
      if (c.h !== h) this.setCellHeight(c, h);
    }
    this.prunePanels();
    return n;
  }
  /** Levels that move as one platform: in the tea house, the same hole across every connected row of a bay. */
  levelGroup(cell, lv) {
    if (!isTea(this)) return [{ cell, lv }];
    const out = [{ cell, lv }];
    for (const dir of [-1, 1]) for (let j = cell.j + dir; ; j += dir) {
      const c = this.getCell(cell.i, j), l = c && c.levels.find((q) => q.hole === lv.hole);
      if (!l) break;
      out.push({ cell: c, lv: l });
    }
    return out;
  }
  /** The floor: a rack's lowest plywood level, down near the ground, or raised as a whole (see dock.js). */
  isFloor(cell, lv) { return (lv.hole <= 6 || !!lv.raised) && !!(lv.deck && lv.front && lv.back) && !cell.levels.some((l) => l.hole < lv.hole); }
  /** Floors and ceilings lie on 2x4s that run across the beams. Desks and shelves sit straight on their beams. */
  onJoists(cell, lv) {
    if (!isTea(this)) return false;
    const fl = cell.levels.find((l) => this.isFloor(cell, l));
    return this.isFloor(cell, lv) || levelTop(lv.hole) - (fl ? levelTop(fl.hole) : 0) >= 82;
  }
  /** Height of the plywood's top side on a level. */
  surface(cell, lv) { return levelTop(lv.hole) + (this.onJoists(cell, lv) ? JOIST : 0) + PLY_T; }
  removeCell(i, j) {
    const ok = this.cells.delete(cellKey(i, j));
    if (ok) this.prunePanels();
    return ok;
  }
  setCellHeight(cell, h) {
    cell.h = h;
    const mh = maxHole(h);
    for (const lv of cell.levels) lv.hole = Math.min(lv.hole, mh);
    // de-duplicate levels that collapsed onto the same hole
    const seen = new Set();
    cell.levels = cell.levels.filter((l) => (seen.has(l.hole) ? false : (seen.add(l.hole), true)));
    cell.levels.sort((a, b) => a.hole - b.hole);
    this.prunePanels();
  }

  bounds() {
    let minI = Infinity, minJ = Infinity, maxI = -Infinity, maxJ = -Infinity, maxH = 0;
    for (const c of this.cells.values()) {
      minI = Math.min(minI, c.i); maxI = Math.max(maxI, c.i);
      minJ = Math.min(minJ, c.j); maxJ = Math.max(maxJ, c.j);
      maxH = Math.max(maxH, c.h);
    }
    if (!this.cells.size) return null;
    return { minI, minJ, maxI, maxJ, maxH };
  }

  /** A grid no building stands on. Grids left empty are forgotten first. */
  newPlot(plot) {
    const used = new Set([...this.cells.values()].map((c) => bandOf(c.i)));
    for (const k of [...this.plots.keys()]) if (!used.has(k)) this.plots.delete(k);
    let k = this.site ? 1 : 0; // the real camp keeps the straight first grid for racks added on open ground
    while (used.has(k)) k++;
    this.plots.set(k, plot);
    return k;
  }
  /** Outside-of-upright extents, inches. */
  extents() {
    if (!this.cells.size) return null;
    const hp = POST / 2, e = { x0: Infinity, x1: -Infinity, z0: Infinity, z1: -Infinity, h: 0 };
    for (const c of this.cells.values()) {
      const x0 = lineX(this, c.i) - hp, z0 = frontZ(this, c.j) - hp, z1 = backZ(this, c.j) + hp, F = frameOf(this, c.i);
      for (const px of [x0, x0 + pitchOf(this) + POST]) for (const pz of [z0, z1]) {
        const [x, z] = F.out(px, pz);
        e.x0 = Math.min(e.x0, x); e.x1 = Math.max(e.x1, x); e.z0 = Math.min(e.z0, z); e.z1 = Math.max(e.z1, z);
      }
      e.h = Math.max(e.h, c.h);
    }
    return e;
  }

  // ---------- faces & wall slots ----------
  /** Cells on each side of a face plane. axis 'z': plane z=b*depth spanning column a. axis 'x': plane x=a*pitch spanning row b. */
  faceCells(axis, a, b) {
    if (axis === 'z') return [this.getCell(a, b - 1), this.getCell(a, b)];
    if (isTea(this)) b = moduleRow(this, b);
    return [this.getCell(a - 1, b), this.getCell(a, b)];
  }
  faceHeight(axis, a, b) {
    const [n, p] = this.faceCells(axis, a, b);
    return Math.max(n ? n.h : 0, p ? p.h : 0);
  }
  /** Returns list of sheet slots for a face, in face-local inches (u along face from its start, v up). */
  faceSlots(axis, a, b) {
    const H = this.faceHeight(axis, a, b);
    if (!H) return [];
    if (isTea(this)) {
      const slots = teaSlots(this, axis, a, b, H), [n, q] = this.faceCells(axis, a, b);
      if (!n !== !q) for (const p of this.panels.values()) if (p.col >= LAP - 200 && p.axis === axis && p.a === a && p.b === b && H - p.tier * SHEET_L >= SHEET_W) slots.push({ col: p.col, tier: p.tier, u: p.col - LAP, v: p.tier * SHEET_L, w: SHEET_W, h: Math.min(SHEET_L, H - p.tier * SHEET_L), layer: 4, orient: 'v', cover: true, lap: true });
      return slots;
    }
    const width = axis === 'z' ? this.span : this.depth;
    const cols = Math.max(1, Math.floor(width / SHEET_W + 1e-6));
    const used = cols * SHEET_W;
    const u0 = (width - used) / 2;
    const tiers = Math.floor(H / SHEET_L + 1e-6);
    const slots = [];
    for (let t = 0; t < tiers; t++) {
      for (let c = 0; c < cols; c++) {
        slots.push({ col: c, tier: t, u: u0 + c * SHEET_W, v: t * SHEET_L, w: SHEET_W, h: SHEET_L, layer: 0, orient: 'v' });
      }
    }
    const rem = H - tiers * SHEET_L;
    if (rem >= SHEET_W - 1e-6) {
      if (axis === 'z' && Math.abs(width - SHEET_L) < 1e-6) {
        slots.push({ col: 0, tier: tiers, u: 0, v: tiers * SHEET_L, w: SHEET_L, h: SHEET_W, layer: 0, orient: 'h' });
      } else {
        // uncut sheet stood up and top-aligned, overlapping the tier below on an outer layer
        for (let c = 0; c < cols; c++) {
          slots.push({ col: c, tier: tiers, u: u0 + c * SHEET_W, v: H - SHEET_L, w: SHEET_W, h: SHEET_L, layer: 1, orient: 'v' });
        }
      }
    }
    return slots;
  }
  /** Default side for a sheet on this face: the open (exterior) side, or the given preference for interior faces. */
  defaultSide(axis, a, b, pref = -1) {
    const [n, p] = this.faceCells(axis, a, b);
    if (n && !p) return 1;
    if (p && !n) return -1;
    return pref;
  }
  getPanel(axis, a, b, col, tier) { return this.panels.get(slotKey(axis, a, b, col, tier)); }
  setPanel(axis, a, b, col, tier, data) {
    const k = slotKey(axis, a, b, col, tier);
    if (!data) this.panels.delete(k);
    else this.panels.set(k, { axis, a, b, col, tier, side: -1, paint: 'natural', ...data });
  }
  prunePanels() {
    for (const k of [...this.cloths.keys()]) if (!clothSpot(this, k)) this.cloths.delete(k);
    for (const [k, p] of this.panels) {
      const slots = this.faceSlots(p.axis, p.a, p.b);
      if (!slots.some((s) => s.col === p.col && s.tier === p.tier)) { this.panels.delete(k); continue; }
      const [n, q] = this.faceCells(p.axis, p.a, p.b);
      if ((p.side === -1 && !q && n) || (p.side === 1 && !n && q)) p.side = this.defaultSide(p.axis, p.a, p.b);
    }
  }

  /** For a door slot on a z-face, the beams that would block it. */
  doorConflicts(axis, a, b, tier, col = 0) {
    if (isTea(this) && axis === 'z') {
      const s = this.faceSlots(axis, a, b).find((q) => q.col === col && q.tier === tier);
      if (s && s.cover) return { ok: false, reason: 'This sheet laps over a joint, so it cannot be a doorway. Pick the sheet beside it.' };
    }
    if (isTea(this) && axis === 'x' && tier === 0) {
      // the open gaps between racks have no bracing, so a whole 4 ft module there can be a doorway
      const row = moduleRow(this, b), z = moduleZ(this, b) + POST / 2;
      const start = lineZ(this, row) + POST, end = start + gapOf(this, row);
      if (!isRack(this, row) && z >= start - 0.01 && z + SHEET_W <= end + 0.01) return { ok: true, remove: [], blockers: [] };
      return { ok: false, reason: 'Rack bracing is in the way here — on this wall, doors fit in the open gaps between racks.' };
    }
    if (axis !== 'z' || tier !== 0) return { ok: false, reason: 'Doors go on the long (beam) side, bottom tier.' };
    const res = { ok: true, remove: [], blockers: [] };
    const [n, p] = this.faceCells(axis, a, b);
    const floorTop = (c) => (c && c.levels.length ? levelTop(c.levels[0].hole) : 0);
    const floor = Math.max(floorTop(n), floorTop(p));
    const clearTop = floor + 80;
    for (const [cell, faceName] of [[n, 'back'], [p, 'front']]) {
      if (!cell) continue;
      cell.levels.forEach((lv, idx) => {
        const top = levelTop(lv.hole);
        const bottom = top - BEAM_H;
        if (idx === 0) return; // floor beam is the threshold
        if (top > floor + 2 && bottom < clearTop && lv[faceName]) {
          if (lv.deck) res.blockers.push({ cell, lv });
          else res.remove.push({ cell, lv, faceName });
        }
      });
    }
    if (res.blockers.length) { res.ok = false; res.reason = `A decked beam at hole #${res.blockers[0].lv.hole + 1} crosses this doorway — move it above ${Math.round(clearTop)}"`; }
    return res;
  }

  // ---------- change tracking ----------
  onChange(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  emit(kind = 'all') { for (const fn of this.listeners) fn(kind); }
  checkpoint() {
    this.undoStack.push(this.serialize());
    if (this.undoStack.length > 120) this.undoStack.shift();
    this.redoStack.length = 0;
  }
  undo() {
    if (!this.undoStack.length) return false;
    this.redoStack.push(this.serialize());
    this.load(this.undoStack.pop(), true);
    return true;
  }
  redo() {
    if (!this.redoStack.length) return false;
    this.undoStack.push(this.serialize());
    this.load(this.redoStack.pop(), true);
    return true;
  }

  clear() {
    this.cells.clear(); this.panels.clear(); this.props = []; this.strings = []; this.cloths.clear(); this.deckPaint.clear(); this.murals.clear(); this.plots.clear();
  }
  /** A sheet carried to another opening takes its painting along (inside stays inside). */
  moveMural(from, to, flip) {
    for (const f of [1, -1]) { const m = this.murals.get(`${from}|${f}`); if (m) { this.murals.delete(`${from}|${f}`); this.murals.set(`${to}|${flip ? -f : f}`, m); } }
  }
  /** Paint follows a deck when it is moved to another hole. */
  movePaint(cells, from, to) {
    for (const [k, v] of [...this.deckPaint]) {
      const m = /^deck:(-?\d+),(-?\d+)(-\d+)?:(\d+)(.*)$/.exec(k);
      if (!m || +m[4] !== from || !cells.some((c) => c.i === +m[1] && c.j === +m[2])) continue;
      this.deckPaint.delete(k); this.deckPaint.set(`deck:${m[1]},${m[2]}${m[3] || ''}:${to}${m[5]}`, v);
    }
  }

  // ---------- serialization ----------
  toData() {
    const r = (v) => Math.round(v * 100) / 100, fine = (v) => Math.round(v * 1e4) / 1e4;
    return {
      v: 6,
      plan: this.plan || undefined,
      y: isTea(this) ? 1 : undefined,
      s: this.span,
      d: this.depth,
      seed: this.seed || undefined,
      w: this.site || undefined,
      n: this.name || undefined,
      o: this.plots.size ? [...this.plots].map(([k, p]) => [k, r(p.x), r(p.z), p.len, p.racks, ...(p.even ? [fine(p.rot || 0), 1] : p.rot ? [fine(p.rot)] : [])]) : undefined,
      pn: [...this.plots].some(([, p]) => p.name) ? [...this.plots].filter(([, p]) => p.name).map(([k, p]) => [k, p.name]) : undefined,
      c: [...this.cells.values()].map((c) => [c.i, c.j, c.h, c.levels.map((l) => [l.hole, l.deck ? 1 : 0, l.front ? 1 : 0, l.back ? 1 : 0, ...(l.raised ? [1] : [])])]),
      p: [...this.panels.values()].map((p) => [p.axis, p.a, p.b, p.col, p.tier, PANEL_TYPES.indexOf(p.type), p.side, p.paint]),
      f: this.props.map((f) => [f.type, r(f.x), r(f.y), r(f.z), fine(f.rot), f.color || '', f.variant || 0]),
      l: this.strings.map((s) => [...s.a.map(r), ...s.b.map(r), r(s.sag), s.color || '']),
      m: this.murals.size ? [...this.murals] : undefined,
      dp: this.deckPaint.size ? [...this.deckPaint] : undefined,
      k: this.cloths.size ? [...this.cloths].map(([k, c]) => [k, c.color, c.pattern || 0, c.variant || 0]) : undefined,
    };
  }
  serialize() { return JSON.stringify(this.toData()); }
  load(json, silent = false) {
    const d = typeof json === 'string' ? JSON.parse(json) : json;
    this.clear();
    this.layout = d.y ? 'tea' : 'classic';
    this.span = d.s || 96;
    this.depth = d.d || 48;
    this.seed = d.seed || '';
    this.site = d.w || '';
    this.name = d.n || '';
    this.plan = d.plan || '';
    for (const [k, x, z, len, racks, rot, even] of d.o || []) this.plots.set(k, { x, z, len, racks, rot: rot || 0, even: !!even });
    for (const [k, name] of d.pn || []) if (this.plots.has(k)) this.plots.get(k).name = String(name).slice(0, 40);
    for (const [i, j, h, lv] of d.c || []) {
      this.cells.set(cellKey(i, j), { i, j, h, levels: lv.map(([hole, deck, front, back, raised]) => ({ hole, deck: !!deck, front: front !== 0, back: back !== 0, ...(raised ? { raised: true } : {}) })) });
    }
    for (const [axis, a, b, col, tier, t, side, paint] of d.p || []) {
      this.panels.set(slotKey(axis, a, b, col, tier), { axis, a, b, col, tier, type: PANEL_TYPES[t] || 'wall', side, paint: paint || 'natural' });
    }
    this.props = (d.f || []).filter(([type]) => type !== 'plant').map(([type, x, y, z, rot, color, variant]) => ({ id: newId(), type, x, y, z, rot, color: color || null, variant: variant || 0 }));
    this.strings = (d.l || []).map(([ax, ay, az, bx, by, bz, sag, color]) => ({ id: newId(), a: [ax, ay, az], b: [bx, by, bz], sag, color: color || null }));
    for (const [k, v] of d.m || []) this.murals.set(k, v);
    for (const [k, v] of d.dp || []) this.deckPaint.set(k, v);
    for (const [k, color, pattern, variant] of d.k || []) this.cloths.set(k, { color, pattern: pattern || 0, variant: variant || 0 });
    if (d.v === 2) {
      // v2 (short-lived) gave each bay two frames of its own, so things sat a little further along: bring them back
      const old = this.span + 2 * POST, dx = (x) => Math.floor(x / old) * POST + POST / 2;
      for (const p of this.props) p.x -= dx(p.x);
      for (const s of this.strings) { s.a[0] -= dx(s.a[0] + 1); s.b[0] -= dx(s.b[0] - 1); }
    }
    if (!(d.v >= 4) && isTea(this)) for (const c of this.cells.values()) { // rows past the usual racks used to keep the usual gaps
      const k = bandOf(c.j), P = plotAt(this, k), q = c.j - k * BAND;
      if ((q < 0 || q > P.racks * 2 - 2) && !P.even) this.plots.set(k, { ...P, even: true });
    }
    if (!(d.v >= 5) && isTea(this)) this.layJoists();
    if (!(d.v >= 3)) this.prunePanels();
    if (!(d.v >= 6) && Design.upgrade) Design.upgrade(this); // see buildings.js
    this.emit('load');
  }
  /** Older saves had the plywood straight on the beams: everything on it comes up with the 2x4s, and desks keep their height. */
  layJoists() {
    const was = new Map(), lids = new Map();
    for (const c of this.cells.values()) {
      const fl = c.levels.find((l) => this.isFloor(c, l)), low = !!fl && !fl.raised, moves = [];
      for (let k = c.levels.length - 1; k >= 0; k--) {
        const lv = c.levels[k], from = lv.hole, old = levelTop(from) + PLY_T, next = c.levels[k + 1];
        const shelf = low && lv !== fl && !this.onJoists(c, lv);
        if (lv === fl && fl.raised) lv.hole -= 2; // it stays level with the door it was raised to
        else if (lv !== fl && lv.deck && !shelf && this.surface(c, lv) > c.h) { lv.hole -= 2; lids.set(c, levelTop(from) - BEAM_H - 3); } // the plywood stays behind the walls
        else if (shelf && lv.hole + 2 <= (next ? next.hole - 3 : maxHole(c.h))) lv.hole += 2;
        moves.push([old, lv]);
        if (lv.hole !== from) this.movePaint([c], from, lv.hole);
      }
      was.set(c, moves);
    }
    for (const p of this.props) {
      const c = cellAtPoint(this, p.x, p.z), on = c && was.get(c).find(([old, lv]) => lv.deck && old <= p.y + 1.5);
      if (on) p.y += this.surface(c, on[1]) - on[0];
    }
    for (const s of this.strings) for (const e of [s.a, s.b]) { // lights under a ceiling that came down come with it
      const lid = lids.get(cellAtPoint(this, e[0], e[2]));
      if (e[1] > lid && e[1] < lid + BEAM_H + 3) e[1] -= 4;
    }
  }
}

// ---------- share codes ----------
function b64url(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function unb64url(str) {
  const s = atob(str.replace(/-/g, '+').replace(/_/g, '/'));
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}
export async function encodeDesign(design) {
  const json = new TextEncoder().encode(design.serialize());
  const cs = new Blob([json]).stream().pipeThrough(new CompressionStream('deflate-raw'));
  const buf = new Uint8Array(await new Response(cs).arrayBuffer());
  return 'MRD1.' + b64url(buf);
}
export async function decodeDesign(code) {
  const body = code.trim().replace(/^MRD1\./, '');
  const ds = new Blob([unb64url(body)]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return await new Response(ds).text();
}

import { POST, levelTop, ftIn, SHEET_L, SHEET_W, HOLE_PITCH } from './config.js';
import { PROP_TYPES } from './furniture.js';
import { structuralScrews, deckScrews, roleOf } from './fasten.js';
import { isSite } from './site.js';
import { cellAtPoint } from './layout.js';
import { listBuildings, boxOf } from './buildings.js';
import { isTea, isRack, gapOf, frontZ, backZ, teaDeckSheets, teaLumber, deckLift, clothSpot } from './layout.js';

/** Bill of materials + dimensions computed straight from the design data. */
export function computeSpecs(d) {
  const tea = isTea(d);
  const e = d.extents();
  const specs = {
    bays: [...d.cells.values()].filter((c) => isRack(d, c.j)).length, lumber: { 16: 0, 8: 0, 4: 0 }, joists: 0, sisters: 0, sisterScrews: 0, lumberCut: 0, structural: 0, deckScrews: 0, shelfTops: 0, halves: 0,
    footprint: null,
    frames: {}, posts: 0, beams: 0, decks: 0, wallSheets: 0, paintedSheets: 0, windows: 0, doors: 0, doorways: 0,
    connectors: 0, pins: 0, anchors: 0, screws: 0, props: {}, stringFt: 0, bulbs: 0, levels: {}, bayTable: [],
  };
  specs.plywood = 0;
  if (!e) return specs;
  specs.footprint = { w: e.x1 - e.x0, d: e.z1 - e.z0, h: e.h };
  const frames = new Map(); // bays in one line share the frame between them
  const beams = new Set();
  for (const c of d.cells.values()) {
    if (isRack(d, c.j)) for (const ci of [c.i, c.i + 1]) frames.set(`${ci},${c.j}`, Math.max(frames.get(`${ci},${c.j}`) || 0, c.h));
    const row = { bay: `${c.i},${c.j}${isRack(d, c.j) ? '' : ' (gap)'}`, height: c.h, levels: [] };
    for (const lv of c.levels) {
      if (lv.front) beams.add(`${c.i}:${frontZ(d, c.j)}:${lv.hole}`);
      if (lv.back) beams.add(`${c.i}:${backZ(d, c.j)}:${lv.hole}`);
      const top = levelTop(lv.hole);
      row.levels.push({ hole: lv.hole + 1, top, deck: lv.deck && lv.front && lv.back });
      if (!tea && lv.deck && lv.front && lv.back) {
        specs.decks++;
        const k = Math.round(top);
        specs.levels[k] = (specs.levels[k] || 0) + (SHEET_L * SHEET_W) / 144;
      }
    }
    specs.bayTable.push(row);
  }
  if (tea) {
    const sheets = teaDeckSheets(d);
    specs.halves = sheets.filter((s) => s.half).length;
    specs.decks = sheets.length - specs.halves;
    const boards = teaLumber(d);
    const tops = sheets.filter((q) => roleOf(d, q.i, q.j, q.li) === 'shelf');
    specs.shelfTops = tops.filter((q) => !q.half).length + Math.ceil(tops.filter((q) => q.half).length / 2);
    specs.structural = structuralScrews(d, boards).length;
    specs.deckScrews = deckScrews(d, sheets, boards, deckLift).length;
    for (const q of boards) {
      specs.lumber[q.ft]++; specs.joists++;
      if (q.sister) { specs.sisters++; specs.sisterScrews += 8; } else if (q.ft * 12 - (q.z1 - q.z0) > 6) specs.lumberCut++;
    }
    for (const c of d.cells.values()) for (const lv of c.levels) if (lv.deck && lv.front && lv.back) {
      const k = Math.round(levelTop(lv.hole));
      specs.levels[k] = (specs.levels[k] || 0) + (d.span * (isRack(d, c.j) ? d.depth : gapOf(d, c.j))) / 144;
    }
  }
  for (const h of frames.values()) { specs.frames[h] = (specs.frames[h] || 0) + 1; specs.posts += 2; }
  specs.beams = beams.size;
  specs.connectors = specs.beams * 2;
  specs.pins = specs.beams * 2;
  specs.anchors = specs.posts * 2;
  for (const p of d.panels.values()) {
    if (p.type === 'wall') { specs.wallSheets++; if (p.paint !== 'natural') specs.paintedSheets++; }
    if (p.type === 'window') specs.windows++;
    if (p.type === 'door') specs.doors++;
    if (p.type === 'open') specs.doorways++;
  }
  specs.plywood = specs.decks + Math.ceil(specs.halves / 2) + specs.wallSheets + specs.doors;
  specs.screws = (tea ? 0 : specs.decks * 24) + specs.wallSheets * 16 + specs.windows * 12;
  for (const p of d.props) if (!d.site || (!isSite(p) && cellAtPoint(d, p.x, p.z))) specs.props[p.type] = (specs.props[p.type] || 0) + 1;
  for (const s of d.strings) {
    const len = Math.hypot(s.a[0] - s.b[0], s.a[1] - s.b[1], s.a[2] - s.b[2]);
    specs.stringFt += len / 12;
    specs.bulbs += Math.max(2, Math.floor(len / 18));
  }
  // fabric, measured flat with a quarter extra for the folds
  specs.cloths = 0; specs.clothSqFt = 0;
  for (const k of d.cloths.keys()) {
    const sp = clothSpot(d, k);
    if (!sp) continue;
    specs.cloths++;
    const area = sp.kind === 'canopy' ? (sp.x1 - sp.x0) * (sp.z1 - sp.z0) : (sp.kind === 'wrap' ? 2 * (sp.z1 - sp.z0 + 6) : sp.len) * (sp.y1 - sp.y0);
    specs.clothSqFt += (area * 1.25) / 144;
  }
  // rough weights (lb)
  let w = 0;
  for (const [h, n] of Object.entries(specs.frames)) w += n * (h / 12) * 7.5;
  w += specs.beams * 32 + specs.plywood * 70 + specs.windows * 20 + (specs.lumber[16] * 16 + specs.lumber[8] * 8 + specs.lumber[4] * 4) * 1.3;
  specs.weightLb = Math.round(w);
  return specs;
}

/** The same for one building: counted as if nothing else stood on the site. */
export function buildingSpecs(d, cells) {
  const one = soloDesign(d, cells), b = boxOf(d, cells);
  return { ...computeSpecs(one), size: [b.x1 - b.x0, b.z1 - b.z0] };
}
/** The design as if only these bays stood on the site. */
export function soloDesign(d, cells) {
  const mine = new Set(cells), of = (map, keep) => new Map([...map].filter(([k, v]) => keep(v, k)));
  const indoors = (x, z) => mine.has(cellAtPoint(d, x, z)), one = Object.create(d);
  one.cells = of(d.cells, (c) => mine.has(c));
  one.panels = of(d.panels, (p) => d.faceCells(p.axis, p.a, p.b).some((c) => mine.has(c)));
  one.props = d.props.filter((p) => indoors(p.x, p.z));
  one.strings = d.strings.filter((s) => indoors((s.a[0] + s.b[0]) / 2, (s.a[2] + s.b[2]) / 2));
  return one;
}

/** Outside size and rack spacing of every building that has more than one rack. */
const buildingSizes = (d) => (isTea(d) ? listBuildings(d).filter((c) => c.some((q) => !isRack(d, q.j))).map((c) => { const b = boxOf(d, c); return { size: `${ftIn(b.x1 - b.x0)} × ${ftIn(b.z1 - b.z0)}`, gap: [...new Set(c.filter((q) => !isRack(d, q.j)).map((q) => gapOf(d, q.j)))].sort((p, q) => p - q).join('" and ') }; }) : []);

export function specsMarkdown(d, extra = {}) {
  const s = computeSpecs(d);
  const L = [];
  L.push(`# Tea House Designer — spec sheet`);
  L.push('');
  L.push(`- Seed: \`${d.seed || '(none)'}\`${extra.modified ? ' (modified after generation)' : ''}`);
  if (extra.code) L.push(`- Design code: \`${extra.code}\``);
  L.push(`- Generated: ${new Date().toLocaleString()}`);
  L.push('');
  L.push('## Overall dimensions');
  if (s.footprint) {
    L.push(`- Footprint (outside of uprights): **${ftIn(s.footprint.w)} × ${ftIn(s.footprint.d)}**`);
    L.push(`- Tallest upright: **${ftIn(s.footprint.h)}**`);
  }
  L.push(`- Bays: ${s.bays} (beam clear span ${d.span}" × frame depth ${d.depth}"); hole pitch ${HOLE_PITCH}"`);
  for (const b of buildingSizes(d)) L.push(`- Building ${b.size}: racks ${d.depth}" deep with **${b.gap}" clear gaps** between them`);
  const lv = Object.entries(s.levels).sort((a, b) => a[0] - b[0]);
  if (lv.length) {
    L.push('- Deck area by level:');
    for (const [h, a] of lv) L.push(`  - at ${ftIn(+h)}: ${Math.round(a)} sq ft`);
  }
  L.push('');
  L.push('## Bill of materials');
  L.push('| Item | Qty | Notes |');
  L.push('|---|---:|---|');
  for (const [h, n] of Object.entries(s.frames)) L.push(`| Upright frame ${ftIn(+h)} × ${d.depth}" | ${n} | 2 teardrop uprights + bracing each |`);
  L.push(`| Upright posts in layout | ${s.posts} | 2 per frame; bays in one line share the frame between them |`);
  for (const ft of [16, 8, 4]) if (s.lumber[ft]) L.push(`| 2×4 × ${ft}' | ${s.lumber[ft]} | ${ft === 4 && s.sisters ? `${s.sisters} are sisters, screwed on over the joints; ` : ''}on edge, 24" centres; have the spans checked |`);
  if (s.sisters) L.push(`| Screws for the sisters | ~${s.sisterScrews} | 4 into each board at a joint |`);
  L.push(`| Step beams ${d.span}" | ${s.beams} | orange, teardrop connectors |`);
  L.push(`| Safety pins / locks | ${s.pins} | 2 per beam |`);
  L.push(`| Anchor bolts | ${s.anchors} | 2 per footplate |`);
  L.push(`| Plywood 4×8 × 3/4" | ${s.plywood} | ${s.decks} decks, ${s.wallSheets} walls (${s.paintedSheets} painted), ${s.doors} doors${s.halves ? `, ${Math.ceil(s.halves / 2)} to cut into half sheets` : ' — no cuts'} |`);
  if (s.halves) L.push(`| **Half sheets 4×4 × 3/4" (REQUIRED CUT)** | ${s.halves} | one per 12' × 4' rack top; cut ${Math.ceil(s.halves / 2)} full sheet${s.halves > 2 ? 's' : ''} in half (included in the plywood count above)${s.halves % 2 ? '; one 4×4 left over' : ''} |`);
  L.push(`| Twin-wall polycarbonate 4×8 | ${s.windows} | windows |`);
  L.push(`| Door hinges (pair) + handle | ${s.doors} | |`);
  L.push(`| Doorway openings | ${s.doorways} | beams auto-cleared |`);
  if (s.structural) L.push(`| Structural screws with washers | ${s.structural} | through each upright into the 2×4 beside it, at the edges of every floor and ceiling section |`);
  if (s.deckScrews) L.push(`| T25 wood screws | ${s.deckScrews} | 3 along each 2×4 under a sheet |`);
  L.push(`| Self-drilling screws #12 × 1-1/4" | ~${s.screws} | |`);
  L.push(`| String lights | ${Math.ceil(s.stringFt)} ft | ${s.bulbs} bulbs |`);
  if (s.cloths) L.push(`| Fabric | ${Math.ceil(s.clothSqFt)} sq ft | ${s.cloths} pieces, 25% extra for folds; keep it clear of heaters and flames |`);
  for (const [t, n] of Object.entries(s.props)) L.push(`| ${PROP_TYPES[t]?.name || t} | ${n} | furnishing |`);
  L.push('');
  L.push(`Estimated material weight: ~${s.weightLb.toLocaleString()} lb. Always check beam and frame capacity labels before loading decks.`);
  L.push('');
  L.push('## Bay schedule');
  L.push('| Bay (i,j) | Upright | Beam levels (hole # → beam top) |');
  L.push('|---|---|---|');
  for (const r of s.bayTable) {
    L.push(`| ${r.bay} | ${ftIn(r.height)} | ${r.levels.map((l) => `#${l.hole} → ${ftIn(l.top, true)}${l.deck ? ' ▣deck' : ''}`).join(', ')} |`);
  }
  return L.join('\n');
}

export function specsCSV(d) {
  const s = computeSpecs(d);
  const rows = [['item', 'qty', 'unit', 'notes']];
  for (const [h, n] of Object.entries(s.frames)) rows.push([`Upright frame ${h}in x ${d.depth}in`, n, 'ea', '2 uprights + bracing']);
  rows.push([`Step beam ${d.span}in`, s.beams, 'ea', '']);
  for (const ft of [16, 8, 4]) if (s.lumber[ft]) rows.push([`2x4 x ${ft}ft`, s.lumber[ft], 'ea', `${ft === 4 && s.sisters ? `${s.sisters} are sisters over butt joints - ` : ''}have spans checked`]);
  if (s.sisters) rows.push(['Screws for sisters', s.sisterScrews, 'ea', 'estimate']);
  for (const b of buildingSizes(d)) rows.push(['Gap between racks', b.gap.replace(/" and /g, ' / '), 'in', `building ${b.size}`]);
  rows.push(['Beam safety pins', s.pins, 'ea', '']);
  rows.push(['Anchor bolts', s.anchors, 'ea', '']);
  rows.push(['Plywood 4x8 3/4in', s.plywood, 'sheet', `${s.decks} decks / ${s.wallSheets} walls / ${s.doors} doors${s.halves ? ` / ${Math.ceil(s.halves / 2)} to cut in half` : ''}`]);
  if (s.halves) rows.push(['Half sheets 4x4 3/4in (REQUIRED CUT)', s.halves, 'ea', 'one per 12ft x 4ft rack top - already included in the plywood sheet count']);
  rows.push(['Polycarbonate twin-wall 4x8', s.windows, 'sheet', 'windows']);
  rows.push(['Door hinge pair + handle', s.doors, 'set', '']);
  if (s.structural) rows.push(['Structural screws with washers', s.structural, 'ea', 'upright into edge 2x4']);
  if (s.deckScrews) rows.push(['T25 wood screws', s.deckScrews, 'ea', '3 per 2x4 under a sheet']);
  rows.push(['Self-drilling screws', s.screws, 'ea', 'estimate']);
  rows.push(['String lights', Math.ceil(s.stringFt), 'ft', `${s.bulbs} bulbs`]);
  if (s.cloths) rows.push(['Fabric', Math.ceil(s.clothSqFt), 'sq ft', `${s.cloths} pieces - 25% extra for folds`]);
  for (const [t, n] of Object.entries(s.props)) rows.push([PROP_TYPES[t]?.name || t, n, 'ea', 'furnishing']);
  rows.push([]);
  rows.push(['bay_i', 'bay_j', 'upright_in', 'levels (hole:top_in:deck)']);
  for (const c of d.cells.values()) rows.push([c.i, c.j, c.h, c.levels.map((l) => `${l.hole + 1}:${levelTop(l.hole).toFixed(2)}:${l.deck ? 1 : 0}`).join(' ')]);
  return rows.map((r) => r.map((v) => (/[",]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : v)).join(',')).join('\n');
}

export function download(name, text, type = 'text/plain') {
  const blob = text instanceof Blob ? text : new Blob([text], { type });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

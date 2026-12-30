import { ftIn } from './config.js';
import { PROP_TYPES } from './furniture.js';
import { Pdf } from './pdf.js';

/** Everything one building takes, from its specs (exporter.js): [{ key, title, n, rows: [[item, quantity, note]] }]. The list on screen and both files are made from this. */
export function materialGroups(d, s) {
  const half = Math.ceil(s.halves / 2), props = Object.entries(s.props).map(([t, n]) => [(PROP_TYPES[t] || {}).name || t, n, '']).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  const desks = s.shelfTops;
  return [
    { key: 'plywood', title: 'Plywood', n: s.plywood, rows: [
      ['Floors and ceilings', s.decks + half - desks, ''],
      ['Desk and shelf tops', desks, `laid on the beams, no screws${s.halves ? `; ${half} cut into 4×4 halves` : ''}`],
      ['Walls', s.wallSheets, s.paintedSheets ? `${s.paintedSheets} painted` : ''], ['Doors', s.doors, ''], ['T25 wood screws', s.deckScrews, '3 in each 2×4 under a sheet']] },
    { key: 'uprights', title: 'Uprights', n: s.uprights, rows: [...Object.entries(s.frames).map(([h, n]) => [`${ftIn(+h)} tall frames`, n, `${ftIn(d.depth)} deep`]), ['Posts', s.posts, '2 in each frame']] },
    { key: 'beams', title: 'Orange beams', n: s.beams, rows: [[`${ftIn(d.span)} beams`, s.beams, ''], ['Safety pins', s.pins, '2 for each beam']] },
    { key: 'lumber', title: '2×4s', n: s.joists, rows: [
      ['16 ft', s.lumber[16], ''], ['8 ft', s.lumber[8], s.lumberCut ? `${s.lumberCut} cut to fit` : ''], ['4 ft', s.lumber[4], !s.sisters ? '' : s.sisters === s.lumber[4] ? 'sisters over the joints' : `${s.sisters} are sisters`],
      ['Structural screws', s.structural, 'with washers, into the uprights'], ['Sister screws', s.sisterScrews, 'about, 4 into each board']] },
    { key: 'also', title: 'Also needed', rows: [
      ['Window sheets', s.windows, '4×8 polycarbonate'], ['Doorway openings', s.doorways, ''], ['Hinge and handle sets', s.doors, ''], ['Anchor bolts', s.anchors, ''], ['Wall and window screws', s.screws, 'about'],
      ['Fabric', s.cloths && `${Math.ceil(s.clothSqFt)} sq ft`, ''], ['String lights', s.stringFt && `${Math.ceil(s.stringFt)} ft`, '']] },
    { key: 'furniture', title: 'Furniture', rows: props },
  ].map((g) => ({ ...g, rows: g.rows.filter((r) => r[1]) })).filter((g) => g.rows.length);
}
export const sizeText = (s) => `${ftIn(s.size[0])} × ${ftIn(s.size[1])}, ${ftIn(s.footprint.h)} tall`;
const num = (n) => (typeof n === 'number' ? n.toLocaleString('en-US') : n);
const today = () => new Date().toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' });

/** `stages`: [{ n, title, note, list }], the building's own stages; empty when it has none. */
export function materialsMarkdown(d, s, name, stages) {
  const cell = (t) => String(t).replace(/\|/g, '\\|'), table = (rows) => ['| Material | Quantity | Notes |', '|---|---:|---|', ...rows.map(([a, n, b]) => `| ${cell(a)} | ${num(n)} | ${cell(b)} |`), ''];
  const L = [`# ${name}: materials`, '', `- Size: ${sizeText(s)}`, `- Weight: about ${num(s.weightLb)} lb of racks, sheets and 2×4s`, `- Date: ${today()}`, '', '## Whole building', ''];
  for (const g of materialGroups(d, s)) L.push(`### ${g.title}${g.n ? `: ${num(g.n)}` : ''}`, '', ...table(g.rows));
  if (stages.length) L.push('## Stage by stage', '');
  for (const q of stages) L.push(`### Stage ${q.n}: ${q.title}`, '', q.note + '.', '', ...table(q.list.map((t) => [t.name, t.n, t.note])));
  L.push('Quantities marked "about" are estimates. Check beam and upright capacity labels before loading a floor.', '');
  return L.join('\n');
}

/** A page for the whole building and one for every stage. `shots`: [{ n, title, note, list, main, small, smallTitle }], pictures as JPEGs. */
export function stagesPdf(d, s, name, shots) {
  const P = new Pdf(), M = 36, soft = '#6f625a', X = 556, R = P.w - M, bottom = 566;
  shots.forEach((q, i) => {
    P.page();
    P.text(M, 48, name, { size: 11, bold: true, color: '#c04a1c' });
    P.text(M, 72, q.n ? `Stage ${q.n}: ${q.title}` : 'Whole building', { size: 22, bold: true });
    P.text(M, 89, q.n ? q.note : sizeText(s), { size: 10.5, color: soft });
    P.image(q.main, M, 104, 500, (500 * q.main.h) / q.main.w);
    let y = 118;
    if (q.n) {
      P.text(X, y, 'Materials in this stage', { size: 11, bold: true }); y += 10;
      for (const t of q.list) {
        P.rect(X, y, R - X, 0.6, '#d9d2ca'); y += 15;
        P.rect(X, y - 8, 9, 9, t.color);
        const n = P.lines(X + 16, y, 132, t.name, { size: 10.5, bold: true }), k = P.lines(X + 16, y + n * 13, 140, t.note, { size: 8.5, color: soft });
        P.text(R, y + 2, num(t.n), { size: 14, bold: true, align: 'right' });
        y += n * 13 + k * 10.6 + 1;
      }
      const w = R - X, h = q.small && (w * q.small.h) / q.small.w;
      if (q.small && y + h + 20 < bottom) { P.text(X, bottom - h - 6, q.smallTitle, { size: 9.5, bold: true }); P.image(q.small, X, bottom - h, w, h); }
    } else {
      for (const g of materialGroups(d, s).filter((v) => v.key !== 'furniture')) {
        P.text(X, y, g.title, { size: 11, bold: true });
        if (g.n) P.text(R, y, num(g.n), { size: 11, bold: true, align: 'right' });
        y += 5; P.rect(X, y, R - X, 0.6, '#d9d2ca'); y += 11;
        for (const [a, n] of g.rows) { P.text(X, y, a, { size: 9 }); P.text(R, y, num(n), { size: 9, align: 'right' }); y += 13; }
        y += 7;
      }
      P.text(X, Math.min(y + 4, bottom), `About ${num(s.weightLb)} lb of racks, sheets and 2×4s`, { size: 8.5, color: soft });
    }
    P.text(M, 590, `Tea House Designer, ${today()}`, { size: 8.5, color: soft });
    P.text(R, 590, `Page ${i + 1} of ${shots.length}`, { size: 8.5, color: soft, align: 'right' });
  });
  return P.blob(`${name}: build stages`);
}

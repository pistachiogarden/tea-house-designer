import * as THREE from 'three';
import { IN, PAINTS, FABRICS, CLOTHS, HEIGHTS, maxHole, levelTop, ftIn } from './config.js';
import { KINDS, isSite, isFixed, kindName } from './site.js';
import { PROP_TYPES, COUCH_SHAPES, RUG_STYLES, DINING } from './furniture.js';
import { PATTERNS } from './cloth.js';
import { cellAtPoint, clothSpot, frameOf } from './layout.js';
import { buildingAt, removeBuilding, fireOk, shapeOf, labelOf } from './buildings.js';
import { sectionsFor, sidesOf } from './extend.js';
import { DOOR_HOLE, ANNEX, inAnnex, isHeld } from './dock.js';

/** Everything that can be added: [id, name, tool, variant of the tool, options]. The pictures are /thumbs/<id>.webp. */
export const CATALOG = [
  { id: 'seating', name: 'Seating', icon: 'sofa', items: [['couch', 'Couch'], ['armchair', 'Armchair'], ['chair', 'Chair'], ['stool', 'Stool'], ['floorchair', 'Floor chair'], ['zafu', 'Meditation cushion']] },
  { id: 'furniture', name: 'Tables and shelves', icon: 'dining', items: [['dining', 'Dining table with chairs'], ['table', 'Work table'], ['bookshelf', 'Bookshelf'], ['shelving', 'Open shelving'], ['whiteboard', 'Whiteboard'], ['stairs', 'Stairs']] },
  { id: 'kitchen', name: 'Kitchen', icon: 'kitchen', items: [['sink', 'Sink'], ['fridge', 'Fridge'], ['jug', 'Water jug'], ['pump', 'Jug with pump']] },
  { id: 'fabric', name: 'Fabric', icon: 'fabric', items: [['rug', 'Rug'], ['mat', 'Soft mat'], ['wrap', 'Rack wrap', 'fabric'], ['curtain', 'Curtain', 'fabric'], ['canopy', 'Ceiling cloth', 'fabric']] },
  { id: 'lights', name: 'Lights', icon: 'light', items: [['string', 'String lights', 'lights'], ['lamp', 'Floor lamp', 'lights'], ['lantern', 'Lantern', 'lights'], ['firepit', 'Fire pit', 'lights']] },
  { id: 'walls', name: 'Walls', icon: 'wall', items: [['wall', 'Plywood wall', 'walls'], ['window', 'Window', 'walls'], ['door', 'Door', 'walls'], ['open', 'Doorway', 'walls']] },
  { id: 'structure', name: 'Structure', icon: 'rack', items: [['rack', 'Rack bay', 'bays', 'add'], ['shelf', 'Shelf', 'beams', 'shelf'], ['beams', 'Beams only', 'beams', 'add'], ['ply', 'Plywood on beams', 'decks', null], ['trailer', 'The Mesa trailer']] },
];
export function addItem(app, [id, , tool = 'furnish', sub = id]) {
  if (sub) app.tools.sub[tool] = sub;
  app.selectTool(tool);
}
/** Name + picture of what the current tool puts down. */
export function currentItem(tools) {
  const sub = tools.sub[tools.tool];
  for (const c of CATALOG) for (const it of c.items) { const [id, name, tool = 'furnish', s = id] = it; if (tool === tools.tool && (!s || s === sub)) return { id, name }; }
  return null;
}
export const catalogWheel = (app) => CATALOG.map((c) => ({ id: c.id, label: c.name, icon: c.icon, children: c.items.filter((it) => it[0] !== 'trailer' || !app.design.site).map((it) => ({ id: it[0], label: it[1], thumb: it[0], run: () => addItem(app, it) })) }));

/**
 * What a left click on plywood or on the rack offers: only things that make sense on that surface.
 * Categories fan out; a plain list of ids is a single ring of pictures.
 */
const FITS = {
  floor: { seating: true, furniture: true, kitchen: true, fabric: ['rug', 'mat'], lights: ['lamp', 'lantern', 'string'] },
  stage: { seating: true, furniture: true, kitchen: true, fabric: ['rug', 'mat'], lights: ['lamp', 'lantern', 'string'] }, // the floors of the real buildings
  roof: ['chair', 'stool', 'armchair', 'floorchair', 'dining', 'table', 'lantern', 'string'],
  ground: { seating: true, furniture: ['dining', 'table', 'shelving', 'whiteboard'], fabric: ['rug', 'mat'], lights: ['firepit', 'lantern', 'lamp', 'string'] },
  shelf: ['lantern', 'jug', 'pump'],
  rack: ['wrap', 'curtain', 'canopy', 'string', 'shelf'], // fabric belongs to the steel, never to a floor
};
const WALL_FITS = { seating: ['couch', 'armchair'], furniture: ['table', 'bookshelf', 'shelving', 'whiteboard'], kitchen: ['sink', 'fridge'], fabric: ['wrap', 'curtain'], lights: ['lamp'] };
/** New sections for a building: on the sides the clicked part belongs to, or on every side of its bay. */
export function extendItems(app, t, all = false) {
  const cell = cellOf(app, t), e = t && t.type === 'element' && app.builder.elementBoxes().get(t.id);
  if (!cell) return [];
  const sides = sidesOf(app.design, e ? e.ref : { key: t.id });
  if (!sides.length && !all) return [];
  return sectionsFor(app.design, cell, sides.length ? sides : undefined).map((s) => ({ id: `${s.side}${s.cells.length}`, label: `${s.side[0].toUpperCase()}${s.side.slice(1)} ${s.size}`, icon: 'extend', section: s, run: () => app.tools.extend(s) }));
}
export const SURFACE = { ground: 'Add here', floor: 'Floor', stage: 'Floor', roof: 'On top', shelf: 'On the shelf', rack: 'Rack' };
export function surfaceWheel(app, spot) {
  const fits = FITS[spot.kind], entry = ([id, name]) => ({ id, label: name, thumb: id, run: () => app.tools.putDown(id, spot) });
  if (spot.kind === 'wall') {
    const own = actionsFor(app, spot.thing), pick = (id) => own.filter((a) => a.id === id), all = CATALOG.flatMap((c) => c.items), list = (ids) => ids.map((id) => entry(all.find((it) => it[0] === id)));
    const items = [...pick('paint'), ...pick('free'), { id: 'fabric', label: 'Fabric', icon: 'fabric', children: list(['wrap', 'curtain']) }];
    if (spot.cell) items.push({ id: 'against', label: 'Put against it', icon: 'sofa', children: list(['couch', 'armchair', 'table', 'bookshelf', 'shelving', 'whiteboard', 'sink', 'fridge', 'lamp']) });
    return { title: 'Wall', items: [...items, ...pick('swap')] };
  }
  const items = Array.isArray(fits)
    ? fits.map((id) => entry(CATALOG.flatMap((c) => c.items).find((it) => it[0] === id)))
    : CATALOG.filter((c) => fits[c.id]).map((c) => ({ id: c.id, label: c.id === 'fabric' ? 'Rugs and mats' : c.name, icon: c.id === 'fabric' ? 'rug' : c.icon, children: c.items.filter((it) => fits[c.id] === true || (fits[c.id].includes(it[0]) && (it[0] !== 'firepit' || fireOk(app.design, spot.x, spot.z)))).map(entry) }));
  if (spot.kind === 'ground') items.unshift({ id: 'whole', label: 'Whole building', icon: 'building', run: () => app.creator.open({ at: spot }) }, { id: 'rack', label: 'Rack bay', icon: 'rack', run: () => addItem(app, ['rack', '', 'bays', 'add']) }, ...(app.design.site ? [{ id: 'pod', label: 'Pod', icon: 'pod', run: () => app.tools.putDown('pod', spot) }] : [{ id: 'trailer', label: 'The Mesa trailer', icon: 'trailer', run: () => app.tools.putDown('trailer', spot) }]));
  if (spot.kind === 'rack') {
    const more = extendItems(app, spot.thing);
    if (more.length) return { title: 'Extend', items: [{ id: 'extend', label: 'Extend building', icon: 'extend', children: more }, ...items], at: 0 };
  }
  // walls, beams and shelves are placed by pointing at the rack, so these pick up the tool
  if (spot.kind === 'floor') for (const id of ['walls', 'structure']) {
    const c = CATALOG.find((q) => q.id === id);
    items.push({ id, label: c.name, icon: c.icon, children: c.items.filter((it) => it[0] !== 'rack' && it[0] !== 'trailer').map((it) => ({ id: it[0], label: it[1], thumb: it[0], run: () => addItem(app, it) })) });
  }
  if (spot.kind === 'floor') items.push(floorItem(app, spot.cell, spot.lv), ...sizeItem(app, spot.cell));
  return { title: SURFACE[spot.kind], items };
}

/** The things that fit where a piece of a building was clicked. Null when the click has no spot of its own, such as a door. */
export function placeWheel(app, spot) {
  if (!spot) return null;
  if (spot.kind !== 'wall') return surfaceWheel(app, spot);
  const pick = (id) => CATALOG.flatMap((c) => c.items).find((it) => it[0] === id);
  const items = Object.entries(spot.cell ? WALL_FITS : { fabric: WALL_FITS.fabric }).map(([id, list]) => {
    const c = CATALOG.find((q) => q.id === id);
    return { id, label: c.name, icon: c.icon, children: list.map(pick).map(([k, name]) => ({ id: k, label: name, thumb: k, run: () => app.tools.putDown(k, spot) })) };
  });
  return { title: 'By this wall', items: items.length > 1 ? items : items[0].children };
}
/** The building a clicked piece belongs to, or null for furniture, fabric and open ground. */
export function buildingOf(app, t) {
  if (!t || t.type === 'prop' || t.type === 'cloth') return null;
  const cell = cellOf(app, t);
  return cell && { cell, cells: buildingAt(app.design, cell.i, cell.j) };
}
export function dropBuilding(app, cells) {
  app.design.checkpoint();
  removeBuilding(app.design, cells);
  app.tools.selected = null;
  app.edited('clear', { noCheckpoint: true });
  app.audio.play('remove', { volume: 0.6 });
  app.toast('Building removed. Ctrl+Z brings it back');
}

export const COLORED = new Set(['couch', 'dining', 'armchair', 'stool', 'rug', 'floorchair', 'zafu', 'mat', 'trailer', 'camper', 'cargo', 'eagle']);
const COLORS = [...FABRICS, ...CLOTHS];
export const STYLES = { dining: DINING.map(([n], i) => [i, n]), couch: COUCH_SHAPES.map((n, i) => [i, n]), rug: RUG_STYLES.map((n, i) => [i, n]), ...Object.fromEntries(['trailer', 'chiba', 'workshop'].map((k) => [k, [[0, 'Roof on'], [1, 'Roof off']]])), chair: [[0, 'Black slat'], [1, 'Natural wood']], jug: [[0, 'No pump'], [1, 'Electric pump']], stairs: [29, 48, 72, 96, 120].map((r) => [r, `${ftIn(r)} rise`]) };
/** The heights a building's floor can have, as wheel or bar choices. */
export const floorItem = (app, cell, lv) => ({ id: 'floor', label: 'Floor height', icon: 'height', children: [[0, 'On the ground'], [5, 'Half way up'], [DOOR_HOLE, 'Level with the Mesa’s door']].map(([hole, label]) => ({ id: hole, label, on: lv.hole === hole, run: () => app.tools.setFloor(cell, hole) })) });

/** The room at the Mesa comes in two widths, each with its own name. */
function sizeItem(app, cell) {
  const d = app.design, cells = inAnnex(d, cell) && buildingAt(d, cell.i, cell.j), s = cells && shapeOf(d, cells), cur = s && labelOf(d, cells);
  return s ? [{ id: 'size', label: 'Size', icon: 'extend', children: ANNEX.map((n, k) => ({ id: n, label: `${n}, ${(k + 1) * 12}′ × ${s.len}′`, icon: k ? 'building' : 'dining', on: n === cur, run: () => n !== cur && app.resizeBuilding(cells, k + 1, s.len) })) }] : [];
}

export const swatches = (cur, list, set) => list.map((c) => ({ id: c, label: '', color: c, on: cur === c, run: () => set(c) }));
export const paints = (cur, set) => PAINTS.map((p) => ({ id: p.id, label: p.name, color: p.color || 'wood', on: cur === p.id, run: () => set(p.id) }));

/** The rack level a selected beam or plywood top belongs to. */
export function levelOf(app, t) {
  const e = t && t.type === 'element' && app.builder.elementBoxes().get(t.id);
  return e ? app.tools.levelFromRef(e.ref) : null;
}
export function cellOf(app, t) {
  if (!t) return null;
  if (t.cell && app.design.getCell(t.cell.i, t.cell.j) === t.cell) return t.cell;
  const L = levelOf(app, t);
  if (L) return L.cell;
  const d = app.design, p = d.panels.get(t.type === 'door' ? t.id : (t.id || '').split(':')[1]);
  if (p) return d.faceCells(p.axis, p.a, p.b).find(Boolean) || null;
  return null;
}

/** What can be done with the thing that is selected. The bottom bar shows this list. */
export function actionsFor(app, t) {
  const T = app.tools, d = app.design, out = [];
  if (!t) return out;
  const edit = (fn, kind, opts = {}) => { d.checkpoint(); fn(); app.edited(kind, { noCheckpoint: true, ...opts }); };
  const snd = (n, o) => app.audio.play(n, o);
  const remove = (run) => out.push({ id: 'remove', label: 'Remove', icon: 'trash', key: 'Del', danger: true, run });

  if (t.type === 'prop') {
    const p = d.props.find((q) => q.id === t.id);
    if (!p) { remove(() => T.removeProp(t.id)); return out; }
    const set = (o, s = 'cloth') => { edit(() => Object.assign(p, o), 'prop'); snd(s, { volume: 0.6 }); };
    if (COLORED.has(p.type)) out.push({ id: 'color', label: 'Colour', icon: 'paint', children: swatches(p.color || FABRICS[0], COLORS, (color) => set({ color })), any: (color) => set({ color }), cur: p.color || FABRICS[0] });
    if (STYLES[p.type]) out.push({ id: 'style', label: p.type === 'couch' ? 'Shape' : p.type === 'dining' ? 'Seats' : isSite(p) ? 'Roof' : 'Style', icon: 'style', children: STYLES[p.type].map(([v, n]) => ({ id: v, label: n, on: (p.variant || (p.type === 'stairs' ? 96 : 0)) === v, run: () => (p.type === 'couch' && v === ((p.variant || 0) + 1) % 4 ? T.evolveCouch(p.id) : set({ variant: v }, 'pop')) })) });
    if (isFixed(p) || isHeld(d, p)) return out; // Chiba, the workshop and the dome stay where they are
    out.push({ id: 'rotate', label: 'Rotate', icon: 'rotate', key: 'R', stay: true, run: () => T.turnProp(p.id, 1) });
    if (KINDS[p.type]) out.push({ id: 'copy', label: 'Place another', icon: 'copy', run: () => { if (T.copyThing()) T.paste(p); } });
    else if (p.type !== 'trailer' || !d.site) out.push({ id: 'copy', label: 'Place another', icon: 'copy', run: () => {
      const s = app.settings;
      if (p.color) s.fabric = p.color;
      const k = { chair: 'chairStyle', couch: 'couchShape', dining: 'diningSize', rug: 'rugStyle', stairs: 'stairRise' }[p.type]; if (k) s[k] = p.variant || (k === 'stairRise' ? 96 : 0);
      const sub = p.type === 'jug' && p.variant ? 'pump' : p.type, tool = ['lamp', 'lantern', 'firepit'].includes(p.type) ? 'lights' : 'furnish';
      T.sub[tool] = sub; app.selectTool(tool); const c = cellAtPoint(d, p.x, p.z); T.ghostRot = p.rot - (c ? frameOf(d, c.i).a : 0); // counted from the building it stands in
    } });
    remove(() => T.removeProp(p.id));
    return out;
  }

  if (t.type === 'cloth') {
    const c = d.cloths.get(t.id), sp = clothSpot(d, t.id);
    if (!c || !sp) return out;
    const set = (o) => { edit(() => d.cloths.set(t.id, { ...c, ...o }), 'fabric'); snd('cloth', { volume: 0.7 }); };
    out.push({ id: 'color', label: 'Colour', icon: 'paint', children: swatches(c.color, COLORS, (color) => set({ color })), any: (color) => set({ color }), cur: c.color });
    out.push({ id: 'pattern', label: 'Pattern', icon: 'style', children: PATTERNS.map((n, i) => ({ id: i, label: n, on: (c.pattern || 0) === i, run: () => set({ pattern: i }) })) });
    if (sp.kind === 'curtain') out.push({ id: 'tie', label: c.variant ? 'Let it hang' : 'Tie back', icon: 'tie', stay: true, run: () => set({ variant: c.variant ? 0 : 1 }) });
    remove(() => { d.checkpoint(); T.takeDown(t.id); });
    return out;
  }

  const wood = T.woodOf(t.id, t.type), L = levelOf(app, t), panelKey = t.type === 'door' ? t.id : t.kind === 'panel' ? t.id.split(':')[1] : null;
  if (L && !d.isFloor(L.cell, L.lv)) {
    const to = (hole) => T.shiftLevel(L.cell, L.lv, hole), mh = maxHole(L.cell.h), peak = L.lv.hole >= mh;
    out.push({ id: 'lower', label: 'Lower', icon: 'down', key: '↓', bar: true, stay: true, run: () => to(L.lv.hole - 1) }, { id: 'raise', label: peak ? 'At its peak' : 'Raise', icon: 'up', key: '↑', bar: true, stay: true, off: peak, run: () => to(L.lv.hole + 1) });
    out.push({ id: 'height', label: 'Height', icon: 'height', children: T.heightPresets(L.cell).map((p) => ({ id: p.name, label: p.name, on: L.lv.hole === p.hole, run: () => to(p.hole) })) });
    out.push({ id: 'ply', label: L.lv.deck ? 'Take plywood off' : 'Lay plywood', icon: 'ply', run: () => { d.checkpoint(); const on = !L.lv.deck, kind = on ? 'deck' : 'beam'; for (const g of d.levelGroup(L.cell, L.lv)) T.applyDeck(g, on); T.selectLevel(L.cell, L.lv, kind); } });
  }
  if (L && d.isFloor(L.cell, L.lv)) out.push(floorItem(app, L.cell, L.lv));
  if (wood) {
    out.push({ id: 'paint', label: 'Paint', icon: 'paint', children: paints(wood.get(), (id) => T.paintWood(wood, id)) });
    if (panelKey) out.push({ id: 'free', label: 'Free paint', icon: 'brush', run: () => { T.sub.paint = 'brush'; app.selectTool('paint'); } });
  }
  if (panelKey) {
    const p = d.panels.get(panelKey);
    if (p) out.push({ id: 'swap', label: 'Change to', icon: 'swap', children: [['wall', 'Wall'], ['window', 'Window'], ['door', 'Door'], ['open', 'Doorway']].map(([id, n]) => ({ id, label: n, thumb: id, on: p.type === id, run: () => T.changePanel(panelKey, id) })) });
    remove(() => { edit(() => d.panels.delete(panelKey), 'wall'); snd('remove', { volume: 0.6 }); });
  } else if (L && !d.isFloor(L.cell, L.lv)) {
    remove(() => { edit(() => { for (const g of d.levelGroup(L.cell, L.lv)) g.cell.levels = g.cell.levels.filter((l) => l !== g.lv); }, 'beam'); snd('remove', { volume: 0.6 }); });
  } else if (t.kind === 'post' || t.kind === 'frame') {
    const c = cellOf(app, t);
    if (c) {
      out.push({ id: 'uprights', label: 'Rack height', icon: 'height', children: HEIGHTS.map((h) => ({ id: h, label: ftIn(h), on: c.h === h, run: () => { edit(() => { d.setCellHeight(c, h); d.syncGaps(); }, 'bays'); snd('pop', { volume: 0.5 }); } })) });
      out.push({ id: 'shelf', label: 'Add shelf', icon: 'shelf', run: () => { T.sub.beams = 'shelf'; app.selectTool('beams'); } });
      remove(() => { edit(() => { d.removeCell(c.i, c.j); d.syncGaps(); d.props = d.props.filter((p) => p.y < 1 || cellAtPoint(d, p.x, p.z)); }, 'bays'); snd('remove', { volume: 0.6 }); });
      out[out.length - 1].label = 'Remove rack';
    }
  }
  return out;
}

/** Is this a sheet that hangs over the seam between two others? */
function lapped(app, t) {
  const d = app.design, p = d.panels.get((t.id || '').split(':')[1]), s = p && d.faceSlots(p.axis, p.a, p.b).find((q) => q.col === p.col && q.tier === p.tier);
  return !!s && !!s.cover;
}
export function nameOf(app, t) {
  if (!t) return '';
  const b = app.tools.thingBox(t), s = b ? b.getSize(new THREE.Vector3()) : null;
  const it = t.type === 'prop' ? app.decor.items.get(t.id) : null, L = levelOf(app, t);
  if (it && s && it.kind === 'prop') { // measured along its own sides, at full size: it may be turned, or still popping up
    const g = it.group, k = g.scale.clone(), r = g.rotation.y;
    g.scale.set(1, 1, 1); g.rotation.y = 0; g.updateWorldMatrix(true, true);
    new THREE.Box3().setFromObject(g).getSize(s).divideScalar(IN);
    g.scale.copy(k); g.rotation.y = r; g.updateWorldMatrix(true, true);
  }
  let name;
  if (it) name = it.kind === 'string' ? 'String lights' : kindName(it.obj) || (PROP_TYPES[it.obj.type] || {}).name;
  else if (t.type === 'cloth') name = { wrap: 'Rack wrap', curtain: 'Curtain', canopy: 'Ceiling cloth' }[(clothSpot(app.design, t.id) || {}).kind];
  else if (t.kind === 'deck' && s && Math.abs(s.x - 48) < 0.5 && Math.abs(s.z - 48) < 0.5) name = 'Half sheet (4×4, cut)';
  else if (L && app.design.isFloor(L.cell, L.lv)) name = 'Floor';
  else if (L) name = L.lv === L.cell.levels[L.cell.levels.length - 1] && levelTop(L.lv.hole) > 90 ? 'Ceiling' : t.kind === 'deck' ? 'Plywood top' : 'Beam';
  else name = { post: 'Rack upright', frame: 'Rack frame', panel: lapped(app, t) ? 'Wall sheet, lapped over the joint' : 'Wall sheet', door: 'Door' }[t.kind || t.type] || 'Part';
  return { name, size: s ? `${ftIn(s.x, true)} × ${ftIn(s.z, true)} × ${ftIn(s.y, true)}` : '' };
}

import * as THREE from 'three';
import { seenThrough } from './seethrough.js';
import { IN, POST, BEAM_H, levelTop, holeFromTop, maxHole, ftIn, HOLE_PITCH, PLY_T, PAINTS } from './config.js';
import { slotKey, newId } from './design.js';
import { isTea, isRack, frontZ, backZ, pitchOf, lineX, rowMid, rowRange, bayAt, bandOf, cellAtPoint, faceOrigin, allFaces, clothSpots, clothSpot, clothBox, frameOf, turnedBy, TURN, STRAIGHT } from './layout.js';
import { PATTERNS } from './cloth.js';
import { actionsFor, buildingOf, levelOf, surfaceWheel } from './actions.js';
import { extendBuilding, rectOf, groundPlan, standFrame } from './extend.js';
import { KINDS, isSite, isFixed, kindName } from './site.js';
import { dockShift, dockTurn, dockState, trailerParts, raiseFloor, inAnnex, isHeld, settleAnnex, fitSteps } from './dock.js';
import { roomAt, buildingAt, boxOf, fireOk, trailerOk, trailerSpot, trailerOnBay, bayTaken, trailers, parked, trailerRect, listBuildings, contentsOf, clearFor, lineUp, moveBuilding, movedRect, middleOf, carrier, shortest, within, cornersOf, labelOf } from './buildings.js';
import { buildProp, buildString, PROP_TYPES, sizeOf, MAT_SIZE, MAT_T, COUCH_SHAPES } from './furniture.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const COL = { add: '#8fe3a8', remove: '#ff7a6b', edit: '#7fc3ff', warn: '#ffc06b', wall: '#f5d9a8', window: '#9fd8ff', door: '#ffb27a', open: '#ffe08a' };

/** Tools and what each can put down. They are picked from the wheel, never from a toolbar. */
const TOOLS = {
  look: null, create: null, move: null, decks: null, bays: 'add', beams: 'shelf', walls: 'wall', paint: 'sheet', furnish: 'couch', lights: 'string', fabric: 'wrap',
};

const FLOOR_TAG = 'Floor<div class="sub-l">fixed in place</div>';

export class ToolController {
  constructor(app) {
    this.app = app;
    this.tool = 'look';
    this.sub = {};
    for (const [t, s] of Object.entries(TOOLS)) if (s) this.sub[t] = s;
    this.ray = new THREE.Raycaster();
    this._box = new THREE.Box3(); this._hit = new THREE.Vector3();
    this.ndc = new THREE.Vector2();
    this.mouse = { x: 0, y: 0, down: false, button: -1, moved: 0 };
    this.hover = null;
    this.drag = null;
    this.ghostRot = 0;
    this.ghost = null;
    this.ghostType = null;
    this.stringStart = null;
    this.stringSag = 18;
    this.stroke = null;
  }

  get d() { return this.app.design; }
  get PX() { return pitchOf(this.d); }
  /** The middle of a bay in the world, inches. */
  midOf(i, j, y = 0) { const [x, z] = frameOf(this.d, i).out(lineX(this.d, i) + this.PX / 2, rowMid(this.d, j)); return V(x, y, z); }
  /** The mouse ray in inches, as seen from the ground of the building that owns a bay number (see frameOf). */
  ownRays() {
    const o = this.ray.ray.origin.clone().divideScalar(IN), dir = this.ray.ray.direction, seen = new Map();
    return (n) => {
      const k = bandOf(n);
      if (!seen.has(k)) {
        const F = frameOf(this.d, n), p = o.clone(), v = dir.clone();
        if (F.a) { [p.x, p.z] = F.back(o.x, o.z); [v.x, v.z] = F.undir(dir.x, dir.z); }
        seen.set(k, { F, o: p, dir: v });
      }
      return seen.get(k);
    };
  }

  setTool(id) {
    this.cancel();
    if (id !== 'look' && id !== 'paint') this.selected = null;
    this.resetHover();
    this.tool = id;
    this.updateGhost();
    // re-evaluate what is under the (unmoved) cursor so the new tool's preview shows at once
    if (this.mouse.x !== undefined) this.call('move_');
  }
  setSub(id) { this.sub[this.tool] = id; this.cancel(); this.updateGhost(); }
  /** Each tool stores a different hover shape: never let one tool read another's. */
  resetHover() {
    this.over = null; this.lift = null;
    this.hover = null; this.hoverProp = null; this.hoverRug = false; this.pressProp = null; this.drag = null;
    this.app.ui.tag(null);
  }
  /** Run a tool handler; a bug in one tool must never take down the render loop (that froze the whole app). */
  call(prefix, arg, name = this.tool) {
    const fn = this[prefix + name];
    if (!fn) return undefined;
    try { return fn.call(this, arg); } catch (err) {
      const msg = prefix + name + ': ' + err.message;
      if (msg !== this._lastErr) { console.error('[tools]', msg, err); this._lastErr = msg; }
      this.resetHover(); this.stroke = null;
      this.app.controls.enabled = true;
      return undefined;
    }
  }
  currentSub() { return this.sub[this.tool]; }

  cancel() {
    if (this.moving) this.dropMove(false);
    this.drag = null;
    this.active = null; this.addScrolled = false;
    this.matStroke = null;
    this.stringStart = null;
    this.stroke = null;
    if (this.carry) { this.d.props.push(this.carry); this.carry = null; this.d.undoStack.pop(); this.updateGhost(); this.app.decor.rebuild(); }
    this.grip = null; this.carryFloor = undefined; this.panelDrag = null;
    if (this.press) { this.press = null; this.mouse.down = false; this.app.controls.enabled = true; this.app.renderer.domElement.style.cursor = ''; }
    this.app.ui.tag(null);
  }

  // ------------------------------------------------------------------ input plumbing
  setRay(e) {
    const r = this.app.renderer.domElement.getBoundingClientRect();
    this.ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    this.ray.setFromCamera(this.ndc, this.app.camera);
    this.mouse.x = e.clientX; this.mouse.y = e.clientY;
  }
  /** Ray hit on the y=0 ground plane, in inches. */
  ground() {
    const o = this.ray.ray.origin, d = this.ray.ray.direction;
    if (Math.abs(d.y) < 1e-5) return null;
    const t = -o.y / d.y;
    if (t < 0) return null;
    return V((o.x + d.x * t) / IN, 0, (o.z + d.z * t) / IN);
  }
  /** Ray hits, minus the ceiling you are looking through. */
  hits(objs) { return this.ray.intersectObjects(objs, false).filter((h) => !seenThrough(h, this.app.camera)); }
  pickStructure() {
    const hits = this.hits(this.app.builder.pickables());
    for (const h of hits) {
      const pick = h.object.userData.pick;
      const ref = pick ? pick(h.faceIndex) : null;
      if (ref) return { ref, el: this.app.builder.keyAt(h.object, h.faceIndex), point: h.point.clone().divideScalar(IN), normal: h.face ? h.face.normal.clone().transformDirection(h.object.matrixWorld) : V(0, 1, 0), dist: h.distance };
    }
    return null;
  }
  pickProp() {
    const hits = this.ray.intersectObjects(this.app.decor.pickables(), true);
    for (const h of hits) {
      let o = h.object;
      if (!o.visible || (o.geometry.attributes.aOut && seenThrough(h, this.app.camera))) continue; // a roof that is off, a wall you look through
      while (o && !o.userData.propId) o = o.parent;
      if (o) return { id: o.userData.propId, dist: h.distance, door: h.object.userData.trailerDoor, point: h.point.clone().divideScalar(IN), up: h.face ? h.face.normal.clone().transformDirection(h.object.matrixWorld).y : 0 };
    }
    // small pieces are mostly gaps between legs: anywhere inside their outline counts
    let best = null;
    for (const [id, it] of this.app.decor.items) {
      const t = it.kind === 'prop' && it.group.visible && PROP_TYPES[it.obj.type];
      if (!t || t.w > 30 || t.d > 30) continue;
      const p = this.ray.ray.intersectBox(this._box.setFromObject(it.group), this._hit);
      const dist = p && p.distanceTo(this.ray.ray.origin);
      if (p && (!best || dist < best.dist)) best = { id, dist, point: p.clone().divideScalar(IN) };
    }
    return best;
  }
  /** Floor surface (deck tops or ground) under the cursor, inches. */
  surface() {
    const objs = [...this.app.builder.pickables(), ...this.app.decor.floors(), this.app.world.ground];
    const hits = this.hits(objs);
    for (const h of hits) {
      if (!h.face) continue;
      const n = h.face.normal.clone().transformDirection(h.object.matrixWorld);
      if (n.y > 0.6) return { p: h.point.clone().divideScalar(IN), n, hit: h };
    }
    const g = this.ground();
    return g ? { p: g, n: V(0, 1, 0) } : null;
  }

  pointerDown(e) {
    this.setRay(e);
    this.mouse.down = true; this.mouse.button = e.button; this.mouse.moved = 0;
    this.mouse.sx = e.clientX; this.mouse.sy = e.clientY;
    this.second = e.button === 2 && !e.altKey ? { x: e.clientX, y: e.clientY } : null;
    if (e.button !== 0 || e.altKey) { this.mouse.down = false; return; } // Alt+click belongs to the camera
    try { this.app.renderer.domElement.setPointerCapture(e.pointerId); } catch (err) { /* synthetic events */ }
    const press = this.pressFor(e);
    // refresh hover at the exact press position (touch / pen / teleporting cursors)
    this.call('move_', e);
    if (press.stroke) this.call('down_', e); // everything else waits: it may turn out to be a drag
  }
  /**
   * One rule for the left button in every tool: click = use the tool, drag a thing = move it, drag anywhere else =
   * rotate the view, Shift + drag = sweep the tool over many bays / sheets / mats.
   */
  pressFor(e) {
    if (this.press && this.press.e === e) return this.press;
    this.setRay(e);
    const sweeps = ['bays', 'decks', 'walls', 'paint', 'fabric'].includes(this.tool) || (this.tool === 'furnish' && this.currentSub() === 'mat');
    const stroke = (!!e.shiftKey && sweeps && !this.brushing()) || (this.brushing() && !!this.wallAt());
    return (this.press = { e, stroke, grab: stroke ? null : this.grabAt(), lit: this.tool === 'look' && !stroke ? this.levelUnder() : null, mode: stroke ? 'stroke' : 'click' });
  }
  /** Asked by the camera on every plain left press. */
  leftOrbits(e) { const p = this.pressFor(e); return !p.stroke && !p.grab && !p.lit; }

  pointerMove(e) {
    this.setRay(e);
    const m = this.mouse, p = this.press;
    if (m.down) m.moved = Math.max(m.moved, Math.hypot(e.clientX - m.sx, e.clientY - m.sy));
    if (m.down && p && p.lit && !p.grab) return; // a press on a lit-up roof or beam is always a click, however much the hand moves
    if (m.down && p && p.mode === 'click' && m.moved > 5) {
      p.mode = p.grab ? 'grab' : 'orbit';
      if (p.grab) this.startGrab(p.grab);
      if (this.ghost && !this.carry) this.ghost.visible = false;
    }
    if (m.down && p && p.mode === 'orbit') return; // the camera has it
    if (m.down && p && p.mode === 'grab') { this.moveGrab(); return; }
    this.call('move_', e);
    if (!e.buttons) this.app.renderer.domElement.style.cursor = this.grabAt() ? 'var(--cur-open)' : this.tool === 'look' && (this.over || this.thingIsDoor()) ? 'var(--cur-point)' : '';
  }
  /** A right click, as opposed to a right drag: what is the building under it made of? */
  materials(e) {
    const t = this.thingAtCursor(), p = t && t.type === 'prop' ? this.d.props.find((q) => q.id === t.id) : null, g = !t && this.ground();
    let cell = p ? cellAtPoint(this.d, p.x, p.z) : t ? this.app.cellOf(t) : g && cellAtPoint(this.d, g.x, g.z);
    if (!cell && t && !p) { // a post or a cloth at the very edge: the bay right beside it
      const h = this.app.controls.pickPoint(this.ray);
      for (const [x, z] of h ? [[0, 0], [8, 0], [-8, 0], [0, 8], [0, -8], [8, 8], [-8, -8], [8, -8], [-8, 8]] : []) cell = cell || cellAtPoint(this.d, h.x / IN + x, h.z / IN + z);
    }
    if (cell) this.app.materials.show(cell, e.clientX, e.clientY);
    else if (p && isSite(p)) this.app.toast(`${kindName(p) || 'This'} has no count: only rack buildings do`);
  }
  pointerUp(e) {
    this.setRay(e);
    const wasDown = this.mouse.down, p = this.press;
    this.mouse.down = false;
    if (e.button === 2 && this.second && Math.hypot(e.clientX - this.second.x, e.clientY - this.second.y) < 4) this.materials(e);
    if (e.button === 2) this.second = null;
    if (e.button !== 0 || !wasDown) return;
    this.press = null;
    if (p && p.mode === 'grab') { this.moveGrab(); this.endGrab(); this.hover = null; this.call('move_', e); return; } // drop the grab's hover: other tools can't read it
    if (p && p.mode === 'orbit') { this.call('move_', e); return; }
    this.mouse.down = true; this.call('move_', e);
    if (!p || p.mode === 'click') this.call('down_', e);
    this.mouse.down = false;
    this.pressed = p && p.lit;
    this.call('up_', e);
    this.pressed = null;
  }

  // ------------------------------------------------------------------ grabbing things (any tool)
  thingIsDoor() { const s = this.pickStructure(); return !!s && s.ref.kind === 'door'; }
  /**
   * The movable thing under the cursor. Furniture can be grabbed with every tool. Beams, decks and sheets fill most of
   * the view, so they are grabbed with their own tool, or in Look once they have been clicked.
   */
  grabAt() {
    if (this.tool === 'create' || this.tool === 'move') return null;
    try {
      const held = this.lifting() && this.levelUnder(); // while its height is being set, all of it is a handle
      if (held && this.sameLevel(held, this.lift)) return { kind: 'level', cell: held.cell, lv: held.lv, point: held.point };
      const s = this.pickStructure(), pp = this.pickProp();
      const glass = s && s.ref.kind === 'panel' && (this.d.panels.get(s.ref.key) || {}).type === 'window';
      if (pp && (!s || glass || pp.dist <= s.dist)) {
        const q = this.d.props.find((r) => r.id === pp.id); // string lights stay put
        if (q && isSite(q) && (isFixed(q) || isHeld(this.d, q) || !(this.selected && this.selected.id === q.id))) return null; // it fills the view: click it first, then drag
        return q ? { kind: 'prop', id: pp.id, point: pp.point } : null;
      }
      if (!s) return null;
      const k = s.ref.kind;
      const picked = () => { const t = this.selected && this.thingAtCursor(); return !!t && t.id === this.selected.id; };
      if (k === 'beam' || k === 'deck') {
        const mine = (this.tool === 'beams' && this.currentSub() !== 'remove') || this.tool === 'decks';
        const L = (mine || (this.tool === 'look' && picked())) && this.levelFromRef(s.ref);
        return L && !this.d.isFloor(L.cell, L.lv) ? { kind: 'level', cell: L.cell, lv: L.lv, point: s.point } : null;
      }
      if (k === 'panel' || k === 'door') {
        const mine = this.tool === 'walls' && this.currentSub() !== 'remove';
        return (mine || (this.tool === 'look' && picked())) && this.d.panels.has(s.ref.key) ? { kind: 'panel', key: s.ref.key } : null;
      }
    } catch (err) { console.error('[tools] grab', err); }
    return null;
  }
  startGrab(g) {
    this.app.controls.enabled = false;
    this.app.renderer.domElement.style.cursor = 'var(--cur-fist)';
    this.active = null;
    this.hover = null; this.hoverProp = null; this.hoverRug = false;
    if (g.kind === 'level') {
      this.d.checkpoint();
      this.drag = { kind: 'beam', cell: g.cell, lv: g.lv, startHole: g.lv.hole, anchor: g.point.clone(), grabOffset: g.point.y - levelTop(g.lv.hole) };
      this.app.audio.play('pop', { volume: 0.30, rate: 0.8 });
    } else if (g.kind === 'panel') {
      this.panelDrag = { key: g.key, panel: this.d.panels.get(g.key), to: null };
      this.app.audio.play('select', { volume: 0.5 });
    } else {
      const idx = this.d.props.findIndex((q) => q.id === g.id);
      if (idx < 0) return;
      this.d.checkpoint();
      const c = (this.carry = this.d.props.splice(idx, 1)[0]);
      this.grip = { h: g.point.y - c.y, dx: c.x - g.point.x, dz: c.z - g.point.z }; // keep hold of the spot that was pressed
      this.ghostRot = c.rot;
      this.app.decor.rebuild();
      this.updateGhost();
      this.app.audio.play('select', { volume: 0.5 });
    }
  }
  moveGrab() {
    if (this.drag && this.drag.kind === 'beam') this.dragLevel();
    else if (this.panelDrag) {
      const h = this.slotAtRay(), D = this.panelDrag;
      if (!h) { D.to = null; return; }
      const f = h.face, there = this.d.getPanel(f.axis, f.a, f.b, h.slot.col, h.slot.tier);
      const own = h.key === D.key;
      const needsRoom = D.panel.type === 'door' || D.panel.type === 'open';
      const conf = !own && !there && needsRoom ? this.d.doorConflicts(f.axis, f.a, f.b, h.slot.tier, h.slot.col) : { ok: true, remove: [] };
      const why = own ? '' : there ? 'there is already a sheet here' : !conf.ok ? conf.reason : conf.remove.length ? 'beams are in the way here' : '';
      D.to = { h, own, why };
    } else if (this.carry) {
      const p = this.carryAt();
      this.hover = p ? { point: p } : null;
      this.checkFire(this.carry.type, p);
      if (this.ghost) { this.ghost.visible = !!p; if (p) { this.ghost.position.copy(p); this.ghost.rotation.y = this.carry.type === 'mat' ? p.turn : this.ghostRot; } }
    }
  }
  endGrab() {
    this.app.controls.enabled = true;
    this.app.renderer.domElement.style.cursor = '';
    if (this.drag) this.up_beams();
    else if (this.panelDrag) {
      const { key, panel: q, to } = this.panelDrag;
      this.panelDrag = null;
      if (!to || to.own) return;
      if (to.why) { this.app.toast('Can’t put it there: ' + to.why); this.app.audio.play('error', { volume: 0.4 }); return; }
      const f = to.h.face, s = to.h.slot;
      this.d.checkpoint();
      this.d.panels.delete(key);
      this.d.setPanel(f.axis, f.a, f.b, s.col, s.tier, { type: q.type, side: to.h.side, paint: q.paint });
      this.d.moveMural(key, slotKey(f.axis, f.a, f.b, s.col, s.tier), q.side !== to.h.side);
      this.selected = null;
      this.app.edited('wall', { noCheckpoint: true });
      this.app.audio.play(q.type === 'window' ? 'glass' : 'wood', { volume: 0.7 });
      this.puffAtSlot(to.h, '#e8cfa6');
    } else if (this.carry) this.dropCarry();
  }
  /** Where the carried item goes: it follows the cursor by the spot you grabbed, on the floor or deck it is over. */
  carryAt() {
    const g = this.grip;
    if (!g || this.carry.type === 'mat') return this.placeAt();
    const o = this.ray.ray.origin.clone().divideScalar(IN), dir = this.ray.ray.direction;
    const over = (floor) => {
      const t = (floor + g.h - o.y) / dir.y;
      return dir.y < -0.02 && t > 0 && t < 6000 ? V(o.x + dir.x * t + g.dx, floor, o.z + dir.z * t + g.dz) : null;
    };
    const floorUnder = (p) => {
      this._down = this._down || new THREE.Raycaster();
      this._down.set(V(p.x, p.y + 8, p.z).multiplyScalar(IN), V(0, -1, 0));
      const h = this._down.intersectObjects([...this.app.builder.pickables(), ...this.app.decor.floors(), this.app.world.ground], false)[0];
      return h ? Math.max(0, h.point.y / IN) : null;
    };
    const base = this.carryFloor ?? this.carry.y;
    let p = over(base), y = p && floorUnder(p);
    if (!p || y === null || Math.abs(y - base) > 4) { // off the edge: use whatever floor the cursor points at
      const s = this.surface();
      p = (s && over(Math.max(0, s.p.y))) || p;
      if (!p) return null;
      y = floorUnder(p);
      this.carryFloor = p.y = y !== null && Math.abs(y - p.y) < 8 ? y : p.y;
    }
    return this.snapTo(p, this.snapStep());
  }
  dropCarry() {
    let p = this.hover && this.hover.point;
    if (p && this.tooClose) { this.refuseFire(this.carry.type); p = null; } // it goes back where it was
    if (p) Object.assign(this.carry, { x: p.x, y: p.y, z: p.z, rot: this.carry.type === 'mat' ? p.turn : this.ghostRot });
    this.d.props.push(this.carry);
    const type = this.carry.type;
    this.carry = null; this.grip = null; this.carryFloor = undefined;
    this.updateGhost();
    this.app.edited('prop', { noCheckpoint: true });
    this.app.audio.play(['couch', 'armchair', 'rug', 'stool', 'floorchair', 'zafu', 'mat'].includes(type) ? 'cloth' : 'wood', { volume: 0.7 });
    if (p) this.app.decor.puff(p.clone().multiplyScalar(IN), 6, '#d9b48c', 0.8);
  }
  frame_grab(o) {
    if (this.carry) { this.frame_furnish(o); return; }
    if (this.drag) { this.frame_beams(o); return; }
    const to = this.panelDrag && this.panelDrag.to;
    if (!to) { this.app.ui.tag(null); return; }
    this.slotBox(o, to.h, to.why ? COL.remove : COL.edit, 0.35);
    this.app.ui.tag(`${to.own ? 'Drag to another opening' : to.why ? 'Won’t fit' : 'Move here'}${to.why ? `<div class="sub-l">${to.why}</div>` : ''}`, this.mouse);
  }
  keyDown(e) {
    const k = e.key.toLowerCase();
    if (k === 'escape') {
      if (!this.selected && this.tool === 'look') return false; // nothing to let go of
      this.cancel(); this.selected = null;
      if (this.tool !== 'look') this.app.selectTool('look'); else this.app.ui.renderBar();
      return true;
    }
    if (this.moving && (k === 'enter' || k.startsWith('arrow'))) {
      if (k === 'enter') { this.mouse.moved = 0; this.up_move(); return true; }
      const n = e.shiftKey ? 1 : 12, [x, z] = this.moving.at, dx = k === 'arrowleft' ? -n : k === 'arrowright' ? n : 0, dz = k === 'arrowup' ? -n : k === 'arrowdown' ? n : 0;
      this.moving.nudged = true;
      this.slideTo(x + dx, z + dz, true);
      return true;
    }
    if (this.moving && k === 'r') { this.turnMove(e.shiftKey ? -3 : 3); return true; }
    if (this.tool === 'look' && this.selected) {
      const id = k === 'delete' || k === 'backspace' || k === 'x' ? 'remove' : k === 'r' ? 'rotate' : k === 'arrowup' ? 'raise' : k === 'arrowdown' ? 'lower' : null;
      const a = id && actionsFor(this.app, this.selected).find((q) => q.id === id);
      if (a && !a.off) { a.run(); this.app.ui.renderBar(); return true; }
    }
    if (k === 'r' && this.carry) { this.spinCarry(((e.shiftKey ? -1 : 1) * Math.PI) / 4); return true; }
    if (k === 'r' && (this.tool === 'furnish' || this.tool === 'lights' || this.carry)) {
      this.ghostRot += (e.shiftKey ? -1 : 1) * Math.PI / (this.itemType() === 'trailer' ? 12 : 8);
      this.app.audio.play('click', { volume: 0.4 });
      return true;
    }
    if ((k === 'delete' || k === 'backspace' || k === 'x') && (this.tool === 'furnish' || this.tool === 'lights' || this.tool === 'look')) {
      const pp = this.pickProp();
      if (pp && !isSite(this.d.props.find((q) => q.id === pp.id) || {})) { this.removeProp(pp.id); return true; } // trailers have to be clicked first
    }
    if ((k === 'delete' || k === 'backspace' || k === 'x') && this.tool === 'fabric' && this.hover && this.hover.sp && this.d.cloths.has(this.hover.sp.key)) {
      this.d.checkpoint();
      this.takeDown(this.hover.sp.key);
      return true;
    }
    if ((k === 'arrowup' || k === 'arrowdown') && this.tool === 'beams' && this.hover && this.hover.level) {
      const { cell, lv } = this.hover.level;
      this.d.checkpoint();
      if (this.moveLevel(cell, lv, lv.hole + (k === 'arrowup' ? 1 : -1))) this.app.edited('beam', { noPop: true });
      return true;
    }
    return false;
  }
  /** Everyday heights, measured from the finished floor of this rack. */
  floorOf(cell) {
    const lv = cell.levels[0];
    return lv && lv.deck && (lv.hole <= 6 || lv.raised) ? this.d.surface(cell, lv) : 0;
  }
  heightPresets(cell) {
    const floor = this.floorOf(cell);
    return [
      { name: 'Desk height', hole: holeFromTop(floor + 30 - PLY_T) },                 // work surface 30″ up
      { name: 'Standing desk', hole: holeFromTop(floor + 42 - PLY_T) },               // 42″ up
      { name: '8′ ceiling', hole: Math.ceil((floor + 96 + BEAM_H - levelTop(0)) / HOLE_PITCH) }, // at least 8′ clear under the beam
    ].filter((p) => p.hole >= 0 && p.hole <= maxHole(cell.h));
  }
  /** Would plywood on this level be a lone 12′ rack top (one full sheet + one 4×4 half sheet)? */
  needsHalf(cell, hole) {
    if (!isTea(this.d) || !isRack(this.d, cell.j) || this.d.span !== 144) return false;
    return ![-1, 1].some((k) => { const c = this.d.getCell(cell.i, cell.j + k); return c && c.levels.some((l) => l.hole === hole && l.deck && l.front && l.back); });
  }
  halfToast() { this.app.toast('This 12′ top needs a half sheet: one full 4×8 plus one 4×4.'); }
  heightNote(cell, hole) {
    const p = this.heightPresets(cell).find((q) => q.hole === hole), floor = this.floorOf(cell), top = levelTop(hole);
    return `${p ? `<b>${p.name}</b> · ` : ''}shelf surface ${ftIn(this.d.surface(cell, { hole }) - floor, true)} · ${ftIn(top - BEAM_H - floor, true)} clear below`;
  }
  roomFor(cell, hole) { return hole >= 0 && hole <= maxHole(cell.h) && !cell.levels.some((l) => Math.abs(l.hole - hole) < 3); }
  /** Height the next beam pair is offered at: the last one used, or desk height; steps aside if that is taken. */
  offerHole(cell) {
    const presets = this.heightPresets(cell).map((p) => p.hole);
    const want = Math.min(maxHole(cell.h), this.addHole ?? presets[0] ?? 12);
    if (this.addScrolled || this.roomFor(cell, want)) return want;
    const free = presets.find((h) => this.roomFor(cell, h));
    if (free !== undefined) return free;
    for (let k = 1; k < 120; k++) for (const h of [want + k, want - k]) if (this.roomFor(cell, h)) return h;
    return want;
  }
  /** Panel buttons: move the pair in hand to a preset, or use it for the next one placed. */
  usePreset(i) {
    const cell = this.active ? this.active.cell : [...this.d.cells.values()][0];
    const p = cell && this.heightPresets(cell)[i];
    if (!p) { this.app.toast('These uprights are too short for that height.'); return; }
    if (this.active) {
      if (!this.active.saved) { this.d.checkpoint(); this.active.saved = true; }
      if (this.moveLevel(cell, this.active.lv, p.hole)) this.app.edited('beam', { noPop: true, noCheckpoint: true });
    }
    this.addHole = p.hole; this.addScrolled = false;
    this.app.toast(`${p.name}: hole #${p.hole + 1}`);
  }
  /** Scroll over a rack: raise / lower the beams being placed, or the pair just placed or clicked. */
  wheelBeams(e) {
    const sub = this.currentSub();
    if (this.drag || sub === 'remove') return false;
    const target = this.addTarget();
    const act = this.active && target && target.cell === this.active.cell && this.active.cell.levels.includes(this.active.lv) ? this.active : null;
    const adding = !act && (sub === 'add' || sub === 'shelf') && this.hover && this.hover.addCell;
    if (!act && !adding) return false;
    const delta = e.deltaY || e.deltaX;
    this._wheelAcc = (Math.sign(this._wheelAcc || 0) === Math.sign(delta) ? this._wheelAcc : 0) + delta;
    if (Math.abs(this._wheelAcc) < 40) return true; // trackpads send many tiny steps
    this._wheelAcc = 0;
    const dir = delta < 0 ? 1 : -1;
    const cell = act ? act.cell : this.hover.addCell, from = act ? act.lv.hole : this.hover.hole;
    const presets = this.heightPresets(cell).map((p) => p.hole);
    let to = from + dir;
    if (e.shiftKey) {
      const next = presets.filter((h) => (dir > 0 ? h > from : h < from));
      if (!next.length) return true;
      to = dir > 0 ? Math.min(...next) : Math.max(...next);
    } else if (presets.includes(from) && this._detent) { this._detent = false; return true; } // a soft catch at each preset
    if (act) {
      if (!act.saved) { this.d.checkpoint(); act.saved = true; }
      if (this.moveLevel(cell, act.lv, to)) this.app.edited('beam', { noPop: true, noCheckpoint: true });
      to = act.lv.hole;
      this.addHole = to;
    } else {
      to = Math.max(0, Math.min(maxHole(cell.h), to));
      this.addHole = to; this.addScrolled = true;
      this.hover.hole = to;
      this.app.audio.play('click', { volume: 0.35, rate: 0.8 + (to / maxHole(cell.h)) * 0.6, pitch: 0.02, throttle: 0.02 });
    }
    this._detent = to !== from && presets.includes(to);
    if (this._detent) this.app.audio.play('select', { volume: 0.3 });
    return true;
  }
  wheel(e) {
    if (this.moving) { const n = this.notch(e); if (n) this.turnMove(n); return true; }
    if (this.tool === 'look' && !this.drag && !this.carry && this.lifting()) { this.wheelLift(e); return true; }
    const P = this.press;
    if (this.mouse.down && P && P.mode === 'click' && P.grab && P.grab.kind === 'prop') { P.mode = 'grab'; this.startGrab(P.grab); } // held but not moved yet
    if (this.carry) { this.turnCarry(e); return true; }
    if (this.tool === 'beams' && this.wheelBeams(e)) return true;
    if (e.shiftKey && this.tool === 'lights' && this.stringStart) {
      this.stringSag = Math.max(0, Math.min(60, this.stringSag + (e.deltaY > 0 ? 2 : -2)));
      return true;
    }
    if (e.shiftKey && (this.tool === 'furnish' || this.tool === 'lights')) {
      this.ghostRot += (e.deltaY > 0 ? 1 : -1) * Math.PI / (this.itemType() === 'trailer' ? 12 : 16);
      return true;
    }
    if (this.drag && this.drag.kind === 'beam') {
      const { cell, lv } = this.drag;
      this.moveLevel(cell, lv, lv.hole + (e.deltaY < 0 ? 1 : -1));
      this.app.edited('beam', { noPop: true, noCheckpoint: true });
      return true;
    }
    return false;
  }

  // ------------------------------------------------------------------ CREATE (the building panel is open)
  up_create() { if (this.mouse.moved <= 5) { const s = this.surface(); this.app.creator.click(s && s.p); } }
  frame_create(o) { this.app.ui.tag(null); this.app.creator.frame(o); }

  // ------------------------------------------------------------------ MOVE (a whole building)
  /** Pick a building up. It glides over until its middle is under the mouse, and follows; a click sets it down. */
  startMove(cells, now = false) {
    const app = this.app, d = this.d;
    if (inAnnex(d, cells[0])) { app.toast(`The ${labelOf(d, cells)} stays joined to the Mesa. Click its floor and pick Size, or extend it`); return; }
    app.selectTool('move', true);
    const mine = new Set(cells), has = (i, j) => mine.has(d.getCell(i, j)), face = (key) => { const [axis, a, b] = key.split('|'); return d.faceCells(axis, +a, +b).some((c) => c && mine.has(c)); };
    const things = contentsOf(d, cells), ids = new Set([...things.props, ...things.strings].map((p) => p.id)), parts = [];
    parts.push(app.builder.lift((ref) => (ref.key ? face(ref.key) : ref.ci !== undefined ? has(ref.ci, ref.j) || has(ref.ci - 1, ref.j) : has(ref.i, ref.j))));
    for (const [id, it] of app.decor.items) if (ids.has(id)) parts.push(it.group);
    for (const [key, it] of app.cloth.items) { const [kind, a, j] = key.split('|'); if (has(+a, +j) || ('wg'.includes(kind) && has(+a - 1, +j))) parts.push(it.group); }
    for (const [key, it] of app.mural.items) if (face(key)) parts.push(it.mesh);
    this.moving = { cells, mine, things, own: new Set(things.props), rect: boxOf(d, cells), mid: middleOf(boxOf(d, cells)), at: [0, 0], raw: [0, 0], n: 0, off: [0, 0], turn: 0, steps: 0, lean: 0, show: [0, 0, 0], why: null, parts: parts.map((o) => ({ o, p: o.position.clone(), q: o.quaternion.clone() })) };
    app.audio.play('pop', { volume: 0.35, rate: 0.7 });
    app.ui.renderBar();
    if (now) this.move_move();
  }
  move_move() {
    const M = this.moving, g = this.ground();
    if (!M || !g || Math.hypot(g.x, g.z) > 6000) return;
    const x = g.x - M.mid.x, z = g.z - M.mid.z;
    if (M.nudged) { M.nudged = false; M.off = [M.raw[0] - x, M.raw[1] - z]; return; } // placed with the arrow keys: go on from there
    this.slideTo(x + M.off[0], z + M.off[1]);
  }
  slideTo(x, z, exact = false) {
    const M = this.moving, lim = this.d.site ? 4200 : 3000, hold = (v, c) => Math.max(-lim - c, Math.min(lim - c, v));
    x = hold(x, M.mid.x); z = hold(z, M.mid.z);
    M.raw = [x, z]; M.led = true;
    if (!exact) { // beside a trailer or a building that stands at an odd angle: turn square to it
      const plain = Math.round(M.n - (M.lean || 0)), n = (plain + 24) % 24;
      M.lean = this.app.keys.shift ? 0 : dockTurn(this.d, movedRect(this.d, M.cells, x, z, n)) / TURN;
      M.n = n + M.lean; M.turn = M.steps + M.lean;
    }
    const dock = !exact && !this.app.keys.shift && dockShift(this.d, movedRect(this.d, M.cells, x, z, M.n));
    if (dock) { this.standAt(x + dock[0], z + dock[1], M.n); return; }
    const [ax, az] = lineUp(this.d, movedRect(this.d, M.cells, x, z, M.n), M.mine, this.app.keys.shift ? 1 : 12), home = (v) => !M.n && Math.abs(v) < 6;
    this.standAt(exact ? x : home(x) ? 0 : x + ax, exact ? z : home(z) ? 0 : z + az, M.n);
  }
  /** Scroll: 15° a notch, around its middle. */
  turnMove(n) {
    const M = this.moving;
    M.steps += n; M.turn = M.steps + (M.lean || 0);
    this.standAt(M.at[0], M.at[1], (((M.n + n) % 24) + 24) % 24);
    if (M.led && !M.nudged) this.slideTo(...M.raw);
    this.app.audio.play('click', { volume: 0.3 });
  }
  standAt(dx, dz, n) {
    const M = this.moving;
    if (dx === M.at[0] && dz === M.at[1] && n === M.stood) return;
    M.stood = n;
    M.at = [dx, dz]; M.n = n; M.rect = movedRect(this.d, M.cells, dx, dz, n);
    M.why = dx || dz || n ? this.moveBlocked(M, dx, dz) : null;
    this.app.audio.play('hover', { volume: 0.16, pitch: 0.1, throttle: 0.06 });
  }
  /** What is seen eases towards where the building will stand. */
  glide() {
    const M = this.moving, to = [...M.at, M.turn], now = performance.now(), k = 1 - Math.exp(-Math.min(0.1, (now - (M.t || now - 16)) / 1000) * 13);
    M.t = now;
    if (to.every((v, i) => v === M.show[i])) return;
    const near = Math.hypot(to[0] - M.show[0], to[1] - M.show[1]) < 0.15 && Math.abs(to[2] - M.show[2]) < 0.01;
    M.show = near ? to : M.show.map((v, i) => v + (to[i] - v) * k);
    const [dx, dz, n] = M.show, f = turnedBy(M.mid.x, M.mid.z, n * TURN), spin = new THREE.Quaternion().setFromAxisAngle(V(0, 1, 0), n * TURN);
    for (const { o, p, q } of M.parts) { const [x, z] = f.out(p.x, p.z); o.position.x = x + dx; o.position.z = z + dz; o.quaternion.copy(q).premultiply(spin); }
    this.app.decor.collectEmitters();
  }
  moveBlocked(M, dx, dz) {
    const d = this.d, r = M.rect, why = clearFor(d, r, M.mine, M.own, { dock: true });
    if (why) return why;
    if (d.props.some((p) => p.y < 1 && !isSite(p) && !M.own.has(p) && within(r, p.x, p.z))) return 'something stands on the ground here';
    // the fire out front comes along, and needs its own room
    const rest = { cells: new Map([...d.cells].filter(([, c]) => !M.mine.has(c))), props: d.props, plots: d.plots, layout: d.layout, span: d.span, depth: d.depth };
    if (M.things.props.some((p) => p.type === 'firepit' && !fireOk(rest, ...carrier(M.mid, M.n, dx, dz)(p.x, p.z), p.y))) return 'its fire pit would be too close to something';
    return null;
  }
  up_move() {
    if (!this.moving || this.mouse.moved > 5) return;
    if (this.moving.why) { this.app.toast(`Can’t stand here: ${this.moving.why}`); this.app.audio.play('error', { volume: 0.4 }); return; }
    this.dropMove(true);
    this.app.selectTool('look', true);
  }
  /** Set it down where it is, or put it back where it was. */
  dropMove(keep) {
    const M = this.moving, app = this.app, [dx, dz] = M.at;
    this.moving = null;
    for (const { o, p, q } of M.parts) { o.position.x = p.x; o.position.z = p.z; o.quaternion.copy(q); }
    const moved = keep && (dx || dz || M.n);
    if (moved) { this.d.checkpoint(); moveBuilding(this.d, M.cells, dx, dz, M.n); }
    app.builder.noPop = true; app.builder.rebuild(); app.builder.noPop = false;
    if (!moved) { app.decor.collectEmitters(); return; }
    app.cloth.rebuild(true);
    app.edited('bays', { noCheckpoint: true, noPop: true });
    for (const [x, z] of cornersOf(M.rect)) app.decor.puff(V(x * IN, 0.1, z * IN), 7, '#c98a62', 1.8);
    app.audio.play('wood', { volume: 0.6, rate: 0.7 });
    if (trailers(this.d).some((p) => dockState(this.d, p).steps.some((h) => h > 0 && h < 20))) app.toast('Connected at the Mesa’s door. Click the floor and pick Floor height to raise it level');
  }
  /** Bring the whole floor of a building to another height. */
  setFloor(cell, hole) {
    const d = this.d, app = this.app, cells = buildingAt(d, cell.i, cell.j);
    d.checkpoint();
    const inside = contentsOf(d, cells), why = raiseFloor(d, cells, hole, inside);
    if (why) { d.load(d.undoStack.pop(), true); this.selected = null; app.edited('beam', { noCheckpoint: true, noPop: true }); app.toast(`Can’t set the floor there: ${why}`); app.audio.play('error', { volume: 0.4 }); return; }
    if (inAnnex(d, cell)) settleAnnex(d); else fitSteps(d, cells, true);
    this.selected = null;
    app.edited('beam', { noCheckpoint: true, noPop: true });
    app.audio.play('wood', { volume: 0.6, rate: 0.8 });
    if (inside.doors) app.toast('Doorways crossed by a shelf were closed');
    app.ui.renderBar();
  }
  frame_move(o) {
    const M = this.moving;
    if (!M) { this.app.ui.tag(null); return; }
    this.glide();
    const r = M.rect, c = M.why ? '#ff7a6b' : '#8fe3a8';
    o.at(r.f).box(V(r.x0 - 3, 0, r.z0 - 3), V(r.x1 + 3, 2, r.z1 + 3), c, 0.3);
    o.at();
    // how far to the nearest neighbour on each axis, where they face each other
    let near = null;
    for (const q of [...parked(this.d).filter((p) => Math.hypot(p.x - (r.x0 + r.x1) / 2, p.z - (r.z0 + r.z1) / 2) < 1400).flatMap(trailerParts), ...listBuildings(this.d).filter((b) => !M.mine.has(b[0])).map((b) => boxOf(this.d, b))]) {
      if (r.f.a || (q.f && q.f.a)) { // at an angle: the shortest way across
        const s = shortest(r, q);
        if (!M.why && s.far > 0.5 && !(near && s.far >= near.far)) near = { far: s.far, a: V(s.a[0], 0, s.a[1]), b: V(s.b[0], 0, s.b[1]) };
        continue;
      }
      const gx = Math.max(q.x0 - r.x1, r.x0 - q.x1), gz = Math.max(q.z0 - r.z1, r.z0 - q.z1), far = Math.max(gx, gz);
      if (far <= 0 || (gx > 0 && gz > 0) || (near && far >= near.far)) continue;
      const mx = (Math.max(q.x0, r.x0) + Math.min(q.x1, r.x1)) / 2, mz = (Math.max(q.z0, r.z0) + Math.min(q.z1, r.z1)) / 2;
      near = { far, a: gx > gz ? V(Math.min(q.x1, r.x1), 0, mz) : V(mx, 0, Math.min(q.z1, r.z1)), b: gx > gz ? V(Math.max(q.x0, r.x0), 0, mz) : V(mx, 0, Math.max(q.z0, r.z0)) };
    }
    if (near) o.dim(near.a, near.b, ftIn(near.far), V(0, 0, 0));
    const how = [M.at[0] || M.at[1] ? `moved ${ftIn(Math.hypot(...M.at))}` : '', M.n ? `turned ${Math.round((M.n > 12 ? M.n - 24 : M.n) * 15)}°` : '', !M.n && !M.at[0] && !M.at[1] ? 'scroll to turn it' : ''].filter(Boolean).join(' · ');
    this.app.ui.tag(`${M.why ? 'Can’t stand here' : 'Click to set it down'}<div class="sub-l">${M.why || how}</div>`, this.mouse);
  }

  // ------------------------------------------------------------------ EXTEND
  extend(section) {
    const app = this.app, d = this.d;
    d.checkpoint();
    const why = extendBuilding(d, section);
    if (why) { d.load(d.undoStack.pop(), true); this.selected = null; app.edited('bays', { noCheckpoint: true, noPop: true }); app.toast(`Can’t extend here: ${why}`); app.audio.play('error', { volume: 0.4 }); return; }
    this.selected = null;
    app.edited('bays', { noCheckpoint: true });
    section.cells.slice(0, 8).forEach(([i, j]) => app.decor.puff(this.midOf(i, j, 2).multiplyScalar(IN), 6, '#c98a62', 1.4));
    app.audio.play('pop', { volume: 0.5, rate: 0.8 }); app.audio.play('wood', { volume: 0.5, delay: 0.3 });
    app.toast(`Added ${section.size}`);
    app.ui.renderBar();
  }

  // ------------------------------------------------------------------ LOOK
  /** What is under the cursor: { type: 'prop' | 'element' | 'door', id }. */
  thingAtCursor() {
    const pp = this.pickProp();
    let hit = null;
    for (const h of this.hits(this.app.builder.pickables())) {
      const ref = h.object.userData.pick && h.object.userData.pick(h.faceIndex);
      if (ref) { hit = { h, ref }; break; }
    }
    const cl = this.pickCloth();
    if (cl && (!pp || cl.dist < pp.dist) && (!hit || cl.dist <= hit.h.distance)) return { type: 'cloth', id: cl.key };
    if (pp && (!hit || pp.dist <= hit.h.distance)) return { type: 'prop', id: pp.id };
    if (!hit) return null;
    if (hit.ref.kind === 'door') return { type: 'door', id: hit.ref.key };
    const at = hit.ref.kind === 'post' || hit.ref.kind === 'frame' ? this.addTarget() : null; // a shared upright: the bay it was seen from
    return { type: 'element', id: this.app.builder.keyAt(hit.h.object, hit.h.faceIndex), kind: hit.ref.kind, cell: at && at.cell };
  }
  pickCloth() {
    const items = this.app.cloth.items, objs = [];
    for (const [key, it] of items) for (const m of it.group.children) { m.userData.clothKey = key; objs.push(m); }
    const h = objs.length ? this.hits(objs)[0] : null;
    return h ? { key: h.object.userData.clothKey, dist: h.distance } : null;
  }
  /** Bounding box in inches, or null if the thing no longer exists. */
  thingBox(t) {
    if (!t) return null;
    if (t.type === 'element') { const e = this.app.builder.elementBoxes().get(t.id); return e ? e.box : null; }
    const o = this.thingObject(t);
    if (!o) return null;
    const b = new THREE.Box3().setFromObject(o);
    b.min.divideScalar(IN); b.max.divideScalar(IN);
    return b;
  }
  thingObject(t) {
    if (t.type === 'cloth') return (this.app.cloth.items.get(t.id) || {}).group;
    return t.type === 'door' ? (this.app.builder.doors.find((d) => d.key === t.id) || {}).pivot : (this.app.decor.items.get(t.id) || {}).group;
  }
  selectedBox() {
    const b = this.thingBox(this.selected);
    if (!b) this.selected = null;
    return b;
  }
  /** What F should frame. */
  focusBox() {
    if (this.tool === 'look') { const b = this.selectedBox(); if (b) return b; }
    return this.mouse.x === undefined ? null : this.thingBox(this.thingAtCursor());
  }
  // ---- height adjustment: a click on any beam that is not a floor beam, or on the rim of a roof
  /** The level whose beams, or whose outer edge, are under the cursor. A roof you look through still has its rim. */
  levelUnder() {
    for (const h of this.ray.intersectObjects(this.app.builder.pickables(), false)) {
      const ref = h.object.userData.pick && h.object.userData.pick(h.faceIndex);
      if (!ref) continue;
      const L = this.levelFromRef(ref), point = h.point.clone().divideScalar(IN);
      if (!L || this.d.isFloor(L.cell, L.lv) || (ref.kind === 'deck' && !this.onRim(L, point, h.face.normal))) { if (seenThrough(h, this.app.camera)) continue; return null; }
      const pp = this.pickProp(), cl = this.pickCloth();
      return (pp && pp.dist <= h.distance) || (cl && cl.dist <= h.distance) ? null : { ...L, point };
    }
    return null;
  }
  /** Outline of a whole level in inches, however many racks it spans. */
  levelRect({ cell, lv }) {
    const rows = this.d.levelGroup(cell, lv).map((g) => rowRange(this.d, g.cell.j)), x0 = lineX(this.d, cell.i);
    return { x0, x1: x0 + this.PX, z0: Math.min(...rows.map((r) => r[0])), z1: Math.max(...rows.map((r) => r[1])) };
  }
  onRim(L, p, n) {
    if (Math.abs(n.y) < 0.5) return true; // the edge of the plywood itself
    if (levelTop(L.lv.hole) - levelTop(L.cell.levels[0].hole) < 66) return false; // shelves and desks: things go on top
    const r = this.levelRect(L), [x, z] = frameOf(this.d, L.cell.i).back(p.x, p.z);
    return Math.min(x - r.x0, r.x1 - x, z - r.z0, r.z1 - z) < 8;
  }
  sameLevel(a, b) { return a.lv === b.lv || this.d.levelGroup(a.cell, a.lv).some((g) => g.lv === b.lv); }
  /** Is a height being adjusted, and is that level still there and selected? */
  lifting() {
    const L = this.lift;
    if (L && !(this.selected && this.d.getCell(L.cell.i, L.cell.j) === L.cell && L.cell.levels.includes(L.lv))) this.lift = null;
    return this.lift;
  }
  wheelLift(e) {
    const { cell, lv } = this.lift, by = e.deltaY || e.deltaX;
    this._wheelAcc = (Math.sign(this._wheelAcc || 0) === Math.sign(by) ? this._wheelAcc : 0) + (e.deltaMode ? by * 34 : by);
    if (Math.abs(this._wheelAcc) < 40) return; // trackpads send many tiny steps
    this._wheelAcc = 0;
    const up = by < 0, next = e.shiftKey ? this.heightPresets(cell).map((p) => p.hole).filter((h) => (up ? h > lv.hole : h < lv.hole)) : [lv.hole + (up ? 1 : -1)];
    if (!next.length) return;
    if (!this.lift.saved) this.d.checkpoint(); // one undo step for the whole adjustment
    if (this.moveLevel(cell, lv, up ? Math.min(...next) : Math.max(...next))) {
      this.lift.saved = true;
      this.app.edited('beam', { noPop: true, noCheckpoint: true });
      this.selectLevel(cell, lv, 'beam');
    } else if (!this.lift.saved) this.d.undoStack.pop();
  }
  /** Light up every beam of a level and the box around it, also where something is in front. */
  glow(o, { cell, lv }, strong) {
    o.at(frameOf(this.d, cell.i));
    const top = levelTop(lv.hole), skin = this.d.surface(cell, lv), r = this.levelRect({ cell, lv }), c = '#ff9a4a';
    for (const g of this.d.levelGroup(cell, lv)) for (const [on, z] of [[g.lv.front, frontZ(this.d, g.cell.j)], [g.lv.back, backZ(this.d, g.cell.j)]]) if (on) o.box(V(r.x0 + 1.5, top - BEAM_H, z - 1.2), V(r.x1 - 1.5, top + 0.2, z + 1.2), c, strong ? 0.85 : 0.7, true);
    o.box(V(r.x0 - 1.5, top - BEAM_H - 0.5, r.z0 - 1.5), V(r.x1 + 1.5, skin + 0.5, r.z1 + 1.5), c, 0.12, true);
    for (const [x0, x1, z0, z1] of [[r.x0, r.x1, r.z0, r.z0], [r.x0, r.x1, r.z1, r.z1], [r.x0, r.x0, r.z0, r.z1], [r.x1, r.x1, r.z0, r.z1]]) o.box(V(x0 - 1.5, top - BEAM_H - 0.5, z0 - 1.5), V(x1 + 1.5, skin + 0.5, z1 + 1.5), c, strong ? 0.7 : 0.5, true);
  }
  move_look() { this.over = this.mouse.down ? null : this.levelUnder(); }

  frame_look(o) {
    this.app.ui.tag(null);
    const hot = this.app.wheel.hot(), add = hot && (hot.section ? [hot.section] : (hot.children || []).filter((c) => c.section).map((c) => c.section));
    if (add) for (const s of add) { // where the new section would stand
      const r = rectOf(this.d, s), h = Math.max(...[...this.d.cells.values()].filter((c) => bandOf(c.i) === bandOf(s.cells[0][0])).map((c) => c.h));
      o.at(frameOf(this.d, s.cells[0][0])).box(V(r.x0, 0, r.z0), V(r.x1, h, r.z1), COL.add, hot.section ? 0.25 : 0.1);
    }
    const lift = this.lifting(), over = !this.mouse.down && !this.app.wheel.isOpen && this.over;
    if (over && this.d.getCell(over.cell.i, over.cell.j) === over.cell && over.cell.levels.includes(over.lv) && !(lift && this.sameLevel(over, lift))) {
      if (!add) this.glow(o, over);
      if (!lift) this.app.ui.tag('Click to change its height', this.mouse);
    }
    if (lift) {
      this.glow(o, lift, true);
      const { sum } = this.heightLine(o, lift.cell, lift.lv);
      if (!this.app.wheel.isOpen) this.app.ui.tag(`Height<div class="sub-l">${this.heightNote(lift.cell, lift.lv.hole)}<br>${sum}<br>scroll or drag to move it · click away to finish</div>`, this.mouse);
    }
    const b = this.selectedBox(), t = this.selected, sig = t ? t.id + '|' + this.app.version : '';
    if (sig !== this._sel) { this._sel = sig; this.app.ui.renderBar(); }
    if (!b || lift) return;
    const L = levelOf(this.app, t), obj = t.type === 'element' ? null : this.thingObject(t);
    if (obj) {
      // furniture, doors and cloth get a line around their shape, once they have stopped moving
      const it = t.type === 'cloth' ? this.app.cloth.items.get(t.id) : this.app.decor.items.get(t.id);
      if (it && performance.now() / 1000 - it.born < 1) return;
      if (t.type === 'door' && obj.rotation.y !== this._turn) { this._turn = obj.rotation.y; this.app.post.outline.refresh(); }
      this.outlined = obj;
      return;
    }
    o.at(b.f).box(b.min.clone().subScalar(0.2), b.max.clone().addScalar(0.2), '#ffb27a', 0.12);
    if (L && !this.d.isFloor(L.cell, L.lv)) this.heightLine(o, L.cell, L.lv);
  }
  /** Keep a level selected although its id changes with the hole it sits in. */
  selectLevel(cell, lv, kind = 'beam') {
    const li = cell.levels.indexOf(lv);
    let found = null;
    for (const [id, e] of this.app.builder.elementBoxes()) {
      if (e.ref.i !== cell.i || e.ref.j !== cell.j || e.ref.li !== li || !(e.ref.kind === 'beam' || e.ref.kind === 'deck')) continue;
      if (!found || e.ref.kind === kind) found = { type: 'element', id, kind: e.ref.kind };
      if (e.ref.kind === kind) break;
    }
    this.selected = found;
  }
  shiftLevel(cell, lv, hole) {
    const kind = (this.selected || {}).kind;
    this.d.checkpoint();
    if (!this.moveLevel(cell, lv, hole)) { this.d.undoStack.pop(); this.app.audio.play('error', { volume: 0.25 }); return; }
    this.app.edited('beam', { noPop: true, noCheckpoint: true });
    this.selectLevel(cell, lv, kind);
  }
  /** Scroll while holding an item: 15° a notch (Shift: 5°), around the spot it is held by. */
  turnCarry(e) { const n = this.notch(e); if (n) this.spinCarry((n * Math.PI) / (e.shiftKey ? 36 : 12)); }
  /** One notch of the wheel: 1, -1, or 0 while it is still on its way. */
  notch(e) {
    const by = e.deltaY || e.deltaX, now = performance.now(); // Shift turns a wheel sideways
    if (now - (this._turnAt || 0) > 250) this._turnSum = 0;
    this._turnAt = now;
    this._turnSum += e.deltaMode ? by * 34 : by;
    const n = Math.trunc(this._turnSum / 60) ? Math.sign(this._turnSum) : 0; // trackpads send many small steps
    if (n) this._turnSum = 0;
    return n;
  }
  spinCarry(a) {
    this.ghostRot += a;
    if (this.grip) { const { dx, dz } = this.grip, c = Math.cos(a), s = Math.sin(a); this.grip.dx = dx * c + dz * s; this.grip.dz = dz * c - dx * s; }
    this.moveGrab();
    this.app.audio.play('click', { volume: 0.3 });
  }
  turnProp(id, steps) {
    const p = this.d.props.find((q) => q.id === id);
    if (!p) return;
    this.d.checkpoint();
    const by = (steps * Math.PI) / (isSite(p) ? 12 : 4);
    p.rot += by;
    if (isSite(p) && !trailerOk(this.d, p)) { this.d.undoStack.pop(); p.rot -= by; this.refuseFire(p.type); return; }
    this.app.edited('prop', { noCheckpoint: true });
    this.app.audio.play('click', { volume: 0.4 });
  }
  changePanel(key, type) {
    const p = this.d.panels.get(key);
    if (!p || p.type === type) return;
    if (type === 'door' || type === 'open') {
      const conf = this.d.doorConflicts(p.axis, p.a, p.b, p.tier, p.col);
      if (!conf.ok || conf.remove.length) { this.app.toast(conf.ok ? 'Beams cross this opening. Move them first.' : conf.reason); this.app.audio.play('error', { volume: 0.4 }); return; }
    }
    this.d.checkpoint();
    p.type = type; if (type === 'window' || type === 'open') p.paint = 'natural';
    this.selected = null;
    this.app.edited('wall', { noCheckpoint: true });
    this.app.audio.play(type === 'window' ? 'glass' : type === 'door' ? 'creak' : 'wood', { volume: 0.7 });
  }
  up_look() {
    if (this.mouse.moved > 5 && !this.pressed) return;
    const t = this.thingAtCursor(), again = !this.app.wheel.dismissed; // the click that closes a wheel does not open the next one
    const level = again && (this.pressed || this.levelUnder()), was = this.lifting();
    if (level) { // straight into height adjustment, without a wheel in the way
      if (was && this.sameLevel(level, was)) return;
      const at = levelOf(this.app, t);
      this.selectLevel(level.cell, level.lv, 'beam');
      this.spot = at && at.lv === level.lv ? this.spotFor(t) : null;
      this.lift = { cell: level.cell, lv: level.lv };
      this.app.audio.play('pop', { volume: 0.3, rate: 0.8 });
      this.app.ui.renderBar();
      return;
    }
    if (was) { // a click anywhere else ends it, and does nothing more
      this.lift = null; this.selected = null;
      this.app.audio.play('confirm', { volume: 0.3 });
      this.app.ui.renderBar();
      return;
    }
    if (t && !(this.selected && this.selected.id === t.id)) this.app.audio.play('select', { volume: 0.3 });
    this.selected = t; this.spot = t && this.spotFor(t);
    if (!t) { const was = this.app.focused; this.app.releaseFocus(); if (was) return; } // the first click away from a close-up only zooms back out
    const g = !t && this.ground(), spot = again && (t ? this.spot : g && Math.hypot(g.x, g.z) < (this.d.site ? 4200 : 3000) ? { kind: 'ground', x: g.x, y: 0, z: g.z } : null);
    if (!t && !spot) return;
    if (spot) { this.app.ui.renderBar(); const home = buildingOf(this.app, t), hub = home && !inAnnex(this.d, home.cell) && { id: 'move', label: 'Move', icon: 'move', run: () => this.startMove(home.cells, true) }; this.app.wheel.open(this.mouse.x, this.mouse.y, { ...surfaceWheel(this.app, spot), hub }, true); return; }
    const s = this.pickStructure();
    if (t && t.type === 'prop') { // the Mesa's own doors work here too
      const pp = this.pickProp(), door = pp && pp.id === t.id && pp.door;
      if (door) { door.open = !door.open; this.app.audio.play(door.open ? 'doorOpen' : 'doorClose', { volume: 0.7 }); }
      return;
    }
    if (t && t.type === 'cloth') return;
    if (s && s.ref.kind === 'door') {
      const r = this.app.builder.toggleDoor(s.ref.key);
      this.app.audio.play(r === 'open' ? 'doorOpen' : 'doorClose', { volume: 0.8 });
      if (r === 'open') this.app.audio.play('creak', { volume: 0.35, delay: 0.05 });
    }
  }

  /** What was clicked: a floor, the top of a ceiling, a shelf, or the steel of a rack. Null where nothing goes. */
  spotFor(t) {
    if (t.type === 'prop') { // the floor of a building that stands on the site
      const pp = this.pickProp(), it = this.app.decor.items.get(t.id);
      return pp && pp.id === t.id && it && it.kind === 'prop' && (KINDS[it.obj.type] || {}).inside && pp.up > 0.6 && pp.point.y < 40 ? { kind: 'stage', thing: t, x: pp.point.x, y: pp.point.y, z: pp.point.z } : null;
    }
    if (t.type !== 'element') return null;
    if (['post', 'frame', 'beam'].includes(t.kind)) { const h = this.pickStructure(); return h && { kind: 'rack', thing: t, x: h.point.x, y: h.point.y, z: h.point.z }; }
    if (t.kind === 'panel') { // a wall: what stands against it goes on the side that was clicked
      const h = this.pickStructure(), p = h && h.ref.kind === 'panel' && this.d.panels.get(h.ref.key);
      if (!p) return null;
      const n = h.normal, c = this.cellAt(V(h.point.x + n.x * 8, 0, h.point.z + n.z * 8)), cell = c && this.d.getCell(c.i, c.j), fl = cell && cell.levels[0];
      return { kind: 'wall', thing: t, x: h.point.x, y: h.point.y, z: h.point.z, n, cell: fl && this.d.isFloor(cell, fl) ? cell : null, floor: fl ? this.d.surface(cell, fl) : 0 };
    }
    if (t.kind !== 'deck') return null;
    const s = this.pickStructure(), L = levelOf(this.app, t);
    if (!s || !L || s.ref.kind !== 'deck') return null;
    const { cell, lv } = L, top = this.d.surface(cell, lv), up = levelTop(lv.hole) - levelTop(cell.levels[0].hole), below = s.normal.y < -0.5;
    if (below) return null; // nothing stands on an underside
    const kind = this.d.isFloor(cell, lv) ? 'floor' : up > 66 ? 'roof' : 'shelf';
    return { kind, cell, lv, y: top, x: s.point.x, z: s.point.z };
  }
  /** Where the selected piece was clicked, if things can still go there. A shelf may have moved since. */
  placeSpot() {
    const s = this.spot, d = this.d;
    if (!s || !this.selected) return null;
    if (s.cell && d.getCell(s.cell.i, s.cell.j) !== s.cell) return null;
    if (!s.lv) return s;
    if (!s.cell.levels.includes(s.lv) || !s.lv.deck) return null;
    const top = levelTop(s.lv.hole);
    return { ...s, y: d.surface(s.cell, s.lv), kind: s.kind === 'floor' ? 'floor' : top - levelTop(s.cell.levels[0].hole) > 66 ? 'roof' : 'shelf' };
  }
  /** Put an item from the wheel where the click was: in the room, clear of other things, facing the camera. */
  putDown(id, spot, like = null) {
    const d = this.d, S = this.app.settings, { cell } = spot;
    if (id === 'string') { // the click was its first end
      this.sub.lights = 'string'; this.app.selectTool('lights');
      this.stringStart = V(spot.x, ['floor', 'ground', 'stage'].includes(spot.kind) ? spot.y + (spot.kind === 'stage' ? 66 : 84) : spot.y, spot.z);
      return;
    }
    if (id === 'shelf') { this.sub.beams = 'shelf'; this.app.selectTool('beams'); return; }
    if (id === 'wrap' || id === 'curtain' || id === 'canopy') { // the nearest free place on this rack
      const off = (v, a, z) => Math.max(a - v, 0, v - z), dist = (sp) => { const b = clothBox(sp), [x, z] = this.clothFrame(sp).back(spot.x, spot.z); return Math.hypot(off(x, b.min[0], b.max[0]), off(spot.y, b.min[1], b.max[1]), off(z, b.min[2], b.max[2])); };
      const near = clothSpots(d, id).map((sp) => [dist(sp), sp.key]).filter(([far, k]) => far < 60 && !d.cloths.has(k)).sort((a, b) => a[0] - b[0])[0];
      if (!near) { this.app.toast('There is already fabric here'); return; }
      const key = near[1];
      d.checkpoint();
      d.cloths.set(key, { color: S.cloth, pattern: S.clothPattern, variant: 0 });
      this.app.edited('fabric', { noCheckpoint: true });
      this.app.audio.play('cloth', { volume: 0.75 });
      this.selected = { type: 'cloth', id: key };
      return;
    }
    // everything from here on is worked out on the building's own ground, and turned with it at the end
    const F = cell ? frameOf(d, cell.i) : STRAIGHT, home0 = this.snapOrigin(spot), own = (x, z) => { const [a, b] = F.back(x, z); return { x: a, z: b }; };
    spot = { ...spot, ...own(spot.x, spot.z) };
    if (spot.n) { const [x, z] = F.undir(spot.n.x, spot.n.z); spot.n = { x, y: spot.n.y, z }; }
    if (spot.kind === 'wall') { // stand it on the floor with its back to the wall
      const { n } = spot, deep = PROP_TYPES[id].d / 2 + 3;
      spot = { kind: 'floor', cell, y: spot.floor, x: spot.x + n.x * deep, z: spot.z + n.z * deep, rot: Math.round(Math.atan2(n.x, n.z) / (Math.PI / 2)) * (Math.PI / 2) };
    }
    const type = id === 'pump' ? 'jug' : id, cam = own(this.app.camera.position.x / IN, this.app.camera.position.z / IN), quarter = Math.PI / 2;
    const rot = spot.rot !== undefined ? spot.rot : Math.round(Math.atan2(cam.x - spot.x, cam.z - spot.z) / quarter) * quarter;
    const variant = type === 'jug' ? (id === 'pump' ? 1 : 0) : { stairs: S.stairRise, chair: S.chairStyle, couch: S.couchShape, dining: S.diningSize, rug: S.rugStyle }[type] || 0;
    const size = (t, r, v) => { const k = sizeOf(t, v), turned = Math.abs(Math.sin(r)) > 0.7; return [(turned ? k.d : k.w) / 2, (turned ? k.w : k.d) / 2]; };
    const [hx, hz] = size(type, rot, like ? like.variant : variant);
    const cells = spot.kind === 'ground' || spot.kind === 'stage' ? null : spot.kind === 'shelf' ? [cell] : (spot.kind === 'floor' && isTea(d) && roomAt(d, cell.i, cell.j)) || buildingAt(d, cell.i, cell.j), b = cells ? boxOf(d, cells) : { x0: -1e5, x1: 1e5, z0: -1e5, z1: 1e5 }, pad = 4;
    const hold = (v, lo, hi) => (lo > hi ? (lo + hi) / 2 : Math.max(lo, Math.min(hi, v)));
    const snap = S.snap || 0.5, { x0, z0 } = home0;
    const fix = (x, z) => type === 'mat'
      ? { x: x0 + (Math.floor((x - x0) / MAT_SIZE) + 0.5) * MAT_SIZE, z: z0 + (Math.floor((z - z0) / MAT_SIZE) + 0.5) * MAT_SIZE }
      : { x: hold(x0 + Math.round((x - x0) / snap) * snap, b.x0 + pad + hx, b.x1 - pad - hx), z: hold(z0 + Math.round((z - z0) / snap) * snap, b.z0 + pad + hz, b.z1 - pad - hz) };
    const flat = (t) => t === 'rug' || t === 'mat';
    const free = (p) => flat(type) || !d.props.some((q) => { if (flat(q.type) || !PROP_TYPES[q.type] || Math.abs(q.y - spot.y) > 6) return false; const [qx, qz] = size(q.type, (q.rot || 0) - F.a, q.variant), at = own(q.x, q.z); return Math.abs(at.x - p.x) < hx + qx && Math.abs(at.z - p.z) < hz + qz; });
    const home = fix(spot.x, spot.z);
    let at = home;
    for (let r = 6; !free(at) && r <= (like ? 168 : 60); r += 6) for (let a = 0; a < 16; a++) { const p = fix(spot.x + Math.cos(a * Math.PI / 8) * r, spot.z + Math.sin(a * Math.PI / 8) * r); if (free(p)) { at = p; break; } }
    if (!free(at)) at = home; // a full room: right where the click was
    { const [x, z] = F.out(at.x, at.z); at = { x, z }; }
    if (isSite({ type })) { at = trailerSpot(d, ...F.out(spot.x, spot.z), rot, { type, variant: like ? like.variant : 0 }); if (!at) { this.refuseFire(type); return; } }
    if (type === 'firepit' && !fireOk(d, at.x, at.z, spot.y)) { this.refuseFire(); return; }
    const item = { id: newId(), type, x: at.x, y: spot.y, z: at.z, rot: rot + F.a, color: KINDS[type] ? null : S.fabric, variant };
    if (like) Object.assign(item, { color: like.color, variant: like.variant });
    d.checkpoint();
    d.props.push(item);
    this.app.edited('prop', { noCheckpoint: true });
    this.app.audio.play(['couch', 'armchair', 'rug', 'stool', 'floorchair', 'zafu', 'mat'].includes(type) ? 'cloth' : type === 'lamp' || type === 'lantern' ? 'glass' : 'wood', { volume: 0.75 });
    this.app.decor.puff(V(at.x, spot.y, at.z).multiplyScalar(IN), 8, '#d9b48c', 0.9);
    this.selected = { type: 'prop', id: item.id }; // ready to turn, colour or drag
  }

  // ------------------------------------------------------------------ COPY AND PASTE
  /** Remember the selected thing, or the one under the mouse. */
  copyThing() {
    const app = this.app, sel = this.selected && this.selected.type === 'prop' ? this.selected.id : null, pp = sel ? null : !this.selected && this.pickProp(), it = app.decor.items.get(sel || (pp && pp.id));
    const no = (msg) => { app.toast(msg); app.audio.play('error', { volume: 0.4 }); return false; };
    if (!it) return no('Click furniture, a light or a pod first, then press Ctrl+C');
    const p = it.obj;
    if (it.kind === 'string') { this.clip = { string: { a: [...p.a], b: [...p.b], sag: p.sag, color: p.color } }; }
    else {
      if (isFixed(p) || (p.type === 'trailer' && this.d.site)) return no(`There is only one ${(kindName(p) || 'of these').replace(/^The /, '')}`);
      const c = cellAtPoint(this.d, p.x, p.z);
      this.clip = { type: p.type, color: p.color, variant: p.variant || 0, rot: (p.rot || 0) - (c ? frameOf(this.d, c.i).a : 0), from: { x: p.x, y: p.y, z: p.z } };
    }
    app.audio.play('click', { volume: 0.5 });
    app.toast('Copied. Point somewhere and press Ctrl+V');
    return true;
  }
  /** A copy at the mouse, clear of what stands there. Press again for more. `at` places it there instead. */
  paste(at = null) {
    const d = this.d, c = this.clip, app = this.app;
    if (!c) { app.toast('Nothing copied yet. Click something and press Ctrl+C'); return; }
    app.wheel.close(true);
    const s = at ? null : this.surface(), p = at || (s && s.p);
    if (!p || Math.hypot(p.x, p.z) > (d.site ? 4200 : 3000)) { app.toast('Point at a floor or the ground, then press Ctrl+V'); return; }
    if (c.string) {
      const { a, b } = c.string, mx = (a[0] + b[0]) / 2, mz = (a[2] + b[2]) / 2;
      let dx = p.x - mx, dz = p.z - mz;
      if (Math.hypot(dx, dz) < 12) { dx = 0; dz = 24; }
      const id = newId();
      d.checkpoint();
      d.strings.push({ ...c.string, id, a: [a[0] + dx, a[1], a[2] + dz], b: [b[0] + dx, b[1], b[2] + dz] });
      app.edited('prop', { noCheckpoint: true });
      app.audio.play('glass', { volume: 0.6 });
      this.selected = { type: 'prop', id };
      return;
    }
    if (c.type === 'trailer' && d.site) { app.toast('There is only one Mesa'); return; }
    const y = Math.max(0, p.y), cell = y > 0.5 || c.type === 'jug' ? cellAtPoint(d, p.x, p.z) : undefined;
    const lv = cell && cell.levels.filter((l) => l.deck).sort((q, r) => Math.abs(d.surface(cell, q) - y) - Math.abs(d.surface(cell, r) - y))[0];
    const kind = !lv ? (y > 0.5 ? 'stage' : 'ground') : d.isFloor(cell, lv) ? 'floor' : levelTop(lv.hole) - levelTop(cell.levels[0].hole) > 66 ? 'roof' : 'shelf';
    if (isSite(c) && kind !== 'ground') { this.refuseFire(c.type); return; }
    this.putDown(c.type, { kind, x: p.x, y: lv ? d.surface(cell, lv) : y, z: p.z, rot: c.rot, ...(lv && { cell, lv }) }, c);
  }

  // ------------------------------------------------------------------ BAYS
  cellAt(p, grid = null) { return p ? bayAt(this.d, p.x, p.z, grid) : null; }
  move_bays() {
    const p = this.ground(), c = this.cellAt(p, this.drag && this.drag.a ? bandOf(this.drag.a.i) : null); // a sweep stays on the grid it began on
    if (!c) return;
    c.p = p;
    if (!this.hover || this.hover.i !== c.i || this.hover.j !== c.j) {
      if (this.drag) this.app.audio.play('hover', { volume: 0.25, pitch: 0.15 });
    }
    this.hover = c;
  }
  down_bays() {
    const p = this.ground(), c = this.cellAt(p);
    if (c) { c.p = p; this.drag = { kind: 'rect', a: c }; }
  }
  /** What a click or sweep with the rack tool adds. A sweep that stays in one bay is a click. */
  bayPlan(r) {
    const list = [], a = this.drag && (r.i1 > r.i0 || r.j1 > r.j0) ? this.drag.a.p : this.hover.p;
    for (let i = r.i0; i <= r.i1; i++) for (let j = r.j0; j <= r.j1; j++) list.push([i, j]);
    return groundPlan(this.d, list, a, this.hover.p, this.app.keys.shift && !this.drag ? 1 : 12);
  }
  up_bays() {
    if (!this.drag || !this.hover) return;
    const r = this.rectFrom(this.drag.a, this.hover);
    const sub = this.currentSub(), plan = sub === 'add' && this.bayPlan(r);
    this.drag = null;
    const h = this.app.settings.height;
    if (plan && plan.spot) {
      if (plan.why) { this.app.toast(`Can’t build here: ${plan.why}`); this.app.audio.play('error', { volume: 0.4 }); return; }
      this.d.checkpoint();
      const stood = standFrame(this.d, plan, h);
      this.app.edited('bays');
      stood.slice(0, 10).forEach((c) => this.app.decor.puff(this.midOf(c.i, c.j, 2).multiplyScalar(IN), 6, '#c98a62', 1.4));
      this.app.audio.play('pop', { volume: 0.5, rate: 0.8 });
      return;
    }
    this.d.checkpoint();
    let n = 0;
    let cells = [];
    for (let i = r.i0; i <= r.i1; i++) for (let j = r.j0; j <= r.j1; j++) cells.push([i, j]);
    if (plan) cells = plan.cells;
    const center = V((r.i0 + r.i1 + 1) / 2, 0, (r.j0 + r.j1 + 1) / 2);
    cells.sort((a, b) => Math.hypot(a[0] - center.x, a[1] - center.z) - Math.hypot(b[0] - center.x, b[1] - center.z));
    let parked = 0, crowded = 0;
    for (const [i, j] of cells) {
      if (sub === 'add' && trailerOnBay(this.d, i, j)) { parked++; continue; }
      if (sub === 'add' && bayTaken(this.d, i, j)) { crowded++; continue; }
      if (sub === 'add') { if (this.d.addCell(i, j, h)) n++; }
      else if (sub === 'remove') { if (this.d.removeCell(i, j)) n++; }
      else { const c = this.d.getCell(i, j); if (c && c.h !== h) { this.d.setCellHeight(c, h); n++; } }
    }
    const dropped = this.d.syncGaps();
    if (sub === 'add') n -= dropped;
    if (n <= 0) {
      this.d.undoStack.pop();
      if (parked) { this.app.toast('Something is parked here. Move it first.'); this.app.audio.play('error', { volume: 0.4 }); }
      else if (crowded) { this.app.toast('Another building stands here. Move it first.'); this.app.audio.play('error', { volume: 0.4 }); }
      else if (dropped) { this.app.toast('A gap needs a rack on both sides — add the racks first.'); this.app.audio.play('error', { volume: 0.4 }); }
      return;
    }
    if (sub === 'remove') {
      this.d.props = this.d.props.filter((p) => p.y < 1 || cellAtPoint(this.d, p.x, p.z));
    }
    this.app.edited('bays');
    cells.slice(0, 16).forEach(([i, j], k) => {
      const at = this.midOf(i, j, 2).multiplyScalar(IN);
      setTimeout(() => {
        this.app.decor.puff(at, 6, '#c98a62', 1.4);
        this.app.audio.play(sub === 'remove' ? 'remove' : 'pop', { volume: 0.42, rate: 0.7 + k * 0.03, pitch: 0.04, throttle: 0 });
      }, k * 55);
    });
  }
  rectFrom(a, b) {
    const i0 = Math.min(a.i, b.i), i1 = Math.max(a.i, b.i), j0 = Math.min(a.j, b.j), j1 = Math.max(a.j, b.j);
    return { i0, i1: Math.min(i1, i0 + 15), j0, j1: Math.min(j1, j0 + 15) };
  }
  frame_bays(o) {
    const sub = this.currentSub();
    const h = this.app.settings.height;
    if (this.hover) {
      const r = this.drag ? this.rectFrom(this.drag.a, this.hover) : { i0: this.hover.i, i1: this.hover.i, j0: this.hover.j, j1: this.hover.j };
      const plan = sub === 'add' && this.bayPlan(r);
      if (plan && plan.spot) { // a frame of its own on open ground
        const s = plan.spot, col = plan.why ? COL.remove : COL.add;
        o.at(s.f).box(V(s.x0, 0, s.z0), V(s.x1, h, s.z1), col, 0.16);
        o.dim(V(s.x0, 0, s.z0), V(s.x1, 0, s.z0), `${plan.w * 12}′`, V(0, 0, -26));
        o.dim(V(s.x0, 0, s.z0), V(s.x0, 0, s.z1), `${plan.len}′`, V(-26, 0, 0));
        o.at();
        this.app.ui.tag(`${plan.why ? 'Can’t build here' : `Add ${plan.w * 12}′ × ${plan.len}′`}<div class="sub-l">${plan.why || `${ftIn(h)} uprights · floor and ceiling`}</div>`, this.mouse);
        return;
      }
      if (plan) for (const [, j] of plan.cells) { r.j0 = Math.min(r.j0, j); r.j1 = Math.max(r.j1, j); } // with the racks and gaps that come along
      const color = sub === 'add' ? COL.add : sub === 'remove' ? COL.remove : COL.edit;
      o.at(frameOf(this.d, this.hover.i));
      for (let i = r.i0; i <= r.i1; i++) for (let j = r.j0; j <= r.j1; j++) {
        const exists = this.d.hasCell(i, j);
        if (sub === 'add' && exists) continue;
        if (sub !== 'add' && !exists) continue;
        const ch = sub === 'remove' ? this.d.getCell(i, j).h : h;
        o.box(V(lineX(this.d, i), 0, frontZ(this.d, j)), V(lineX(this.d, i + 1), ch, backZ(this.d, j)), color, 0.16);
      }
      const nx = r.i1 - r.i0 + 1, nz = r.j1 - r.j0 + 1;
      const W = nx * this.PX + POST, x0 = lineX(this.d, r.i0) - POST / 2, tea = isTea(this.d), z0 = tea ? rowRange(this.d, r.j0)[0] : frontZ(this.d, r.j0) - POST / 2, D = (tea ? rowRange(this.d, r.j1)[1] : backZ(this.d, r.j1) + POST / 2) - z0;
      o.dim(V(x0, 0, z0), V(x0 + W, 0, z0), ftIn(W), V(0, 0, -26));
      o.dim(V(x0, 0, z0), V(x0, 0, z0 + D), ftIn(D), V(-26, 0, 0));
      if (sub !== 'remove') o.dim(V(x0 + W, 0, z0), V(x0 + W, h, z0), ftIn(h), V(18, 0, -18));
      const verb = sub === 'add' ? 'Add' : sub === 'remove' ? 'Remove' : 'Set height';
      if (plan && tea) { this.app.ui.tag(`Add ${nx * Math.round(this.d.span / 12)}′ × ${ftIn(D)}<div class="sub-l">${ftIn(h)} uprights · floor and ceiling</div>`, this.mouse); this.overallDims(o); return; }
      const what = nz === 1 && !isRack(this.d, r.j0) ? 'gap' : 'bay';
      this.app.ui.tag(`${verb} ${nx} × ${nz} ${what}${nx * nz > 1 ? 's' : ''}<div class="sub-l">${ftIn(W)} × ${ftIn(D)} · ${ftIn(h)} uprights ${isTea(this.d) ? '' : ` · ${nx * nz} deck sheets/level`}</div>`, this.mouse);
    }
    this.overallDims(o);
  }
  overallDims(o) {
    // of the building nearest the cursor
    const d = this.d, m = this.hover && this.midOf(this.hover.i, this.hover.j), h = m && bayAt(d, m.x, m.z), all = [...d.cells.values()], near = h && all.sort((p, q) => Math.hypot(p.i - h.i, p.j - h.j) - Math.hypot(q.i - h.i, q.j - h.j))[0];
    if (!near) return;
    const cells = buildingAt(d, near.i, near.j), { x0, x1, z0, z1, h: maxH } = boxOf(d, cells), js = cells.map((c) => c.j);
    o.at(frameOf(d, near.i));
    if (isTea(this.d)) {
      // rack / gap / rack string, outside face to outside face
      for (let j = Math.min(...js); j <= Math.max(...js); j++) {
        const [s, e] = rowRange(this.d, j);
        o.dim(V(x1, 0, s), V(x1, 0, e), `${isRack(this.d, j) ? 'rack' : 'gap'} ${ftIn(e - s, true)}`, V(20, 0, 0), '#bfe6ff');
      }
    }
    o.dim(V(x0, 0, z1), V(x1, 0, z1), ftIn(x1 - x0), V(0, 0, 40), '#ffd9a8');
    o.dim(V(x1, 0, z0), V(x1, 0, z1), ftIn(z1 - z0), V(isTea(this.d) ? 58 : 40, 0, 0), '#ffd9a8');
    o.dim(V(x1, 0, z1), V(x1, maxH, z1), ftIn(maxH), V(30, 0, 30), '#ffd9a8');
  }

  // ------------------------------------------------------------------ BEAMS
  levelFromRef(ref) {
    if (!ref || (ref.kind !== 'beam' && ref.kind !== 'deck')) return null;
    const cell = this.d.getCell(ref.i, ref.j);
    if (!cell) return null;
    const lv = cell.levels[ref.li];
    return lv ? { cell, lv, face: ref.face } : null;
  }
  /** The rack and height a new beam pair would clip onto: point at a post, or anywhere in a rack's open face. */
  addTarget() {
    const s = this.pickStructure();
    if (s && (s.ref.kind === 'post' || s.ref.kind === 'frame')) {
      const { ci, j } = s.ref, F = frameOf(this.d, ci), inward = F.back(s.point.x, s.point.z)[0] + F.undir(this.ray.ray.direction.x, this.ray.ray.direction.z)[0] * 6;
      const L = this.d.getCell(ci - 1, j), R = this.d.getCell(ci, j); // a shared frame serves the bays on both sides
      const cell = L && R ? (inward < lineX(this.d, ci) ? L : R) : L || R;
      return cell && { cell, point: s.point };
    }
    const own = this.ownRays();
    let best = null;
    for (const c of this.d.cells.values()) {
      if (!isRack(this.d, c.j)) continue;
      const { F, o, dir } = own(c.i);
      if (Math.abs(dir.z) < 1e-5) continue;
      for (const z of [frontZ(this.d, c.j), backZ(this.d, c.j)]) {
        const t = (z - o.z) / dir.z;
        if (t <= 0 || (s && t > s.dist / IN + 4) || (best && t >= best.t)) continue;
        const p = o.clone().addScaledVector(dir, t);
        if (p.y < 0 || p.y > c.h || p.x < lineX(this.d, c.i) || p.x > lineX(this.d, c.i + 1)) continue;
        [p.x, p.z] = F.out(p.x, p.z);
        best = { t, cell: c, point: p };
      }
    }
    return best;
  }
  /** Raise or lower a level. The floor never moves; the ceiling stops at its peak, the top hole of the uprights. */
  moveLevel(cell, lv, hole) {
    const group = this.d.levelGroup(cell, lv);
    const inHand = (this.active && this.active.lv === lv) || (this.drag && this.drag.lv === lv); // a new shelf on its way past the floor zone
    if (!inHand && group.some((g) => this.d.isFloor(g.cell, g.lv))) return false;
    const mh = Math.min(...group.map((g) => maxHole(g.cell.h)));
    hole = Math.max(0, Math.min(mh, hole));
    const others = group.flatMap((g) => g.cell.levels.filter((l) => l !== g.lv).map((l) => l.hole));
    const below = Math.max(-99, ...others.filter((h) => h < lv.hole));
    const above = Math.min(999, ...others.filter((h) => h > lv.hole));
    hole = Math.max(below + 3, Math.min(above - 3, hole));
    if (hole === lv.hole) return false;
    const dir = hole > lv.hole ? 1 : -1;
    this.d.movePaint(group.map((g) => g.cell), lv.hole, hole);
    for (const g of group) g.lv.hole = hole;
    this.app.audio.play('click', { volume: 0.35, rate: 0.8 + hole / mh * 0.6, pitch: 0.02, throttle: 0.02 });
    void dir;
    return true;
  }
  move_beams() {
    if (this.drag && this.drag.kind === 'beam') { this.dragLevel(); return; }
    const s = this.pickStructure();
    this.hover = null;
    const sub = this.currentSub();
    if (sub === 'add' || sub === 'shelf') {
      const a = this.addTarget();
      if (this.active && (!a || a.cell !== this.active.cell)) this.active = null; // moved on to another rack
      if (!a || this.active) return; // the pair just placed is still being adjusted
      if (this._offerCell !== a.cell) { this._offerCell = a.cell; this.addScrolled = false; }
      this.hover = { addCell: a.cell, hole: this.offerHole(a.cell), point: a.point };
    } else {
      if (!s) return;
      const L = this.levelFromRef(s.ref);
      if (L) this.hover = this.d.isFloor(L.cell, L.lv) ? { floor: true } : { level: L, point: s.point };
    }
  }
  /** Slide the held pair to the hole nearest the cursor. */
  dragLevel() {
    if (this.mouse.moved <= 5) return; // a click is not a drag
    {
      // intersect a vertical plane through the beam, facing the camera
      const dirH = V(); this.app.camera.getWorldDirection(dirH); dirH.y = 0; dirH.normalize();
      const pt = V(this.drag.anchor.x * IN, 0, this.drag.anchor.z * IN);
      const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(dirH, pt);
      const hit = V();
      if (this.ray.ray.intersectPlane(plane, hit)) {
        const y = hit.y / IN - this.drag.grabOffset;
        const target = holeFromTop(y);
        if (this.moveLevel(this.drag.cell, this.drag.lv, target)) this.app.edited('beam', { noPop: true, noCheckpoint: true });
      }
    }
  }
  down_beams() {
    const sub = this.currentSub();
    if (this.active && sub !== 'move') { this.active = null; this.addScrolled = false; this.move_beams(); this.app.audio.play('confirm', { volume: 0.3 }); return; } // click again to fix it in place
    this.active = null;
    if (!this.hover) return;
    if (this.hover.floor) { this.floorToast(); return; }
    if (sub === 'move' && this.hover.level) {
      const { cell, lv } = this.hover.level;
      this.d.checkpoint();
      this.drag = { kind: 'beam', cell, lv, startHole: lv.hole, anchor: this.hover.point.clone(), grabOffset: this.hover.point.y - levelTop(lv.hole) };
      this.app.controls.enabled = false;
      this.app.audio.play('pop', { volume: 0.30, rate: 0.8 });
    } else if (this.hover.addCell) {
      // clip on right away, then keep hold of it so it can be slid to another hole before letting go
      const { addCell: cell, hole, point } = this.hover;
      if (cell.levels.some((l) => Math.abs(l.hole - hole) < 3)) { this.app.toast('Too close to another beam. Leave at least 3 holes (6″).'); this.app.audio.play('error', { volume: 0.4 }); return; }
      this.d.checkpoint();
      const lv = { hole, deck: sub === 'shelf', front: true, back: true };
      cell.levels.push(lv);
      cell.levels.sort((p, q) => p.hole - q.hole);
      this.addHole = hole; this.addScrolled = false;
      this.app.edited('beam');
      this.app.audio.play('pop', { volume: 0.52, rate: 0.8 });
      if (lv.deck) { this.app.audio.play('wood', { volume: 0.5, delay: 0.27 }); if (this.needsHalf(cell, hole)) this.halfToast(); }
      this.drag = { kind: 'beam', cell, lv, startHole: hole, isNew: true, anchor: point.clone(), grabOffset: point.y - levelTop(hole), sy: this.mouse.sy };
      this.app.controls.enabled = false;
    }
  }
  up_beams() {
    this.app.controls.enabled = true;
    const sub = this.currentSub();
    if (this.drag) {
      const moved = this.drag.lv.hole !== this.drag.startHole;
      if (!moved) { if (!this.drag.isNew) this.d.undoStack.pop(); }
      else { this.app.audio.play('pop', { volume: 0.45, rate: 0.8, pitch: 0.05 }); this.app.edited('beam', { noCheckpoint: true, noPop: true }); }
      this.active = this.tool === 'beams' ? { cell: this.drag.cell, lv: this.drag.lv, saved: moved || !!this.drag.isNew } : null; // scroll now adjusts this pair
      if (this.tool === 'look') this.selectLevel(this.drag.cell, this.drag.lv, (this.selected || {}).kind); // its id follows the hole it is in
      if (this.drag.isNew) this.addHole = this.drag.lv.hole;
      this.drag = null;
      this.hover = null;
      return;
    }
    if (!this.hover) return;
    if (sub === 'remove' && this.hover.level) {
      const { cell, lv } = this.hover.level;
      this.d.checkpoint();
      for (const g of this.d.levelGroup(cell, lv)) g.cell.levels = g.cell.levels.filter((l) => l !== g.lv);
      this.app.edited('beam');
      this.app.audio.play('remove', { volume: 0.6 });
      this.app.decor.puff(this.midOf(cell.i, cell.j, levelTop(lv.hole)).multiplyScalar(IN), 8, '#d9b48c', 0.8);
    }
  }
  levelBox(o, cell, hole, color, withDeck) {
    const top = levelTop(hole);
    o.at(frameOf(this.d, cell.i));
    const x0 = lineX(this.d, cell.i) + 1.5, x1 = lineX(this.d, cell.i + 1) - 1.5;
    for (const z of [frontZ(this.d, cell.j), backZ(this.d, cell.j)]) o.box(V(x0, top - BEAM_H, z - 1.2), V(x1, top + 0.2, z + 1.2), color, 0.5);
    const skin = this.d.surface(cell, { hole, deck: true, front: true, back: true });
    if (withDeck) o.box(V(x0, skin - PLY_T, frontZ(this.d, cell.j)), V(x1, skin, backZ(this.d, cell.j)), color, 0.22);
  }
  /**
   * The whole upright as one measuring line, ground to top, on the corner nearest the camera: raised floor, clear space,
   * beams with their plywood, and what is open above. Every edge is a quarter inch step, so the parts add up exactly.
   */
  heightLine(o, cell, lv) {
    const rows = this.d.levelGroup(cell, lv).map((g) => rowRange(this.d, g.cell.j)), F = frameOf(this.d, cell.i), cam = this.app.camera.position.clone();
    [cam.x, cam.z] = F.back(cam.x / IN, cam.z / IN).map((v) => v * IN);
    o.at(F);
    const x0 = lineX(this.d, cell.i), x1 = x0 + this.PX, z0 = Math.min(...rows.map((r) => r[0])), z1 = Math.max(...rows.map((r) => r[1]));
    // every upright this level hangs on: take the one nearest the middle of the screen and nearest the camera
    const spots = [];
    for (const g of this.d.levelGroup(cell, lv)) if (isRack(this.d, g.cell.j)) for (const z of rowRange(this.d, g.cell.j)) for (const s of [-1, 1]) spots.push({ c: [s < 0 ? x0 : x1, z, s, Math.sign(cam.z - z * IN) || 1] });
    if (!spots.length) for (const z of [z0, z1]) for (const s of [-1, 1]) spots.push({ c: [s < 0 ? x0 : x1, z, s, Math.sign(cam.z - z * IN) || 1] });
    for (const q of spots) {
      q.d = Math.hypot(q.c[0] * IN - cam.x, q.c[1] * IN - cam.z);
      const ends = [0, cell.h / 2, cell.h].map((h) => { const [x, z] = F.out(q.c[0], q.c[1]); return V(x, h, z).multiplyScalar(IN).project(this.app.camera); });
      q.on = ends.every((v) => v.z < 1 && Math.abs(v.x) < 0.9 && Math.abs(v.y) < 0.97); q.off = Math.hypot(ends[1].x, ends[1].y * 0.6);
    }
    const least = Math.max(0.5, Math.min(...spots.map((q) => q.d)));
    const near = spots.sort((p, q) => (p.off + (p.d / least - 1) * 1.2 + (p.on ? 0 : 50)) - (q.off + (q.d / least - 1) * 1.2 + (q.on ? 0 : 50)))[0].c;
    const at = V(near[0], 0, near[1]), H = cell.h, parts = [];
    let y = 0;
    const part = (to, name, solid) => { to = Math.min(to, H); if (to > y + 0.01) parts.push({ from: y, to, name, solid }); y = Math.max(y, to); };
    const levels = [...cell.levels].sort((p, q) => p.hole - q.hole);
    levels.forEach((l, k) => {
      const top = levelTop(l.hole), skin = l.deck ? this.d.surface(cell, l) : top;
      if (this.d.isFloor(cell, l)) { part(skin, 'raised floor', true); return; }
      part(top - BEAM_H, 'clear', false);
      part(skin, k === levels.length - 1 ? 'ceiling' : l.deck ? 'shelf' : 'beam', true);
    });
    part(H, levels.length ? 'open above' : 'open', false);
    const X = at.x + near[2] * 5, Z = at.z + near[3] * 8, P = (h) => V(X, h, Z);
    const tick = (h, r, c) => { o.line(V(X - r, h, Z), V(X + r, h, Z), c); o.line(V(X, h, Z - r), V(X, h, Z + r), c); };
    for (const q of parts) {
      const c = q.solid ? '#ff9d5c' : q.name === 'clear' ? '#8fe3d6' : '#fff4e0';
      o.line(P(q.from), P(q.to), c);
      tick(q.from, 2.5, '#fff4e0');
      o.label(P((q.from + q.to) / 2), `${ftIn(q.to - q.from, true)} ${q.name}`, q.solid ? 'part solid' : 'part');
    }
    tick(0, 5, '#fff4e0'); tick(H, 5, '#fff4e0');
    o.label(P(H + 9), `${ftIn(H, true)} total`, 'total');
    return { at, sum: `${parts.map((q) => ftIn(q.to - q.from, true)).join(' + ')} = <b>${ftIn(H, true)}</b>` };
  }
  frame_beams(o) {
    if (this.active && !(this.d.getCell(this.active.cell.i, this.active.cell.j) === this.active.cell && this.active.cell.levels.includes(this.active.lv))) this.active = null; // undone or removed
    const sub = this.currentSub();
    const L = this.drag ? { cell: this.drag.cell, lv: this.drag.lv } : this.active || (this.hover && this.hover.level);
    if (L) {
      const { cell, lv } = L;
      this.levelBox(o, cell, lv.hole, sub === 'remove' ? COL.remove : COL.edit, false);
      const top = levelTop(lv.hole);
      const { at, sum } = this.heightLine(o, cell, lv);
      // hole ruler labels on the near post
      const close = this.app.camera.position.distanceTo(o.place(at.clone().setY(top)).multiplyScalar(IN)) < 6; // further away they would pile up
      for (let k = -3; close && k <= 3; k++) {
        const hh = lv.hole + k;
        if (hh < 0 || hh > maxHole(cell.h) || k === 0) continue;
        o.label(V(at.x, levelTop(hh) - BEAM_H / 2, at.z), `${k > 0 ? '+' : ''}${k}`, 'hole');
      }
      const peak = lv.hole === Math.min(...this.d.levelGroup(cell, lv).map((g) => maxHole(g.cell.h)));
      const delta = this.drag ? lv.hole - this.drag.startHole : 0;
      const arrow = delta > 0 ? '▲' : delta < 0 ? '▼' : '•';
      this.app.ui.tag(
        `Hole #${lv.hole + 1} <span class="delta">${arrow} ${delta >= 0 ? '+' : ''}${delta} hole${Math.abs(delta) === 1 ? '' : 's'} (${delta >= 0 ? '+' : '−'}${Math.abs(delta) * HOLE_PITCH}″)</span>` +
        `<div class="sub-l">${this.heightNote(cell, lv.hole)}<br>${sum}${peak ? '<br>at its peak height' : ''}${this.active && !this.drag ? '<br>scroll to raise or lower · click to finish' : ''}</div>`, this.mouse);
    } else if (this.hover && this.hover.addCell) {
      const { addCell, hole } = this.hover;
      const bad = addCell.levels.some((l) => Math.abs(l.hole - hole) < 3);
      this.levelBox(o, addCell, hole, bad ? COL.remove : COL.add, sub === 'shelf');
      this.app.ui.tag(`${sub === 'shelf' ? 'New shelf' : 'New beams'} · hole #${hole + 1}<div class="sub-l">${this.heightNote(addCell, hole)}<br>${sub === 'shelf' && this.needsHalf(addCell, hole) ? 'needs 1 full sheet + 1 half sheet (4×4)<br>' : ''}${bad ? 'too close to another beam, scroll to move it' : 'scroll to raise or lower · click to place'}</div>`, this.mouse);
    } else this.app.ui.tag(this.hover && this.hover.floor ? FLOOR_TAG : null, this.mouse);
  }
  floorToast() { this.app.toast('The floor stays where it is. Shelves and the ceiling can move.'); }

  // ------------------------------------------------------------------ DECKS
  /** The empty surface between a pair of beams, under the cursor: no need to hit the thin beams themselves. */
  openLevelAtRay(maxDist) {
    const own = this.ownRays();
    if (Math.abs(this.ray.ray.direction.y) < 1e-5) return null;
    let best = null;
    for (const cell of this.d.cells.values()) for (const lv of cell.levels) {
      if (lv.deck) continue;
      const { o, dir } = own(cell.i);
      const t = (levelTop(lv.hole) - o.y) / dir.y;
      if (t <= 0 || t > maxDist || (best && t >= best.t)) continue;
      const x = o.x + dir.x * t, z = o.z + dir.z * t, [z0, z1] = rowRange(this.d, cell.j);
      if (x < lineX(this.d, cell.i) || x > lineX(this.d, cell.i + 1) || z < z0 || z > z1) continue;
      best = { t, cell, lv };
    }
    return best;
  }
  move_decks() {
    const s = this.pickStructure();
    const onBeam = s && s.ref.kind === 'beam' ? this.levelFromRef(s.ref) : null;
    const L = onBeam || this.openLevelAtRay(s ? s.dist / IN + 2 : Infinity) || (s ? this.levelFromRef(s.ref) : null);
    const changed = L && (!this.hover || !this.hover.level || this.hover.level.lv !== L.lv);
    if (L && this.d.isFloor(L.cell, L.lv)) { this.hover = { floor: true }; return; }
    this.hover = L ? { level: L } : null;
    if (this.stroke && changed) this.applyDeck(L, this.stroke.value);
  }
  down_decks() {
    if (this.hover && this.hover.floor) { this.floorToast(); return; }
    if (!this.hover || !this.hover.level) return;
    const L = this.hover.level;
    this.d.checkpoint();
    this.stroke = { value: !(L.lv.deck && L.lv.front && L.lv.back) };
    this.app.controls.enabled = false;
    this.applyDeck(L, this.stroke.value);
  }
  up_decks() { this.stroke = null; this.app.controls.enabled = true; }
  applyDeck(L, value) {
    const { cell, lv } = L;
    if (lv.deck === value && lv.front && lv.back) return;
    lv.deck = value;
    if (value) { lv.front = true; lv.back = true; if (this.needsHalf(cell, lv.hole)) this.halfToast(); }
    this.app.edited('deck', { noCheckpoint: true });
    const top = levelTop(lv.hole);
    this.app.audio.play(value ? 'wood' : 'remove', { volume: value ? 0.5 : 0.7, delay: value ? 0.27 : 0 }); // thunk as the deck lands
    this.app.decor.puff(this.midOf(cell.i, cell.j, top).multiplyScalar(IN), 7, '#e2c39a', 1);
  }
  frame_decks(o) {
    if (this.hover && this.hover.level) {
      const { cell, lv } = this.hover.level;
      const on = lv.deck && lv.front && lv.back;
      this.levelBox(o, cell, lv.hole, on ? COL.remove : COL.add, true);
      const top = levelTop(lv.hole);
      this.app.ui.tag(`${on ? 'Lift off' : 'Lay'} ${isTea(this.d) && isRack(this.d, cell.j) && this.d.levelGroup(cell, lv).filter((g) => g.lv.deck).length <= 1 ? '12′ × 4′ plywood top' : 'plywood deck'} · hole #${lv.hole + 1}<div class="sub-l">surface at ${ftIn(top + PLY_T, true)}${!on && this.needsHalf(cell, lv.hole) ? '<br>needs 1 full sheet + 1 half sheet (4×4)' : ''}</div>`, this.mouse);
    } else this.app.ui.tag(this.hover && this.hover.floor ? FLOOR_TAG : null, this.mouse);
  }

  // ------------------------------------------------------------------ WALLS
  faces() {
    if (this._facesVersion === this.app.version) return this._faces;
    this._faces = allFaces(this.d);
    this._facesVersion = this.app.version;
    return this._faces;
  }
  slotAtRay() {
    const own = this.ownRays(), o0 = this.ray.ray.origin.clone().divideScalar(IN), down = this.ray.ray.direction.y;
    // Only faces in front of the first solid thing the ray hits (ground, a post, a sheet, a deck) can be picked —
    // otherwise a click on the ground or through a post grabs some face hidden behind it.
    let tMax = Infinity;
    if (down < -1e-6) tMax = -o0.y / down;
    const solid = this.pickStructure();
    if (solid) tMax = Math.min(tMax, solid.dist / IN);
    tMax += 8; // sheets sit ~4″ off the post centreline; allow picking the face a sheet hangs on
    let best = null;
    for (const f of this.faces()) {
      const fo = faceOrigin(this.d, f.axis, f.a, f.b), { o, dir } = own(f.a);
      let t, u, y;
      if (f.axis === 'z') {
        const zc = fo.z;
        if (Math.abs(dir.z) < 1e-6) continue;
        t = (zc - o.z) / dir.z;
        if (t <= 0) continue;
        const x = o.x + dir.x * t; y = o.y + dir.y * t;
        u = x - fo.x;
      } else {
        const xc = fo.x;
        if (Math.abs(dir.x) < 1e-6) continue;
        t = (xc - o.x) / dir.x;
        if (t <= 0) continue;
        const z = o.z + dir.z * t; y = o.y + dir.y * t;
        u = z - fo.z;
      }
      if (t > tMax || (best && t >= best.t)) continue;
      const slots = this.d.faceSlots(f.axis, f.a, f.b);
      const cands = slots.filter((s) => (s.pick ? u >= s.pick[0] && u <= s.pick[1] : u >= s.u - 1.5 && u <= s.u + s.w + 1.5) && y >= s.v && y <= s.v + s.h);
      if (!cands.length) continue;
      const tierWanted = Math.floor(y / 96);
      const s = cands.find((q) => q.tier === tierWanted) || cands[cands.length - 1];
      best = { t, face: f, slot: s };
    }
    if (!best) return null;
    const f = best.face, { o } = own(f.a);
    const camSide = f.axis === 'z' ? Math.sign(o.z - faceOrigin(this.d, f.axis, f.a, f.b).z) || -1 : Math.sign(o.x - faceOrigin(this.d, f.axis, f.a, f.b).x) || -1;
    best.side = this.d.defaultSide(f.axis, f.a, f.b, camSide);
    best.key = slotKey(f.axis, f.a, f.b, best.slot.col, best.slot.tier);
    return best;
  }
  slotBox(o, h, color, opacity = 0.3) {
    const { face: f, slot: s, side } = h;
    const off = side * (POST / 2 + 0.35 + PLY_T / 2 + s.layer * (PLY_T + 0.05));
    const fo = faceOrigin(this.d, f.axis, f.a, f.b, side);
    o.at(frameOf(this.d, f.a));
    if (f.axis === 'z') {
      const x0 = fo.x + s.u, z = fo.z + off;
      o.box(V(x0, s.v, z - 0.6), V(x0 + s.w, s.v + s.h, z + 0.6), color, opacity);
    } else {
      const z0 = fo.z + s.u, x = fo.x + off;
      o.box(V(x - 0.6, s.v, z0), V(x + 0.6, s.v + s.h, z0 + s.w), color, opacity);
    }
  }
  move_walls() {
    const h = this.slotAtRay();
    const changed = h && (!this.hover || this.hover.key !== h.key);
    this.hover = h;
    if (this.stroke && changed) this.applyWall(h, true);
  }
  down_walls() {
    if (!this.hover) return;
    this.d.checkpoint();
    this.stroke = { n: 0 };
    this.app.controls.enabled = false;
    this.applyWall(this.hover, false);
  }
  up_walls() {
    this.app.controls.enabled = true;
    if (this.stroke && this.stroke.n === 0) this.d.undoStack.pop();
    this.stroke = null;
  }
  applyWall(h, quiet) {
    const sub = this.currentSub();
    const { face: f, slot: s, side } = h;
    const cur = this.d.getPanel(f.axis, f.a, f.b, s.col, s.tier);
    if (sub === 'remove') {
      if (!cur) return;
      this.d.setPanel(f.axis, f.a, f.b, s.col, s.tier, null);
      this.stroke.n++;
      this.app.edited('wall', { noCheckpoint: true });
      this.app.audio.play('remove', { volume: 0.6 });
      this.puffAtSlot(h, '#e2c39a');
      return;
    }
    if (cur && cur.type === sub && cur.side === side) return;
    let note = '';
    if (sub === 'door' || sub === 'open') {
      const conf = this.d.doorConflicts(f.axis, f.a, f.b, s.tier, s.col);
      if (!conf.ok) {
        if (!quiet) { this.app.toast(conf.reason); this.app.audio.play('error', { volume: 0.4 }); }
        return;
      }
      if (conf.remove.length) {
        for (const r of conf.remove) r.lv[r.faceName] = false;
        for (const c of this.d.cells.values()) c.levels = c.levels.filter((l) => l.front || l.back);
        note = `Cleared ${conf.remove.length} beam${conf.remove.length > 1 ? 's' : ''} for the doorway`;
      }
    }
    this.d.setPanel(f.axis, f.a, f.b, s.col, s.tier, { type: sub, side, paint: cur && cur.paint ? cur.paint : (sub === 'wall' || sub === 'door' ? this.app.settings.wallPaint : 'natural') });
    this.stroke.n++;
    this.app.edited('wall', { noCheckpoint: true });
    if (note) { this.app.toast('✨ ' + note); this.app.audio.play('pop', { volume: 0.38, rate: 0.8, delay: 0.12 }); }
    this.app.audio.play(sub === 'window' ? 'glass' : sub === 'door' ? 'creak' : sub === 'open' ? 'pluck' : 'wood', { volume: 0.7 });
    if (sub === 'wall' || sub === 'window') this.app.audio.play('wood', { volume: 0.35, pitch: 0.2, delay: 0.42, throttle: 0 }); // the sheet slapping upright
    this.puffAtSlot(h, '#e8cfa6');
  }
  puffAtSlot(h, color) {
    const { face: f, slot: s } = h;
    const fo = faceOrigin(this.d, f.axis, f.a, f.b);
    const p = f.axis === 'z' ? V(fo.x + s.u + s.w / 2, s.v + 4, fo.z) : V(fo.x, s.v + 4, fo.z + s.u + s.w / 2);
    [p.x, p.z] = frameOf(this.d, f.a).out(p.x, p.z);
    this.app.decor.puff(p.multiplyScalar(IN), 6, color, 0.9);
  }
  frame_walls(o) {
    const sub = this.currentSub();
    if (!this.hover) { this.app.ui.tag(null); return; }
    const h = this.hover;
    let color = COL[sub] || COL.wall;
    let msg = '';
    if (sub === 'door' || sub === 'open') {
      const conf = this.d.doorConflicts(h.face.axis, h.face.a, h.face.b, h.slot.tier, h.slot.col);
      if (!conf.ok) { color = COL.remove; msg = conf.reason; }
      else if (conf.remove.length) { color = COL.warn; msg = `will clear ${conf.remove.length} beam${conf.remove.length > 1 ? 's' : ''}`; }
    }
    this.slotBox(o, h, color, 0.32);
    const names = { wall: '4×8 plywood sheet', window: 'Twin-wall window sheet', door: 'Hinged door (full sheet)', open: 'Open doorway', remove: 'Remove sheet' };
    const s = h.slot;
    this.app.ui.tag(`${names[sub]}<div class="sub-l">${s.orient === 'h' ? 'laid flat 8′×4′' : 'standing 4′×8′'} · tier ${s.tier + 1}${s.cover ? ' (laps the middle joint)' : s.layer ? ' (overlap layer)' : ''}${msg ? ' · ' + msg : ''}</div>`, this.mouse);
  }

  // ------------------------------------------------------------------ PAINT
  /** The piece of wood an element id stands for: a wall sheet or door (panel), or a floor / ceiling sheet (deck). */
  woodOf(id, kind) {
    if (!id) return null;
    if (kind === 'door' || id.startsWith('panel:')) {
      const key = kind === 'door' ? id : id.split(':')[1], p = this.d.panels.get(key);
      return p && p.type !== 'window' && p.type !== 'open' ? { id, get: () => p.paint, set: (v) => { p.paint = v; } } : null;
    }
    if (!id.startsWith('deck:')) return null;
    return { id, get: () => this.d.deckPaint.get(id) || 'natural', set: (v) => { if (v === 'natural') this.d.deckPaint.delete(id); else this.d.deckPaint.set(id, v); } };
  }
  paintWood(w, paint) {
    this.app.settings.paint = paint;
    if (!w || w.get() === paint) return;
    this.d.checkpoint();
    w.set(paint);
    this.app.edited('paint', { noCheckpoint: true, noPop: true });
    this.app.audio.play('swish', { volume: 0.35, pitch: 0.15 });
  }
  brushing() { return this.tool === 'paint' && this.currentSub() !== 'sheet'; }
  /** The wall sheet face under the cursor: which plane, and where on it. */
  wallAt() {
    const s = this.pickStructure();
    if (!s || s.ref.kind !== 'panel') return null;
    const q = this.app.builder.sheets.get(s.ref.key);
    if (!q) return null;
    const [nx, nz] = q.f.undir(s.normal.x, s.normal.z), [x, z] = q.f.back(s.point.x, s.point.z), n = q.plane === 'z' ? nz : nx;
    if (Math.abs(n) < 0.7) return null; // its thin edge
    return { plane: q.plane, c: q.plane === 'z' ? q.cz : q.cx, f: n > 0 ? 1 : -1, turn: q.f, p: [q.plane === 'z' ? x : z, s.point.y], point: V(x, s.point.y, z) };
  }
  brushMove() {
    const w = this.wallAt(), B = this.brush, s = this.app.settings;
    this.hover = w ? { wall: w } : null;
    if (!B || !this.stroke) return;
    if (!w) { B.last = null; B.open.clear(); return; }
    const same = B.last && B.last.plane === w.plane && B.last.f === w.f && B.last.turn.a === w.turn.a && Math.abs(B.last.c - w.c) < 2;
    if (same && Math.hypot(w.p[0] - B.last.p[0], w.p[1] - B.last.p[1]) < 0.4) return;
    if (!same) B.open.clear();
    if (this.app.mural.dab(w, same ? B.last.p : w.p, w.p, this.currentSub() === 'erase' ? null : s.brush, s.brushSize, B.open)) this.stroke.n++;
    B.last = w;
  }
  move_paint() {
    if (this.brushing()) { this.brushMove(); return; }
    const s = this.pickStructure(), w = s && (s.ref.kind === 'door' ? this.woodOf(s.ref.key, 'door') : this.woodOf(s.el));
    const fresh = w && (!this.hover || !this.hover.wood || this.hover.wood.id !== w.id);
    this.hover = w ? { wood: w, door: s.ref.kind === 'door' } : null;
    if (this.stroke && fresh) this.applyPaint(w);
  }
  down_paint() {
    if (this.brushing()) {
      if (!this.wallAt()) return;
      this.d.checkpoint();
      this.stroke = { n: 0 }; this.brush = { last: null, open: new Map() };
      this.app.controls.enabled = false;
      this.brushMove();
      this.app.audio.play('swish', { volume: 0.2, pitch: 0.2 });
      return;
    }
    if (!this.hover || !this.hover.wood) return;
    this.d.checkpoint();
    this.stroke = { n: 0 };
    this.app.controls.enabled = false;
    this.applyPaint(this.hover.wood);
  }
  up_paint() {
    this.app.controls.enabled = true;
    if (this.brush) { this.brush = null; if (this.stroke && this.stroke.n) this.app.edited('mural', { noCheckpoint: true, noPop: true }); }
    if (this.stroke && !this.stroke.n) this.d.undoStack.pop(); this.stroke = null; }
  applyPaint(w) {
    const paint = this.app.settings.paint;
    if (w.get() === paint) return;
    w.set(paint);
    this.stroke.n++;
    this.app.edited('paint', { noCheckpoint: true, noPop: true });
    this.app.audio.play('swish', { volume: 0.35, pitch: 0.15 });
  }
  frame_paint(o) {
    const h = this.hover;
    if (this.brushing()) {
      const w = h && h.wall, s = this.app.settings;
      this.app.ui.tag(w || this.stroke ? null : 'Drag on a wall to paint', this.mouse);
      if (!w) return;
      const r = s.brushSize / 2, col = this.currentSub() === 'erase' ? '#ffffff' : s.brush; // a ring the size of the brush
      const at = (a) => { const u = w.p[0] + Math.cos(a) * r, y = w.p[1] + Math.sin(a) * r, c = (w.plane === 'z' ? w.point.z : w.point.x) + w.f * 0.3; return w.plane === 'z' ? V(u, y, c) : V(c, y, u); };
      o.at(w.turn);
      for (let i = 0; i < 28; i++) { o.line(at((i / 28) * Math.PI * 2), at(((i + 1) / 28) * Math.PI * 2), i % 2 ? '#ffffff' : col); }
      return;
    }
    if (!h || !h.wood) { this.app.ui.tag(null); return; }
    const q = PAINTS.find((p) => p.id === this.app.settings.paint), b = this.thingBox({ type: h.door ? 'door' : 'element', id: h.wood.id });
    if (b) o.at(b.f).box(b.min.clone().subScalar(0.3), b.max.clone().addScalar(0.3), q.color || '#e8c9a0', 0.35);
    this.app.ui.tag(`Paint · ${q.name}`, this.mouse);
  }

  // ------------------------------------------------------------------ FABRIC
  /** The fabric spot under the cursor. Sheets screwed right over it don't block it, so it also works from outside. */
  clothFrame(sp) { return frameOf(this.d, +sp.key.split('|')[1]); }
  move_fabric() {
    const own = this.ownRays(), rays = new Map(), rayFor = (sp) => { const k = bandOf(+sp.key.split('|')[1]); if (!rays.has(k)) { const { o, dir } = own(+sp.key.split('|')[1]); rays.set(k, new THREE.Ray(o.multiplyScalar(IN), dir)); } return rays.get(k); };
    const sub = this.currentSub(), s = this.pickStructure(), far = s ? s.dist + 14 * IN : Infinity;
    const list = sub === 'remove' ? [...this.d.cloths.keys()].map((k) => clothSpot(this.d, k)).filter(Boolean) : clothSpots(this.d, sub);
    let best = null;
    for (const sp of list) {
      const b = clothBox(sp), ray = rayFor(sp);
      this._box.min.fromArray(b.min).multiplyScalar(IN); this._box.max.fromArray(b.max).multiplyScalar(IN);
      if (!ray.intersectBox(this._box, this._hit)) continue;
      const dist = this._hit.distanceTo(ray.origin);
      if (dist <= far && (!best || dist < best.dist)) best = { dist, sp };
    }
    const fresh = best && (!this.hover || !this.hover.sp || this.hover.sp.key !== best.sp.key);
    this.hover = best ? { sp: best.sp } : null;
    if (this.stroke && fresh) this.applyFabric(best.sp, true);
  }
  down_fabric() {
    if (!this.hover || !this.hover.sp) return;
    this.d.checkpoint();
    this.stroke = { n: 0 };
    this.app.controls.enabled = false;
    this.applyFabric(this.hover.sp, !!(this.press && this.press.stroke));
  }
  up_fabric() { this.app.controls.enabled = true; if (this.stroke && !this.stroke.n) this.d.undoStack.pop(); this.stroke = null; }
  applyFabric(sp, sweeping) {
    const { cloth: color, clothPattern: pattern } = this.app.settings, was = this.d.cloths.get(sp.key);
    if (this.currentSub() === 'remove') { if (was) { this.stroke.n++; this.takeDown(sp.key); } return; }
    const same = was && was.color === color && was.pattern === pattern;
    if (same && (sweeping || sp.kind !== 'curtain')) return;
    this.d.cloths.set(sp.key, { color, pattern, variant: was ? (same ? 1 - (was.variant || 0) : was.variant) : 0 });
    this.stroke.n++;
    this.app.edited('fabric', { noCheckpoint: true });
    this.app.audio.play('cloth', { volume: 0.75, pitch: 0.1 });
  }
  takeDown(key) {
    this.d.cloths.delete(key);
    this.app.edited('fabric', { noCheckpoint: true });
    this.app.audio.play('cloth', { volume: 0.5, rate: 0.8 });
  }
  /** Panel buttons: dress every spot of the chosen kind, or take all fabric down. */
  dressAll(kind) {
    const { cloth: color, clothPattern: pattern } = this.app.settings;
    if (!kind && !this.d.cloths.size) return;
    this.d.checkpoint();
    if (!kind) this.d.cloths.clear();
    else for (const sp of clothSpots(this.d, kind)) this.d.cloths.set(sp.key, { ...this.d.cloths.get(sp.key), color, pattern });
    this.app.edited('fabric', { noCheckpoint: true });
    this.app.audio.play('cloth', { volume: 0.8 });
  }
  frame_fabric(o) {
    const sp = this.hover && this.hover.sp;
    if (!sp) { this.app.ui.tag(null); return; }
    const b = clothBox(sp), s = this.app.settings, was = this.d.cloths.get(sp.key), off = this.currentSub() === 'remove';
    o.at(this.clothFrame(sp)).box(new THREE.Vector3(...b.min), new THREE.Vector3(...b.max), off ? COL.remove : s.cloth, was && !off ? 0.12 : 0.35);
    const name = { wrap: 'Rack wrap', curtain: 'Curtain', canopy: 'Ceiling cloth' }[sp.kind], same = was && was.color === s.cloth && was.pattern === s.clothPattern;
    const tip = off ? 'click to take it down' : !was ? `${PATTERNS[s.clothPattern]} · click to hang` : !same ? 'click to change its colour' : sp.kind === 'curtain' ? (was.variant ? 'click to let it fall closed' : 'click to tie it back') : 'Del to take it down';
    this.app.ui.tag(`${name}<div class="sub-l">${tip}</div>`, this.mouse);
  }

  // ------------------------------------------------------------------ FURNISH / LIGHTS
  /** The item a furnish button makes: the pump comes as part of a jug. */
  itemType() { const s = this.currentSub(); return s === 'pump' ? 'jug' : s; }
  variantFor(type) {
    const s = this.app.settings;
    if (type === 'jug') return this.currentSub() === 'pump' ? 1 : 0;
    return { stairs: s.stairRise, chair: s.chairStyle, couch: s.couchShape, dining: s.diningSize, rug: s.rugStyle }[type] || 0;
  }
  /** The pump button on a jug that has none fits one; on a jug that has one, takes it off. */
  pumpJug(id) {
    const p = this.d.props.find((q) => q.id === id);
    if (!p || p.type !== 'jug' || this.currentSub() !== 'pump') return false;
    this.d.checkpoint();
    p.variant = p.variant ? 0 : 1;
    this.app.edited('prop', { noCheckpoint: true });
    this.app.audio.play('pop', { volume: 0.6 });
    return true;
  }
  /** Straight → L → mirrored L → U → straight. */
  evolveCouch(id) {
    const p = this.d.props.find((q) => q.id === id);
    if (!p || p.type !== 'couch') return false;
    this.d.checkpoint();
    p.variant = ((p.variant || 0) + 1) % 4;
    this.app.edited('prop', { noCheckpoint: true });
    this.app.audio.play('cloth', { volume: 0.7 });
    this.app.audio.play('pluck', { volume: 0.35, delay: 0.12 });
    this.app.decor.puff(V(p.x, p.y, p.z).multiplyScalar(IN), 7, '#d9b48c', 0.9);
    return true;
  }
  layMat() {
    const p = this.hover && this.hover.point;
    const near = (q) => { const c = Math.cos(p.turn), s = Math.sin(p.turn), x = q.x - p.x, z = q.z - p.z; return Math.abs(x * c - z * s) < MAT_SIZE - 1 && Math.abs(x * s + z * c) < MAT_SIZE - 1; };
    if (!p || this.d.props.some((q) => q.type === 'mat' && near(q) && Math.abs(q.y - p.y) < 6)) return;
    if (!this.matStroke.n++) this.d.checkpoint();
    this.d.props.push({ id: newId(), type: 'mat', x: p.x, y: p.y, z: p.z, rot: p.turn, color: this.app.settings.fabric, variant: 0 });
    this.app.edited('prop', { noCheckpoint: true });
    this.app.audio.play('cloth', { volume: 0.5, pitch: 0.15 });
  }
  updateGhost() {
    const type = this.carry ? this.carry.type : this.tool === 'furnish' || this.tool === 'lights' ? this.itemType() : null;
    const key = type ? `${type}|${this.variantFor(type)}|${this.carry ? this.carry.id : ''}|${this.app.settings.fabric}|${this.app.settings.stairRise}` : null;
    if (key === this.ghostType) return;
    if (this.ghost) { this.app.decor.group.remove(this.ghost); this.ghost = null; }
    this.ghostType = key;
    if (!type || type === 'string') return;
    const p = this.carry ? { ...this.carry } : { type, x: 0, y: 0, z: 0, rot: 0, color: this.app.settings.fabric, variant: this.variantFor(type) };
    const built = buildProp(this.app.materials, p);
    const gm = new THREE.MeshStandardMaterial({ color: '#fff2dc', transparent: true, opacity: 0.55, emissive: '#ffb070', emissiveIntensity: 0.25, depthWrite: false });
    built.group.traverse((m) => { if (m.isMesh) { m.material = gm; m.castShadow = false; m.receiveShadow = false; } });
    this.ghost = built.group;
    this.ghost.visible = false;
    this.app.decor.group.add(this.ghost);
  }
  /** Fire pits: bare ground only, well away from the racks. Shows it on the preview. */
  checkFire(type, p) {
    const site = isSite({ type });
    this.tooClose = !!p && (type === 'firepit' ? !fireOk(this.d, p.x, p.z, p.y) : site && !trailerOk(this.d, { id: '', ...this.carry, type, x: p.x, y: p.y, z: p.z, rot: this.ghostRot }));
    if (this.ghost) this.ghost.traverse((m) => { if (m.isMesh) { m.material.color.set(this.tooClose ? '#ff6a5a' : '#fff2dc'); m.material.emissive.set(this.tooClose ? '#d02818' : '#ffb070'); } });
  }
  refuseFire(type) { this.app.toast(isSite({ type }) ? 'It needs open ground, clear of racks, fires and what is parked there' : 'A fire pit goes on open ground, at least 6′ from racks and trailers'); this.app.audio.play('error', { volume: 0.4 }); }
  snapStep() { return this.app.keys.shift ? 0.5 : this.app.settings.snap || 0.5; }
  /** The grid starts at the building's outside corner, so it lines up with walls and plywood seams. */
  snapOrigin(p) { const c = p && cellAtPoint(this.d, p.x, p.z); return c ? boxOf(this.d, buildingAt(this.d, c.i, c.j)) : this.d.extents() || { x0: 0, z0: 0 }; }
  /** A point moved to the grid of the building it is in. `turn` is the angle that building stands at. */
  snapTo(p, snap, half = 0) {
    const { x0, z0, f = STRAIGHT } = this.snapOrigin(p), [x, z] = f.back(p.x, p.z), on = (v, o) => o + (half ? Math.floor((v - o) / snap) + half : Math.round((v - o) / snap)) * snap;
    [p.x, p.z] = f.out(on(x, x0), on(z, z0));
    p.turn = f.a;
    return p;
  }
  placeAt() {
    const s = this.surface();
    if (!s) return null;
    const type = this.carry ? this.carry.type : this.itemType();
    if (type === 'mat') {
      // mats tile edge to edge on their own 2 ft grid
      return this.snapTo(V(s.p.x, Math.max(0, s.p.y), s.p.z), MAT_SIZE, 0.5);
    }
    const lift = this.onMat ? MAT_T : 0; // sit on top of a mat, not inside it
    return this.snapTo(V(s.p.x, Math.max(0, s.p.y) + lift, s.p.z), this.snapStep());
  }
  move_furnish() { this.moveProp(); }
  move_lights() {
    if (this.currentSub() === 'string') {
      const s = this.pickStructure();
      let p = s ? s.point : null;
      if (!p) { const g = this.surface(); p = g ? g.p.clone().add(V(0, 84, 0)) : null; }
      if (p) p = V(Math.round(p.x / 3) * 3, Math.round(p.y / 3) * 3, Math.round(p.z / 3) * 3);
      this.hover = p ? { point: p } : null;
      return;
    }
    this.moveProp();
  }
  moveProp() {
    this.updateGhost();
    const pp = this.pickProp();
    this.hoverProp = !this.carry && pp ? pp.id : null;
    // a rug under the cursor is a surface, not an obstacle: click places on it, drag carries it
    const under = pp ? (this.d.props.find((q) => q.id === pp.id) || {}).type : null;
    this.onMat = under === 'mat';
    this.hoverRug = !!(this.hoverProp && (under === 'rug' || under === 'mat') && this.currentSub() !== under);
    const p = this.placeAt();
    if (this.ghost) {
      this.ghost.visible = !!p && (!this.hoverProp || this.hoverRug);
      if (p) { this.ghost.position.copy(p); this.ghost.rotation.y = this.turnFor(p); }
    }
    this.hover = p ? { point: p } : null;
    this.checkFire(this.carry ? this.carry.type : this.itemType(), p);
    if (this.matStroke && this.mouse.down) this.layMat();
  }
  /** A new item is turned from the angle of the building it is put in. */
  turnFor(p) { const t = this.itemType(); return t === 'mat' ? p.turn : t === 'trailer' ? this.ghostRot : this.ghostRot + p.turn; }
  down_furnish() {
    if (this.tool === 'furnish' && this.currentSub() === 'mat' && (!this.hoverProp || this.hoverRug)) { this.matStroke = { n: 0 }; this.layMat(); return; }
    this.pressProp = this.hoverProp; if (this.pressProp) this.app.controls.enabled = false; }
  down_lights() { if (this.currentSub() !== 'string') this.down_furnish(); }
  up_furnish() {
    this.app.controls.enabled = true;
    if (this.matStroke) { this.matStroke = null; this.pressProp = null; return; }
    const pressed = this.pressProp;
    this.pressProp = null;
    if (pressed && this.tool === 'furnish' && this.mouse.moved <= 6 && (this.evolveCouch(pressed) || this.pumpJug(pressed))) return;
    if ((pressed && !this.hoverRug) || this.mouse.moved > 6 || !this.hover) return;
    const type = this.itemType();
    const p = this.hover.point;
    if (this.tooClose) { this.refuseFire(type); return; }
    this.d.checkpoint();
    this.d.props.push({ id: newId(), type, x: p.x, y: p.y, z: p.z, rot: this.turnFor(p), color: this.app.settings.fabric, variant: this.variantFor(type) });
    this.app.edited('prop', { noCheckpoint: true });
    this.app.audio.play(['couch', 'armchair', 'rug', 'stool', 'floorchair', 'zafu', 'mat'].includes(type) ? 'cloth' : type === 'lamp' || type === 'lantern' ? 'glass' : 'wood', { volume: 0.75 });
    this.app.decor.puff(p.clone().multiplyScalar(IN), 8, '#d9b48c', 0.9);
  }
  up_lights() {
    if (this.currentSub() !== 'string') return this.up_furnish();
    if (this.mouse.moved > 6 || !this.hover) return;
    const p = this.hover.point;
    if (!this.stringStart) { this.stringStart = p.clone(); this.app.audio.play('pluck', { volume: 0.6 }); return; }
    if (p.distanceTo(this.stringStart) < 24) return;
    this.d.checkpoint();
    this.d.strings.push({ id: newId(), a: this.stringStart.toArray(), b: p.toArray(), sag: this.stringSag, color: null });
    this.stringStart = null;
    this.app.edited('prop', { noCheckpoint: true });
    this.app.audio.play('glass', { volume: 0.6 });
    this.app.audio.play('bong', { volume: 0.25, delay: 0.1 });
  }
  removeProp(id) {
    this.d.checkpoint();
    const p = this.d.props.find((q) => q.id === id);
    if (p && (isFixed(p) || isHeld(this.d, p))) { this.d.undoStack.pop(); return; }
    this.d.props = this.d.props.filter((q) => q.id !== id);
    this.d.strings = this.d.strings.filter((q) => q.id !== id);
    this.app.edited('prop', { noCheckpoint: true });
    this.app.audio.play('remove', { volume: 0.6 });
    if (p) this.app.decor.puff(V(p.x, p.y, p.z).multiplyScalar(IN), 8, '#d9b48c', 0.9);
  }
  frame_furnish(o) {
    if (this.hoverProp) {
      const it = this.app.decor.items.get(this.hoverProp);
      if (it) {
        const bb = new THREE.Box3().setFromObject(it.group);
        o.box(bb.min.clone().divideScalar(IN), bb.max.clone().divideScalar(IN), COL.edit, 0.12);
        const name = it.kind === 'string' ? 'String lights' : PROP_TYPES[it.obj.type]?.name;
        const tip = this.hoverRug ? `click to place ${PROP_TYPES[this.itemType()]?.name || ''} on it · drag to move rug` : (it.obj.type === 'couch' ? `${COUCH_SHAPES[it.obj.variant || 0]} · click to evolve it · ` : it.obj.type === 'jug' && this.currentSub() === 'pump' ? `click to ${it.obj.variant ? 'take the pump off' : 'put the pump on'} · ` : '') + 'drag to move · Del to remove';
        this.app.ui.tag(`${name}<div class="sub-l">${tip}</div>`, this.mouse);
        return;
      }
    }
    if (this.hover && this.hover.point) {
      const t = this.carry ? this.carry.type : this.itemType();
      const p = this.hover.point;
      this.app.ui.tag(`${(this.carry && kindName(this.carry)) || PROP_TYPES[t]?.name || t}${t === 'jug' && this.variantFor(t) ? ' with electric pump' : ''}<div class="sub-l">${this.tooClose ? (isSite({ type: t }) ? 'needs open ground, clear of everything' : 'needs open ground, 6′ from the racks') : `${ftIn(p.y, true)} up · ${Math.round(((this.ghostRot * 180) / Math.PI) % 360)}° · ${this.carry ? 'scroll' : 'R'} to rotate`}</div>`, this.mouse);
    } else this.app.ui.tag(null);
  }
  frame_lights(o) {
    if (this.currentSub() !== 'string') return this.frame_furnish(o);
    if (this.stringPreview) this.dropPreview();
    if (this.hover && this.hover.point) {
      o.box(this.hover.point.clone().subScalar(1.5), this.hover.point.clone().addScalar(1.5), COL.add, 0.8);
      if (this.stringStart) {
        const len = this.stringStart.distanceTo(this.hover.point);
        if (len > 6) {
          const built = buildString(this.app.materials, { a: this.stringStart.toArray(), b: this.hover.point.toArray(), sag: this.stringSag });
          this.stringPreview = built.group;
          this.app.decor.group.add(built.group);
        }
        this.app.ui.tag(`String lights · ${ftIn(len)}<div class="sub-l">${Math.max(2, Math.floor(len / 18))} bulbs · sag ${this.stringSag}″ (Shift+scroll)</div>`, this.mouse);
      } else this.app.ui.tag('Click to start a string of lights', this.mouse);
    } else this.app.ui.tag(null);
  }

  dropPreview() {
    this.app.decor.group.remove(this.stringPreview);
    this.stringPreview.traverse((m) => { if (m.geometry && (m.geometry.type === 'TubeGeometry' || m.geometry.type === 'SphereGeometry')) m.geometry.dispose(); });
    this.stringPreview = null;
  }
  frame(o) {
    this.outlined = null;
    this.frameTool(o);
    this.app.post.outline.show(this.outlined);
  }
  frameTool(o) {
    const mode = this.mouse.down && this.press ? this.press.mode : null;
    if (mode === 'grab') this.call('frame_', o, 'grab');
    else if (mode === 'orbit') { if (this.tool === 'look') this.call('frame_', o); else this.app.ui.tag(null); if (this.ghost) this.ghost.visible = false; }
    else if (this['frame_' + this.tool]) this.call('frame_', o);
    else this.app.ui.tag(null);
    if (this.tool !== 'lights' && this.stringPreview) this.dropPreview();
    if (this.ghost && this.tool !== 'furnish' && this.tool !== 'lights' && !this.carry) this.ghost.visible = false;
  }
}

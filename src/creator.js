import * as THREE from 'three';
import { icon } from './icons.js';
import { ROOMS } from './generator.js';
import { layoutsFor } from './teaGenerator.js';
import { ANNEX_LAYOUTS, ENTRANCES } from './annex.js';
import { inAnnex } from './dock.js';
import { dropBuilding } from './actions.js';
import { WIDTHS, LENGTHS, sizeName, sizeRect, findSpot, boxOf, buildingAt, roomAt, shapeOf, canAdd, middleOf, labelOf } from './buildings.js';
import { ftIn, levelTop, JOIST } from './config.js';
import { cellAtPoint, lineX, rowRange, isTea, frameOf } from './layout.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);

/** A new building where the ground was clicked: its size, how it is designed, then Create. For one that stands: another size or a new design. */
export class Creator {
  constructor(app) {
    this.app = app;
    this.el = document.getElementById('creator');
    this.isOpen = false; this.w = 2; this.len = 24; this.layout = 'any'; this.roomWants = new Set(['lounge']);
    this.annexWants = new Set(['dining', 'kitchen', 'lounge', 'fabric']); this.annexLayout = 'any'; this.way = 'any';
    this.el.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); this.close(); } });
  }
  /** `replace` is a building to redesign, `cell` the bay of it that was clicked. */
  open({ replace = null, cell = null, at = null } = {}) {
    const app = this.app, T = app.tools, m = T.mouse;
    if (app.state !== 'build') return;
    app.ui.closePop(); app.materials.close(true);
    const g = at || T.ground();
    this.aim = g && Math.hypot(g.x, g.z) < (app.design.site ? 4200 : 3000) ? { x: g.x, z: g.z } : { x: 0, z: 0 };
    this.under = null;
    if (at) this.under = null; else if (!replace) { const s = T.thingAtCursor(), c = s && app.cellOf(s); if (c) this.under = buildingAt(app.design, c.i, c.j); }
    else this.under = replace;
    this.replace = !!replace;
    this.seed = app.randomSeed(); this.isOpen = true;
    this.cell = cell || (replace && replace[0]); this.whole = true; this.keep = null;
    if (this.replace) this.startRedesign();
    app.selectTool('create', true);
    this.render();
    // beside the mouse, but never over the spot it points at
    const W = 348, right = (m.x ?? innerWidth / 2) + 70;
    this.el.style.left = `${right + W < innerWidth - 16 ? right : Math.max(16, (m.x ?? 0) - W - 70)}px`;
    clearTimeout(this._t);
    this.el.classList.remove('hidden'); // first, or it has no height to place it by
    this.place();
    requestAnimationFrame(() => this.el.classList.add('show'));
    app.audio.play('open', { volume: 0.45 });
    app.audio.play('swish', { volume: 0.2, rate: 1.1 });
  }
  /** A redesign keeps the building where it is, and as big as it is until another size is picked. */
  startRedesign() {
    const d = this.app.design;
    this.aim = middleOf(this.box(this.under));
    this.keep = shapeOf(d, this.under);
    if (this.keep) { this.w = this.keep.w; this.len = this.keep.len; }
    if (!this.under.includes(this.cell)) this.cell = this.under[0];
    const p = (d.plan || '').match(/^tea:(\w+)/);
    this.layout = p && layoutsFor(this.w, this.len)[p[1]] ? p[1] : 'any';
    this.findRoom();
  }
  findRoom() {
    const d = this.app.design;
    this.room = isTea(d) && d.span === 144 ? roomAt(d, this.cell.i, this.cell.j) : null;
    this.many = !!this.room && this.room.length < this.under.length;
    if (!this.room) this.whole = true;
  }
  place() {
    // the height it is growing to, not the one it has halfway through unfolding
    const box = this.el.querySelector('.cr-in'), more = box.querySelector('.cr-more'), full = box.scrollHeight - more.offsetHeight + (more.classList.contains('open') ? more.firstElementChild.scrollHeight : 0);
    const h = Math.min(full, innerHeight - 104), y = (this.app.tools.mouse.y ?? innerHeight / 2) - 120;
    this.el.classList.toggle('aside', !!this.replace); // leave the building in view
    this.el.style.top = `${Math.max(84, Math.min(innerHeight - h - 20, y))}px`;
  }
  close(silent) {
    if (!this.isOpen) return;
    this.isOpen = false;
    this.el.classList.remove('show');
    clearTimeout(this._t); this._t = setTimeout(() => { if (!this.isOpen) this.el.classList.add('hidden'); }, 260);
    if (this.app.tools.tool === 'create') this.app.selectTool('look', true);
    if (!silent) this.app.audio.play('close', { volume: 0.4 });
  }
  /** The room at the Mesa has a Redesign of its own: it stays joined, and always has a way in from outside. */
  get annex() { return this.replace && !!this.under && inAnnex(this.app.design, this.under[0]); }
  get annexPlan() { return { layout: this.annexLayout, way: this.way, rooms: [...this.annexWants].join(',') }; }
  box(cells) { return boxOf(this.app.design, cells); }
  get fresh() { return !canAdd(this.app.design); }
  spot() {
    const { w, len } = this, key = [w, len, this.aim.x, this.aim.z, this.replace, this.app.version].join();
    if (key !== this._key) { this._key = key; this._spot = this.fresh ? sizeRect(-(w * 147) / 2, 0, w, len) : findSpot(this.app.design, this.aim.x, this.aim.z, w, len, this.replace ? this.under : []); }
    return this._spot;
  }
  /** The outline on the ground while the panel is open. */
  frame(o) {
    if (this.replace && (this.keep || !this.whole || this.annex)) {
      // the building, or the one room, that will change
      const d = this.app.design, y = levelTop(0) + JOIST;
      o.at(frameOf(d, this.under[0].i));
      for (const c of this.whole ? this.under : this.room) { const [z0, z1] = rowRange(d, c.j); o.box(V(lineX(d, c.i), y, z0), V(lineX(d, c.i + 1), y + 3, z1), '#ffb27a', 0.22); }
      return;
    }
    const s = this.spot();
    if (!s) return;
    const { x0, x1, z0, z1 } = s;
    o.box(V(x0, 0, z0), V(x1, 144, z1), '#ffb27a', 0.1);
    o.box(V(x0, 0, z0), V(x1, 2, z1), '#ffb27a', 0.25);
    o.dim(V(x0, 0, z1), V(x1, 0, z1), ftIn(x1 - x0), V(0, 0, 26)); o.dim(V(x1, 0, z0), V(x1, 0, z1), ftIn(z1 - z0), V(26, 0, 0));
  }
  /** A click in the world: another room while redesigning, another spot while building. */
  click(p) {
    if (!this.replace) { this.moveTo(this.app.tools.ground()); return; }
    const d = this.app.design, c = p && cellAtPoint(d, p.x, p.z);
    if (!c) return;
    const b = buildingAt(d, c.i, c.j), other = !b.includes(this.cell);
    this.under = b; this.cell = c;
    if (other) this.startRedesign(); else this.findRoom();
    if (this.many) this.whole = false;
    this.app.audio.play('select', { volume: 0.35 });
    this.render();
  }
  moveTo(g) { if (!g || this.replace || Math.hypot(g.x, g.z) > (this.app.design.site ? 4200 : 3000)) return; this.aim = { x: g.x, z: g.z }; this.app.audio.play('click', { volume: 0.35 }); }
  render() {
    const app = this.app, S = app.settings, rooms = S.rooms, L = layoutsFor(this.w, this.len);
    const pick = (label, key, list, cur) => `<div><span class="lbl">${label}</span><div class="seg wide">${list.map(([v, ft]) => `<button data-${key}="${v}" class="${v === cur ? 'on' : ''}">${ft}′</button>`).join('')}</div></div>`;
    const one = this.replace && !this.whole, annex = this.annex, fixed = this.replace && (this.keep || one || annex), wants = one ? this.roomWants : annex ? this.annexWants : rooms;
    const choose = (label, key, list, cur) => `<div><span class="lbl">${label}</span><div class="seg wide">${list.map(([v, n]) => `<button data-${key}="${v}" class="${String(v) === String(cur) ? 'on' : ''}">${n}</button>`).join('')}</div></div>`;
    const own = annex && !one ? `<div class="size">${choose('Size', 'w', [[1, 'Dining Car, 12′'], [2, 'Clubhouse, 24′']], this.keep && this.w) + pick('Length', 'len', LENGTHS.map((l) => [l, l]), this.keep && this.len)}${choose('Entrance', 'way', Object.entries(ENTRANCES).filter(([v]) => v !== 'any'), this.way)}${choose('Rooms', 'plan', Object.entries(ANNEX_LAYOUTS).filter(([v]) => v !== 'any'), this.annexLayout)}</div>` : '';
    const size = one ? this.box(this.room) : this.replace ? this.box(this.under) : null, dims = size ? `${ftIn(size.x1 - size.x0)} × ${ftIn(size.z1 - size.z0)}` : '';
    this.el.innerHTML = `<div class="cr-in"><header><div><h2>${one ? 'Redesign room' : annex ? `Redesign ${labelOf(app.design, this.under)}` : this.replace ? 'Redesign building' : 'New building'}</h2><p>${annex && !one ? `${dims}, always joined to the Mesa` : fixed ? dims : this.replace ? `${dims}, a shape of its own. Create replaces it.` : 'Click the ground to move the spot'}</p></div><button class="ib" data-x title="Close (Esc)">${icon('close', 18)}</button></header>
      ${this.replace ? (this.room ? `<div class="seg wide"><button data-whole="1" class="${this.whole ? 'on' : ''}">Whole building</button><button data-whole="0" class="${this.whole ? '' : 'on'}">${this.many ? 'One room' : 'Furniture only'}</button></div>${one && this.many ? '<div class="note">Click a room in the building to pick it.</div>' : ''}` : '') : this.under && !this.fresh ? `<div class="seg wide"><button data-rep="0" class="${this.replace ? '' : 'on'}">Build beside</button><button data-rep="1" class="${this.replace ? 'on' : ''}">Replace this one</button></div>` : ''}
      ${own}${one || annex ? '' : `<div class="size">${pick('Width', 'w', WIDTHS.map((w) => [w, w * 12]), this.w)}${pick('Length', 'len', LENGTHS.map((l) => [l, l]), this.len)}</div>`}
      <div class="cr-more open"><div>
        ${one || annex ? '' : `<label class="fl"><span>Layout</span><select data-layout><option value="any">Surprise me</option>${Object.entries(L).map(([v, n]) => `<option value="${v}" ${v === this.layout ? 'selected' : ''}>${n}</option>`).join('')}</select></label>`}
        <div class="lbl">${one ? 'What goes in this room' : annex ? 'What goes inside' : 'Rooms to include'}</div>
        <div class="chips">${ROOMS.map(([v, n]) => `<button data-room="${v}" class="${wants.has(v) ? 'on' : ''}">${n}</button>`).join('')}</div>
        <label class="fl"><span>Seed</span><span class="seedbox"><input data-seed type="text" spellcheck="false" value="${this.seed.replace(/[&"<>]/g, '')}"><button class="ib" data-dice title="Shuffle the name">${icon('dice', 18)}</button></span></label>
        ${this.fresh && app.design.cells.size ? '<div class="note">This build uses another rack grid, so Create starts a fresh site. Ctrl+Z brings the old one back.</div>' : ''}
        ${fixed ? `<div class="two"><button class="cta" data-create>${icon('dice', 19)}Shuffle</button><button class="pill ghost" data-done>Done</button></div>` : `<button class="cta" data-create>Create ${sizeName(this.w, this.len)}</button>`}</div></div>${this.replace && this.whole ? `<button class="cr-drop danger" data-drop>${icon('trash', 17)}Remove building</button>` : ''}</div>`;
    const $$ = (s) => this.el.querySelectorAll(s), snd = (n, v = 0.4) => app.audio.play(n, { volume: v });
    this.el.querySelector('[data-x]').onclick = () => this.close();
    $$('[data-rep]').forEach((b) => (b.onclick = () => { this.replace = b.dataset.rep === '1'; if (this.replace) { this.cell = this.under[0]; this.whole = true; this.startRedesign(); } snd('toggle'); this.render(); setTimeout(() => this.isOpen && this.place(), 280); }));
    $$('[data-whole]').forEach((b) => (b.onclick = () => { this.whole = b.dataset.whole === '1'; snd('toggle'); this.render(); }));
    const done = this.el.querySelector('[data-done]'); if (done) done.onclick = () => this.close();
    const drop = this.el.querySelector('[data-drop]'); if (drop) drop.onclick = () => { const cells = this.under; this.close(true); dropBuilding(app, cells); };
    $$('[data-w], [data-len]').forEach((b) => (b.onclick = () => this.setSize(+(b.dataset.w || this.w), +(b.dataset.len || this.len))));
    // a second click on a choice leaves it to the shuffle again
    $$('[data-way]').forEach((b) => (b.onclick = () => { this.way = this.way === b.dataset.way ? 'any' : b.dataset.way; snd('toggle'); this.render(); }));
    $$('[data-plan]').forEach((b) => (b.onclick = () => { this.annexLayout = this.annexLayout === b.dataset.plan ? 'any' : b.dataset.plan; snd('toggle'); this.render(); }));
    $$('[data-room]').forEach((b) => (b.onclick = () => { const set = wants; set[set.has(b.dataset.room) ? 'delete' : 'add'](b.dataset.room); b.classList.toggle('on'); if (wants === rooms) app.saveRooms(); snd('toggle'); }));
    const sel = this.el.querySelector('[data-layout]'), inp = this.el.querySelector('[data-seed]'), go = this.el.querySelector('[data-create]');
    if (!go) return;
    if (sel) sel.onchange = () => { this.layout = sel.value; sel.blur(); snd('toggle'); };
    inp.oninput = () => { this.seed = inp.value; };
    inp.onkeydown = (e) => { if (e.key === 'Enter') this.create(); };
    this.el.querySelector('[data-dice]').onclick = () => { this.seed = inp.value = app.randomSeed(); snd('click', 0.5); };
    go.onclick = () => this.create();
  }
  /** The building was built anew: keep hold of it. */
  follow(cells) {
    this.under = cells; this.cell = cells[0];
    this.keep = shapeOf(this.app.design, cells);
    this.findRoom();
  }
  /** A new building only changes its outline; one that stands grows or shrinks at once, with everything in it. */
  setSize(w, len) {
    if (w === this.w && len === this.len && !(this.annex && !this.keep)) return;
    if (this.replace && (this.keep || this.annex)) {
      const cells = this.app.resizeBuilding(this.under, w, len);
      if (!cells) return;
      this.follow(cells);
    } else this.app.audio.play('select', { volume: 0.4 });
    this.w = w; this.len = len;
    if (!layoutsFor(w, len)[this.layout]) this.layout = 'any';
    this.render();
  }
  create() {
    const app = this.app;
    if (this.replace && (this.keep || !this.whole || this.annex)) {
      // shuffle in place; the panel stays open for another try
      const typed = this.seed !== this.last; // a name typed by hand is used as it is
      const seed = typed && this.seed.trim() ? this.seed.trim() : app.randomSeed();
      if (this.whole && this.annex) this.follow(app.redesignAnnex(seed, this.annexPlan));
      else if (this.whole) {
        this.follow(app.createBuilding({ w: this.w, len: this.len, layout: this.layout, seed, spot: this.keep, replace: this.under, still: true }));
      } else app.redesignRoom(this.room, seed, [...this.roomWants].join(','));
      this.seed = this.last = seed;
      this.render();
      return;
    }
    const spot = this.spot();
    if (!spot) { app.toast('No room for that here. Aim at open ground.'); return; }
    const args = { w: this.w, len: this.len, layout: this.layout, seed: this.seed.trim() || this.app.randomSeed(), spot, replace: this.replace ? this.under : null };
    this.close(true);
    this.app.createBuilding(args);
  }
}

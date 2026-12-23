import * as THREE from 'three';
import { icon } from './icons.js';
import { ROOMS } from './generator.js';
import { LAYOUTS } from './teaGenerator.js';
import { dropBuilding } from './actions.js';
import { SIZES, findSpot, boxOf, buildingAt, roomAt, shapeOf, canAdd } from './buildings.js';
import { ftIn, levelTop } from './config.js';
import { rowAt, rowRange, isTea } from './layout.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);

/** A new building where the ground was clicked. First the shape, then how it is designed, then Create. */
export class Creator {
  constructor(app) {
    this.app = app;
    this.el = document.getElementById('creator');
    this.isOpen = false; this.w = 0; this.layout = 'any'; this.roomWants = new Set(['lounge']);
    this.el.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); this.close(); } });
  }
  /** `replace` is a building to redesign, `cell` the bay of it that was clicked. */
  open({ replace = null, cell = null, at = null } = {}) {
    const app = this.app, T = app.tools, m = T.mouse;
    if (app.state !== 'build') return;
    app.ui.closePop();
    const g = at || T.ground();
    this.aim = g && Math.hypot(g.x, g.z) < 3000 ? { x: g.x, z: g.z } : { x: 0, z: 0 };
    this.under = null;
    if (at) this.under = null; else if (!replace) { const s = T.thingAtCursor(), c = s && app.cellOf(s); if (c) this.under = buildingAt(app.design, c.i, c.j); }
    else this.under = replace;
    this.replace = !!replace;
    this.w = 0; this.seed = app.randomSeed(); this.isOpen = true;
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
  /** A redesign keeps the building where it is and as big as it is. */
  startRedesign() {
    const d = this.app.design, b = this.box(this.under);
    this.aim = { x: (b.x0 + b.x1) / 2, z: (b.z0 + b.z1) / 2 };
    this.keep = shapeOf(d, this.under);
    this.w = this.keep ? this.keep.w : 0;
    if (!this.under.includes(this.cell)) this.cell = this.under[0];
    const p = (d.plan || '').match(/^tea:(\w+)/);
    this.layout = p && this.w && LAYOUTS[this.w][p[1]] ? p[1] : 'any';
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
  box(cells) { return boxOf(this.app.design, cells); }
  get fresh() { return !canAdd(this.app.design); }
  spot() {
    const w = this.w || 2, key = [w, this.aim.x, this.aim.z, this.replace, this.app.version].join();
    if (key !== this._key) { this._key = key; this._spot = this.fresh ? { i: -Math.floor(w / 2), j: 0, w } : findSpot(this.app.design, this.aim.x, this.aim.z, w, this.replace ? this.under : []); }
    return this._spot;
  }
  /** The outline on the ground while the panel is open. */
  frame(o) {
    if (this.replace && (this.keep || !this.whole)) {
      // the building, or the one room, that will change
      const d = this.app.design, y = levelTop(0);
      for (const c of this.whole ? this.under : this.room) { const [z0, z1] = rowRange(d, c.j); o.box(V(c.i * 147, y, z0), V((c.i + 1) * 147, y + 3, z1), '#ffb27a', 0.22); }
      return;
    }
    const s = this.spot();
    if (!s) return;
    const x0 = s.i * 147 - 1.5, x1 = (s.i + s.w) * 147 + 1.5, z0 = s.j * 60 - 1.5, z1 = z0 + 288, on = !!this.w;
    o.box(V(x0, 0, z0), V(x1, on ? 144 : 2, z1), '#ffb27a', on ? 0.1 : 0.2);
    if (on) o.box(V(x0, 0, z0), V(x1, 2, z1), '#ffb27a', 0.25);
    if (on) { o.dim(V(x0, 0, z1), V(x1, 0, z1), ftIn(x1 - x0), V(0, 0, 26)); o.dim(V(x1, 0, z0), V(x1, 0, z1), '24\'', V(26, 0, 0)); }
  }
  /** A click in the world: another room while redesigning, another spot while building. */
  click(p) {
    if (!this.replace) { this.moveTo(this.app.tools.ground()); return; }
    const d = this.app.design, c = p && d.getCell(Math.floor(p.x / 147), rowAt(d, p.z));
    if (!c) return;
    const b = buildingAt(d, c.i, c.j), other = !b.includes(this.cell);
    this.under = b; this.cell = c;
    if (other) this.startRedesign(); else this.findRoom();
    if (this.many) this.whole = false;
    this.app.audio.play('select', { volume: 0.35 });
    this.render();
  }
  moveTo(g) { if (!g || this.replace || Math.hypot(g.x, g.z) > 3000) return; this.aim = { x: g.x, z: g.z }; this.app.audio.play('click', { volume: 0.35 }); }
  render() {
    const app = this.app, S = app.settings, rooms = S.rooms, L = this.w ? LAYOUTS[this.w] : null;
    const shape = (w) => { const k = 9; return `<svg viewBox="0 0 48 30" width="60" height="38"><rect x="${24 - (w * k) / 2}" y="6" width="${w * k}" height="18" rx="1.5"/>${Array.from({ length: w - 1 }, (_, n) => `<path d="M${24 - (w * k) / 2 + (n + 1) * k} 6v18"/>`).join('')}</svg>`; };
    const one = this.replace && !this.whole, fixed = this.replace && (this.keep || one), open = this.w || one;
    const size = one ? this.box(this.room) : this.replace ? this.box(this.under) : null, dims = size ? `${ftIn(size.x1 - size.x0)} × ${ftIn(size.z1 - size.z0)}` : '';
    this.el.innerHTML = `<div class="cr-in"><header><div><h2>${one ? 'Redesign room' : this.replace ? 'Redesign building' : 'New building'}</h2><p>${fixed ? `${dims}, stays this size` : this.w ? 'Choose what goes inside' : this.replace ? 'It has its own shape. Pick a new one.' : 'Pick a shape. Click the ground to move the spot.'}</p></div><button class="ib" data-x title="Close (Esc)">${icon('close', 18)}</button></header>
      ${this.replace ? (this.room ? `<div class="seg wide"><button data-whole="1" class="${this.whole ? 'on' : ''}">Whole building</button><button data-whole="0" class="${this.whole ? '' : 'on'}">${this.many ? 'One room' : 'Furniture only'}</button></div>${one && this.many ? '<div class="note">Click a room in the building to pick it.</div>' : ''}` : '') : this.under && !this.fresh ? `<div class="seg wide"><button data-rep="0" class="${this.replace ? '' : 'on'}">Build beside</button><button data-rep="1" class="${this.replace ? 'on' : ''}">Replace this one</button></div>` : ''}
      ${fixed ? '' : `<div class="shapes">${SIZES.map((s) => `<button data-w="${s.w}" class="${s.w === this.w ? 'on' : ''}">${shape(s.w)}<b>${s.name}</b><span>${{ 1: 'Rectangle', 2: 'Square', 3: 'Long', 4: 'Hall' }[s.w]}</span></button>`).join('')}</div>`}
      <div class="cr-more ${open ? 'open' : ''}"><div>${open ? `
        ${one ? '' : `<label class="fl"><span>Layout</span><select data-layout><option value="any">Surprise me</option>${Object.entries(L).map(([v, n]) => `<option value="${v}" ${v === this.layout ? 'selected' : ''}>${n}</option>`).join('')}</select></label>`}
        <div class="lbl">${one ? 'What goes in this room' : 'Rooms to include'}</div>
        <div class="chips">${ROOMS.map(([v, n]) => `<button data-room="${v}" class="${(one ? this.roomWants : rooms).has(v) ? 'on' : ''}">${n}</button>`).join('')}</div>
        <label class="fl"><span>Seed</span><span class="seedbox"><input data-seed type="text" spellcheck="false" value="${this.seed.replace(/[&"<>]/g, '')}"><button class="ib" data-dice title="Shuffle the name">${icon('dice', 18)}</button></span></label>
        ${this.fresh && app.design.cells.size ? '<div class="note">This build uses another rack grid, so Create starts a fresh site. Ctrl+Z brings the old one back.</div>' : ''}
        ${fixed ? `<div class="two"><button class="cta" data-create>${icon('dice', 19)}Shuffle</button><button class="pill ghost" data-done>Done</button></div>` : '<button class="cta" data-create>Create</button>'}` : ''}</div></div>${this.replace && this.whole ? `<button class="cr-drop danger" data-drop>${icon('trash', 17)}Remove building</button>` : ''}</div>`;
    const $$ = (s) => this.el.querySelectorAll(s), snd = (n, v = 0.4) => app.audio.play(n, { volume: v });
    this.el.querySelector('[data-x]').onclick = () => this.close();
    $$('[data-rep]').forEach((b) => (b.onclick = () => { this.replace = b.dataset.rep === '1'; if (this.replace) { this.cell = this.under[0]; this.whole = true; this.startRedesign(); } snd('toggle'); this.render(); setTimeout(() => this.isOpen && this.place(), 280); }));
    $$('[data-whole]').forEach((b) => (b.onclick = () => { this.whole = b.dataset.whole === '1'; snd('toggle'); this.render(); }));
    const done = this.el.querySelector('[data-done]'); if (done) done.onclick = () => this.close();
    const drop = this.el.querySelector('[data-drop]'); if (drop) drop.onclick = () => { const cells = this.under; this.close(true); dropBuilding(app, cells); };
    $$('[data-w]').forEach((b) => (b.onclick = () => {
      const first = !this.w;
      this.w = +b.dataset.w;
      if (!LAYOUTS[this.w][this.layout]) this.layout = 'any';
      snd('select'); this.render();
      if (first) { const m = this.el.querySelector('.cr-more'); m.classList.remove('open'); void m.offsetHeight; m.classList.add('open'); snd('open', 0.3); this.place(); }
    }));
    $$('[data-room]').forEach((b) => (b.onclick = () => { const set = one ? this.roomWants : rooms; set[set.has(b.dataset.room) ? 'delete' : 'add'](b.dataset.room); b.classList.toggle('on'); if (!one) app.saveRooms(); snd('toggle'); }));
    const sel = this.el.querySelector('[data-layout]'), inp = this.el.querySelector('[data-seed]'), go = this.el.querySelector('[data-create]');
    if (!go) return;
    if (sel) sel.onchange = () => { this.layout = sel.value; sel.blur(); snd('toggle'); };
    inp.oninput = () => { this.seed = inp.value; };
    inp.onkeydown = (e) => { if (e.key === 'Enter') this.create(); };
    this.el.querySelector('[data-dice]').onclick = () => { this.seed = inp.value = app.randomSeed(); snd('click', 0.5); };
    go.onclick = () => this.create();
  }
  create() {
    const app = this.app;
    if (this.replace && (this.keep || !this.whole)) {
      // shuffle in place; the panel stays open for another try
      const typed = this.seed !== this.last; // a name typed by hand is used as it is
      const seed = typed && this.seed.trim() ? this.seed.trim() : app.randomSeed();
      if (this.whole) {
        app.createBuilding({ w: this.w, layout: this.layout, seed, spot: this.keep, replace: this.under, still: true });
        const at = { i: this.cell.i, j: this.cell.j };
        this.cell = app.design.getCell(at.i, at.j) || app.design.getCell(this.keep.i, this.keep.j);
        this.under = buildingAt(app.design, this.cell.i, this.cell.j);
        this.findRoom();
      } else app.redesignRoom(this.room, seed, [...this.roomWants].join(','));
      this.seed = this.last = seed;
      this.render();
      return;
    }
    const spot = this.spot();
    if (!spot) { this.app.toast('No room for that here. Aim at open ground.'); return; }
    const args = { w: this.w, layout: this.layout, seed: this.seed.trim() || this.app.randomSeed(), spot, replace: this.replace ? this.under : null };
    this.close(true);
    this.app.createBuilding(args);
  }
}

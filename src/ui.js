import * as THREE from 'three';
import { PAINTS, FABRICS, CLOTHS, HEIGHTS, DEPTHS, IN, ftIn } from './config.js';
import { computeSpecs } from './exporter.js';
import { PLANS, ROOMS } from './generator.js';
import { PATTERNS } from './cloth.js';
import { icon } from './icons.js';
import { inAnnex } from './dock.js';
import { actionsFor, extendItems, buildingOf, placeWheel, nameOf, currentItem, COLORED, STYLES } from './actions.js';

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const TIMES = [[6.2, 'Dawn', 'dawn'], [12, 'Noon', 'sun'], [17.6, 'Golden', 'sun'], [19.1, 'Dusk', 'dusk'], [23, 'Night', 'moon']];

/** Seed top left, time top centre, settings top right, and one bar at the bottom for whatever is in hand or selected. */
export class UI {
  constructor(app) {
    this.app = app;
    this.tagEl = $('#cursor-tag');
    this.toastEl = $('#toast');
    this.bindSeed();
    this.bindTime();
    this.buildSettings();
    this.renderBar();
    // a clicked button or slider must not keep the keyboard: Space and the letter keys belong to the builder
    document.addEventListener('click', (e) => { const el = document.activeElement; if (e.detail && el && (el.tagName === 'BUTTON' || el.type === 'range' || el.type === 'checkbox')) el.blur(); });
    document.addEventListener('pointerover', (e) => { const b = e.target.closest && e.target.closest('button'); if (b && b !== this._over && b.closest('.hud, #seed-card, #settings, #creator, #pop')) app.audio.play('hover', { volume: 0.14 }); this._over = b; });
    document.addEventListener('pointerdown', (e) => {
      if (this.setOpen && !e.target.closest('#settings, #set-btn')) this.toggleSettings(false);
      if (this.pasteOpen && !e.target.closest('#seed-card')) this.togglePaste(false);
      if (this.popId && !e.target.closest('#pop, #bar-wrap')) this.closePop();
    }, true);
  }
  snd(name, volume = 0.4, o = {}) { this.app.audio.play(name, { volume, ...o }); }

  // ---------------------------------------------------------------- bottom bar
  setTool() { this.closePop(); this.renderBar(); }
  renderInspector() { this.renderBar(); }
  renderBar() {
    const app = this.app, T = app.tools, bar = $('#bar');
    if (!T) return;
    this.lists = {};
    const tool = T.tool, t = tool === 'look' && T.selected;
    const btn = (a) => { this.lists[a.id] = a; return `<button class="ab ${a.danger ? 'danger' : ''} ${a.primary ? 'primary' : ''} ${this.popId === a.id ? 'on' : ''}" data-a="${a.id}" title="${esc(a.label)}${a.key ? ` (${a.key})` : ''}" ${a.off ? 'disabled' : ''}>${a.dot ? `<i class="dot ${a.dot === 'wood' ? 'wood' : ''}" style="${a.dot === 'wood' ? '' : `background:${a.dot}`}"></i>` : icon(a.icon, 20)}<span>${esc(a.label)}</span>${a.showKey ? `<kbd>${a.showKey}</kbd>` : ''}</button>`; };
    let html = '';
    if (tool === 'create' && app.creator.replace) html = '<div class="bar-title"><b>Redesigning</b><span>Click a room to change just that one</span></div>' + btn({ id: 'done', label: 'Done', icon: 'close', showKey: 'Esc', run: () => app.creator.close() });
    else if (tool === 'create') html = '<div class="bar-title"><b>Choose a spot</b><span>Click the ground to move it</span></div>' + btn({ id: 'done', label: 'Cancel', icon: 'close', showKey: 'Esc', run: () => app.creator.close() });
    else if (tool === 'move') html = '<div class="bar-title"><b>Moving the building</b><span>Scroll to turn it 15°. Click to set it down</span></div>' + btn({ id: 'done', label: 'Cancel', icon: 'close', showKey: 'Esc', run: () => app.selectTool('look') });
    else if (tool === 'look' && !t) {
      html = '<div class="bar-hint">Left click to edit · Right click a building for its materials</div>';
    } else if (tool === 'look') {
      const n = nameOf(app, t), acts = actionsFor(app, t);
      html = `<div class="bar-title"><b>${esc(n.name || '')}</b><span>${n.size}</span></div><i class="bar-sep"></i>${acts.map((a) => btn({ ...a, dot: a.id === 'color' ? a.cur : a.id === 'paint' ? (a.children.find((c) => c.on) || {}).color : null })).join('')}${btn({ id: 'done', label: 'Close', icon: 'close', key: 'Esc', run: () => { T.selected = null; this.closePop(); this.renderBar(); } })}`;
    } else html = this.toolBar(btn);
    bar.innerHTML = html;
    // a piece of a building also offers the two bigger choices, on their own above the bar
    const home = t && buildingOf(app, t), top = $('#bar-top');
    top.innerHTML = home ? btn({ id: 'place', label: 'Place objects', icon: 'sofa', run: () => this.placeObjects() }) + btn({ id: 'design', label: inAnnex(app.design, home.cell) ? 'Redesign' : 'Design building', icon: 'building', run: () => app.creator.open({ replace: home.cells, cell: home.cell }) }) + (inAnnex(app.design, home.cell) ? '' : btn({ id: 'move', label: 'Move', icon: 'move', run: () => T.startMove(home.cells) })) + btn({ id: 'extend', label: 'Extend', icon: 'extend', run: () => this.extendMenu(t) }) : '';
    top.classList.toggle('hidden', !home);
    top.querySelectorAll('[data-a]').forEach((b) => (b.onclick = () => this.act(b.dataset.a)));
    bar.classList.toggle('sel', tool !== 'look' || !!t);
    bar.classList.toggle('hint', tool === 'look' && !t);
    bar.querySelectorAll('[data-a]').forEach((b) => (b.onclick = () => this.act(b.dataset.a)));
    if (this.popId) { if (this.lists[this.popId]) this.drawPop(); else this.closePop(true); }
    const sig = tool + (t ? t.id : '');
    if (sig !== this._barSig) { this._barSig = sig; for (const el of [bar, top]) { el.classList.remove('swap'); void el.offsetWidth; el.classList.add('swap'); } }
  }
  /** New 12′ sections for the building, on the side that was clicked. */
  extendMenu(t) {
    const app = this.app, items = extendItems(app, t, true), m = app.tools.mouse;
    if (!items.length) { app.toast('There is no open side to extend here'); return; }
    app.wheel.open(m.sx ?? innerWidth / 2, m.sy ?? innerHeight / 2, { title: 'Extend', items }, true);
  }
  /** The wheel of things that fit where the piece was clicked. Without such a spot: everything, to place by hand. */
  placeObjects() {
    const app = this.app, spot = app.tools.placeSpot(), w = placeWheel(app, spot);
    if (!w) { app.openWheel('bar'); return; }
    const p = new THREE.Vector3(spot.x, spot.y, spot.z).multiplyScalar(IN).project(app.camera), seen = p.z < 1 && Math.abs(p.x) < 1 && Math.abs(p.y) < 1;
    app.wheel.open(seen ? ((p.x + 1) / 2) * innerWidth : innerWidth / 2, seen ? ((1 - p.y) / 2) * innerHeight : innerHeight / 2, w, true);
  }
  /** Name and options of the item in hand. */
  toolBar(btn) {
    const app = this.app, T = app.tools, s = app.settings, tool = T.tool, sub = T.currentSub(), it = currentItem(T);
    const pick = (id, label, ic, list, cur, set) => btn({ id, label, icon: ic, children: list.map(([v, n]) => ({ id: v, label: n, on: v === cur, run: () => { set(v); T.updateGhost(); this.snd('toggle'); this.renderBar(); } })) });
    const color = (cur, set, list = [...FABRICS, ...CLOTHS]) => { const go = (c) => { set(c); T.updateGhost(); this.snd('select', 0.35); this.renderBar(); }; return btn({ id: 'color', label: 'Colour', dot: cur, any: go, cur, children: list.map((c) => ({ id: c, color: c, label: '', on: c === cur, run: () => go(c) })) }); };
    let name = it ? it.name : '', tip = 'Click to place', opts = '';
    if (tool === 'furnish' || tool === 'lights') {
      const type = T.itemType();
      if (sub === 'string') tip = 'Click a start, then an end. Shift + scroll for sag';
      else {
        tip = 'Click to place';
        if (COLORED.has(type)) opts += color(s.fabric, (c) => { s.fabric = c; });
        const k = { chair: 'chairStyle', couch: 'couchShape', dining: 'diningSize', rug: 'rugStyle', stairs: 'stairRise' }[type];
        if (k) opts += pick('style', type === 'couch' ? 'Shape' : type === 'stairs' ? 'Rise' : type === 'dining' ? 'Seats' : 'Style', 'style', STYLES[type], s[k], (v) => { s[k] = v; });
        if (sub === 'mat') tip = 'Click, or Shift + drag to lay several';
        else opts += btn({ id: 'rotate', label: 'Rotate', icon: 'rotate', key: 'R', run: () => { T.ghostRot += Math.PI / 4; this.snd('click'); } });
      }
    } else if (tool === 'fabric') {
      tip = 'Click a spot to hang it';
      opts += color(s.cloth, (c) => { s.cloth = c; }) + pick('pattern', 'Pattern', 'style', PATTERNS.map((n, i) => [i, n]), s.clothPattern, (v) => { s.clothPattern = v; });
      opts += btn({ id: 'all', label: { wrap: 'Every rack', curtain: 'Every opening', canopy: 'Whole ceiling' }[sub] || 'All', icon: 'check', run: () => T.dressAll(sub) });
    } else if (tool === 'walls') {
      tip = 'Click a face. Shift + drag for several';
      opts += pick('kind', 'Kind', 'swap', [['wall', 'Wall'], ['window', 'Window'], ['door', 'Door'], ['open', 'Doorway']], sub, (v) => { T.setSub(v); });
    } else if (tool === 'bays') {
      tip = 'Click the ground. Shift + drag for several';
      opts += pick('h', `${ftIn(s.height)} tall`, 'height', HEIGHTS.map((h) => [h, ftIn(h)]), s.height, (v) => { s.height = v; });
      opts += pick('d', `${app.design.depth}″ deep`, 'rack', DEPTHS.map((d) => [d, `${d}″ deep`]), app.design.depth, (v) => { if (v === app.design.depth) return; app.design.checkpoint(); app.design.depth = v; app.design.prunePanels(); app.edited('depth'); });
    } else if (tool === 'beams') {
      tip = 'Click a rack. Scroll to raise or lower';
      opts += pick('preset', 'Height', 'height', [[0, 'Desk 30″'], [1, 'Standing 42″'], [2, 'Ceiling 8′']], null, (v) => T.usePreset(v));
    } else if (tool === 'decks') tip = 'Click a pair of beams to lay or lift plywood';
    else if (tool === 'paint') {
      name = { sheet: 'Paint sheets', brush: 'Free paint', erase: 'Eraser' }[sub];
      tip = sub === 'sheet' ? 'Click a sheet. Shift + drag for several' : 'Drag on a wall';
      if (sub === 'sheet') { const cur = PAINTS.find((p) => p.id === s.paint); opts += btn({ id: 'color', label: cur.name, dot: cur.color || 'wood', children: PAINTS.map((p) => ({ id: p.id, label: p.name, color: p.color || 'wood', on: p.id === s.paint, run: () => { s.paint = p.id; this.snd('select', 0.35); this.renderBar(); } })) }); }
      if (sub === 'brush') opts += color(s.brush, (c) => { s.brush = c; }, [...new Set([...PAINTS.map((p) => p.color).filter(Boolean), ...CLOTHS, '#ffffff', '#111111'])]);
      if (sub !== 'sheet') opts += btn({ id: 'size', label: `${s.brushSize}″ wide`, icon: 'style', children: [1, 2, 3, 5, 8, 12, 16].map((v) => ({ id: v, label: `${v}″`, on: v === s.brushSize, run: () => { s.brushSize = v; this.snd('toggle'); this.renderBar(); } })) });
      const mode = (id, label, ic) => btn({ id, label, icon: ic, run: () => { T.setSub(id); this.snd('toggle'); this.renderBar(); } });
      opts += (sub !== 'brush' ? mode('brush', 'Brush', 'brush') : '') + (sub !== 'erase' ? mode('erase', 'Eraser', 'eraser') : '') + (sub !== 'sheet' ? mode('sheet', 'Whole sheets', 'wall') : '');
    }
    return `${it ? `<img class="bar-thumb" src="${import.meta.env.BASE_URL}thumbs/${it.id}.webp" alt="">` : ''}<div class="bar-title"><b>${name}</b><span>${tip}</span></div>${opts ? '<i class="bar-sep"></i>' : ''}${opts}<i class="bar-sep"></i>${btn({ id: 'done', label: 'Done', icon: 'check', showKey: 'Esc', primary: true, run: () => app.selectTool('look') })}`;
  }
  act(id) {
    const a = this.lists[id];
    if (!a || a.off) return;
    if (a.children) { if (this.popId === id) this.closePop(); else { this.popId = id; this.snd('open', 0.25); this.renderBar(); } return; }
    if (!a.stay) this.closePop(true);
    a.run();
    if (a.stay || this.app.tools.tool === 'look') this.renderBar();
  }
  drawPop() {
    const a = this.lists[this.popId], pop = $('#pop'), dots = a.children.some((c) => c.color);
    pop.className = dots ? 'dots' : '';
    pop.innerHTML = a.children.map((c, i) => (c.color ? `<button class="sw ${c.on ? 'on' : ''} ${c.color === 'wood' ? 'wood' : ''}" data-i="${i}" title="${esc(c.label || '')}" style="${c.color === 'wood' ? '' : `background:${c.color}`}"></button>` : `<button class="opt ${c.on ? 'on' : ''} ${c.danger ? 'danger' : ''}" data-i="${i}">${c.icon ? icon(c.icon, 17) : ''}${esc(c.label)}</button>`)).join('') + (a.any ? `<label class="sw any" title="Any colour"><input type="color" value="${a.cur || '#c8873a'}"></label>` : '');
    pop.querySelectorAll('[data-i]').forEach((b) => (b.onclick = () => { const c = a.children[+b.dataset.i]; if (!dots) this.closePop(true); c.run(); this.renderBar(); }));
    if (a.any) pop.querySelector('input').onchange = (e) => a.any(e.target.value);
    // sit above the button that opened it
    const b = $(`#bar [data-a="${this.popId}"]`);
    if (b) { const r = b.getBoundingClientRect(), w = $('#bar-wrap').getBoundingClientRect(), half = pop.offsetWidth / 2, x = Math.max(half + 12 - w.left, Math.min(innerWidth - w.left - half - 12, r.left + r.width / 2 - w.left)); pop.style.left = `${x}px`; }
  }
  closePop(quiet) { if (!this.popId) return; this.popId = null; $('#pop').className = 'hidden'; document.querySelectorAll('#bar .ab.on').forEach((b) => b.classList.remove('on')); if (!quiet) this.snd('close', 0.2); }

  // ---------------------------------------------------------------- settings
  buildSettings() {
    const app = this.app, el = $('#settings');
    $('#set-btn').innerHTML = icon('gear', 22);
    $('#set-btn').onclick = () => this.toggleSettings();
    const row = (ic, label, right, key = '') => `<div class="sr">${icon(ic, 19)}<span>${label}${key ? `<kbd>${key}</kbd>` : ''}</span>${right}</div>`;
    const sw = (id) => `<button class="switch" id="${id}" role="switch"><i></i></button>`;
    const tile = (id, ic, label) => `<button class="tile" data-do="${id}">${icon(ic, 20)}<span>${label}</span></button>`;
    const line = (id, ic, label, sub = '') => `<button class="line" data-do="${id}">${icon(ic, 19)}<span>${label}${sub ? `<small>${sub}</small>` : ''}</span></button>`;
    el.innerHTML = `<div class="set-in">
      <div class="tiles">${tile('walk', 'walk', 'Walk inside')}${tile('undo', 'undo', 'Undo')}${tile('redo', 'redo', 'Redo')}${tile('replay', 'replay', 'Replay')}${tile('menu', 'home', 'Main menu')}</div>
      <section>
        ${row('sound', 'Music', '<input type="range" id="music-vol" min="0" max="1" step="0.01"><button class="ib" id="mute-btn" title="Mute (M)"></button>')}
        ${row('eye', 'Quality', '<div class="seg" id="quality-seg"><button data-q="low">Low</button><button data-q="high" class="on">High</button><button data-q="ultra">Ultra</button></div>')}
        ${row('building', 'See-through walls and roof', sw('see-sw'), 'C')}
        ${row('table', 'Floor grid', sw('grid-sw'), 'G')}
        ${row('target', 'Compass circle on the ground', sw('ring-sw'))}
        ${row('zone', 'Red north-east zone', sw('zone-sw'))}
        ${row('sun', 'Time moves by itself', sw('time-sw'), 'T')}
        ${row('focus', 'Snap', '<select id="snap-sel"><option value="0">Off</option><option value="3">3″</option><option value="6">6″</option><option value="12">1′</option><option value="24">2′</option></select>')}
      </section>
      <details><summary>${icon('save', 19)}<span>Save and load</span>${icon('chevron', 18)}</summary><div>
        <div class="namebox"><input type="text" id="save-name" maxlength="40" spellcheck="false" placeholder="Name this build"><button class="cta sm" data-do="save">Save</button></div>
        <div id="seed-list"></div>
      </div></details>
      <details><summary>${icon('share', 19)}<span>Share and export</span>${icon('chevron', 18)}</summary><div>
        ${line('x-file', 'share', 'Share file', 'Send it to someone. It opens as your exact build.')}
        ${line('x-open', 'folder', 'Open a share file')}
        ${line('x-code', 'link', 'Copy share code')}
        ${line('x-md', 'doc', 'Spec sheet')}${line('x-csv', 'table', 'Materials list')}${line('x-json', 'code', 'Full design data')}${line('x-png', 'camera', 'Screenshot')}
        <div id="stats"></div>
      </div></details>
      <details><summary>${icon('empty', 19)}<span>Clear</span>${icon('chevron', 18)}</summary><div>${line('empty', 'empty', 'Empty the rooms', 'Keeps the buildings')}${line('clear', 'trash', 'Clear everything', 'Back to bare ground')}</div></details>
      <details><summary>${icon('keys', 19)}<span>Controls</span>${icon('chevron', 18)}</summary><div class="keys">
        <kbd>Click</kbd><span>add things to what you point at</span><kbd>Drag</kbd><span>rotate, or move what you grab</span><kbd>Right-drag</kbd><span>look around</span><kbd>Middle-drag</kbd><span>pan</span><kbd>Scroll</kbd><span>zoom</span><kbd>W A S D</kbd><span>move</span><kbd>F</kbd><span>focus</span><kbd>Home</kbd><span>show everything</span><kbd>Ctrl+C</kbd><span>copy furniture, a light or a pod</span><kbd>Ctrl+V</kbd><span>put a copy where you point</span><kbd>Scroll</kbd><span>turn the item you hold</span><kbd>R</kbd><span>rotate item</span><kbd>Del</kbd><span>remove</span><kbd>V</kbd><span>walk inside</span><kbd>Ctrl Z</kbd><span>undo</span></div></details>
    </div>`;
    const all = [...el.querySelectorAll('details')];
    for (const d of all) d.querySelector('summary').onclick = () => { this.snd(d.open ? 'close' : 'open', 0.3); if (!d.open) all.forEach((o) => { if (o !== d) o.open = false; }); };
    const run = {
      walk: () => app.enterWalk(), undo: () => app.undo(), redo: () => app.redo(), replay: () => { this.toggleSettings(false); app.reveal(); }, menu: () => { this.toggleSettings(false); app.backToMenu(); },
      save: () => app.saveSlot($('#save-name').value.trim()), empty: () => app.emptyRooms(), clear: () => { this.toggleSettings(false); app.clearAll(); },
    };
    el.querySelectorAll('[data-do]').forEach((b) => (b.onclick = () => (b.dataset.do.startsWith('x-') ? app.exportAs(b.dataset.do.slice(2)) : run[b.dataset.do]())));
    $('#save-name').onkeydown = (e) => { if (e.key === 'Enter') run.save(); };
    const vol = $('#music-vol'); vol.value = app.audio.vol.music; vol.oninput = () => app.audio.setVolume('music', +vol.value);
    $('#mute-btn').onclick = () => { app.audio.toggleMute(); this.syncMute(); };
    el.querySelectorAll('#quality-seg button').forEach((b) => (b.onclick = () => { this.snd('toggle'); app.setQuality(b.dataset.q); el.querySelectorAll('#quality-seg button').forEach((x) => x.classList.toggle('on', x === b)); }));
    $('#see-sw').onclick = () => app.setSeeThrough(!app.settings.seeThrough);
    $('#grid-sw').onclick = () => app.setGrid(!app.settings.grid);
    for (const k of ['ring', 'zone']) $(`#${k}-sw`).onclick = () => app.setMark(k, !app.settings[k]);
    $('#time-sw').onclick = () => { app.timePlaying = !app.timePlaying; this.syncTime(); this.snd('toggle'); };
    const snap = $('#snap-sel'); snap.value = app.settings.snap; snap.onchange = () => { app.settings.snap = +snap.value; snap.blur(); this.snd('toggle'); };
    $('#open-file').onchange = async (e) => { const f = e.target.files[0]; e.target.value = ''; if (f) app.openShared(await f.text()); };
    this.syncMute(); this.syncGrid();
  }
  /** From the corner button it drops down there; from Esc it opens in the middle of the screen. */
  toggleSettings(on = !this.setOpen, middle = false) {
    if (on === !!this.setOpen) return;
    this.setOpen = on;
    const el = $('#settings');
    clearTimeout(this._setT);
    $('#set-btn').classList.toggle('on', on);
    $('#set-shade').classList.toggle('show', on && middle);
    if (on) {
      this.closePop(true); this.togglePaste(false);
      el.classList.toggle('middle', middle);
      el.classList.remove('hidden'); void el.offsetWidth; el.classList.add('show');
      this.refreshStats(); this.renderSaves();
      this.snd('open', 0.45); this.snd('swish', 0.2, { rate: 1.1 });
    } else { el.classList.remove('show'); this._setT = setTimeout(() => el.classList.add('hidden'), 300); this.snd('close', 0.4); this.snd('swish', 0.14, { rate: 0.85 }); }
  }
  syncMute() { $('#mute-btn').innerHTML = icon(this.app.audio.muted ? 'mute' : 'sound', 18); }
  syncGrid() {
    const s = this.app.settings, set = (id, on) => { const b = $(id); if (b) { b.classList.toggle('on', !!on); b.setAttribute('aria-checked', !!on); } };
    set('#see-sw', s.seeThrough); set('#grid-sw', s.grid); set('#ring-sw', s.ring); set('#zone-sw', s.zone); set('#time-sw', this.app.timePlaying);
  }
  refreshStats() {
    if (this.app.materials) this.app.materials.refresh();
    const sp = computeSpecs(this.app.design), n = (v, s) => `<div><b>${v}</b><span>${s}</span></div>`;
    $('#stats').innerHTML = n(Object.values(sp.frames).reduce((a, b) => a + b, 0), 'frames') + n(sp.beams, 'beams') + n(sp.plywood, 'plywood sheets') + (sp.halves ? n(sp.halves, 'half sheets') : '') + n(sp.windows, 'windows') + n(sp.doors + sp.doorways, 'doorways');
    this.refreshSeed();
  }

  // ---------------------------------------------------------------- seed / saves
  bindSeed() {
    const app = this.app;
    $('#seed-tag').onclick = () => { const s = app.design.seed; if (!s) return; navigator.clipboard.writeText(s).then(() => this.toast('Seed copied'), () => {}); this.snd('click'); };
    $('#code-copy').innerHTML = icon('copy', 15) + 'Copy code'; $('#code-paste').innerHTML = icon('paste', 15) + 'Paste code'; $('#paste-file').innerHTML = icon('folder', 17);
    $('#code-copy').title = 'Copies your exact build, edits included, as text you can send'; $('#code-paste').title = 'Open a build someone sent you';
    $('#code-copy').onclick = () => app.exportAs('code');
    $('#code-paste').onclick = () => this.togglePaste();
    $('#paste-file').onclick = () => app.exportAs('open');
    const inp = $('#paste-in'), go = async () => { if (inp.value.trim() && (await app.openShared(inp.value))) this.togglePaste(false); };
    inp.onkeydown = (e) => { if (e.key === 'Enter') go(); if (e.key === 'Escape') { e.stopPropagation(); this.togglePaste(false); } };
    inp.onpaste = () => setTimeout(() => { if (inp.value.includes('MRD1.')) go(); }, 0); // a code opens by itself
    $('#m-plan').innerHTML = PLANS.map(([v, n]) => `<option value="${v}">${n}</option>`).join('');
    $('#m-dice').innerHTML = icon('dice', 18);
    $('#m-rooms').className = 'chips';
    $('#m-rooms').innerHTML = ROOMS.map(([v, n]) => `<button data-room="${v}">${n}</button>`).join('');
    $('#m-rooms').querySelectorAll('button').forEach((b) => (b.onclick = () => { const r = app.settings.rooms; r[r.has(b.dataset.room) ? 'delete' : 'add'](b.dataset.room); app.saveRooms(); this.refreshSeed(); this.snd('toggle'); }));
  }
  togglePaste(on = !this.pasteOpen) {
    if (on === !!this.pasteOpen) return;
    this.pasteOpen = on;
    $('#seed-card').classList.toggle('pasting', on); $('#code-paste').classList.toggle('on', on);
    this.snd(on ? 'open' : 'close', 0.35);
    const i = $('#paste-in'); i.value = '';
    if (on) i.focus(); else i.blur();
  }
  refreshSeed() {
    const app = this.app, d = app.design;
    $('#seed-tag').innerHTML = d.seed || d.name ? `<small>${d.name ? esc(d.seed || 'Build') : 'Seed'}${app.modified ? ' · edited' : ''}</small><b>${esc(d.name || d.seed)}</b>` : '';
    $('#seed-tag').classList.toggle('none', !d.seed && !d.name);
    $('#m-plan').value = app.settings.plan;
    const m = $('#m-rooms');
    m.classList.toggle('hidden', !app.settings.plan.startsWith('tea:'));
    m.querySelectorAll('button').forEach((b) => b.classList.toggle('on', app.settings.rooms.has(b.dataset.room)));
    const inp = $('#save-name'); if (inp && document.activeElement !== inp) inp.value = d.name || '';
  }
  renderSaves(target = $('#seed-list')) {
    const saves = this.app.loadSaves();
    if (!saves.length) { target.innerHTML = '<div class="note">Nothing saved yet.</div>'; return; }
    target.innerHTML = '';
    for (const s of saves) {
      const row = document.createElement('div');
      row.className = 'save';
      row.innerHTML = `<button class="open">${s.thumb ? `<img src="${s.thumb}" alt="">` : '<i></i>'}<span><b>${esc(s.name.replace(/ ✎/, ''))}</b><small>${/"w":"mars"/.test(s.json || '') ? 'Mars' : 'Empty site'} · ${new Date(s.time).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</small></span></button><button class="ib" title="Delete">${icon('trash', 17)}</button>`;
      row.querySelector('.open').onclick = () => { this.toggleSettings(false); this.app.loadSlot(s); };
      row.querySelector('.ib').onclick = (e) => { // the first click asks, the second deletes
        const b = e.currentTarget;
        if (!b.classList.contains('sure')) { b.classList.add('sure'); b.title = 'Click again to delete'; b.innerHTML = 'Delete?'; setTimeout(() => { if (b.isConnected) { b.classList.remove('sure'); b.innerHTML = icon('trash', 17); } }, 2500); return; }
        this.app.deleteSlot(s.id); this.renderSaves(target);
      };
      target.appendChild(row);
    }
  }

  // ---------------------------------------------------------------- time
  bindTime() {
    const app = this.app, slider = $('#time-slider');
    slider.oninput = () => { app.timeTween = null; app.setTime(+slider.value); };
    $('#time-chips').innerHTML = TIMES.map(([h, n, ic]) => `<button data-time="${h}">${icon(ic, 16)}${n}</button>`).join('');
    document.querySelectorAll('[data-time]').forEach((b) => (b.onclick = () => { app.animateTimeTo(+b.dataset.time); this.snd('select'); }));
  }
  syncTime() {
    const app = this.app, w = app.world, h = Math.floor(w.time) % 24, m = Math.floor((w.time % 1) * 60);
    $('#time-slider').value = w.time;
    $('#clock').textContent = `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
    const ic = w.night > 0.6 ? 'moon' : w.sunDir.y < 0.25 ? (w.time < 12 ? 'dawn' : 'dusk') : 'sun';
    if (ic !== this._tic) { this._tic = ic; $('#time-icon').innerHTML = icon(ic, 20); }
    this.syncGrid();
  }

  // ---------------------------------------------------------------- feedback
  tag(html, mouse) {
    if (!html) { if (!this.tagEl.classList.contains('hidden')) this.tagEl.classList.add('hidden'); this._tag = null; return; }
    this.tagEl.classList.remove('hidden');
    if (this._tag !== html) { this.tagEl.innerHTML = html; this._tag = html; }
    if (mouse) { this.tagEl.style.left = mouse.x + 'px'; this.tagEl.style.top = mouse.y + 'px'; }
  }
  toast(msg) {
    this.toastEl.textContent = msg;
    this.toastEl.classList.add('show');
    clearTimeout(this._toastT);
    this._toastT = setTimeout(() => this.toastEl.classList.remove('show'), 3000);
  }
}

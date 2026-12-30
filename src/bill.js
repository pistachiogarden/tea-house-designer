import { isTea } from './layout.js';
import { STAGES } from './stages.js';
import { buildingSpecs, download } from './exporter.js';
import { buildingAt, labelOf } from './buildings.js';
import { materialGroups, materialsMarkdown, stagesPdf, sizeText } from './materialList.js';
import { sector, xy } from './wheel.js';
import { icon } from './icons.js';

/**
 * What a building is made of. A right click opens a circle at the mouse with the four big counts; a click on it opens the
 * building on its own in white space, stage by stage (stages.js), with the whole list over the right third of the screen.
 */
const R0 = 54, R1 = 142, S = R1 + 8, QUARTER = Math.PI / 2;
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const ART = {
  plywood: '<path d="M5 10 21 4 30 24 14 31Z" fill="#d9a865" stroke="#8a5f2c" stroke-width="1.4" stroke-linejoin="round"/><path d="M10 12.5 18 28M14.5 10.5 22 26.5M18.6 8.6 26 24.6" stroke="#b07f40" stroke-width="1.1" fill="none"/>',
  uprights: '<path d="M9 3V31M25 3V31" stroke="#4b9186" stroke-width="4"/><path d="M10 9H24L10 18H24L10 27H24" stroke="#6fb5a9" stroke-width="2" fill="none" stroke-linejoin="round"/>',
  lumber: '<path d="M3 23 20 5 24 7 7 26Z" fill="#e3bd7d" stroke="#93692f" stroke-width="1.2" stroke-linejoin="round"/><path d="M11 29 28 10 32 12 15 32Z" fill="#d2a45e" stroke="#93692f" stroke-width="1.2" stroke-linejoin="round"/>',
  beams: '<path d="M3 13H31V21H3Z" fill="#ee6a2b" stroke="#a63f10" stroke-width="1.3"/><path d="M4.5 10V24M29.5 10V24" stroke="#c9501a" stroke-width="3"/><path d="M7 16H27" stroke="#ffab7c" stroke-width="1.3"/>',
};
const art = (k) => `<svg viewBox="0 0 34 34" aria-hidden="true">${ART[k]}</svg>`;

export class Materials {
  constructor(app) {
    this.app = app;
    this.ring = document.getElementById('mats'); this.list = document.getElementById('matlist');
    this.at = null; this.mode = null; // the bay that was clicked, and what is showing: 'ring' or 'list'
    this.ring.onclick = () => this.expand();
    // anything pressed or scrolled off the circle puts it away, and still does what it does
    const off = (e) => { if (this.mode === 'ring' && !this.ring.contains(e.target)) this.close(true); };
    window.addEventListener('pointerdown', off, true);
    window.addEventListener('wheel', off, { capture: true, passive: true });
    window.addEventListener('resize', () => { if (this.mode === 'ring') this.close(true); });
  }
  /** Right click on a building. With the list already open, the list turns to that building. */
  show(cell, x, y) {
    this.at = [cell.i, cell.j];
    if (this.mode === 'list') { this.refresh(true); this.app.audio.play('select', { volume: 0.35 }); return; }
    this.mode = 'ring';
    this.app.ui.tag(null);
    this.refresh();
    const m = S + 6, inside = (v, size) => Math.max(m, Math.min(size - m, v));
    this.ring.style.left = `${inside(x, innerWidth)}px`; this.ring.style.top = `${inside(y, innerHeight)}px`;
    this.reveal(this.ring);
    this.app.audio.play('swish', { volume: 0.14, pitch: 0.05 }); this.app.audio.play('open', { volume: 0.32 });
  }
  expand() {
    if (this.mode !== 'ring') return;
    this.mode = 'list';
    this.app.creator.close(true); // it stands on the same side
    this.hide(this.ring);
    this.refresh(true);
    this.reveal(this.list);
    const d = this.app.design;
    if (isTea(d)) { this.app.stages.open(buildingAt(d, ...this.at)); this.refresh(true); } // the list first: the view leaves room for it
    this.app.audio.play('select', { volume: 0.4 }); this.app.audio.play('swish', { volume: 0.2 });
  }
  close(silent) {
    if (!this.mode) return;
    this.mode = null; this.at = null;
    this.app.stages.close();
    this.hide(this.ring); this.hide(this.list);
    if (!silent) this.app.audio.play('close', { volume: 0.35 });
  }
  reveal(el) { clearTimeout(el._t); el.classList.remove('hidden'); void el.offsetWidth; el.classList.add('show'); }
  hide(el) { el.classList.remove('show'); clearTimeout(el._t); el._t = setTimeout(() => el.classList.add('hidden'), 260); }

  /** After every change to the design. */
  refresh(top = false) {
    if (!this.mode) return;
    const d = this.app.design, cell = d.getCell(...this.at);
    if (!cell) { this.close(true); return; }
    const cells = buildingAt(d, cell.i, cell.j), s = buildingSpecs(d, cells), name = labelOf(d, cells) || 'Building';
    s.uprights = Object.values(s.frames).reduce((a, b) => a + b, 0);
    if (this.mode === 'ring') this.drawRing(s, name); else this.drawList(d, s, name, top);
  }
  drawRing(s, name) {
    const parts = [['plywood', s.plywood, 'Plywood'], ['uprights', s.uprights, 'Uprights'], ['lumber', s.joists, '2×4s'], ['beams', s.beams, 'Orange beams']];
    let segs = '', html = '';
    parts.forEach(([k, n, label], i) => {
      const [x, y] = xy(i % 2 ? 97 : 100, i * QUARTER);
      segs += `<path d="${sector(R0 + 5, R1, (i - 0.5) * QUARTER, (i + 0.5) * QUARTER)}"/>`;
      html += `<div class="m-part" style="left:${(x + S).toFixed(1)}px;top:${(y + S).toFixed(1)}px">${art(k)}<strong>${n}</strong><span>${label}</span></div>`;
    });
    this.ring.setAttribute('aria-label', `${name}: ${parts.map(([, n, l]) => `${n} ${l}`).join(', ')}. See it built, stage by stage`);
    this.ring.innerHTML = `<div class="m-in"><svg class="m-segs" viewBox="${-S} ${-S} ${S * 2} ${S * 2}" aria-hidden="true">${segs}</svg>${html}<div class="m-hub"><b>${esc(name)}</b><span>See it built</span></div></div>`;
  }
  drawList(d, s, name, top) {
    const was = this.list.querySelector('.m-scroll'), y = top || !was ? 0 : was.scrollTop;
    const row = (label, n, note = '') => (n ? `<li><span>${label}${note && `<i>${note}</i>`}</span><b>${typeof n === 'number' ? n.toLocaleString() : n}</b></li>` : '');
    const big = (k, n, title, rows) => `<section class="m-big"><header>${art(k)}<h3>${title}</h3><strong>${n}</strong></header><ul>${rows}</ul></section>`;
    const group = (title, rows) => (rows ? `<section><h4>${title}</h4><ul>${rows}</ul></section>` : '');
    const S = this.app.stages, stage = S.isOpen ? S.stage : 0;
    this.list.innerHTML = `<header class="m-top"><div><h2>${esc(name)}</h2><p>${stage ? `Stage ${stage}: ${STAGES[stage][0]}` : sizeText(s)}</p></div><button class="ib" title="Back to Mars (Esc)" aria-label="Back to Mars">${icon('close', 18)}</button></header><div class="m-scroll">`
      + (stage ? this.stageList(S) : ''
      + materialGroups(d, s).map((g) => (g.n ? big(g.key, g.n, g.title, g.rows.map((r) => row(...r)).join('')) : group(g.title, g.rows.map((r) => row(esc(r[0]), r[1], r[2])).join('')))).join('')
      + `<footer>About ${s.weightLb.toLocaleString()} lb of racks, sheets and 2×4s</footer>`) + `</div><div class="m-export"><span>Export</span><button data-x="md" title="A markdown file with every material, in total and stage by stage">${icon('doc', 17)}Materials list</button>${S.isOpen ? `<button data-x="pdf" title="A PDF with a page for every build stage">${icon('building', 17)}Build stages PDF</button>` : ''}</div>`;
    this.list.querySelectorAll('[data-x]').forEach((q) => (q.onclick = () => this.export(q.dataset.x, d, s, name, q)));
    this.list.querySelectorAll('[data-m]').forEach((b) => {
      b.onpointerenter = () => S.point(b.dataset.m); b.onpointerleave = () => S.point(null);
      b.onclick = () => { S.isolate(b.dataset.m); this.list.querySelectorAll('[data-m]').forEach((q) => { q.classList.toggle('on', S.only === q.dataset.m); q.setAttribute('aria-pressed', S.only === q.dataset.m); }); this.app.audio.play('click', { volume: 0.4 }); };
    });
    this.list.querySelector('.m-scroll').scrollTop = y;
    this.list.querySelector('.ib').onclick = () => this.close();
  }
  async export(kind, d, s, name, button) {
    const S = this.app.stages, file = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    this.app.audio.play('select', { volume: 0.4 });
    if (kind === 'md') {
      const stages = S.isOpen ? STAGES.map(([title, note], n) => ({ n, title, note, list: n ? S.list(n) : [] })).filter((q) => q.list.length) : [];
      download(`${file}-materials.md`, materialsMarkdown(d, s, name, stages), 'text/markdown');
      this.app.toast('Materials list saved to your downloads');
      return;
    }
    button.disabled = true;
    try {
      this.app.toast('Drawing the pages…');
      await new Promise((r) => setTimeout(r, 60)); // so that shows first
      download(`${file}-build-stages.pdf`, stagesPdf(d, s, name, await S.pictures()));
      this.app.toast('Build stages saved to your downloads');
    } catch (e) { console.error(e); this.app.toast('The PDF could not be made. Please try again.'); }
    button.disabled = false;
  }
  /** The materials of one stage. Pointing at one lights it up in the building, a click shows it alone. */
  stageList(S) {
    const list = S.list();
    if (!list.length) return '<p class="m-none">This building has none of these.</p>';
    return `<div class="m-stage">${list.map((t) => `<button data-m="${t.key}" aria-pressed="false"><i style="background:${t.color}"></i><span><b>${t.name}</b><small>${t.note}</small></span><strong>${t.n.toLocaleString()}</strong></button>`).join('')}</div><p class="m-tip">Point at a material to light it up. Click it to see it alone.</p>`;
  }
}

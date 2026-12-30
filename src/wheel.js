import { icon } from './icons.js';

/**
 * The wheel a click opens. The inner ring holds categories (or actions); a click on one fans its choices out around it,
 * another click folds them away. Pointing only highlights. A click off the wheel closes it.
 */
const R0 = 50, R1 = 118, R2 = 128, R3 = 222;
const TAU = Math.PI * 2, norm = (a) => ((a % TAU) + TAU) % TAU;
export const xy = (r, a) => [Math.sin(a) * r, -Math.cos(a) * r]; // 0 is up, clockwise
export function sector(r0, r1, a0, a1, gap = 3) {
  const g0 = gap / 2 / r0, g1 = gap / 2 / r1, big = a1 - a0 > Math.PI ? 1 : 0, p = (r, a) => xy(r, a).map((v) => v.toFixed(2)).join(' ');
  return `M${p(r1, a0 + g1)}A${r1} ${r1} 0 ${big} 1 ${p(r1, a1 - g1)}L${p(r0, a1 - g0)}A${r0} ${r0} 0 ${big} 0 ${p(r0, a0 + g0)}Z`;
}

export class Wheel {
  constructor(app) {
    this.app = app;
    this.el = document.getElementById('wheel');
    this.isOpen = false;
    window.addEventListener('pointermove', (e) => this.move(e));
    window.addEventListener('pointerdown', (e) => {
      if (!this.isOpen) return;
      this.move(e);
      const on = this.hov >= 0 || this.sub >= 0 || this.mid;
      // off a light wheel the press goes through to the view, so a drag there works at once
      if (on || !this.light) { e.preventDefault(); e.stopPropagation(); }
      if (on && e.button === 0) this.choose(); else { this.dismissed = true; this.close(); }
    }, true);
    window.addEventListener('pointerup', () => setTimeout(() => { this.dismissed = false; }, 0));
    window.addEventListener('wheel', () => { if (this.isOpen && this.light) this.close(); }, { capture: true, passive: true });
  }
  /** `hub` is an action of its own in the middle: { id, label, icon, run }. */
  open(x, y, { title, items, at, hub = null }, light = false) {
    if (!items.length) return;
    this.app.controls.drag = null; this.app.renderer.domElement.style.cursor = '';
    const m = R3 + 16;
    this.x = Math.max(m, Math.min(innerWidth - m, x)); this.y = Math.max(m, Math.min(innerHeight - m, y));
    this.drawn = false; this.light = light; this.el.classList.toggle('light', light);
    this.items = items; this.title = title; this.hub = hub; this.mid = false; this.isOpen = true;
    this.cat = at === undefined ? -1 : at; this.hov = -1; this.sub = -1; // cat is fanned out; hov and sub are pointed at
    this.app.ui.tag(null);
    this.draw();
    this.el.classList.remove('hidden', 'closing');
    this.app.audio.play('swish', { volume: 0.14, pitch: 0.05 });
    this.app.audio.play('open', { volume: 0.32 });
  }
  close(silent) {
    if (!this.isOpen) return;
    this.isOpen = false;
    this.el.classList.add('closing');
    clearTimeout(this._t); this._t = setTimeout(() => { if (!this.isOpen) this.el.classList.add('hidden'); }, 160);
    if (!silent) this.app.audio.play('close', { volume: 0.25 });
  }
  arc(i) { // the fan of choices around category i
    const n = this.items[i].children.length, step = Math.min(0.46, (TAU - 0.02) / n), mid = (i + 0.5) * (TAU / this.items.length);
    return { step, from: mid - (step * n) / 2, n };
  }
  /** The choice that is pointed at. */
  hot() { if (!this.isOpen) return null; return this.sub >= 0 && this.cat >= 0 ? this.items[this.cat].children[this.sub] : this.hov >= 0 ? this.items[this.hov] : null; }
  move(e) {
    if (!this.isOpen) return;
    const dx = e.clientX - this.x, dy = e.clientY - this.y, r = Math.hypot(dx, dy), a = norm(Math.atan2(dx, -dy));
    let hov = -1, sub = -1;
    if (r > R0 && r < R1 + 5) hov = Math.floor(a / (TAU / this.items.length)) % this.items.length;
    else if (r >= R1 + 5 && r < R3 + 8 && this.cat >= 0) {
      const f = this.arc(this.cat), k = Math.floor(norm(a - f.from) / f.step);
      if (k < f.n) sub = k;
    }
    const mid = !!this.hub && r <= R0;
    if (hov === this.hov && sub === this.sub && mid === this.mid) return;
    this.hov = hov; this.sub = sub; this.mid = mid;
    if (hov >= 0 || sub >= 0 || mid) this.app.audio.play('hover', { volume: 0.3, rate: sub >= 0 ? 1.15 : 0.95, pitch: 0.03, throttle: 0.02 });
    this.mark();
  }
  choose() {
    if (this.mid) { this.close(true); this.app.audio.play('select', { volume: 0.45 }); this.hub.run(); return; }
    const c = this.items[this.hov];
    if (c && c.children) { // open this category, or fold it away
      const shut = this.cat === this.hov;
      this.cat = shut ? -1 : this.hov;
      this.app.audio.play(shut ? 'close' : 'open', { volume: shut ? 0.2 : 0.25 });
      this.draw();
      return;
    }
    const k = c || this.items[this.cat].children[this.sub];
    if (k.off) return;
    this.close(true);
    this.app.audio.play('select', { volume: 0.45 });
    k.run();
  }
  draw() {
    const n = this.items.length, w = TAU / n, S = R3 + 14;
    let svg = '', html = '';
    this.items.forEach((q, i) => {
      svg += `<path class="seg-in ${q.danger ? 'danger' : ''}" data-c="${i}" d="${sector(R0 + 6, R1, i * w, (i + 1) * w)}"/>`;
      const [x, y] = xy((R0 + R1) / 2 + 4, (i + 0.5) * w);
      html += `<div class="w-cat ${q.danger ? 'danger' : ''}" data-c="${i}" style="left:${x + S}px;top:${y + S}px">${q.thumb ? `<img src="${import.meta.env.BASE_URL}thumbs/${q.thumb}.webp" alt="" draggable="false">` : icon(q.icon, 24)}</div>`;
    });
    const c = this.items[this.cat];
    if (c && c.children) {
      const f = this.arc(this.cat);
      c.children.forEach((q, i) => {
        const a0 = f.from + i * f.step, [x, y] = xy((R2 + R3) / 2, a0 + f.step / 2);
        svg += `<path class="seg-out ${q.on ? 'on' : ''}" data-s="${i}" d="${sector(R2, R3, a0, a0 + f.step)}"/>`;
        const face = q.color ? `<i class="w-dot ${q.color === 'wood' ? 'wood' : ''}" style="${q.color === 'wood' ? '' : `background:${q.color}`}"></i>` : q.thumb ? `<img src="${import.meta.env.BASE_URL}thumbs/${q.thumb}.webp" alt="" draggable="false">` : q.icon ? icon(q.icon, 24) : `<b>${q.label}</b>`;
        html += `<div class="w-item" data-s="${i}" style="left:${x + S}px;top:${y + S}px;--d:${i * 18}ms">${face}</div>`;
      });
    }
    const again = !this.el.classList.contains('hidden') && this.drawn; // only the first drawing blooms
    this.drawn = true;
    this.el.innerHTML = `<div class="w-body ${again ? 'still' : ''}" style="left:${this.x}px;top:${this.y}px"><svg width="${S * 2}" height="${S * 2}" viewBox="${-S} ${-S} ${S * 2} ${S * 2}">${svg}</svg><div class="w-layer" style="width:${S * 2}px;height:${S * 2}px">${html}</div><div class="w-hub ${this.hub ? 'act' : ''}">${this.hub ? icon(this.hub.icon, 26) : ''}<span></span></div></div>`;
    this.mark();
  }
  mark() {
    const c = this.items[this.hov], k = this.sub >= 0 && this.items[this.cat].children[this.sub];
    this.el.querySelectorAll('[data-c]').forEach((e) => { e.classList.toggle('hot', +e.dataset.c === this.hov); e.classList.toggle('open', +e.dataset.c === this.cat); });
    this.el.querySelectorAll('[data-s]').forEach((e) => e.classList.toggle('hot', +e.dataset.s === this.sub));
    const open = this.items[this.cat];
    const hub = this.el.querySelector('.w-hub'), name = (k && (k.label || open.label)) || (c && c.label);
    hub.classList.toggle('hot', this.mid); hub.classList.toggle('named', !!name);
    hub.querySelector('span').textContent = name || (this.hub ? this.hub.label : (open && open.label) || this.title);
  }
}

/** The compass in the corner. North is -z, up in the drone picture of Mars. A click turns the view to face north. */
const TAU = Math.PI * 2;
export class Compass {
  constructor(app) {
    this.app = app;
    const el = (this.el = document.createElement('button'));
    el.id = 'compass'; el.title = 'Compass. Click to face north'; el.setAttribute('aria-label', el.title);
    const ticks = Array.from({ length: 24 }, (_, i) => `<path d="M50 ${i % 6 ? 6 : 4}v${i % 6 ? 4 : 5}" transform="rotate(${i * 15} 50 50)" opacity="${i % 6 ? 0.4 : 0.9}"/>`).join('');
    const letters = [['N', 0], ['E', 90], ['S', 180], ['W', 270]].map(([c, a]) => `<g class="cp-l${a ? '' : ' cp-n'}" data-a="${a}"><text y="5">${c}</text></g>`).join('');
    el.innerHTML = `<svg viewBox="0 0 100 100"><g class="cp-dial"><g stroke="currentColor" stroke-width="1.6" stroke-linecap="round">${ticks}</g><path class="cp-north" d="M50 33 55.5 50H44.5z"/><path class="cp-south" d="M50 67 44.5 50h11z"/></g>${letters}</svg>`;
    this.dial = el.querySelector('.cp-dial'); this.letters = [...el.querySelectorAll('.cp-l')];
    el.onclick = () => this.faceNorth();
    document.getElementById('set-btn').after(el);
  }
  update() {
    const e = this.app.camera.matrixWorld.elements;
    let x = -e[8], z = -e[10]; // where the camera looks; straight down, the top of the screen counts
    if (Math.hypot(x, z) < 0.05) { x = e[4]; z = e[6]; }
    const turn = -Math.atan2(x, -z);
    if (Math.abs(turn - this.turn) < 0.002) return;
    this.turn = turn;
    this.dial.setAttribute('transform', `rotate(${((turn * 180) / Math.PI).toFixed(2)} 50 50)`);
    for (const g of this.letters) { const a = turn + (g.dataset.a * Math.PI) / 180; g.setAttribute('transform', `translate(${(50 + Math.sin(a) * 30).toFixed(2)} ${(50 - Math.cos(a) * 30).toFixed(2)})`); } // letters stay upright
  }
  faceNorth() {
    const { app } = this, C = app.controls;
    app.audio.play('click', { volume: 0.4 });
    if (app.walk) { app.walk.yaw = Math.round(app.walk.yaw / TAU) * TAU; return; }
    const T = C.goalTarget, P = C.goalPos, flat = Math.hypot(P.x - T.x, P.z - T.z), a0 = Math.atan2(P.x - T.x, P.z - T.z);
    app.camFly = null;
    const t0 = performance.now(), step = () => { // swing round the middle of the view
      const k = Math.min(1, (performance.now() - t0) / 700), a = a0 * (1 - k * k * (3 - 2 * k));
      if (C.drag || app.walk || app.state !== 'build') return;
      P.x = T.x + Math.sin(a) * flat; P.z = T.z + Math.cos(a) * flat;
      if (k < 1) requestAnimationFrame(step);
    };
    step();
  }
}

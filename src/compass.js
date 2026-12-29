import * as THREE from 'three';

const TAU = Math.PI * 2, PX = 3; // pixels to a degree on the strip
const POINTS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];

/** The compass strip along the top: it slides as the view turns. North is -z, up in the drone picture of Mars. A click turns the view to face north. */
export class Compass {
  constructor(app) {
    this.app = app;
    const el = (this.el = document.createElement('button'));
    el.id = 'compass'; el.title = 'Compass. Click to face north'; el.setAttribute('aria-label', el.title);
    let s = '';
    for (let a = -180; a <= 540; a += 5) { // once round, and half a turn more at both ends
      const d = (a + 360) % 360, x = a * PX, name = d % 45 === 0 ? POINTS[d / 45] : '';
      if (name) s += `<text class="${name === 'N' ? 'cp-n' : name.length === 1 ? 'cp-main' : 'cp-half'}" x="${x}" y="21">${name}</text>`;
      else if (d % 15 === 0) s += `<text class="cp-num" x="${x}" y="19">${d}</text>`;
      s += `<path d="M${x} 28v${d % 45 === 0 ? 10 : d % 15 === 0 ? 7 : 4}" opacity="${d % 45 === 0 ? 1 : d % 15 === 0 ? 0.7 : 0.35}"/>`;
    }
    el.innerHTML = `<div class="cp-win"><svg viewBox="-200 0 400 42" width="400" height="42"><g class="cp-tape">${s}</g></svg></div><i></i><b></b>`;
    this.tape = el.querySelector('.cp-tape'); this.read = el.querySelector('b');
    el.onclick = () => { el.blur(); this.faceNorth(); };
    document.getElementById('set-btn').after(el);
  }
  update() {
    const e = this.app.camera.matrixWorld.elements;
    let x = -e[8], z = -e[10]; // where the camera looks; straight down, the top of the screen counts
    if (Math.hypot(x, z) < 0.05) { x = e[4]; z = e[6]; }
    const deg = ((Math.atan2(x, -z) * 360) / TAU + 360) % 360;
    if (Math.abs(deg - this.deg) < 0.05) return;
    this.deg = deg;
    this.tape.setAttribute('transform', `translate(${(-deg * PX).toFixed(1)} 0)`);
    this.read.textContent = `${Math.round(deg) % 360}°`;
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

/** The compass circle painted on the ground at the centre of the camp: two rings, twelve spokes, a mark every 5°. North is up. */
export function compassFloor() {
  const N = 2048, c = document.createElement('canvas'), g = c.getContext('2d'), R = N / 2 - 6, IN = R * 0.8;
  c.width = c.height = N;
  g.translate(N / 2, N / 2);
  const ring = (r, w) => { g.lineWidth = w; g.beginPath(); g.arc(0, 0, r, 0, TAU); g.stroke(); };
  g.fillStyle = 'rgba(250,244,232,0.62)'; g.beginPath(); g.arc(0, 0, R, 0, TAU); g.fill();
  g.strokeStyle = 'rgba(44,36,32,0.92)';
  ring(R - 6, 12); ring(IN, 7); ring(R * 0.4, 4);
  for (let a = 0; a < 360; a += 5) {
    const main = a % 90 === 0, spoke = a % 30 === 0;
    g.save(); g.rotate((a * TAU) / 360);
    g.lineWidth = main ? 9 : spoke ? 5 : 4;
    g.beginPath(); g.moveTo(0, spoke ? 0 : -IN); g.lineTo(0, spoke ? -IN : -IN - (a % 15 ? 16 : 30)); g.stroke();
    if (spoke) { // the letter or the degrees, read from the middle
      g.fillStyle = a === 0 ? '#c2412a' : 'rgba(44,36,32,0.95)'; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.font = `${main ? '800 150px' : '600 74px'} "Segoe UI", system-ui, sans-serif`;
      g.fillText(main ? 'NESW'[a / 90] : `${a}°`, 0, -(R + IN) / 2 + 4);
    }
    g.restore();
  }
  g.fillStyle = '#c2412a'; g.beginPath(); g.moveTo(0, -R * 0.36); g.lineTo(R * 0.055, 0); g.lineTo(-R * 0.055, 0); g.fill(); // the needle
  g.fillStyle = 'rgba(44,36,32,0.9)'; g.beginPath(); g.moveTo(0, R * 0.36); g.lineTo(R * 0.055, 0); g.lineTo(-R * 0.055, 0); g.fill();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 16;
  return t;
}

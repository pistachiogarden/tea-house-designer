/**
 * The sound of arriving, ported from the author's own "Martian Music" project (src/audio/sfx.js + engine.js):
 * rushing air that brightens, a sub falling underneath, a bright tear as the atmosphere breaks,
 * then a deep hit and a bell, all sharing one long cave-like reverb.
 *
 * The original runs on a fixed clock. Here the build-up follows the camera's real progress, so the hit always
 * lands on the flash, even when the machine drops frames.
 */
const m2f = (m) => 440 * Math.pow(2, (m - 69) / 12);
const FLOOR = 0.0001;
const AIR0 = 0.016, SUB0 = 0.02; // already audible as the camera starts to move

function makeNoise(ctx) {
  const len = ctx.sampleRate * 2, buf = ctx.createBuffer(1, len, ctx.sampleRate), d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  return buf;
}
function makeIR(ctx, seconds, decay) {
  const len = Math.floor(ctx.sampleRate * seconds), buf = ctx.createBuffer(2, len, ctx.sampleRate);
  for (let c = 0; c < 2; c++) {
    const d = buf.getChannelData(c);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decay) * (i < 400 ? i / 400 : 1);
  }
  return buf;
}

export class EntryAudio {
  constructor(ctx, out) {
    this.ctx = ctx;
    this.noise = makeNoise(ctx);
    this.bus = ctx.createGain(); this.bus.gain.value = 0.75; this.bus.connect(out);
    this.hall = ctx.createConvolver(); this.hall.buffer = makeIR(ctx, 4.5, 2.8);
    const wet = ctx.createGain(); wet.gain.value = 0.85; this.hall.connect(wet).connect(out);
    this.send = ctx.createGain(); this.send.gain.value = 0.35; this.bus.connect(this.send).connect(this.hall);
    this.air = null;
  }
  _loop() {
    const s = this.ctx.createBufferSource();
    s.buffer = this.noise; s.loop = true; s.start(this.ctx.currentTime, Math.random());
    return s;
  }
  _filter(type, f, q = 0.7) { const b = this.ctx.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; return b; }
  _gain(v, to) { const g = this.ctx.createGain(); g.gain.value = v; g.connect(to); return g; }

  /** Start the build-up, silent until progress() moves it. */
  begin() {
    this.stop(0.05);
    const c = this.ctx, a = {};
    a.n = this._loop();
    a.lp = this._filter('lowpass', 180, 3); a.g = this._gain(FLOOR, this.bus); a.n.connect(a.lp).connect(a.g);
    a.hp = this._filter('highpass', 800); a.tear = this._gain(FLOOR, this.bus); a.n.connect(a.hp).connect(a.tear);
    a.bp = this._filter('bandpass', 260, 0.9); a.top = this._filter('lowpass', 2500); a.motion = this._gain(0, this.bus);
    a.n.connect(a.bp).connect(a.top).connect(a.motion);
    a.o = c.createOscillator(); a.o.frequency.value = 120; a.sub = this._gain(FLOOR, this.bus); a.o.connect(a.sub); a.o.start();
    this.air = a;
  }
  /** k: 0 leaving orbit … 1 the moment the atmosphere breaks. */
  progress(k) {
    const a = this.air;
    if (!a || a.broken) return;
    k = Math.min(1, Math.max(0, k));
    const t = this.ctx.currentTime, to = (p, v) => p.setTargetAtTime(v, t, k < 0.1 ? 0.12 : 0.035);
    to(a.lp.frequency, 180 * Math.pow(6500 / 180, k));
    to(a.g.gain, 0.5 * Math.pow(0.5 / AIR0, k - 1));
    to(a.o.frequency, 120 * Math.pow(38 / 120, k));
    to(a.sub.gain, 0.35 * Math.pow(0.35 / SUB0, k - 1));
    const r = Math.min(1, Math.max(0, (k - 0.7) / 0.25));
    to(a.hp.frequency, 800 * Math.pow(6000 / 800, Math.max(0, k - 0.7)));
    to(a.tear.gain, r > 0 ? 0.18 * Math.pow(0.18 / FLOOR, r - 1) : FLOOR);
    this._motion(Math.pow(k, 1.2) * 0.8);
  }
  _motion(s) {
    const a = this.air, t = this.ctx.currentTime;
    if (!a) return;
    a.motion.gain.setTargetAtTime(s * s * 0.32, t, 0.08);
    a.bp.frequency.setTargetAtTime(260 + s * 1600, t, 0.1);
  }
  /** Break through: everything releases at once into the hit, the bell and the hall. */
  break() {
    const a = this.air;
    if (!a || a.broken) return;
    a.broken = true;
    const t = this.ctx.currentTime;
    const fall = (p, from, to, dur) => { p.cancelScheduledValues(t); p.setValueAtTime(from, t); p.exponentialRampToValueAtTime(to, t + dur); };
    fall(a.g.gain, 0.5, 0.0005, 1.8); fall(a.lp.frequency, 6500, 300, 1.6);
    fall(a.o.frequency, 38, 32, 0.6); fall(a.sub.gain, 0.35, 0.0005, 1.6);
    fall(a.tear.gain, 0.18, 0.0005, 1.0); fall(a.hp.frequency, 1500, 6000, 0.7);
    this.boom(0.7);
    this.chime(76, 0.05, 3);
  }
  /** Falling to the ground: the rush of air follows the camera's speed (0..1). */
  fallSpeed(s) { if (this.air && this.air.broken) this._motion(Math.min(1, Math.max(0, s)) * 0.75); }
  /** Feet on the ground: a softer echo of the hit, and the air goes still. */
  touchdown() { this.boom(0.3); this.chime(64, 0.03, 2.4); this.stop(0.6); }

  /** Rising back to orbit. */
  rise(dur = 1.6) {
    this.stop(0.3);
    const t = this.ctx.currentTime, n = this._loop(), bp = this._filter('bandpass', 5000, 1.2), g = this._gain(FLOOR, this.bus);
    bp.frequency.setValueAtTime(5000, t); bp.frequency.exponentialRampToValueAtTime(250, t + dur + 1);
    g.gain.setValueAtTime(FLOOR, t); g.gain.exponentialRampToValueAtTime(0.4, t + dur * 0.6); g.gain.exponentialRampToValueAtTime(0.0005, t + dur + 1.4);
    n.connect(bp).connect(g); n.stop(t + dur + 1.5);
  }
  boom(vel) {
    const t = this.ctx.currentTime, o = this.ctx.createOscillator(), g = this._gain(FLOOR, this.bus);
    o.frequency.setValueAtTime(70, t); o.frequency.exponentialRampToValueAtTime(28, t + 1.2);
    g.gain.setValueAtTime(FLOOR, t); g.gain.exponentialRampToValueAtTime(vel, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0005, t + 1.8);
    o.connect(g); o.start(t); o.stop(t + 1.9);
  }
  chime(midi, vel, len) {
    const t = this.ctx.currentTime;
    [0, 12, 19].forEach((iv, i) => {
      const o = this.ctx.createOscillator(), g = this._gain(0, this.bus);
      o.frequency.value = m2f(midi + iv);
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vel / (i + 1), t + 0.008); g.gain.exponentialRampToValueAtTime(0.0003, t + len);
      o.connect(g); o.start(t); o.stop(t + len + 0.1);
    });
  }
  stop(fade = 0.5) {
    const a = this.air;
    if (!a) return;
    this.air = null;
    const t = this.ctx.currentTime;
    for (const g of [a.g, a.tear, a.motion, a.sub]) { g.gain.cancelScheduledValues(t); g.gain.setTargetAtTime(0, t, fade / 4); }
    a.n.stop(t + fade * 2); a.o.stop(t + fade * 2);
  }
}

/**
 * The ambient music, played live: "Red Horizon", the planet-view track from the author's Martian Music project
 * (src/audio/songs2.js `space`, the voices it uses from instruments.js, and the drone and wind from engine.js).
 * 60 BPM, 32 bars (a little over two minutes), then it loops. Notes and voices are unchanged.
 */
const m2f = (m) => 440 * Math.pow(2, (m - 69) / 12);
const hash = (a, b) => { const x = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return x - Math.floor(x); };
const LOOKAHEAD = 1.6, TICK_MS = 200; // nothing reacts to the notes, so schedule well ahead: no gaps while the tab is busy

const CHORDS = [
  { root: 33, notes: [57, 60, 64, 67, 71] }, // Am9
  { root: 29, notes: [53, 57, 60, 64, 71] }, // Fmaj7#11
  { root: 36, notes: [48, 55, 59, 62, 64] }, // Cmaj9
  { root: 31, notes: [47, 55, 59, 62, 64] }, // G6/B
];
const BELLS = [69, 72, 74, 76, 79, 81, 84, 86];

export class MarsMusic {
  constructor(ctx, dest, level = 1) {
    this.ctx = ctx;
    this.stepDur = 60 / 60 / 4;
    this.steps = 32 * 16;
    this.step = 0;
    this.noise = this.makeNoise();
    this.master = this.gain(0, dest);
    this.level = level;
    // the original's gentle bus compression
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -16; comp.knee.value = 10; comp.ratio.value = 2.5; comp.attack.value = 0.01; comp.release.value = 0.25;
    comp.connect(this.master);
    const reverb = ctx.createConvolver();
    reverb.buffer = this.makeIR(4.5, 2.8);
    reverb.connect(this.gain(0.85, comp));
    this.input = this.gain(1, comp, this.gain(0.75, reverb));
    this.verb = this.gain(0.5, reverb);
    this.delay = this.delayLine(this.input, 0.75, 0.55, 3200, 0.55);
    this.ping = this.delayLine(this.input, 0.5, 0.6, 5000, 0.5);
    this.air = this.gain(0.35, comp, reverb);
  }
  start(fadeIn = 6) {
    const { ctx } = this, t = ctx.currentTime;
    this.master.gain.setValueAtTime(0, t);
    this.master.gain.linearRampToValueAtTime(this.level, t + fadeIn);
    this.startAir();
    this.next = t + 0.05;
    this.timer = setInterval(() => this.schedule(), TICK_MS);
    this.schedule();
  }
  schedule() {
    const now = this.ctx.currentTime;
    if (this.next < now - 0.2) { const skip = Math.ceil((now - this.next) / this.stepDur); this.next += skip * this.stepDur; this.step = (this.step + skip) % this.steps; } // stalled: skip ahead, no burst of notes
    while (this.next < now + LOOKAHEAD) {
      this.play(this.step, this.next);
      this.next += this.stepDur;
      this.step = (this.step + 1) % this.steps;
    }
  }

  // ---------- the piece ----------
  play(step, t) {
    const { input, verb } = this, bar = Math.floor(step / 16), st = step % 16, barDur = 4;
    const chord = CHORDS[Math.floor(bar / 2) % 4];
    if (st === 0 && bar % 2 === 0) {
      this.pad(input, t, chord.notes, barDur * 2 - 0.3, { vel: 0.04, cutoff: 1300, attack: 3.2, release: 4, type: 'triangle', verb });
      this.pad(input, t, chord.notes.slice(1, 4), barDur * 2 - 0.3, { vel: 0.018, cutoff: 900, attack: 4, release: 4, verb });
      this.sub(input, t, chord.root, barDur * 2, 0.16);
    }
    if (st % 2 === 0 && hash(bar, st) < (bar < 4 ? 0.05 : 0.16)) {
      const m = BELLS[Math.floor(hash(bar * 1.7, st * 3.3) * BELLS.length)];
      this.bell(input, t, m, 0.35 + hash(st, bar) * 0.3, { decay: 4, panV: hash(bar, st * 5) - 0.5, verb });
      this.bell(this.delay, t, m + 12, 0.15, { decay: 2 });
    }
    if (bar >= 8 && bar % 8 === 0 && st === 0) this.choir(input, t, [chord.notes[1] + 12, chord.notes[3] + 12], barDur * 4, { vel: 0.035, attack: 4, release: 5, verb });
    if (bar % 8 === 6 && st === 0) this.riser(input, t, barDur * 2, 0.05, verb);
    if (bar % 4 === 3 && st === 10) this.bell(this.ping, t, 98 + Math.floor(hash(bar, 9) * 5), 0.12, { decay: 0.6, ratio: 1.01, panV: 0.6 });
    if (bar % 4 === 1 && st === 0) this.breath(input, t, barDur * 2, 0.025, 500);
  }
  /** Low drone and thin wind under everything. */
  startAir() {
    const { ctx } = this, n = ctx.createBufferSource(), bp = ctx.createBiquadFilter(), ng = this.gain(0.02, this.air);
    n.buffer = this.noise; n.loop = true;
    bp.type = 'bandpass'; bp.frequency.value = 420; bp.Q.value = 0.8;
    n.connect(bp).connect(ng); n.start();
    const gust = () => {
      const t = ctx.currentTime;
      bp.frequency.setTargetAtTime(250 + Math.random() * 650, t, 1.6);
      ng.gain.setTargetAtTime((0.05 + Math.random() * 0.1) * 0.4, t, 1.2);
      setTimeout(gust, 1800 + Math.random() * 2600);
    };
    gust();
    for (const [f, v] of [[55, 0.05], [82.6, 0.025], [110.3, 0.012]]) {
      const o = ctx.createOscillator(), lfo = ctx.createOscillator(), lg = this.gain(0.6);
      o.frequency.value = f; lfo.frequency.value = 0.07 + Math.random() * 0.05;
      lfo.connect(lg).connect(o.detune);
      o.connect(this.gain(v, this.air));
      o.start(); lfo.start();
    }
  }

  // ---------- building blocks ----------
  gain(v, ...to) { const g = this.ctx.createGain(); g.gain.value = v; to.forEach((n) => g.connect(n)); return g; }
  makeNoise() {
    const { ctx } = this, len = ctx.sampleRate * 2, buf = ctx.createBuffer(1, len, ctx.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    return buf;
  }
  makeIR(seconds, decay) {
    const { ctx } = this, len = Math.floor(ctx.sampleRate * seconds), buf = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let c = 0; c < 2; c++) { const d = buf.getChannelData(c); for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decay) * (i < 400 ? i / 400 : 1); }
    return buf;
  }
  delayLine(dest, time, fb, cut, wet) {
    const { ctx } = this, d = ctx.createDelay(3), g = this.gain(fb), lp = ctx.createBiquadFilter();
    d.delayTime.value = time; lp.type = 'lowpass'; lp.frequency.value = cut;
    d.connect(lp).connect(g).connect(d);
    lp.connect(this.gain(wet, dest));
    return d;
  }
  noiseSrc(t, dur) { const s = this.ctx.createBufferSource(); s.buffer = this.noise; s.loop = true; s.start(t, Math.random() * 1.5); s.stop(t + dur); return s; }
  pan(v) { const p = this.ctx.createStereoPanner(); p.pan.value = v; return p; }
  env(g, t, { a = 0.005, d = 0.1, s = 0.5, r = 0.2, peak = 1, dur = 0.2 }) {
    g.setValueAtTime(0, t); g.linearRampToValueAtTime(peak, t + a); g.setTargetAtTime(peak * s, t + a, d / 3);
    const end = t + Math.max(dur, a);
    g.setTargetAtTime(0, end, r / 3);
    return end + r * 1.6;
  }
  sub(dest, t, midi, dur, vel) {
    const o = this.ctx.createOscillator(), g = this.ctx.createGain();
    o.frequency.value = m2f(midi);
    const stop = this.env(g.gain, t, { a: 0.3, d: 0.5, s: 0.85, r: 0.8, peak: vel, dur });
    o.connect(g).connect(dest); o.start(t); o.stop(stop);
  }
  pad(dest, t, midis, dur, { vel = 0.06, cutoff = 1400, attack = 1.6, release = 2.4, detune = 9, type = 'sawtooth', verb }) {
    const { ctx } = this, lp = ctx.createBiquadFilter(), g = ctx.createGain();
    lp.type = 'lowpass'; lp.Q.value = 0.6;
    lp.frequency.setValueAtTime(cutoff * 0.35, t); lp.frequency.setTargetAtTime(cutoff, t, attack / 2); lp.frequency.setTargetAtTime(cutoff * 0.5, t + dur, release / 2);
    const stop = this.env(g.gain, t, { a: attack, d: 1, s: 1, r: release, peak: vel, dur });
    lp.connect(g).connect(dest); g.connect(verb);
    midis.forEach((m, i) => {
      const p = this.pan(((i / Math.max(midis.length - 1, 1)) * 2 - 1) * 0.55);
      p.connect(lp);
      for (const d of [-detune, detune]) {
        const o = ctx.createOscillator();
        o.type = type; o.frequency.value = m2f(m); o.detune.value = d + (Math.random() - 0.5) * 3;
        o.connect(p); o.start(t); o.stop(stop);
      }
    });
  }
  bell(dest, t, midi, vel, { decay = 3, ratio = 3.5, panV = 0, verb } = {}) {
    const { ctx } = this, f = m2f(midi), car = ctx.createOscillator(), mod = ctx.createOscillator(), mg = ctx.createGain(), g = ctx.createGain(), p = this.pan(panV);
    car.frequency.value = f; mod.frequency.value = f * ratio;
    mg.gain.setValueAtTime(f * 2.2 * vel, t); mg.gain.exponentialRampToValueAtTime(f * 0.05 + 1, t + decay * 0.6);
    mod.connect(mg).connect(car.frequency);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.12 * vel, t + 0.004); g.gain.exponentialRampToValueAtTime(0.0005, t + decay);
    car.connect(g).connect(p).connect(dest);
    if (verb) p.connect(verb);
    for (const o of [car, mod]) { o.start(t); o.stop(t + decay + 0.05); }
  }
  choir(dest, t, midis, dur, { vel, attack, release, verb }) {
    const { ctx } = this, out = ctx.createGain(), sum = ctx.createGain();
    const stop = this.env(out.gain, t, { a: attack, d: 1, s: 1, r: release, peak: vel, dur });
    out.connect(dest); out.connect(verb);
    [450, 800, 2830].forEach((fq, i) => { // "oh"
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass'; bp.frequency.value = fq; bp.Q.value = 6;
      sum.connect(bp).connect(this.gain([1, 0.6, 0.25][i] * 3, out));
    });
    midis.forEach((m, i) => {
      for (const d of [-11, 0, 11]) {
        const o = ctx.createOscillator(), vib = ctx.createOscillator();
        o.type = 'sawtooth'; o.frequency.value = m2f(m); o.detune.value = d + (Math.random() - 0.5) * 4;
        vib.frequency.value = 4.5 + Math.random();
        vib.connect(this.gain(3)).connect(o.detune);
        o.connect(this.pan(((i % 2) - 0.5) * 0.6)).connect(sum);
        for (const q of [o, vib]) { q.start(t); q.stop(stop); }
      }
    });
  }
  riser(dest, t, dur, vel, verb) {
    const { ctx } = this, bp = ctx.createBiquadFilter(), g = ctx.createGain();
    bp.type = 'bandpass'; bp.Q.value = 1.6;
    bp.frequency.setValueAtTime(300, t); bp.frequency.exponentialRampToValueAtTime(7500, t + dur);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vel, t + dur); g.gain.linearRampToValueAtTime(0, t + dur + 0.05);
    this.noiseSrc(t, dur + 0.1).connect(bp).connect(g).connect(dest); g.connect(verb);
  }
  breath(dest, t, dur, vel, center) {
    const { ctx } = this, bp = ctx.createBiquadFilter(), g = ctx.createGain();
    bp.type = 'bandpass'; bp.Q.value = 0.9;
    bp.frequency.setValueAtTime(center * 0.6, t); bp.frequency.linearRampToValueAtTime(center * 1.4, t + dur * 0.5); bp.frequency.linearRampToValueAtTime(center * 0.7, t + dur);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vel, t + dur * 0.5); g.gain.linearRampToValueAtTime(0, t + dur);
    this.noiseSrc(t, dur + 0.2).connect(bp).connect(g).connect(dest);
  }
}

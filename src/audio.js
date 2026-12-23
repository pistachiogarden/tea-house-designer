// WebAudio manager: live ambient music, layered SFX with pitch variation, wind ambience.
import { EntryAudio } from './entryAudio.js';
import { MarsMusic } from './marsMusic.js';

/**
 * Everything the interface says is low, round and a little spacious: muffled wood and soft bells in the same reverb as
 * the landing. (The bright interface recordings used before rang at 5 to 12 kHz.)
 *   n     recordings to pick from        rate  playback speed (lower = deeper)
 *   lp    low-pass filter, Hz            atk   fade-in, seconds
 *   hall  how much reverb                gain  level
 *   notes play it as a few soft notes: [speed, delay] each
 */
const SFX = {
  hover: { n: ['bong_001'], rate: 0.95, lp: 600, atk: 0.005, hall: 0.06, gain: 1.3 },
  click: { n: ['drop_002'], rate: 0.55, lp: 900, atk: 0.004, hall: 0.1, gain: 1.2 },
  toggle: { n: ['drop_003'], rate: 0.62, lp: 900, atk: 0.006, hall: 0.12, gain: 1.3 },
  select: { n: ['bong_001'], rate: 1.12, lp: 1100, atk: 0.008, hall: 0.3, gain: 2.1 },
  open: { n: ['bong_001'], lp: 850, atk: 0.018, hall: 0.4, gain: 2.1, notes: [[0.75, 0], [1.125, 0.07]] },
  close: { n: ['bong_001'], lp: 700, atk: 0.018, hall: 0.35, gain: 1.6, notes: [[1, 0], [0.75, 0.06]] },
  confirm: { n: ['confirmation_001'], rate: 0.75, lp: 1200, atk: 0.012, hall: 0.4, gain: 1.1 },
  error: { n: ['error_004'], rate: 0.7, lp: 700, atk: 0.01, hall: 0.15, gain: 1 },
  remove: { n: ['drop_003', 'bong_001'], rate: 0.72, lp: 900, atk: 0.005, hall: 0.2, gain: 1.6 },
  pop: { n: ['drop_002', 'drop_003'], lp: 1500, gain: 1.3 }, // steel parts: soft round pops (dozens play per build)
  wood: { n: ['bookPlace1', 'bookPlace2', 'bookPlace3'], rate: 0.9, lp: 1900, hall: 0.06 },
  cloth: { n: ['cloth1', 'cloth2', 'cloth3', 'cloth4'], lp: 2200, hall: 0.05 },
  glass: { n: ['glass_001'], rate: 0.42, lp: 1300, atk: 0.008, hall: 0.4, gain: 1.4 },
  pluck: { n: ['bong_001'], rate: 1.5, lp: 1300, atk: 0.006, hall: 0.4, gain: 2.2 },
  bong: { n: ['bong_001'], lp: 1200, atk: 0.006, hall: 0.4, gain: 2 },
  swish: { n: ['swish3', 'swish5', 'swish7'], rate: 0.8, lp: 800, hall: 0.12, gain: 0.55 },
  doorOpen: { n: ['doorOpen_1', 'doorOpen_2'], lp: 2400, hall: 0.05 },
  doorClose: { n: ['doorClose_1', 'doorClose_2'], lp: 2000, hall: 0.05 },
  creak: { n: ['creak1', 'creak2', 'creak3'], rate: 0.85, lp: 1800, gain: 0.7 },
  step: { n: ['footstep00', 'footstep01', 'footstep02', 'footstep03', 'footstep04', 'footstep05', 'footstep06', 'footstep07'], lp: 2400 },
  wind: { n: ['wind'] },
};
const EXT = (name) => (/^(swish|whoosh|rumble)/.test(name) ? 'wav' : 'ogg');
const MUSIC_LEVEL = 0.75; // about as loud as the tracks it replaced

export class AudioManager {
  constructor() {
    this.ctx = null;
    this.buffers = new Map();
    this.vol = { master: 0.8, music: 0.45, sfx: 0.8 };
    this.muted = false;
    this.lastPlay = new Map();
    this.started = false;
  }

  /** Must be called from a user gesture. */
  async unlock() {
    if (this.ctx) { if (this.ctx.state === 'suspended') await this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    this.ctx = new AC();
    this.master = this.ctx.createGain();
    this.master.gain.value = this.vol.master;
    // gentle glue compression so stacked clicks never clip
    this.comp = this.ctx.createDynamicsCompressor();
    this.comp.threshold.value = -14; this.comp.ratio.value = 3; this.comp.attack.value = 0.01; this.comp.release.value = 0.25;
    this.master.connect(this.comp).connect(this.ctx.destination);
    this.musicBus = this.ctx.createGain(); this.musicBus.gain.value = this.vol.music; 
    // leaving a place sounds like its music is heard through rock: this filter closes, then opens on arrival
    this.musicTone = this.ctx.createBiquadFilter(); this.musicTone.type = 'lowpass'; this.musicTone.frequency.value = 20000; this.musicTone.Q.value = 0.4;
    this.musicBus.connect(this.musicTone).connect(this.master);
    this.sfxBus = this.ctx.createGain(); this.sfxBus.gain.value = this.vol.sfx; this.sfxBus.connect(this.master);
    this.entry = new EntryAudio(this.ctx, this.sfxBus);
    // a small convolution-free "room" using a feedback delay for cozy tails
    this.verb = this.ctx.createDelay(0.5); this.verb.delayTime.value = 0.11;
    const fb = this.ctx.createGain(); fb.gain.value = 0.25;
    const lp = this.ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 2200;
    this.verb.connect(lp).connect(fb).connect(this.verb);
    this.verbSend = this.ctx.createGain(); this.verbSend.gain.value = 0.18;
    this.verbSend.connect(this.verb); lp.connect(this.sfxBus);
    this.preload();
  }

  async load(url) {
    if (this.buffers.has(url)) return this.buffers.get(url);
    const p = fetch(url).then((r) => { if (!r.ok) throw new Error(url); return r.arrayBuffer(); })
      .then((b) => this.ctx.decodeAudioData(b)).catch(() => null);
    this.buffers.set(url, p);
    return p;
  }
  preload() {
    for (const q of Object.values(SFX)) for (const n of q.n) this.load(`${import.meta.env.BASE_URL}audio/sfx/${n}.${EXT(n)}`);
  }

  async play(name, { volume = 1, pitch = 0.08, rate = 1, delay = 0, pan = 0, throttle = 0.03, hall = 0 } = {}) {
    if (!this.ctx || this.muted) return null;
    const now = this.ctx.currentTime;
    if (throttle && now - (this.lastPlay.get(name) || 0) < throttle) return null;
    this.lastPlay.set(name, now);
    const q = SFX[name];
    if (!q) return null;
    const n = q.n[Math.floor(Math.random() * q.n.length)];
    const buf = await this.load(`${import.meta.env.BASE_URL}audio/sfx/${n}.${EXT(n)}`);
    if (!buf) return null;
    const vary = rate * (q.rate || 1) * (1 + (Math.random() * 2 - 1) * Math.min(pitch, q.notes ? 0.02 : pitch));
    const p = this.ctx.createStereoPanner(); p.pan.value = pan; p.connect(this.sfxBus); p.connect(this.verbSend);
    const wet = hall + (q.hall || 0);
    if (wet) { const h = this.ctx.createGain(); h.gain.value = wet; p.connect(h).connect(this.entry.hall); } // same space as the arrival
    let src, g;
    for (const [note, late] of q.notes || [[1, 0]]) {
      const t = this.ctx.currentTime + delay + late, level = volume * (q.gain || 1);
      src = this.ctx.createBufferSource(); src.buffer = buf; src.playbackRate.value = vary * note;
      const soft = this.ctx.createBiquadFilter(); soft.type = 'lowpass'; soft.frequency.value = q.lp || 3000; soft.Q.value = 0.3;
      g = this.ctx.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(level, t + (q.atk || 0.002));
      src.connect(soft).connect(g).connect(p);
      src.start(t);
    }
    return { src, gain: g };
  }

  async loop(name, volume = 0.3, fadeIn = 2) {
    if (!this.ctx) return null;
    const n = SFX[name].n[0];
    const buf = await this.load(`${import.meta.env.BASE_URL}audio/sfx/${n}.${EXT(n)}`);
    if (!buf) return null;
    const src = this.ctx.createBufferSource();
    src.buffer = buf; src.loop = true;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0, this.ctx.currentTime);
    g.gain.linearRampToValueAtTime(volume, this.ctx.currentTime + fadeIn);
    src.connect(g).connect(this.sfxBus);
    src.start();
    return { src, gain: g, set: (v, t = 1) => g.gain.linearRampToValueAtTime(v, this.ctx.currentTime + t) };
  }

  startMusic(fadeIn = 6) {
    if (!this.ctx || this.started) return;
    this.started = true;
    this.music = new MarsMusic(this.ctx, this.musicBus, MUSIC_LEVEL);
    this.music.start(fadeIn);
  }
  muffleMusic(on, time = 1) {
    if (!this.ctx) return;
    const f = this.musicTone.frequency, t = this.ctx.currentTime;
    f.cancelScheduledValues(t); f.setValueAtTime(Math.max(50, f.value), t);
    f.exponentialRampToValueAtTime(on ? 380 : 20000, t + time);
  }
  duckMusic(amount = 0.35, time = 0.6) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.musicBus.gain.cancelScheduledValues(t);
    this.musicBus.gain.setTargetAtTime(this.vol.music * amount, t, time / 3);
  }
  unduckMusic(time = 2) {
    if (!this.ctx) return;
    this.musicBus.gain.setTargetAtTime(this.vol.music, this.ctx.currentTime, time / 3);
  }
  setVolume(kind, v) {
    this.vol[kind] = v;
    if (!this.ctx) return;
    const node = kind === 'master' ? this.master : kind === 'music' ? this.musicBus : this.sfxBus;
    node.gain.setTargetAtTime(v, this.ctx.currentTime, 0.05);
  }
  toggleMute() {
    this.muted = !this.muted;
    if (this.master) this.master.gain.setTargetAtTime(this.muted ? 0 : this.vol.master, this.ctx.currentTime, 0.1);
    return this.muted;
  }
}

export const audio = new AudioManager();

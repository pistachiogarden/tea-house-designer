export function hashString(str) {
  let h1 = 0xdeadbeef ^ str.length, h2 = 0x41c6ce57 ^ str.length;
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (h1 >>> 0) ^ ((h2 & 0x1fffff) * 0x100000000 >>> 0);
}

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class RNG {
  constructor(seed) {
    this.next = mulberry32(typeof seed === 'number' ? seed : hashString(String(seed)));
  }
  float(a = 0, b = 1) { return a + (b - a) * this.next(); }
  int(a, b) { return Math.floor(this.float(a, b + 1)); }
  pick(arr) { return arr[Math.floor(this.next() * arr.length)]; }
  chance(p) { return this.next() < p; }
  weighted(entries) {
    const total = entries.reduce((s, e) => s + e[1], 0);
    let r = this.next() * total;
    for (const [v, w] of entries) { if ((r -= w) <= 0) return v; }
    return entries[entries.length - 1][0];
  }
}

const WORDS_A = ['red', 'rust', 'dusty', 'ochre', 'copper', 'crimson', 'basalt', 'olympus', 'phobos', 'deimos', 'gale', 'jezero', 'tharsis', 'elysium', 'hellas', 'utopia', 'arcadia', 'valles', 'cydonia', 'martian', 'orbital', 'solar', 'ares'];
const WORDS_B = ['studio', 'atelier', 'pavilion', 'blueprint', 'draft', 'facade', 'atrium', 'loft', 'gallery', 'workshop', 'habitat', 'module', 'outpost', 'dome', 'truss', 'lattice', 'frame', 'courtyard', 'annex', 'terrace', 'plan', 'parlor', 'commons'];

export function randomSeedString() {
  const r = Math.random;
  const a = WORDS_A[Math.floor(r() * WORDS_A.length)];
  const b = WORDS_B[Math.floor(r() * WORDS_B.length)];
  const n = Math.floor(r() * 9000 + 1000);
  return `${a}-${b}-${n}`;
}

/** Deterministic 2D value-noise helpers used by procedural textures. */
export function makeNoise2D(seed = 1) {
  const rnd = mulberry32(seed);
  const perm = new Uint8Array(512);
  const p = Array.from({ length: 256 }, (_, i) => i);
  for (let i = 255; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [p[i], p[j]] = [p[j], p[i]]; }
  for (let i = 0; i < 512; i++) perm[i] = p[i & 255];
  const grad = new Float32Array(256);
  for (let i = 0; i < 256; i++) grad[i] = rnd() * 2 - 1;
  const fade = (t) => t * t * t * (t * (t * 6 - 15) + 10);
  function noise(x, y) {
    const xi = Math.floor(x), yi = Math.floor(y);
    const xf = x - xi, yf = y - yi;
    const X = xi & 255, Y = yi & 255;
    const v00 = grad[perm[X + perm[Y]]], v10 = grad[perm[X + 1 + perm[Y]]];
    const v01 = grad[perm[X + perm[Y + 1]]], v11 = grad[perm[X + 1 + perm[Y + 1]]];
    const u = fade(xf), v = fade(yf);
    return (v00 * (1 - u) + v10 * u) * (1 - v) + (v01 * (1 - u) + v11 * u) * v;
  }
  function fbm(x, y, oct = 5, lac = 2, gain = 0.5) {
    let s = 0, a = 0.5, f = 1;
    for (let i = 0; i < oct; i++) { s += a * noise(x * f, y * f); f *= lac; a *= gain; }
    return s;
  }
  // tileable variant: wraps with period px, py
  function noiseT(x, y, px, py) {
    const xi = Math.floor(x), yi = Math.floor(y);
    const xf = x - xi, yf = y - yi;
    const m = (a, p) => ((a % p) + p) % p;
    const X0 = m(xi, px) & 255, X1 = m(xi + 1, px) & 255, Y0 = m(yi, py) & 255, Y1 = m(yi + 1, py) & 255;
    const v00 = grad[perm[X0 + perm[Y0]]], v10 = grad[perm[X1 + perm[Y0]]];
    const v01 = grad[perm[X0 + perm[Y1]]], v11 = grad[perm[X1 + perm[Y1]]];
    const u = fade(xf), v = fade(yf);
    return (v00 * (1 - u) + v10 * u) * (1 - v) + (v01 * (1 - u) + v11 * u) * v;
  }
  function fbmT(x, y, px, py, oct = 5) {
    let s = 0, a = 0.5, f = 1;
    for (let i = 0; i < oct; i++) { s += a * noiseT(x * f, y * f, px * f, py * f); f *= 2; a *= 0.5; }
    return s;
  }
  return { noise, fbm, noiseT, fbmT, rnd };
}

import * as THREE from 'three';
import { makeNoise2D, mulberry32 } from './rng.js';

const MAX_ANISO = { v: 8 };
export function setMaxAnisotropy(v) { MAX_ANISO.v = v; }

function canvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c;
}

function toTexture(c, { srgb = false, repeat = false, aniso = true } = {}) {
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = aniso ? MAX_ANISO.v : 1;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.needsUpdate = true;
  return t;
}

/** Height (Float32, w*h) -> normal map canvas. wrap = tileable sampling. */
function normalFromHeight(hgt, w, h, strength = 2, wrap = true) {
  const c = canvas(w, h);
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(w, h);
  const d = img.data;
  const at = (x, y) => {
    if (wrap) { x = (x + w) % w; y = (y + h) % h; } else { x = Math.min(w - 1, Math.max(0, x)); y = Math.min(h - 1, Math.max(0, y)); }
    return hgt[y * w + x];
  };
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const dx = (at(x + 1, y) - at(x - 1, y)) * strength;
      const dy = (at(x, y + 1) - at(x, y - 1)) * strength;
      let nx = -dx, ny = dy, nz = 1;
      const l = Math.hypot(nx, ny, nz);
      const i = (y * w + x) * 4;
      d[i] = (nx / l * 0.5 + 0.5) * 255;
      d[i + 1] = (ny / l * 0.5 + 0.5) * 255;
      d[i + 2] = (nz / l * 0.5 + 0.5) * 255;
      d[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return c;
}

function bilinear(field, fw, fh, u, v) {
  const x = u * (fw - 1), y = v * (fh - 1);
  const x0 = Math.floor(x), y0 = Math.floor(y);
  const x1 = Math.min(fw - 1, x0 + 1), y1 = Math.min(fh - 1, y0 + 1);
  const tx = x - x0, ty = y - y0;
  const a = field[y0 * fw + x0], b = field[y0 * fw + x1], c = field[y1 * fw + x0], d = field[y1 * fw + x1];
  return (a * (1 - tx) + b * tx) * (1 - ty) + (c * (1 - tx) + d * tx) * ty;
}

const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const hash2 = (x, y) => { let h = (x * 374761393 + y * 668265263) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };

/**
 * Plywood atlas: two rotary-cut fir veneer sheets side by side (u 0..0.5, 0.5..1), each 4'x8'.
 * Returns { map, normal, rough, gray } where gray is a desaturated version for painted sheets.
 */
export function makePlywood(seed = 7) {
  const W = 2048, H = 2048;
  const sheetW = W / 2;
  const nz = makeNoise2D(seed);
  const rnd = mulberry32(seed * 31);
  const col = canvas(W, H), gray = canvas(W, H), rough = canvas(W / 2, H / 2);
  const cctx = col.getContext('2d'), gctx = gray.getContext('2d'), rctx = rough.getContext('2d');
  const cimg = cctx.createImageData(W, H), gimg = gctx.createImageData(W, H);
  const height = new Float32Array(W * H);

  for (let s = 0; s < 2; s++) {
    // low-res contour field → cathedral grain
    const fw = 96, fh = 192;
    const field = new Float32Array(fw * fh);
    const warp = new Float32Array(fw * fh);
    const ox = s * 57.3 + 3.1, oy = s * 91.7;
    for (let y = 0; y < fh; y++) for (let x = 0; x < fw; x++) {
      const u = x / fw, v = y / fh;
      field[y * fw + x] = nz.fbm(u * 2.2 + ox, v * 0.55 + oy, 5) * 2.4 + u * 0.9 + nz.noise(u * 7 + oy, v * 2 + ox) * 0.08;
      warp[y * fw + x] = nz.fbm(u * 6 + ox * 2, v * 3 + oy, 3);
    }
    // patches & knots
    const knots = [];
    const nk = 3 + Math.floor(rnd() * 5);
    for (let k = 0; k < nk; k++) knots.push({ x: rnd(), y: rnd(), r: 0.012 + rnd() * 0.02, dark: rnd() < 0.6 });
    const patches = [];
    const np = Math.floor(rnd() * 3);
    for (let k = 0; k < np; k++) patches.push({ x: 0.15 + rnd() * 0.7, y: 0.1 + rnd() * 0.8, w: 0.06 + rnd() * 0.04, h: 0.03 + rnd() * 0.02 });
    const baseHue = rnd();

    for (let y = 0; y < H; y++) {
      const v = y / H;
      for (let x = 0; x < sheetW; x++) {
        const u = x / sheetW;
        const px = s * sheetW + x;
        let f = bilinear(field, fw, fh, u, v);
        // knots pull contours
        let knot = 0;
        for (const k of knots) {
          const dx = (u - k.x) / k.r, dy = (v - k.y) / (k.r * 0.5);
          const d2 = dx * dx + dy * dy;
          if (d2 < 30) { f += 0.25 / (1 + d2); if (d2 < 1) knot = Math.max(knot, (1 - d2) * (k.dark ? 1 : 0.5)); }
        }
        const band = (f * 9) % 1;
        const b = band < 0 ? band + 1 : band;
        const late = smooth(0.62, 0.86, b) * (1 - smooth(0.9, 1.0, b));
        const wv = bilinear(warp, fw, fh, u, v);
        const fine = hash2(px, y) * 0.5 + hash2(px >> 1, y >> 3) * 0.5;
        const streak = nz.noise(px * 0.9, y * 0.015) * 0.5 + 0.5;
        // earlywood pale honey, latewood amber/brown
        let r = lerp(214, 184, late * 0.8) + wv * 18 + (fine - 0.5) * 10 + (streak - 0.5) * 10;
        let g = lerp(174, 138, late * 0.8) + wv * 14 + (fine - 0.5) * 9 + (streak - 0.5) * 8;
        let bl = lerp(122, 88, late * 0.8) + wv * 10 + (fine - 0.5) * 8 + (streak - 0.5) * 6;
        r += (baseHue - 0.5) * 14; g += (baseHue - 0.5) * 8;
        if (knot > 0) { r = lerp(r, 96, knot); g = lerp(g, 58, knot); bl = lerp(bl, 30, knot); }
        for (const p of patches) {
          const dx = (u - p.x) / p.w, dy = (v - p.y) / p.h;
          const d = dx * dx + dy * dy;
          if (d < 1) { r = lerp(r, 214, 0.65); g = lerp(g, 178, 0.65); bl = lerp(bl, 126, 0.65); if (d > 0.88) { r *= 0.8; g *= 0.78; bl *= 0.75; } }
        }
        // weathering towards edges + dust
        const edge = Math.min(u, 1 - u, v * 2, (1 - v) * 2);
        const wear = 1 - smooth(0.0, 0.03, edge) * 0.12 - 0.88;
        r *= 0.95 + wear; g *= 0.94 + wear; bl *= 0.92 + wear;
        const i = (y * W + px) * 4;
        cimg.data[i] = r; cimg.data[i + 1] = g; cimg.data[i + 2] = bl; cimg.data[i + 3] = 255;
        const lum = (r * 0.3 + g * 0.59 + bl * 0.11);
        const gv = 205 + (lum - 160) * 0.35;
        gimg.data[i] = gv; gimg.data[i + 1] = gv; gimg.data[i + 2] = gv; gimg.data[i + 3] = 255;
        height[y * W + px] = late * 0.6 + fine * 0.25 + knot * -0.4 + streak * 0.2;
      }
    }
  }
  cctx.putImageData(cimg, 0, 0);
  gctx.putImageData(gimg, 0, 0);
  // roughness: half-res
  const rimg = rctx.createImageData(W / 2, H / 2);
  for (let y = 0; y < H / 2; y++) for (let x = 0; x < W / 2; x++) {
    const hv = height[(y * 2) * W + x * 2];
    const v = 200 - hv * 50 + (hash2(x, y) - 0.5) * 20;
    const i = (y * (W / 2) + x) * 4;
    rimg.data[i] = rimg.data[i + 1] = rimg.data[i + 2] = v; rimg.data[i + 3] = 255;
  }
  rctx.putImageData(rimg, 0, 0);
  // normals at half res for speed
  const hh = new Float32Array((W / 2) * (H / 2));
  for (let y = 0; y < H / 2; y++) for (let x = 0; x < W / 2; x++) hh[y * (W / 2) + x] = height[(y * 2) * W + x * 2];
  const nrm = normalFromHeight(hh, W / 2, H / 2, 2.2, false);
  return {
    map: toTexture(col, { srgb: true }),
    gray: toTexture(gray, { srgb: true }),
    rough: toTexture(rough),
    normal: toTexture(nrm),
  };
}

/** Plywood edge: visible plies (u along the edge length, v across the 3/4" thickness). */
export function makePlyEdge() {
  const W = 256, H = 64;
  const c = canvas(W, H);
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(W, H);
  const plies = 7;
  for (let y = 0; y < H; y++) {
    const p = Math.floor((y / H) * plies);
    const inPly = (y / H) * plies - p;
    const glue = inPly < 0.08 ? 0.55 : 1;
    const cross = p % 2 === 1;
    for (let x = 0; x < W; x++) {
      const n = hash2(x, y) * 0.5 + hash2(x >> 2, p) * 0.5;
      const end = cross ? (Math.sin(x * 0.9 + p) * 0.5 + 0.5) * 0.15 : 0;
      let r = (cross ? 176 : 205) * glue - end * 60 + (n - 0.5) * 24;
      let g = (cross ? 132 : 164) * glue - end * 50 + (n - 0.5) * 20;
      let b = (cross ? 84 : 108) * glue - end * 35 + (n - 0.5) * 16;
      const i = (y * W + x) * 4;
      img.data[i] = r; img.data[i + 1] = g; img.data[i + 2] = b; img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return toTexture(c, { srgb: true, repeat: true });
}

/**
 * Teardrop upright punch pattern: tile = 1.5" wide x 2" tall. Returns alpha + normal.
 * kind 'tear' (front face) or 'round' (side faces).
 */
export function makeUprightPunch(kind = 'tear') {
  const W = 48, H = 64; // 32 px / inch
  const c = canvas(W, H);
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = '#000';
  const cx = W / 2;
  if (kind === 'tear') {
    // teardrop: round top (r≈0.3"), tapering slot downwards (~1" tall)
    const r = 9.5, top = 18;
    ctx.beginPath();
    ctx.arc(cx, top, r, Math.PI, 0, false);
    ctx.lineTo(cx + 4.5, top + 22);
    ctx.quadraticCurveTo(cx, top + 27, cx - 4.5, top + 22);
    ctx.closePath();
    ctx.fill();
  } else {
    ctx.beginPath();
    ctx.ellipse(cx, H / 2, 6, 9, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  // embossed rim height
  const data = ctx.getImageData(0, 0, W, H).data;
  const hgt = new Float32Array(W * H);
  for (let i = 0; i < W * H; i++) hgt[i] = data[i * 4] / 255;
  // blur to get pressed rim
  const blur = new Float32Array(W * H);
  const R = 3;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let s = 0, n = 0;
    for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) {
      s += hgt[((y + dy + H) % H) * W + ((x + dx + W) % W)]; n++;
    }
    blur[y * W + x] = s / n;
  }
  const nrm = normalFromHeight(blur, W, H, 3.0, true);
  const alpha = toTexture(c, { repeat: true });
  alpha.minFilter = THREE.LinearMipmapLinearFilter;
  return { alpha, normal: toTexture(nrm, { repeat: true }) };
}

/** Powder-coated steel micro texture: roughness + subtle normal + scratches (tileable). */
export function makeSteel(seed = 3) {
  const W = 256, H = 256;
  const nz = makeNoise2D(seed);
  const rough = canvas(W, H);
  const rctx = rough.getContext('2d');
  const rimg = rctx.createImageData(W, H);
  const hgt = new Float32Array(W * H);
  const rnd = mulberry32(seed);
  const scratches = [];
  for (let i = 0; i < 40; i++) scratches.push({ x: rnd() * W, y: rnd() * H, a: (rnd() - 0.5) * 0.6 + (rnd() < 0.5 ? 0 : Math.PI / 2), l: 10 + rnd() * 50 });
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const n = nz.fbmT(x / 32, y / 32, W / 32, H / 32, 4);
    const orange = nz.fbmT(x / 6, y / 6, W / 6, H / 6, 2);
    hgt[y * W + x] = orange * 0.5 + n * 0.3;
    const v = 120 + n * 90 + (hash2(x, y) - 0.5) * 18;
    const i = (y * W + x) * 4;
    rimg.data[i] = rimg.data[i + 1] = rimg.data[i + 2] = v; rimg.data[i + 3] = 255;
  }
  rctx.putImageData(rimg, 0, 0);
  rctx.strokeStyle = 'rgba(230,230,230,0.5)';
  rctx.lineWidth = 0.8;
  for (const s of scratches) {
    rctx.beginPath();
    rctx.moveTo(s.x, s.y);
    rctx.lineTo(s.x + Math.cos(s.a) * s.l, s.y + Math.sin(s.a) * s.l);
    rctx.stroke();
  }
  return { rough: toTexture(rough, { repeat: true }), normal: toTexture(normalFromHeight(hgt, W, H, 1.2), { repeat: true }) };
}

/** Desert playa: cracked crust + sand, tileable. */
export function makeGround(seed = 11) {
  // Pale, compacted desert playa (Mars College / Salton basin): sun-bleached silt, soft mottling,
  // faint hairline cracks in patches and scattered grit. Tileable.
  const W = 1024, H = 1024;
  const nz = makeNoise2D(seed);
  const rnd = mulberry32(seed);
  const G = 14;
  const pts = [];
  for (let gy = 0; gy < G; gy++) for (let gx = 0; gx < G; gx++) pts.push([(gx + 0.1 + rnd() * 0.8) / G, (gy + 0.1 + rnd() * 0.8) / G]);
  const col = canvas(W, H), rough = canvas(W / 2, H / 2);
  const cctx = col.getContext('2d');
  const img = cctx.createImageData(W, H);
  const hgt = new Float32Array(W * H);
  for (let y = 0; y < H; y++) {
    const v = y / H;
    for (let x = 0; x < W; x++) {
      const u = x / W;
      const gx = Math.floor(u * G), gy = Math.floor(v * G);
      let f1 = 9, f2 = 9;
      const wu = u + nz.fbmT(u * 6, v * 6, 6, 6, 3) * 0.02, wv = v + nz.fbmT(u * 6 + 5, v * 6, 6, 6, 3) * 0.02;
      for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) {
        const cx = (gx + ox + G) % G, cy = (gy + oy + G) % G;
        const p = pts[cy * G + cx];
        const dx = p[0] + (gx + ox - cx) / G - wu;
        const dy = p[1] + (gy + oy - cy) / G - wv;
        const d = Math.hypot(dx, dy);
        if (d < f1) { f2 = f1; f1 = d; } else if (d < f2) f2 = d;
      }
      const crackMask = smooth(0.1, 0.45, nz.fbmT(u * 3 + 9, v * 3, 3, 3, 3) + 0.15); // cracks only in patches
      const crack = (1 - smooth(0.0, 0.0035, f2 - f1)) * crackMask;
      const sand = nz.fbmT(u * 96, v * 96, 96, 96, 3);
      const mid = nz.fbmT(u * 16, v * 16, 16, 16, 4);
      const macro = nz.fbmT(u * 3, v * 3, 3, 3, 4);
      const grain = hash2(x, y);
      // sun-bleached silt: warm beige, lighter salty patches, darker damp-silt patches
      let r = 204 + macro * 26 + mid * 12 + sand * 8 + (grain - 0.5) * 14;
      let g = 186 + macro * 24 + mid * 11 + sand * 7 + (grain - 0.5) * 12;
      let b = 158 + macro * 22 + mid * 10 + sand * 6 + (grain - 0.5) * 11;
      const salt = smooth(0.25, 0.6, mid + macro * 0.5);
      r += salt * 12; g += salt * 13; b += salt * 15;
      r -= crack * 26; g -= crack * 25; b -= crack * 22;
      if (grain > 0.992) { const k = 40 + (grain - 0.992) * 6000; r -= k; g -= k * 0.95; b -= k * 0.9; } // dark grit
      else if (grain < 0.004) { r += 18; g += 17; b += 16; } // bright quartz
      const i = (y * W + x) * 4;
      img.data[i] = r; img.data[i + 1] = g; img.data[i + 2] = b; img.data[i + 3] = 255;
      hgt[y * W + x] = sand * 0.35 + mid * 0.4 + (1 - crack) * 0.35 + (grain > 0.992 ? 0.5 : 0) + grain * 0.06;
    }
  }
  cctx.putImageData(img, 0, 0);
  const rctx = rough.getContext('2d');
  const rimg = rctx.createImageData(W / 2, H / 2);
  for (let y = 0; y < H / 2; y++) for (let x = 0; x < W / 2; x++) {
    const hv = hgt[(y * 2) * W + x * 2];
    const v = 225 + (1 - hv) * 22;
    const i = (y * (W / 2) + x) * 4;
    rimg.data[i] = rimg.data[i + 1] = rimg.data[i + 2] = v; rimg.data[i + 3] = 255;
  }
  rctx.putImageData(rimg, 0, 0);
  return {
    map: toTexture(col, { srgb: true, repeat: true }),
    normal: toTexture(normalFromHeight(hgt, W, H, 1.6), { repeat: true }),
    rough: toTexture(rough, { repeat: true }),
  };
}

/** Woven fabric (tileable normal + subtle albedo variation). */
export function makeFabric(seed = 5) {
  const W = 256, H = 256;
  const nz = makeNoise2D(seed);
  const c = canvas(W, H);
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(W, H);
  const hgt = new Float32Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const wx = Math.sin((x / W) * Math.PI * 2 * 64), wy = Math.sin((y / H) * Math.PI * 2 * 64);
    const over = ((Math.floor(x / 4) + Math.floor(y / 4)) % 2) ? wx : wy;
    const slub = nz.fbmT(x / 16, y / 64, W / 16, H / 64, 3);
    hgt[y * W + x] = over * 0.5 + slub * 0.4;
    const v = 228 + over * 14 + slub * 30 + (hash2(x, y) - 0.5) * 16;
    const i = (y * W + x) * 4;
    img.data[i] = img.data[i + 1] = img.data[i + 2] = v; img.data[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return { map: toTexture(c, { srgb: true, repeat: true }), normal: toTexture(normalFromHeight(hgt, W, H, 1.4), { repeat: true }) };
}

/** Polycarbonate twin-wall flutes (normal map, tileable along u). */
export function makeTwinwall() {
  const W = 64, H = 8;
  const hgt = new Float32Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const p = (x / W) * 4 % 1;
    hgt[y * W + x] = Math.sin(p * Math.PI) ** 0.4;
  }
  return toTexture(normalFromHeight(hgt, W, H, 1.5), { repeat: true });
}

/** Soft round sprite (glow / dust). */
export function makeGlowSprite(size = 128) {
  const c = canvas(size, size);
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.2, 'rgba(255,255,255,0.55)');
  g.addColorStop(0.5, 'rgba(255,255,255,0.12)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

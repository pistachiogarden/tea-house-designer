// All design dimensions are in inches; the scene is in meters.
export const IN = 0.0254;

export const POST = 3;             // upright face width / depth (in)
export const POST_GAUGE = 0.09;    // steel thickness
export const HOLE_PITCH = 2;       // teardrop pitch (in)
export const HOLE_START = 3;       // first hole center above floor (in)
export const BEAM_H = 4.25;        // step beam height (in)
export const BEAM_W = 1.75;        // beam width (in)
export const PLY_T = 0.75;         // 3/4" plywood
export const JOIST = 3.5;           // 2x4 on edge: lies across the beams under every floor and ceiling
export const SHEET_W = 48;         // 4 ft
export const SHEET_L = 96;         // 8 ft

export const HEIGHTS = [96, 144, 192, 240];   // stock upright heights (in)
export const SPANS = [96, 144];               // stock beam lengths (clear span, in)
export const DEPTHS = [42, 48];               // stock frame depths (in)

export const TRAILER_W = 166, TRAILER_D = 402; // the Mesa with its slides out: 13′ 9″ × 33′ 6″

export const PAINTS = [
  { id: 'natural', name: 'Raw ply', color: null },
  { id: 'brick', name: 'Brick red', color: '#b8432f' },
  { id: 'mars', name: 'Mars orange', color: '#d9683a' },
  { id: 'cream', name: 'Bone', color: '#ece3cf' },
  { id: 'sun', name: 'Sun yellow', color: '#e6b63d' },
  { id: 'sky', name: 'Sky blue', color: '#3f7fb5' },
  { id: 'teal', name: 'Teal', color: '#2f8a84' },
  { id: 'ink', name: 'Night ink', color: '#2a2f45' },
  { id: 'rose', name: 'Dusty rose', color: '#c98a8a' },
];

export const FABRICS = ['#c8873a', '#8a4b3c', '#6f7d4f', '#3f5d7a', '#b9a58a', '#7b4f6e', '#d0b48a'];

/** Louder colours for the cloth on the racks. */
export const CLOTHS = ['#c2453a', '#e07b39', '#e3b23c', '#5f9e6e', '#2f8f8b', '#3a6ea5', '#6a4c93', '#b8487a', '#e8a0a0', '#efe0c2'];

/** Hole index -> height of the beam *top* (deck surface rests here). */
export function levelTop(hole) {
  return HOLE_START + hole * HOLE_PITCH + BEAM_H - 1.25;
}
export function holeFromTop(top) {
  return Math.round((top - HOLE_START - BEAM_H + 1.25) / HOLE_PITCH);
}
export function maxHole(height) {
  return Math.floor((height - HOLE_START - BEAM_H) / HOLE_PITCH);
}

export function ftIn(inches, frac = false) {
  const neg = inches < 0;
  let v = Math.abs(inches);
  let ft = Math.floor(v / 12 + 1e-6);
  let inch = v - ft * 12;
  inch = frac ? Math.round(inch * 4) / 4 : Math.round(inch);
  if (inch >= 12) { ft += 1; inch -= 12; }
  const s = inch === 0 ? `${ft}'` : ft === 0 ? `${inch}"` : `${ft}'${inch}"`;
  return (neg ? '−' : '') + s;
}

export function pitchX(design) { return design.span + POST; }
export function pitchZ(design) { return design.depth; }

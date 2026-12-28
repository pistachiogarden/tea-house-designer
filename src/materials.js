import * as THREE from 'three';
import { patchSeeThrough } from './seethrough.js';
import { makePlywood, makePlyEdge, makeUprightPunch, makeSteel, makeFabric, makeTwinwall } from './textures.js';

/** Shared clock uniform for the spring "pop-in" animation of newly built parts. */
export const popUniforms = { uNow: { value: 0 } };

// ---------------------------------------------------------------------------
// Build-in / dissolve animation, evaluated on the GPU from per-vertex data:
//   aPop  = (pivot.xyz, birth time)      aAnim = (mode, p1, p2)
//   mode 0 spring pop · 1 drop in from above with bounce + squash (decks, roofs)
//        2 grow up from the ground (uprights, frames) · 3 tilt up from flat about the bottom edge (wall sheets;
//          p1 = where the wall faces, as an angle: 0 along Z, 90° along X, p2 = side it falls toward) · 9 dissolve away (removed parts)
// Every mode also dissolves through layered noise with a warm glowing edge while it materialises.
// ---------------------------------------------------------------------------
const POP_VERT_HEAD = /* glsl */`
uniform float uNow;
attribute vec4 aPop;
attribute vec3 aAnim;
varying float vPopT;
varying vec3 vPopL;
float popEase(float t){ float c1 = 1.70158; float c3 = c1 + 1.0; float x = t - 1.0; return 1.0 + c3*x*x*x + c1*x*x; }
float popBounce(float x){
  float n1 = 7.5625, d1 = 2.75;
  if (x < 1.0/d1) return n1*x*x;
  if (x < 2.0/d1) { x -= 1.5/d1; return n1*x*x + 0.75; }
  if (x < 2.5/d1) { x -= 2.25/d1; return n1*x*x + 0.9375; }
  x -= 2.625/d1; return n1*x*x + 0.984375;
}
`;
const POP_VERT_BODY = /* glsl */`
#include <begin_vertex>
{
  float age = uNow - aPop.w;
  float mode = aAnim.x;
  vPopL = transformed;
  if (mode > 8.5) {
    // removed: shrink a touch, sink, dissolve out
    float k = clamp(age / 0.5, 0.0, 1.0);
    vPopT = 1.0 - k;
    transformed = aPop.xyz + (transformed - aPop.xyz) * (1.0 - 0.12 * k * k);
    transformed.y -= k * k * 5.0;
  } else {
    vPopT = clamp(age / 0.5, 0.0, 1.0);
    if (mode < 0.5) {
      float pt = clamp(age / 0.55, 0.0, 1.0);
      float s = pt >= 1.0 ? 1.0 : (pt <= 0.0 ? 0.0 : popEase(pt));
      vec3 sc = vec3(mix(0.55, 1.0, s), max(s, 0.0001), mix(0.55, 1.0, s));
      transformed = aPop.xyz + (transformed - aPop.xyz) * sc;
    } else if (mode < 1.5) {
      float t = clamp(age / 0.8, 0.0, 1.0);
      transformed.y += (1.0 - popBounce(t)) * (54.0 + aAnim.y * 0.12);
      float land = clamp((age - 0.29) / 0.32, 0.0, 1.0);
      float sq = sin(land * 3.14159) * 0.22 * (1.0 - land);
      transformed = aPop.xyz + (transformed - aPop.xyz) * vec3(1.0 + sq * 0.35, 1.0 - sq, 1.0 + sq * 0.35);
    } else if (mode < 2.5) {
      float t = clamp(age / 0.65, 0.0, 1.0);
      float s = t >= 1.0 ? 1.0 : (t <= 0.0 ? 0.0001 : max(popEase(t), 0.0001));
      transformed.y = aPop.y + (transformed.y - aPop.y) * s;
    } else {
      float t = clamp(age / 0.75, 0.0, 1.0);
      float s = t >= 1.0 ? 1.0 : (t <= 0.0 ? 0.0 : popEase(t));
      float ang = (1.0 - s) * 1.5708 * (aAnim.z >= 0.0 ? 1.0 : -1.0);
      vec3 r = transformed - aPop.xyz;
      float c = cos(ang), sn = sin(ang);
      vec2 face = vec2(sin(aAnim.y), cos(aAnim.y));
      float h = dot(r.xz, face);
      r = vec3(r.x + face.x * (r.y * sn + h * c - h), r.y * c - h * sn, r.z + face.y * (r.y * sn + h * c - h));
      transformed = aPop.xyz + r;
    }
  }
}
`;
const POP_FRAG_HEAD = /* glsl */`
varying float vPopT;
varying vec3 vPopL;
float popHash(vec3 p){ p = fract(p * 0.1031); p += dot(p, p.yzx + 33.33); return fract((p.x + p.y) * p.z); }
float popNoise(vec3 p){
  vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(popHash(i), popHash(i + vec3(1,0,0)), f.x), mix(popHash(i + vec3(0,1,0)), popHash(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(popHash(i + vec3(0,0,1)), popHash(i + vec3(1,0,1)), f.x), mix(popHash(i + vec3(0,1,1)), popHash(i + vec3(1,1,1)), f.x), f.y), f.z);
}
`;
const POP_FRAG_CLIP = /* glsl */`
#include <clipping_planes_fragment>
float popEdge = 0.0;
if (vPopT < 0.999) {
  // layered: soft 8-inch blobs, then fine grit, so pieces "sift" into existence
  float n = popNoise(vPopL * 0.12) * 0.72 + popHash(floor(vPopL * 1.7)) * 0.28;
  float th = vPopT * 1.3 - 0.15;
  if (n > th) discard;
  popEdge = (1.0 - smoothstep(0.0, 0.14, th - n)) * (1.0 - vPopT * 0.6); // glowing rim just behind the dissolve front
}
`;
const POP_FRAG_EMIT = /* glsl */`
#include <emissivemap_fragment>
totalEmissiveRadiance += vec3(1.0, 0.6, 0.26) * popEdge * 3.0;
`;

export function patchPop(material) {
  const prev = material.onBeforeCompile;
  material.onBeforeCompile = (shader, r) => {
    if (prev) prev(shader, r);
    shader.uniforms.uNow = popUniforms.uNow;
    shader.vertexShader = POP_VERT_HEAD + shader.vertexShader.replace('#include <begin_vertex>', POP_VERT_BODY);
    shader.fragmentShader = POP_FRAG_HEAD + shader.fragmentShader
      .replace('#include <clipping_planes_fragment>', POP_FRAG_CLIP)
      .replace('#include <emissivemap_fragment>', POP_FRAG_EMIT);
  };
  const k = material.customProgramCacheKey?.bind(material);
  material.customProgramCacheKey = () => (k ? k() : '') + '|pop3';
  return material;
}

export function makePopDepthMaterial(alphaMap = null) {
  const m = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, alphaMap, alphaTest: alphaMap ? 0.5 : 0 });
  return patchPop(m);
}

export function createMaterials(renderer) {
  const ply = makePlywood(7);
  const plyEdge = makePlyEdge();
  const tear = makeUprightPunch('tear');
  const round = makeUprightPunch('round');
  const steel = makeSteel(3);
  const fabric = makeFabric(5);
  const twin = makeTwinwall();

  const navy = new THREE.Color('#7fb0ae'); // the soft blue-green of the racks at Mars College
  const orange = new THREE.Color('#ff6a14') /* pallet-rack safety orange */;

  const steelBase = (color, extra = {}) => new THREE.MeshPhysicalMaterial({
    color, roughness: 0.48, metalness: 0.25, roughnessMap: steel.rough, normalMap: steel.normal,
    normalScale: new THREE.Vector2(0.25, 0.25), clearcoat: 0.35, clearcoatRoughness: 0.35, ...extra,
  });

  const M = {
    textures: { ply, plyEdge, tear, round, steel, fabric, twin },
    uprightFront: steelBase(navy, { alphaMap: tear.alpha, alphaTest: 0.5, normalMap: tear.normal, normalScale: new THREE.Vector2(0.6, 0.6), roughnessMap: null }),
    uprightSide: steelBase(navy, { alphaMap: round.alpha, alphaTest: 0.5, normalMap: round.normal, normalScale: new THREE.Vector2(0.5, 0.5), roughnessMap: null }),
    navy: steelBase(navy),
    orange: steelBase(orange, { roughness: 0.42, metalness: 0.02, emissive: '#ff5a08', emissiveIntensity: 0.16 }),
    zinc: new THREE.MeshStandardMaterial({ color: '#b9bec4', roughness: 0.35, metalness: 0.9 }),
    plyFace: new THREE.MeshStandardMaterial({ map: ply.map, roughnessMap: ply.rough, normalMap: ply.normal, normalScale: new THREE.Vector2(0.5, 0.5), roughness: 0.85, vertexColors: true }),
    plyEdge: new THREE.MeshStandardMaterial({ map: plyEdge, roughness: 0.9, vertexColors: true }),
    paint: new THREE.MeshStandardMaterial({ map: ply.gray, normalMap: ply.normal, normalScale: new THREE.Vector2(0.25, 0.25), roughness: 0.68, vertexColors: true }),
    poly: new THREE.MeshPhysicalMaterial({
      color: '#e9f2f4', roughness: 0.22, metalness: 0, transparent: true, opacity: 0.38, normalMap: twin,
      normalScale: new THREE.Vector2(0.6, 0.6), side: THREE.DoubleSide, depthWrite: false, ior: 1.58, specularIntensity: 1,
    }),
    fabric: (hex) => new THREE.MeshPhysicalMaterial({
      color: hex, map: fabric.map, normalMap: fabric.normal, normalScale: new THREE.Vector2(0.6, 0.6), roughness: 0.92,
      sheen: 1, sheenRoughness: 0.6, sheenColor: new THREE.Color(hex).lerp(new THREE.Color('#ffffff'), 0.35),
    }),
    wood: new THREE.MeshStandardMaterial({ map: ply.map, normalMap: ply.normal, roughness: 0.7, color: '#c99a6b' }),
    darkWood: new THREE.MeshStandardMaterial({ map: ply.map, normalMap: ply.normal, roughness: 0.6, color: '#5a3a26' }),
    blackMetal: new THREE.MeshStandardMaterial({ color: '#1d1d20', roughness: 0.45, metalness: 0.6 }),
    brass: new THREE.MeshStandardMaterial({ color: '#c89b55', roughness: 0.3, metalness: 1 }),
    bulbGlass: new THREE.MeshStandardMaterial({ color: '#fff3d6', emissive: '#ffb45c', emissiveIntensity: 6, roughness: 0.2 }),
    shade: new THREE.MeshStandardMaterial({ color: '#f2e2c4', emissive: '#ffb468', emissiveIntensity: 0.0, roughness: 0.9, side: THREE.DoubleSide }),
    cord: new THREE.MeshStandardMaterial({ color: '#151515', roughness: 0.6 }),
    leaf: new THREE.MeshStandardMaterial({ color: '#5f7d3c', roughness: 0.7, side: THREE.DoubleSide }),
    terracotta: new THREE.MeshStandardMaterial({ color: '#b5643f', roughness: 0.85 }),
  };

  for (const k of ['uprightFront', 'uprightSide', 'navy', 'orange', 'zinc', 'plyFace', 'plyEdge', 'paint', 'poly']) patchPop(M[k]);
  for (const k of ['plyFace', 'plyEdge', 'paint', 'poly', 'zinc']) patchSeeThrough(M[k]);
  M.depthPlain = makePopDepthMaterial(null);
  M.depthTear = makePopDepthMaterial(tear.alpha);
  M.depthRound = makePopDepthMaterial(round.alpha);
  return M;
}

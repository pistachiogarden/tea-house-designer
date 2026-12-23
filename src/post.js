import * as THREE from 'three';
import {
  EffectComposer, RenderPass, EffectPass, Effect, EffectAttribute, BloomEffect, ToneMappingEffect, ToneMappingMode,
  VignetteEffect, SMAAEffect, HueSaturationEffect,
} from 'postprocessing';
import { N8AOPostPass } from 'n8ao';
import { ShapeOutline } from './outline.js';

const VOL_FRAG = /* glsl */`
uniform sampler2D shadowTex;
uniform mat4 shadowMat;
uniform mat4 invProj;
uniform mat4 camWorld;
uniform vec3 camPos;
uniform vec3 lightDir;
uniform vec3 lightCol;
uniform vec3 hazeCol;
uniform float density;
uniform float maxDist;
uniform float frameIdx;
uniform float exposure;
uniform float enabled;

float mrUnpack(vec4 v){ return dot(v, vec4(255.0/256.0, 255.0/256.0/256.0, 255.0/256.0/65536.0, 1.0/16777216.0)); }
float mrIGN(vec2 p){ return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }

void mainImage(const in vec4 inputColor, const in vec2 uv, const in float depth, out vec4 outputColor){
  vec3 col = inputColor.rgb;
  if (enabled > 0.5) {
    vec4 ndc = vec4(uv * 2.0 - 1.0, depth * 2.0 - 1.0, 1.0);
    vec4 vp = invProj * ndc; vp /= vp.w;
    vec3 wp = (camWorld * vec4(vp.xyz, 1.0)).xyz;
    vec3 rd = wp - camPos;
    float dist = length(rd);
    rd /= max(dist, 1e-4);
    if (depth >= 0.99999) dist = maxDist;
    dist = min(dist, maxDist);
    float stepL = dist / float(VOL_STEPS);
    float j = mrIGN(gl_FragCoord.xy + frameIdx * 5.588238);
    float acc = 0.0;
    for (int i = 0; i < VOL_STEPS; i++) {
      vec3 p = camPos + rd * (float(i) + j) * stepL;
      vec4 sc = shadowMat * vec4(p, 1.0);
      sc.xyz /= sc.w;
      float lit = 1.0;
      if (sc.x > 0.0 && sc.x < 1.0 && sc.y > 0.0 && sc.y < 1.0 && sc.z < 1.0) {
        float d = mrUnpack(texture2D(shadowTex, sc.xy));
        lit = step(sc.z - 0.0015, d);
      }
      float hf = exp(-max(p.y, 0.0) * 0.12);
      acc += lit * hf;
    }
    acc *= stepL * density;
    float ct = dot(rd, lightDir);
    float g = 0.6;
    float hg = (1.0 - g*g) / pow(1.0 + g*g - 2.0*g*ct, 1.5) / 12.566;
    float phase = hg * 3.0 + 0.06;
    col += lightCol * acc * phase;
    // soft ground haze in-scatter
    if (depth < 0.99999) col = mix(col, hazeCol, (1.0 - exp(-dist * 0.006)) * 0.6);
  }
  outputColor = vec4(col * exposure, inputColor.a);
}`;

class VolumetricEffect extends Effect {
  constructor(steps = 24) {
    super('VolumetricEffect', VOL_FRAG, {
      attributes: EffectAttribute.DEPTH,
      defines: new Map([['VOL_STEPS', String(steps)]]),
      uniforms: new Map([
        ['shadowTex', new THREE.Uniform(null)],
        ['shadowMat', new THREE.Uniform(new THREE.Matrix4())],
        ['invProj', new THREE.Uniform(new THREE.Matrix4())],
        ['camWorld', new THREE.Uniform(new THREE.Matrix4())],
        ['camPos', new THREE.Uniform(new THREE.Vector3())],
        ['lightDir', new THREE.Uniform(new THREE.Vector3(0, 1, 0))],
        ['lightCol', new THREE.Uniform(new THREE.Color())],
        ['hazeCol', new THREE.Uniform(new THREE.Color())],
        ['density', new THREE.Uniform(0.02)],
        ['maxDist', new THREE.Uniform(80)],
        ['frameIdx', new THREE.Uniform(0)],
        ['exposure', new THREE.Uniform(1)],
        ['enabled', new THREE.Uniform(1)],
      ]),
    });
  }
  setSteps(n) { this.defines.set('VOL_STEPS', String(n)); this.setChanged(); }
}

export class PostFX {
  constructor(renderer, scene, camera) {
    this.renderer = renderer;
    this.scene = scene;
    this.camera = camera;
    this.quality = 'high';
    this.composer = new EffectComposer(renderer, { frameBufferType: THREE.HalfFloatType, multisampling: 4 });
    this.renderPass = new RenderPass(scene, camera);
    this.composer.addPass(this.renderPass);
    const size = renderer.getSize(new THREE.Vector2());
    this.ao = new N8AOPostPass(scene, camera, size.x, size.y);
    Object.assign(this.ao.configuration, { aoRadius: 1.4, distanceFalloff: 0.5, intensity: 2.6, gammaCorrection: false, halfRes: true, aoSamples: 16, denoiseSamples: 8, color: new THREE.Color(0, 0, 0) });
    this.composer.addPass(this.ao);
    this.vol = new VolumetricEffect(24);
    this.bloom = new BloomEffect({ intensity: 0.85, luminanceThreshold: 1.1, luminanceSmoothing: 0.35, mipmapBlur: true, radius: 0.72 });
    this.tone = new ToneMappingEffect({ mode: ToneMappingMode.ACES_FILMIC });
    this.sat = new HueSaturationEffect({ saturation: 0.08 });
    this.vignette = new VignetteEffect({ darkness: 0.42, offset: 0.32 });
    this.smaa = new SMAAEffect();
    this.outline = new ShapeOutline(camera);
    this.effectPass = new EffectPass(camera, this.vol, this.bloom, this.tone, this.sat, this.vignette, this.outline);
    this.composer.addPass(this.effectPass);
    this.frame = 0;
  }

  setCamera(camera) {
    this.camera = camera;
    this.renderPass.mainCamera = camera;
    this.composer.setMainCamera?.(camera);
  }

  setQuality(q) {
    this.quality = q;
    const hi = q !== 'low';
    this.ao.enabled = hi;
    this.ao.configuration.halfRes = q !== 'ultra';
    this.ao.configuration.aoSamples = q === 'ultra' ? 32 : 16;
    this.vol.setSteps(q === 'ultra' ? 40 : q === 'high' ? 24 : 12);
    this.composer.multisampling = q === 'low' ? 0 : 4;
    // Turning smoothing on or off remakes the second buffer as a copy that shares the first one's depth. The shading pass
    // then wipes that depth, and the haze takes everything for far away: thick fog up close. The copy needs no depth.
    const spare = this.composer.outputBuffer;
    if (spare.depthTexture) { spare.dispose(); spare.depthTexture = null; }
  }

  /** Every material the passes use, however deeply they tuck it away. */
  materials() {
    const out = new Set(), seen = new Set();
    const walk = (o, depth) => {
      if (!o || typeof o !== 'object' || seen.has(o) || depth > 6 || ArrayBuffer.isView(o)) return;
      seen.add(o);
      if (o.isMaterial) { out.add(o); return; }
      if (o.isScene || o.isCamera || o.isTexture || o.isWebGLRenderTarget || o.isWebGLRenderer || o instanceof Element) return;
      for (const v of o instanceof Map ? o.values() : Object.values(o)) walk(v, depth + 1);
    };
    for (const p of this.composer.passes) if (p !== this.renderPass) { walk(p, 0); if (p.fullscreenMaterial) out.add(p.fullscreenMaterial); }
    return out;
  }

  setSize(w, h) { this.composer.setSize(w, h); }

  update(world, camera, exposure) {
    const u = this.vol.uniforms;
    const sun = world.sun;
    u.get('shadowTex').value = sun.shadow.map ? sun.shadow.map.texture : null;
    u.get('enabled').value = sun.shadow.map ? 1 : 0;
    u.get('shadowMat').value.copy(sun.shadow.matrix);
    u.get('invProj').value.copy(camera.projectionMatrixInverse);
    u.get('camWorld').value.copy(camera.matrixWorld);
    u.get('camPos').value.copy(camera.position);
    u.get('lightDir').value.copy(world.lightDir || world.sunDir);
    const night = world.night;
    u.get('lightCol').value.copy(sun.color).multiplyScalar(sun.intensity * (1.0 + night * 5));
    u.get('hazeCol').value.copy(world.scene.fog.color).multiplyScalar(0.55 + (1 - night) * 0.25);
    u.get('density').value = 0.0075 + night * 0.004;
    u.get('frameIdx').value = 0; // a still dither: changing it every frame showed as crawling grain
    u.get('exposure').value = exposure;
  }

  render(dt) { this.composer.render(dt); }
}

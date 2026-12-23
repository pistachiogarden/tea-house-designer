import * as THREE from 'three';
import { Effect } from 'postprocessing';

/** A glowing outline that hugs the visible shape of one object. Costs nothing while nothing is outlined. */
const FRAG = /* glsl */`
uniform sampler2D maskTex;
uniform vec3 edgeCol;
uniform float strength;
void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
  outputColor = inputColor;
  if (strength <= 0.0) return;
  vec2 px = texelSize * max(1.0, resolution.y / 900.0);
  float inside = texture2D(maskTex, uv).r, near = 0.0, glow = 0.0;
  for (int i = 0; i < 12; i++) {
    float a = float(i) * 0.5236;
    vec2 d = vec2(cos(a), sin(a)) * px;
    near += texture2D(maskTex, uv + d * 2.2).r;
    glow += texture2D(maskTex, uv + d * 6.0).r;
  }
  float line = smoothstep(0.02, 0.3, near / 12.0) * (1.0 - inside);
  float halo = (glow / 12.0) * 0.55 * (1.0 - inside);
  float rim = (1.0 - glow / 12.0) * inside * 0.35; // a little light on the object's own edge
  outputColor.rgb = mix(inputColor.rgb, edgeCol, clamp(max(line, halo) + rim, 0.0, 1.0) * strength);
}`;

export class ShapeOutline extends Effect {
  constructor(camera, color = '#ffd08a') {
    super('ShapeOutline', FRAG, { uniforms: new Map([['maskTex', new THREE.Uniform(null)], ['edgeCol', new THREE.Uniform(new THREE.Color(color))], ['strength', new THREE.Uniform(0)]]) });
    this.camera = camera;
    this.target = new THREE.WebGLRenderTarget(1, 1);
    this.uniforms.get('maskTex').value = this.target.texture;
    this.maskScene = new THREE.Scene();
    // only what can really be seen counts, so posts in front of the object stay clean
    this.maskMat = new THREE.ShaderMaterial({
      uniforms: { depthTex: { value: null }, res: { value: new THREE.Vector2(1, 1) }, near: { value: 0.1 }, far: { value: 1000 } },
      vertexShader: 'void main(){ gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `uniform sampler2D depthTex; uniform vec2 res; uniform float near; uniform float far;
        float dist(float z){ return near * far / (far - z * (far - near)); }
        void main(){ if (dist(gl_FragCoord.z) > dist(texture2D(depthTex, gl_FragCoord.xy / res).r) * 1.01 + 0.03) discard; gl_FragColor = vec4(1.0); }`,
      side: THREE.DoubleSide,
    });
    this.object = null;
    this.level = 0;
  }
  setDepthTexture(t) { this.maskMat.uniforms.depthTex.value = t; }
  setSize(w, h) { this.target.setSize(w, h); this.maskMat.uniforms.res.value.set(w, h); }
  /** Take its shape again, after it moved. */
  refresh() { this.object = null; }
  /** Outline this group (or nothing). */
  show(object) {
    this.want = !!object;
    if (!object || object === this.object) return;
    this.object = object;
    this.maskScene.clear();
    object.updateWorldMatrix(true, true);
    object.traverse((m) => {
      if (!m.isMesh || !m.visible) return;
      const c = m.isInstancedMesh ? m.clone() : new THREE.Mesh(m.geometry);
      c.material = this.maskMat; c.matrixAutoUpdate = false; c.matrix.copy(m.matrixWorld);
      this.maskScene.add(c);
    });
  }
  update(renderer, input, dt) {
    this.level += ((this.want ? 1 : 0) - this.level) * Math.min(1, dt * 14);
    if (!this.want && this.level < 0.02) { this.level = 0; this.object = null; this.maskScene.clear(); }
    this.uniforms.get('strength').value = this.level * 0.95;
    if (!this.level) return;
    const u = this.maskMat.uniforms; u.near.value = this.camera.near; u.far.value = this.camera.far;
    const color = renderer.getClearColor(new THREE.Color()), alpha = renderer.getClearAlpha(), auto = renderer.shadowMap.autoUpdate;
    renderer.shadowMap.autoUpdate = false;
    renderer.setRenderTarget(this.target);
    renderer.setClearColor(0x000000, 1); renderer.clear();
    renderer.render(this.maskScene, this.camera);
    renderer.setClearColor(color, alpha);
    renderer.shadowMap.autoUpdate = auto;
  }
}

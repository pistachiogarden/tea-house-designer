import * as THREE from 'three';

const NOISE = /* glsl */`
float h31(vec3 p){ p = fract(p * 0.1031); p += dot(p, p.yzx + 33.33); return fract((p.x + p.y) * p.z); }
float vnoise(vec3 p){
  vec3 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
  return mix(mix(mix(h31(i), h31(i+vec3(1,0,0)), f.x), mix(h31(i+vec3(0,1,0)), h31(i+vec3(1,1,0)), f.x), f.y),
             mix(mix(h31(i+vec3(0,0,1)), h31(i+vec3(1,0,1)), f.x), mix(h31(i+vec3(0,1,1)), h31(i+vec3(1,1,1)), f.x), f.y), f.z);
}
float fbm(vec3 p){ float s = 0.0, a = 0.5; for (int i = 0; i < 6; i++){ s += a * vnoise(p); p = p * 2.03 + 1.7; a *= 0.5; } return s; }
float craters(vec3 p){
  vec3 i = floor(p), f = fract(p); float r = 0.0;
  for (int x=-1;x<=1;x++) for (int y=-1;y<=1;y++) for (int z=-1;z<=1;z++){
    vec3 g = vec3(x,y,z); vec3 o = vec3(h31(i+g), h31(i+g+7.1), h31(i+g+3.3));
    float rad = 0.18 + 0.25 * h31(i+g+11.0);
    float d = length(g + o - f) / rad;
    float rim = smoothstep(0.75, 1.0, d) * smoothstep(1.25, 1.0, d);
    float bowl = smoothstep(1.0, 0.2, d);
    r += rim * 0.6 - bowl * 0.5;
  }
  return r;
}
float fbm4(vec3 p){ float s = 0.0, a = 0.5; for (int i = 0; i < 4; i++){ s += a * vnoise(p); p = p * 2.03 + 1.7; a *= 0.5; } return s; }
float marsHeight(vec3 p){
  float h = fbm4(p * 2.2) * 0.8 + craters(p * 4.0) * 0.06;
  // a great canyon scar
  float lat = p.y;
  float lon = atan(p.z, p.x);
  float valley = smoothstep(0.06, 0.0, abs(lat + 0.12 + (fbm(p*3.0)-0.5)*0.12)) * smoothstep(1.6, 0.4, abs(lon - 0.8));
  return h - valley * 0.45;
}
`;

const PLANET_VERT = /* glsl */`
varying vec3 vObj; varying vec3 vN; varying vec3 vW;
void main(){ vObj = position; vN = normalize(mat3(modelMatrix) * normal); vec4 w = modelMatrix * vec4(position,1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`;
const PLANET_FRAG = /* glsl */`
uniform vec3 uLight; uniform vec3 uCam; uniform float uTime; uniform mat3 uRot;
varying vec3 vObj; varying vec3 vN; varying vec3 vW;
${NOISE}
void main(){
  vec3 p = normalize(vObj);
  float h = marsHeight(p);
  // object-space finite-difference bump (smooth, no derivative blockiness)
  vec3 N = normalize(vN);
  vec3 up = abs(p.y) < 0.99 ? vec3(0,1,0) : vec3(1,0,0);
  vec3 t1 = normalize(cross(up, p)), t2 = cross(p, t1);
  float e = 0.004;
  float hx = marsHeight(normalize(p + t1 * e)), hy = marsHeight(normalize(p + t2 * e));
  vec3 bo = normalize(p - (t1 * (hx - h) + t2 * (hy - h)) / e * 0.06);
  vec3 Nb = normalize(uRot * bo);
  // albedo
  float big = fbm(p * 1.3 + 4.0);
  vec3 rust = mix(vec3(0.70, 0.27, 0.11), vec3(0.93, 0.52, 0.27), smoothstep(0.25, 0.7, h));
  vec3 dark = vec3(0.36, 0.16, 0.09);
  vec3 col = mix(rust, dark, smoothstep(0.5, 0.68, big) * 0.7);
  col = mix(col, vec3(0.98, 0.72, 0.48), smoothstep(0.68, 0.85, h) * 0.45);
  float cap = smoothstep(0.83, 0.9, abs(p.y) + (fbm(p * 6.0) - 0.5) * 0.08);
  col = mix(col, vec3(0.97, 0.93, 0.9), cap);
  // stylized lighting: soft wrap + gentle banding
  vec3 L = normalize(uLight);
  float ndl = dot(Nb, L);
  float diff = smoothstep(-0.18, 0.75, ndl);
  diff = mix(diff, floor(diff * 5.0 + 0.5) / 5.0, 0.18);
  vec3 V = normalize(uCam - vW);
  float fres = pow(1.0 - max(dot(N, V), 0.0), 3.0);
  float term = smoothstep(-0.25, 0.15, dot(N, L)) * smoothstep(0.35, -0.05, dot(N, L));
  vec3 lit = col * col * (diff * vec3(1.5, 1.32, 1.15) + vec3(0.03, 0.035, 0.07));
  lit += vec3(1.0, 0.55, 0.32) * fres * smoothstep(-0.2, 0.5, dot(N, L)) * 0.3;
  lit += vec3(0.35, 0.55, 1.0) * term * fres * 0.6; // blue twilight band
  vec3 c = 1.0 - exp(-lit * 1.6);
  gl_FragColor = vec4(pow(c, vec3(1.0/2.2)), 1.0);
}`;

const ATMO_FRAG = /* glsl */`
uniform vec3 uLight; uniform vec3 uCam; varying vec3 vN; varying vec3 vW;
void main(){
  vec3 N = normalize(vN); vec3 V = normalize(uCam - vW);
  float f = pow(1.0 - abs(dot(N, V)), 2.6);
  float l = smoothstep(-0.35, 0.6, dot(N, normalize(uLight)));
  vec3 c = mix(vec3(0.3, 0.45, 0.95), vec3(1.0, 0.55, 0.35), l) * f * (0.15 + l * 0.75);
  gl_FragColor = vec4(pow(c, vec3(1.0/2.2)), 1.0);
}`;

export class MenuScene {
  constructor(renderer) {
    this.renderer = renderer;
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(32, innerWidth / innerHeight, 0.001, 2000);
    this.home = new THREE.Vector3(0, 0.35, 4.6);
    this.camera.position.copy(this.home);
    this.look = new THREE.Vector3(0.0, 0.0, 0);
    this.lightDir = new THREE.Vector3(-0.9, 0.35, 0.55).normalize();
    this.planetPos = new THREE.Vector3(0.95, -0.05, 0);
    this.mouse = new THREE.Vector2();
    this.state = 'idle';

    const uniforms = { uLight: { value: this.lightDir }, uCam: { value: this.camera.position }, uTime: { value: 0 }, uRot: { value: new THREE.Matrix3() } };
    this.uniforms = uniforms;
    this.planet = new THREE.Mesh(new THREE.SphereGeometry(1, 160, 120), new THREE.ShaderMaterial({ uniforms, vertexShader: PLANET_VERT, fragmentShader: PLANET_FRAG }));
    this.planet.position.copy(this.planetPos);
    this.planet.rotation.z = 0.44;
    this.scene.add(this.planet);
    this.atmo = new THREE.Mesh(new THREE.SphereGeometry(1.045, 96, 64), new THREE.ShaderMaterial({ uniforms, vertexShader: PLANET_VERT, fragmentShader: ATMO_FRAG, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
    this.atmo.position.copy(this.planetPos);
    this.scene.add(this.atmo);

    // stars
    const N = 5000, pos = new Float32Array(N * 3), sz = new Float32Array(N), tw = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      const v = new THREE.Vector3().randomDirection().multiplyScalar(600);
      pos.set([v.x, v.y, v.z], i * 3);
      sz[i] = Math.pow(Math.random(), 6) * 5 + 0.6;
      tw[i] = Math.random() * 10;
    }
    const sg = new THREE.BufferGeometry();
    sg.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    sg.setAttribute('size', new THREE.BufferAttribute(sz, 1));
    sg.setAttribute('tw', new THREE.BufferAttribute(tw, 1));
    this.starMat = new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 } },
      vertexShader: `attribute float size; attribute float tw; uniform float uTime; varying float vA;
        void main(){ vec4 mv = modelViewMatrix * vec4(position,1.0); gl_Position = projectionMatrix * mv; gl_PointSize = size; vA = 0.6 + 0.4*sin(uTime*1.5 + tw*6.0); }`,
      fragmentShader: `varying float vA; void main(){ float d = length(gl_PointCoord - 0.5); float a = smoothstep(0.5, 0.0, d); gl_FragColor = vec4(vec3(1.0, 0.94, 0.88) * a * vA, 1.0); }`,
      transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
    });
    this.stars = new THREE.Points(sg, this.starMat);
    this.scene.add(this.stars);

    // nebula backdrop
    const neb = new THREE.Mesh(new THREE.SphereGeometry(700, 32, 16), new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false,
      vertexShader: `varying vec3 vD; void main(){ vD = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
      fragmentShader: `${NOISE} varying vec3 vD; void main(){
        float n = fbm(vD * 2.5); float m = fbm(vD * 5.0 + 3.0);
        vec3 c = vec3(0.02, 0.02, 0.045) + vec3(0.25, 0.08, 0.12) * pow(n, 3.0) * 0.6 + vec3(0.05, 0.1, 0.22) * pow(m, 4.0) * 0.8;
        gl_FragColor = vec4(pow(c, vec3(1.0/2.2)), 1.0); }`,
    }));
    this.scene.add(neb);

    // sun glare
    const glare = document.createElement('canvas'); glare.width = glare.height = 256;
    const g = glare.getContext('2d');
    const gr = g.createRadialGradient(128, 128, 0, 128, 128, 128);
    gr.addColorStop(0, 'rgba(255,250,240,1)'); gr.addColorStop(0.08, 'rgba(255,230,200,0.9)'); gr.addColorStop(0.3, 'rgba(255,170,110,0.18)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 256, 256);
    const sun = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(glare), blending: THREE.AdditiveBlending, depthWrite: false }));
    sun.position.copy(this.lightDir).multiplyScalar(300);
    sun.scale.setScalar(70);
    this.scene.add(sun);

    // Phobos
    const pg = new THREE.IcosahedronGeometry(0.055, 4);
    const pp = pg.attributes.position;
    for (let i = 0; i < pp.count; i++) {
      const v = new THREE.Vector3().fromBufferAttribute(pp, i);
      const s = 1 + Math.sin(v.x * 70) * 0.06 + Math.sin(v.y * 90 + v.z * 40) * 0.05;
      v.multiplyScalar(s); v.x *= 1.35;
      pp.setXYZ(i, v.x, v.y, v.z);
    }
    pg.computeVertexNormals();
    this.phobos = new THREE.Mesh(pg, new THREE.MeshStandardMaterial({ color: '#7a6658', roughness: 1 }));
    this.scene.add(this.phobos);
    const dl = new THREE.DirectionalLight('#fff0e0', 3);
    dl.position.copy(this.lightDir);
    this.scene.add(dl, new THREE.AmbientLight('#404a70', 0.15));
  }

  setMouse(x, y) { this.mouse.set(x / innerWidth - 0.5, y / innerHeight - 0.5); }

  resize(w, h) { this.camera.aspect = w / h; this.camera.updateProjectionMatrix(); }

  render(dt, t) {
    this.uniforms.uTime.value = t;
    this.starMat.uniforms.uTime.value = t;
    if (this.state === 'idle') {
      this.planet.rotation.y += dt * 0.03;
      const target = this.home.clone().add(new THREE.Vector3(this.mouse.x * 0.25, -this.mouse.y * 0.18 + Math.sin(t * 0.3) * 0.04, 0));
      this.camera.position.lerp(target, 1 - Math.exp(-dt * 2));
      this.camera.lookAt(this.look);
    } else if (this.state === 'dive') {
      this.updateDive(dt, t);
    }
    const a = t * 0.18;
    this.phobos.position.set(this.planetPos.x + Math.cos(a) * 1.7, this.planetPos.y + Math.sin(a) * 0.35, Math.sin(a) * 1.7);
    this.phobos.rotation.y = t * 0.2;
    this.atmo.rotation.copy(this.planet.rotation);
    this.planet.updateMatrixWorld();
    this.uniforms.uRot.value.setFromMatrix4(this.planet.matrixWorld);
    this.renderer.render(this.scene, this.camera);
  }

  /** Cinematic dive into the planet. Calls onSwap when the screen is fully covered by the entry flash. */
  dive(onProgress) {
    this.state = 'dive';
    this.diveT = 0;
    this.diveFrom = this.camera.position.clone();
    this.diveLookFrom = this.look.clone();
    // landing site: lit side of the planet, facing the camera
    const toCam = this.camera.position.clone().sub(this.planetPos).normalize();
    this.site = toCam.lerp(this.lightDir, 0.45).normalize();
    this.onProgress = onProgress;
    this.fov0 = this.camera.fov;
  }
  updateDive(dt) {
    this.diveT += dt;
    const T = 2.7;
    const k = Math.min(1, this.diveT / T);
    const e = k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
    const ek = Math.pow(k, 2.4);
    const surf = this.planetPos.clone().addScaledVector(this.site, 1.0);
    const above = this.planetPos.clone().addScaledVector(this.site, 1.0 + 0.6 * (1 - ek) + 0.004);
    const p = this.diveFrom.clone().lerp(above, e);
    // shake grows as we hit the atmosphere
    const shake = Math.pow(k, 3) * 0.012;
    p.add(new THREE.Vector3((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake));
    this.camera.position.copy(p);
    const look = this.diveLookFrom.clone().lerp(surf, Math.min(1, e * 1.3));
    this.camera.lookAt(look);
    this.camera.fov = this.fov0 + (78 - this.fov0) * ek;
    this.camera.updateProjectionMatrix();
    this.planet.rotation.y += dt * 0.03 * (1 - k);
    if (this.onProgress) this.onProgress(k);
    if (k >= 1) this.state = 'done';
  }
  reset() {
    this.state = 'idle';
    this.camera.fov = 32;
    this.camera.updateProjectionMatrix();
    this.camera.position.copy(this.home).add(new THREE.Vector3(0, 0.6, 1.5));
  }
}

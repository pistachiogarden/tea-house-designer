import * as THREE from 'three';
import { makeGround, makeGlowSprite } from './textures.js';
import { makeNoise2D, RNG } from './rng.js';
import { IN } from './config.js';
import { CENTER, OPEN_ZONE } from './site.js';
import { compassFloor } from './compass.js';

const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const C = (h) => new THREE.Color(h);

// Mars palette keyframes by sun elevation (sin of altitude)
const SKY_KEYS = [
  { e: -0.35, zen: C('#05060f'), hor: C('#141626'), glow: C('#1d2440'), sun: C('#000000'), amb: 0.0 },
  { e: -0.12, zen: C('#0d1124'), hor: C('#2a2a45'), glow: C('#3a4a7a'), sun: C('#000000'), amb: 0.05 },
  { e: -0.02, zen: C('#1d2240'), hor: C('#6a5468'), glow: C('#6f9fd8'), sun: C('#ff9a5a'), amb: 0.25 },  // blue Martian sunset
  { e: 0.06, zen: C('#3b4061'), hor: C('#c98a66'), glow: C('#9ec2e6'), sun: C('#ffb27a'), amb: 0.55 },
  { e: 0.22, zen: C('#8a6650'), hor: C('#e0a878'), glow: C('#f4dcc0'), sun: C('#ffd2a6'), amb: 0.85 },
  { e: 0.6, zen: C('#a8795a'), hor: C('#e9c09a'), glow: C('#fff1df'), sun: C('#fff0dc'), amb: 1.0 },
  { e: 1.0, zen: C('#a37658'), hor: C('#ecc6a0'), glow: C('#fff4e6'), sun: C('#fff6ea'), amb: 1.0 },
];
function skyAt(e) {
  let a = SKY_KEYS[0], b = SKY_KEYS[SKY_KEYS.length - 1];
  for (let i = 0; i < SKY_KEYS.length - 1; i++) if (e >= SKY_KEYS[i].e && e <= SKY_KEYS[i + 1].e) { a = SKY_KEYS[i]; b = SKY_KEYS[i + 1]; break; }
  if (e < SKY_KEYS[0].e) b = a;
  const t = a === b ? 0 : smooth(0, 1, (e - a.e) / (b.e - a.e));
  const o = {};
  for (const k of ['zen', 'hor', 'glow', 'sun']) o[k] = a[k].clone().lerp(b[k], t);
  o.amb = a.amb + (b.amb - a.amb) * t;
  return o;
}

const SKY_VERT = /* glsl */`
varying vec3 vDir;
void main(){
  vDir = normalize(position);
  vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  gl_Position = p.xyww;
}`;
const SKY_FRAG = /* glsl */`
uniform vec3 uZen; uniform vec3 uHor; uniform vec3 uGlow; uniform vec3 uSunCol;
uniform vec3 uSunDir; uniform vec3 uMoonDir; uniform vec3 uMoon2Dir; uniform float uNight; uniform float uTime; uniform float uExposure;
varying vec3 vDir;
float h3(vec3 p){ p = fract(p*0.3183099+.1); p*=17.0; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
float stars(vec3 d){
  vec3 g = d * 220.0; vec3 i = floor(g); vec3 f = fract(g);
  float r = h3(i);
  float s = smoothstep(0.9975, 1.0, r);
  vec3 c = vec3(h3(i+1.3), h3(i+2.7), h3(i+5.1)) - 0.5;
  float d2 = length(f - 0.5 - c*0.5);
  float tw = 0.65 + 0.35*sin(uTime*2.0 + r*80.0);
  return s * smoothstep(0.22, 0.0, d2) * tw * (0.5 + 2.0*fract(r*91.0));
}
void main(){
  vec3 d = normalize(vDir);
  float y = d.y;
  float hz = pow(1.0 - max(y, 0.0), 3.2);
  vec3 col = mix(uZen, uHor, hz);
  if (y < 0.0) col = mix(uHor, uHor*0.55, smoothstep(0.0, -0.25, y));
  float sd = max(dot(d, uSunDir), 0.0);
  // Mars: forward-scattered blue halo around the sun, broad warm dust glow
  col += uGlow * (pow(sd, 18.0) * 1.2 + pow(sd, 4.0) * 0.35) * (1.0 - uNight);
  col += uSunCol * pow(sd, 3.0) * 0.12 * (1.0 - uNight) * hz;
  // sun disc (smaller than on Earth)
  float disc = smoothstep(0.99975, 0.99988, sd);
  col += uSunCol * disc * 40.0;
  // stars + milky band
  if (uNight > 0.01 && y > -0.05) {
    float band = exp(-pow(dot(d, normalize(vec3(0.3, 0.55, 0.78))) * 3.2, 2.0));
    float neb = h3(floor(d*60.0)) * 0.5 + h3(floor(d*23.0)) * 0.5;
    col += vec3(0.35, 0.32, 0.45) * band * neb * 0.08 * uNight;
    col += vec3(1.0, 0.95, 0.9) * stars(d) * uNight * 2.2 * smoothstep(-0.05, 0.25, y);
  }
  // Phobos & Deimos
  float m1 = dot(d, uMoonDir);
  float moon = smoothstep(0.99955, 0.99968, m1);
  vec3 mN = normalize(d - uMoonDir * m1);
  float lit = 0.55 + 0.45 * dot(mN, normalize(uSunDir - uMoonDir * dot(uSunDir, uMoonDir) + vec3(0.0001)));
  col = mix(col, vec3(0.72, 0.62, 0.55) * (0.6 + 1.6 * uNight) * lit, moon);
  col += vec3(0.6,0.55,0.5) * pow(max(m1,0.0), 900.0) * 0.4 * uNight;
  float m2 = smoothstep(0.999985, 0.999993, dot(d, uMoon2Dir));
  col = mix(col, vec3(0.9, 0.85, 0.8) * (0.4 + 2.0 * uNight), m2);
  gl_FragColor = vec4(col * uExposure, 1.0);
}`;

export class World {
  constructor(renderer, scene, materials) {
    this.renderer = renderer;
    this.scene = scene;
    this.M = materials;
    this.time = 12;
    this.night = 0;
    this.sunDir = new THREE.Vector3();
    this.group = new THREE.Group();
    scene.add(this.group);

    // ---------- sky ----------
    this.skyUniforms = {
      uZen: { value: new THREE.Color() }, uHor: { value: new THREE.Color() }, uGlow: { value: new THREE.Color() }, uSunCol: { value: new THREE.Color() },
      uSunDir: { value: new THREE.Vector3(0, 1, 0) }, uMoonDir: { value: new THREE.Vector3(0, 1, 0) }, uMoon2Dir: { value: new THREE.Vector3(0, 1, 0) },
      uNight: { value: 0 }, uTime: { value: 0 }, uExposure: { value: 1 },
    };
    const skyMat = new THREE.ShaderMaterial({ uniforms: this.skyUniforms, vertexShader: SKY_VERT, fragmentShader: SKY_FRAG, side: THREE.BackSide, depthWrite: false, fog: false });
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(4000, 48, 24), skyMat);
    this.sky.frustumCulled = false;
    this.sky.renderOrder = -10;
    scene.add(this.sky);
    // separate sky scene for PMREM environment
    this.envScene = new THREE.Scene();
    this.envSky = new THREE.Mesh(new THREE.SphereGeometry(100, 32, 16), skyMat);
    this.envScene.add(this.envSky);
    this.pmrem = new THREE.PMREMGenerator(renderer);
    this.envRT = null;
    this.lastEnvTime = -99;

    // ---------- lights ----------
    this.sun = new THREE.DirectionalLight('#fff', 3);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(4096, 4096);
    this.sun.shadow.bias = -0.0003;
    this.sun.shadow.normalBias = 0.02;
    this.sun.shadow.radius = 3;
    this.sun.shadow.camera.near = 1;
    this.sun.shadow.camera.far = 400;
    scene.add(this.sun, this.sun.target);
    this.hemi = new THREE.HemisphereLight('#e8c3a0', '#7a4a32', 0.4);
    scene.add(this.hemi);
    this.shadowCenter = new THREE.Vector3();
    this.shadowRadius = 20;

    scene.fog = new THREE.FogExp2('#d9a982', 0.0012);

    this.buildGround();
    this.buildMountains();
    this.dust = this.buildDust();
    this.setSiteSeed('mars');
    this.setTime(this.time);
  }

  // ---------- terrain ----------
  terrainHeight(x, z) {
    // flat build pad within ~45m, rolling dunes beyond (meters)
    const r = Math.hypot(x, z);
    const n = this.nz ? this.nz.fbm(x * 0.008, z * 0.008, 4) * 9 + this.nz.fbm(x * 0.03 + 7, z * 0.03, 3) * 2.2 : 0;
    return n * (this.site ? smooth(100, 230, r) : smooth(45, 160, r)) + smooth(300, 900, r) * 18 * (this.nz ? this.nz.fbm(x * 0.002, z * 0.002, 2) + 0.4 : 0);
  }

  buildGround() {
    const tex = makeGround(11);
    this.groundTex = tex;
    const rep = 1 / 4; // texture tile = 4m
    const mat = new THREE.MeshStandardMaterial({ map: tex.map, normalMap: tex.normal, roughnessMap: tex.rough, roughness: 1, normalScale: new THREE.Vector2(1.1, 1.1) });
    // painted on the ground at Mars: the compass circle and the open quadrant (see site.js), each with its own strength
    const M = (this.marks = {
      uDisc: { value: compassFloor() }, uRing: { value: 0 }, uZone: { value: 0 },
      uMid: { value: new THREE.Vector3(CENTER.x, CENTER.z, CENTER.r).multiplyScalar(IN) }, uReach: { value: new THREE.Vector2(OPEN_ZONE.w, OPEN_ZONE.d).multiplyScalar(IN) },
    });
    mat.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, M);
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWPos;')
        .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvWPos = (modelMatrix * vec4(transformed,1.0)).xyz;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vWPos;\nuniform sampler2D uDisc; uniform float uRing, uZone; uniform vec3 uMid; uniform vec2 uReach;')
        .replace('#include <map_fragment>', /* glsl */`
          vec2 wuv = vWPos.xz * ${rep.toFixed(4)};
          vec4 c1 = texture2D(map, wuv);
          vec4 c2 = texture2D(map, wuv * 0.173 + vec2(0.31, 0.77));
          vec4 c3 = texture2D(map, wuv * 0.031 + vec2(0.5, 0.2));
          float macro = smoothstep(0.25, 0.75, c3.r * 1.4 - 0.2);
          vec4 sampledDiffuseColor = mix(c1, c2, 0.35);
          sampledDiffuseColor.rgb *= mix(vec3(0.9, 0.88, 0.85), vec3(1.05, 1.04, 1.02), macro);
          float dd = length(vWPos.xz);
          sampledDiffuseColor.rgb = mix(sampledDiffuseColor.rgb, sampledDiffuseColor.rgb * vec3(1.03, 1.01, 0.98), smoothstep(30.0, 6.0, dd) * 0.5);
          vec2 off = vWPos.xz - uMid.xy;
          vec4 disc = texture2D(uDisc, vec2(off.x, -off.y) / (2.0 * uMid.z) + 0.5);
          float worn = 0.82 + 0.18 * smoothstep(0.2, 0.6, c1.r); // paint on sand
          sampledDiffuseColor.rgb = mix(sampledDiffuseColor.rgb, disc.rgb, disc.a * uRing * worn * step(length(off), uMid.z));
          vec2 zq = vec2(off.x, -off.y), zw = fwidth(zq) + 0.02;
          vec2 zin = smoothstep(vec2(0.0), zw, zq) * smoothstep(vec2(0.0), zw, uReach - zq);
          vec2 zcore = smoothstep(vec2(0.2), 0.2 + zw, zq) * smoothstep(vec2(0.2), 0.2 + zw, uReach - zq); // an 8 inch line round it
          float area = zin.x * zin.y, inner = zcore.x * zcore.y;
          sampledDiffuseColor.rgb = mix(sampledDiffuseColor.rgb, vec3(0.8, 0.08, 0.06), area * uZone * mix(0.85, 0.2, inner));
          diffuseColor *= sampledDiffuseColor;`)
        .replace('#include <normal_fragment_maps>', `
          vec3 mapN = texture2D( normalMap, vWPos.xz * ${rep.toFixed(4)} ).xyz * 2.0 - 1.0;
          mapN.xy *= normalScale;
          normal = normalize( tbn * mapN );`)
        .replace('#include <roughnessmap_fragment>', `
          float roughnessFactor = roughness * texture2D(roughnessMap, vWPos.xz * ${rep.toFixed(4)}).g;`);
    };
    mat.userData.marks = this.marks;
    this.groundMat = mat;
    const geo = new THREE.PlaneGeometry(3000, 3000, 240, 240);
    geo.rotateX(-Math.PI / 2);
    this.groundGeo = geo;
    this.ground = new THREE.Mesh(geo, mat);
    this.ground.receiveShadow = true;
    this.ground.name = 'ground';
    this.group.add(this.ground);
  }

  displaceGround() {
    const pos = this.groundGeo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), z = pos.getZ(i);
      pos.setY(i, this.terrainHeight(x, z));
    }
    pos.needsUpdate = true;
    this.groundGeo.computeVertexNormals();
    this.groundGeo.computeBoundingSphere();
  }

  buildMountains() {
    const nz = makeNoise2D(99);
    const segs = 400;
    const geo = new THREE.CylinderGeometry(760, 760, 1, segs, 12, true);
    const pos = geo.attributes.position;
    const colors = [];
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), z = pos.getZ(i), y = pos.getY(i) + 0.5; // 0..1
      const a = Math.atan2(z, x);
      const ridge = Math.abs(nz.fbm(Math.cos(a) * 3 + 10, Math.sin(a) * 3, 5));
      const mesa = Math.min(1, Math.max(0, nz.fbm(Math.cos(a) * 1.4, Math.sin(a) * 1.4 + 4, 3) * 3 + 0.4));
      const h = 18 + ridge * 90 + mesa * 40;
      const sharp = Math.round(mesa * 3) / 3;
      const hy = y * (h * (0.7 + 0.3 * sharp));
      const pull = 1 - y * 0.25;
      pos.setXYZ(i, x * pull, hy - 8, z * pull);
      const c = new THREE.Color('#6d6870').lerp(new THREE.Color('#9b9089'), y * 0.6 + ridge * 0.3);
      colors.push(c.r, c.g, c.b);
    }
    geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geo.computeVertexNormals();
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, side: THREE.DoubleSide });
    this.mountains = new THREE.Mesh(geo, mat);
    this.group.add(this.mountains);
  }

  /** Is this spot kept clear of rocks and scrub? On the real camp the whole yard is. */
  cleared(x, z, small) { return !!this.site && (small ? this.site(x, z) : Math.hypot(x, z) < 96); }
  /** Rocks + pebbles laid out from the site seed. */
  setSiteSeed(seed) {
    this.siteSeed = seed;
    const rng = new RNG('site:' + seed);
    this.nz = makeNoise2D(Math.floor(rng.float(1, 1e6)));
    this.displaceGround();
    if (this.rocks) { this.group.remove(this.rocks); this.rocks.geometry.dispose(); }
    if (this.pebbles) { this.group.remove(this.pebbles); this.pebbles.geometry.dispose(); }
    const rockGeo = new THREE.IcosahedronGeometry(1, 2);
    const rp = rockGeo.attributes.position;
    const rn = makeNoise2D(5);
    for (let i = 0; i < rp.count; i++) {
      const v = new THREE.Vector3().fromBufferAttribute(rp, i);
      const s = 1 + rn.fbm(v.x * 1.7 + v.z, v.y * 1.7, 3) * 0.55;
      v.multiplyScalar(s);
      v.y *= 0.62;
      rp.setXYZ(i, v.x, v.y, v.z);
    }
    rockGeo.computeVertexNormals();
    const rockMat = new THREE.MeshStandardMaterial({ color: '#a39684', roughness: 0.92, map: this.groundTex.map, normalMap: this.groundTex.normal });
    const N = 160;
    const rocks = new THREE.InstancedMesh(rockGeo, rockMat, N);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
    const col = new THREE.Color();
    for (let i = 0; i < N; i++) {
      let x, z, r;
      do { x = rng.float(-500, 500); z = rng.float(-500, 500); r = Math.hypot(x, z); } while (r < 28 || this.cleared(x, z));
      const sc = rng.float(0.25, 1.0) * (r > 120 ? rng.float(1, 4.5) : 1) * (rng.chance(0.08) ? 2.2 : 1);
      p.set(x, this.terrainHeight(x, z) - sc * 0.15, z);
      q.setFromEuler(new THREE.Euler(rng.float(-0.3, 0.3), rng.float(0, 6.28), rng.float(-0.3, 0.3)));
      s.set(sc * rng.float(0.8, 1.4), sc, sc * rng.float(0.8, 1.3));
      m.compose(p, q, s);
      rocks.setMatrixAt(i, m);
      rocks.setColorAt(i, col.setHSL(0.08 + rng.float(-0.015, 0.015), rng.float(0.08, 0.2), rng.float(0.32, 0.5)));
    }
    rocks.castShadow = true; rocks.receiveShadow = true;
    this.rocks = rocks;
    this.group.add(rocks);
    // pebbles near pad edge
    const pebGeo = new THREE.IcosahedronGeometry(1, 0);
    const NP = 1400;
    const peb = new THREE.InstancedMesh(pebGeo, rockMat, NP);
    for (let i = 0; i < NP; i++) {
      const a = rng.float(0, Math.PI * 2), r = Math.sqrt(rng.next()) * 140 + 2;
      const x = Math.cos(a) * r, z = Math.sin(a) * r;
      const sc = this.cleared(x, z, true) ? 0 : rng.float(0.02, 0.09) * (r > 30 && !this.site ? 2 : 1);
      p.set(x, this.terrainHeight(x, z), z);
      q.setFromEuler(new THREE.Euler(rng.float(0, 3), rng.float(0, 6), 0));
      s.set(sc, sc * 0.6, sc * rng.float(0.8, 1.4));
      m.compose(p, q, s);
      peb.setMatrixAt(i, m);
      peb.setColorAt(i, col.setHSL(0.08, 0.12, rng.float(0.3, 0.5)));
    }
    peb.receiveShadow = true; peb.castShadow = true;
    this.pebbles = peb;
    this.group.add(peb);
    this.buildScrub(rng);
  }

  /** Sparse dry desert scrub (creosote / saltbush clumps) like the Salton basin flats. */
  buildScrub(rng) {
    if (this.scrub) { this.group.remove(this.scrub); this.scrub.geometry.dispose(); }
    const geo = new THREE.IcosahedronGeometry(1, 1);
    const p0 = geo.attributes.position;
    const sn = makeNoise2D(17);
    for (let i = 0; i < p0.count; i++) {
      const v = new THREE.Vector3().fromBufferAttribute(p0, i);
      const k = 1 + sn.fbm(v.x * 2.3 + v.y, v.z * 2.3, 3) * 0.7; // lumpy, twiggy silhouette
      v.multiplyScalar(k);
      v.y = Math.max(v.y, -0.15) * 0.7 + 0.25;
      p0.setXYZ(i, v.x, v.y, v.z);
    }
    geo.computeVertexNormals();
    const mat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 1, flatShading: true });
    const N = 2600;
    const mesh = new THREE.InstancedMesh(geo, mat, N);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3(), col = new THREE.Color();
    let n = 0;
    for (let tries = 0; n < N && tries < N * 4; tries++) {
      const a = rng.float(0, Math.PI * 2), r = 18 + Math.pow(rng.next(), 0.7) * 520;
      const x = Math.cos(a) * r, z = Math.sin(a) * r;
      if (rng.next() > 0.35 + smooth(18, 60, r) * 0.65 || this.cleared(x, z)) continue; // thinner near the build pad
      const sc = rng.float(0.18, 0.55) * (rng.chance(0.1) ? 1.6 : 1);
      p.set(x, this.terrainHeight(x, z) - 0.03, z);
      q.setFromEuler(new THREE.Euler(0, rng.float(0, 6.28), 0));
      s.set(sc * rng.float(0.9, 1.5), sc * rng.float(0.6, 1.0), sc * rng.float(0.9, 1.5));
      m.compose(p, q, s);
      mesh.setMatrixAt(n, m);
      // dusty olive-grey to dry tan
      mesh.setColorAt(n, col.setHSL(rng.float(0.1, 0.2), rng.float(0.08, 0.2), rng.float(0.2, 0.36)));
      n++;
    }
    mesh.count = n;
    mesh.castShadow = true; mesh.receiveShadow = true;
    this.scrub = mesh;
    this.group.add(mesh);
  }

  buildDust() {
    const N = 900;
    const geo = new THREE.BufferGeometry();
    const pos = new Float32Array(N * 3), seed = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      pos[i * 3] = (Math.random() - 0.5) * 60; pos[i * 3 + 1] = Math.random() * 12; pos[i * 3 + 2] = (Math.random() - 0.5) * 60;
      seed[i] = Math.random();
    }
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('seed', new THREE.BufferAttribute(seed, 1));
    const mat = new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 }, uCam: { value: new THREE.Vector3() }, uMap: { value: makeGlowSprite(64) }, uCol: { value: new THREE.Color('#ffd7a8') }, uAlpha: { value: 0.5 } },
      vertexShader: /* glsl */`
        uniform float uTime; uniform vec3 uCam; attribute float seed; varying float vA;
        void main(){
          vec3 p = position;
          p.x += sin(uTime*0.13 + seed*40.0)*3.0 + uTime*0.35;
          p.z += cos(uTime*0.11 + seed*30.0)*3.0 + uTime*0.12;
          p.y += sin(uTime*0.3 + seed*20.0)*0.6;
          // wrap around camera in a 60m box
          p.xz = uCam.xz + mod(p.xz - uCam.xz + 30.0, 60.0) - 30.0;
          p.y = mod(p.y, 12.0) + 0.1;
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          gl_Position = projectionMatrix * mv;
          float d = -mv.z;
          gl_PointSize = (6.0 + seed*10.0) * 6.0 / max(d, 0.5);
          vA = smoothstep(40.0, 4.0, d) * smoothstep(0.2, 1.5, d) * (0.3 + 0.7*seed);
        }`,
      fragmentShader: /* glsl */`
        uniform sampler2D uMap; uniform vec3 uCol; uniform float uAlpha; varying float vA;
        void main(){ float a = texture2D(uMap, gl_PointCoord).a; gl_FragColor = vec4(uCol, a * vA * uAlpha); }`,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    });
    const pts = new THREE.Points(geo, mat);
    pts.frustumCulled = false;
    this.scene.add(pts);
    return pts;
  }

  // ---------- time of day ----------
  setTime(h) {
    this.time = ((h % 24) + 24) % 24;
    const a = ((this.time - 6) / 12) * Math.PI;
    this.sunDir.set(Math.cos(a) * 0.82, Math.sin(a) * 0.9, -0.42).normalize();
    const e = this.sunDir.y;
    const k = skyAt(e);
    const u = this.skyUniforms;
    u.uZen.value.copy(k.zen); u.uHor.value.copy(k.hor); u.uGlow.value.copy(k.glow); u.uSunCol.value.copy(k.sun);
    u.uSunDir.value.copy(this.sunDir);
    this.night = 1 - smooth(-0.16, 0.02, e);
    u.uNight.value = this.night;
    // Phobos rises in the west and races east; Deimos drifts slowly
    const pa = ((this.time / 24) * 3.1 + 0.6) * Math.PI * 2;
    u.uMoonDir.value.set(-Math.cos(pa) * 0.8, Math.abs(Math.sin(pa)) * 0.55 + 0.25, 0.5).normalize();
    const da = (this.time / 24) * Math.PI * 2 * 0.8 + 2;
    u.uMoon2Dir.value.set(Math.cos(da) * 0.6, 0.45 + Math.sin(da) * 0.2, -0.65).normalize();

    // key light: sun by day, a cool "moonlight" by night
    const day = smooth(-0.04, 0.08, e);
    const moonDir = new THREE.Vector3(-0.4, 0.75, 0.52).normalize();
    const dir = day > 0.02 ? this.sunDir.clone() : moonDir;
    if (day > 0.02) dir.y = Math.max(dir.y, 0.035);
    this.lightDir = dir.normalize();
    const sunCol = k.sun.clone();
    this.sun.color.copy(day > 0.02 ? sunCol : C('#8fa6d8'));
    this.sun.intensity = day > 0.02 ? 3.6 * day * smooth(-0.02, 0.35, e) + 0.35 * day : 0.22 * this.night;
    this.hemi.color.copy(k.hor).lerp(C('#c4c8cf'), 0.5 * (1 - this.night)).lerp(C('#4a5a8a'), this.night * 0.6);
    this.hemi.groundColor.copy(C('#9a8a72')).lerp(C('#141018'), this.night);
    this.hemi.intensity = 0.25 + k.amb * 0.55 + this.night * 0.12;
    this.scene.fog.color.copy(k.hor).lerp(k.zen, 0.15).lerp(C('#d9d6cf'), 0.4 * (1 - this.night));
    this.scene.fog.density = 0.0012 + (1 - day) * 0.0004;
    this.dust.material.uniforms.uCol.value.copy(day > 0.1 ? C('#ffcf9c') : C('#9fb3ff'));
    this.dust.material.uniforms.uAlpha.value = 0.12 + day * 0.18;
    this.updateShadowCam();
    if (Math.abs(this.time - this.lastEnvTime) > 0.12 && Math.abs(this.time - this.lastEnvTime) < 23.88) this.updateEnv();
  }

  updateEnv() {
    this.lastEnvTime = this.time;
    const prev = this.envRT;
    this.envRT = this.pmrem.fromScene(this.envScene, 0.02, 0.1, 500);
    this.scene.environment = this.envRT.texture;
    this.scene.environmentIntensity = 0.55 + (1 - this.night) * 0.25;
    if (prev) prev.dispose();
  }

  fitShadow(center, radius) {
    this.shadowCenter.copy(center);
    this.shadowRadius = Math.max(12, radius);
    this.updateShadowCam();
  }
  updateShadowCam() {
    const r = this.shadowRadius;
    const cam = this.sun.shadow.camera;
    cam.left = -r; cam.right = r; cam.top = r; cam.bottom = -r;
    cam.near = 1; cam.far = r * 2 + 200;
    cam.updateProjectionMatrix();
    this.sun.target.position.copy(this.shadowCenter);
    this.sun.position.copy(this.shadowCenter).addScaledVector(this.lightDir || this.sunDir, r + 100);
    this.sun.target.updateMatrixWorld();
    this.sun.updateMatrixWorld();
  }

  update(dt, t, camera) {
    this.skyUniforms.uTime.value = t;
    this.sky.position.copy(camera.position);
    const du = this.dust.material.uniforms;
    du.uTime.value = t; du.uCam.value.copy(camera.position);
  }
}

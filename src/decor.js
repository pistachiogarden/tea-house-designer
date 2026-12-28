import * as THREE from 'three';
import { IN } from './config.js';
import { easeOutBack } from './ease.js';
import { buildProp, buildString } from './furniture.js';
import { makeGlowSprite } from './textures.js';
import { showRoof, swingDoors } from './trailer.js';
import { liftRoof } from './yard.js';
import { KINDS, CHIBA } from './site.js';
import { dockState } from './dock.js';
import { seeUniforms } from './seethrough.js';

const POOL = 12;      // unshadowed point lights
const SHADOW_POOL = 2; // shadowed point lights (lamps / fire)

function bounceOut(x) {
  const n1 = 7.5625, d1 = 2.75;
  if (x < 1 / d1) return n1 * x * x;
  if (x < 2 / d1) { x -= 1.5 / d1; return n1 * x * x + 0.75; }
  if (x < 2.5 / d1) { x -= 2.25 / d1; return n1 * x * x + 0.9375; }
  x -= 2.625 / d1; return n1 * x * x + 0.984375;
}

export class Decor {
  constructor(scene, design, materials) {
    this.scene = scene;
    this.design = design;
    this.M = materials;
    this.group = new THREE.Group();
    this.group.scale.setScalar(IN);
    scene.add(this.group);
    this.items = new Map(); // id -> { group, lights, bulbs, sig, born }
    this.emitters = [];

    // fixed light pool → no shader recompiles when lights are added
    this.pool = [];
    for (let i = 0; i < POOL; i++) {
      const l = new THREE.PointLight('#ffb46b', 0, 6, 2);
      this.pool.push(l); scene.add(l);
    }
    this.shadowPool = [];
    for (let i = 0; i < SHADOW_POOL; i++) {
      const l = new THREE.PointLight('#ffb46b', 0, 10, 2);
      l.castShadow = true;
      l.shadow.mapSize.set(512, 512);
      l.shadow.bias = -0.002;
      l.shadow.radius = 4;
      l.shadow.camera.near = 0.1;
      l.shadow.autoUpdate = false;
      l.shadow.needsUpdate = true;
      this.shadowPool.push(l); scene.add(l);
    }

    // bulb halos (additive sprites)
    this.haloTex = makeGlowSprite(128);
    this.halos = new THREE.Points(new THREE.BufferGeometry(), new THREE.ShaderMaterial({
      uniforms: { uMap: { value: this.haloTex }, uNight: { value: 0 }, uScale: { value: 1 } },
      vertexShader: /* glsl */`
        attribute float size; attribute vec3 tint; varying vec3 vTint; uniform float uScale;
        void main(){ vec4 mv = modelViewMatrix * vec4(position,1.0); gl_Position = projectionMatrix * mv; gl_PointSize = size * uScale / max(-mv.z, 0.2); vTint = tint; }`,
      fragmentShader: /* glsl */`
        uniform sampler2D uMap; uniform float uNight; varying vec3 vTint;
        void main(){ float a = texture2D(uMap, gl_PointCoord).a; gl_FragColor = vec4(vTint * a * (0.25 + uNight*0.9), 1.0); }`,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    }));
    this.halos.frustumCulled = false;
    scene.add(this.halos);

    // VFX: dust puffs
    this.puffs = [];
    this.puffMat = new THREE.SpriteMaterial({ map: this.haloTex, color: '#c98a62', transparent: true, depthWrite: false, opacity: 0.5 });
    this.selected = null;
  }

  rebuild() {
    const d = this.design;
    const live = new Set();
    const all = [...d.props.map((p) => ({ kind: 'prop', o: p })), ...d.strings.map((s) => ({ kind: 'string', o: s }))];
    for (const { kind, o } of all) {
      live.add(o.id);
      const sig = JSON.stringify(o);
      let it = this.items.get(o.id);
      if (it && it.sig === sig) continue;
      const isNew = !it, was = it && it.obj && it.obj.type === 'couch' ? it.shape || 0 : null;
      if (it) { this.group.remove(it.group); this.disposeGroup(it.group); }
      const built = kind === 'prop' ? buildProp(this.M, o) : buildString(this.M, o);
      if (kind === 'prop') {
        built.group.position.set(o.x, o.y, o.z);
        built.group.rotation.y = o.rot;
      }
      built.group.traverse((m) => { if (m.isMesh) m.userData.propId = o.id; });
      built.group.userData.propId = o.id;
      this.group.add(built.group);
      it = { ...built, kind, sig, born: isNew ? performance.now() / 1000 : (it ? it.born : 0), obj: o, shape: o.variant || 0 };
      if (was !== null && was !== it.shape) {
        // a couch evolving: only the wings it just gained grow out
        it.wingBorn = performance.now() / 1000;
        it.newWings = [1, -1].filter((s) => (it.shape & ~was) & (s > 0 ? 1 : 2));
      }
      if (isNew && this.skipPop) it.born = -100;
      this.items.set(o.id, it);
    }
    for (const [id, it] of this.items) {
      if (!live.has(id)) { this.group.remove(it.group); this.disposeGroup(it.group); this.items.delete(id); }
    }
    for (const it of this.items.values()) if (it.kind === 'prop' && it.obj.type === 'trailer') it.group.userData.dock(dockState(d, it.obj));
    this.collectEmitters();
    for (const l of this.shadowPool) l.shadow.needsUpdate = true;
  }

  disposeGroup(g) {
    g.traverse((m) => { if (m.isInstancedMesh || (m.isMesh && m.geometry && m.geometry.type === 'TubeGeometry')) m.geometry.dispose(); });
  }

  collectEmitters() {
    this.emitters = [];
    const pos = [], size = [], tint = [];
    const tmp = new THREE.Vector3();
    for (const it of this.items.values()) {
      it.group.updateMatrix();
      for (const l of it.lights) {
        tmp.copy(l.pos).applyMatrix4(it.group.matrix).multiplyScalar(IN);
        this.emitters.push({ pos: tmp.clone(), color: new THREE.Color(l.color), intensity: l.intensity, distance: l.distance, flicker: l.flicker || 0, shadow: !!l.shadow, seed: Math.random() * 100 });
      }
      for (const b of it.bulbs) {
        tmp.copy(b).applyMatrix4(it.group.matrix).multiplyScalar(IN);
        pos.push(tmp.x, tmp.y, tmp.z);
        const big = it.kind === 'prop' && (it.obj.type === 'lamp' || it.obj.type === 'firepit');
        size.push(it.obj.type === 'lamp' ? 150 : big ? 260 : 70);
        const c = new THREE.Color(it.obj.type === 'firepit' ? '#ff7a2a' : '#ffb260');
        tint.push(c.r, c.g, c.b);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('size', new THREE.Float32BufferAttribute(size, 1));
    g.setAttribute('tint', new THREE.Float32BufferAttribute(tint, 3));
    this.halos.geometry.dispose();
    this.halos.geometry = g;
  }

  puff(posMeters, count = 10, color = '#c98a62', scale = 1) {
    for (let i = 0; i < count; i++) {
      const s = new THREE.Sprite(this.puffMat.clone());
      s.material.color.set(color);
      s.position.copy(posMeters).add(new THREE.Vector3((Math.random() - 0.5) * 0.6 * scale, Math.random() * 0.2, (Math.random() - 0.5) * 0.6 * scale));
      const v = new THREE.Vector3((Math.random() - 0.5) * 1.6, Math.random() * 0.8 + 0.2, (Math.random() - 0.5) * 1.6).multiplyScalar(scale);
      s.scale.setScalar(0.2 * scale);
      this.scene.add(s);
      this.puffs.push({ s, v, life: 0, max: 0.9 + Math.random() * 0.6, grow: (1.2 + Math.random()) * scale });
    }
  }

  update(dt, t, camera, night) {
    // pop-in for new props
    const now = performance.now() / 1000;
    for (const it of this.items.values()) {
      if (it.kind === 'prop') {
        // drop in with a bounce, squash on landing, settle (Tiny Glade-style toy physics)
        const g = it.group;
        if (g.userData.baseY === undefined) g.userData.baseY = g.position.y;
        const age = now - it.born;
        if (age < 0) { g.visible = false; continue; }
        g.visible = !(this.design.site && it.obj.type !== 'trailer' && !KINDS[it.obj.type] && this.tucked(it.obj, camera));
        if (!g.visible) continue;
        if (age < 0.9) {
          const k = Math.min(1, age / 0.65);
          const fall = 1 - bounceOut(k);
          const land = Math.min(1, Math.max(0, (age - 0.24) / 0.3));
          const sq = Math.sin(land * Math.PI) * 0.18 * (1 - land);
          const grow = Math.min(1, age / 0.18);
          g.position.y = g.userData.baseY + fall * 0.7;
          g.scale.set((1 + sq * 0.4) * grow, (1 - sq) * grow, (1 + sq * 0.4) * grow);
        } else if (g.scale.x !== 1 || g.position.y !== g.userData.baseY) { g.scale.setScalar(1); g.position.y = g.userData.baseY; }
      }
      if (it.newWings) {
        const k = Math.min(1, (now - it.wingBorn) / 0.55);
        for (const s of it.newWings) { const w = it.group.userData.wings[s]; if (w) w.scale.set(1, Math.min(1, 0.3 + k * 1.4), Math.max(0.01, easeOutBack(k))); }
        if (k >= 1) it.newWings = null;
      }
      if (it.kind === 'prop' && it.obj.type === 'trailer') { showRoof(it.group, seeUniforms.uSee.value); swingDoors(it.group, dt); continue; }
      if (it.kind === 'prop' && KINDS[it.obj.type]) { liftRoof(it.group, seeUniforms.uSee.value); continue; }
      it.group.traverse((m) => { if (m.userData.flame) { m.scale.set(1 + Math.sin(t * 13 + m.id) * 0.08, 1 + Math.sin(t * 9.3) * 0.18 + Math.sin(t * 23) * 0.06, 1); } });
    }
    // assign emitters to the light pool, nearest to the camera first
    const cam = camera.position;
    const lit = 0.35 + night * 0.65;
    const sorted = this.emitters.map((e) => ({ e, d: e.pos.distanceToSquared(cam) / Math.max(0.5, e.intensity) })).sort((a, b) => a.d - b.d);
    let pi = 0, si = 0;
    for (const { e } of sorted) {
      const fl = e.flicker ? 1 + e.flicker * (Math.sin(t * 11 + e.seed) * 0.35 + Math.sin(t * 23.7 + e.seed * 2) * 0.25 + Math.sin(t * 5.1) * 0.2) : 1;
      let L = null;
      if (e.shadow && si < this.shadowPool.length) L = this.shadowPool[si++];
      else if (pi < this.pool.length) L = this.pool[pi++];
      if (!L) continue;
      if (L.castShadow && L.position.distanceToSquared(e.pos) > 1e-6) L.shadow.needsUpdate = true;
      L.position.copy(e.pos);
      L.color.copy(e.color);
      L.intensity = e.intensity * fl * lit;
      L.distance = e.distance;
    }
    for (; pi < this.pool.length; pi++) this.pool[pi].intensity = 0;
    for (; si < this.shadowPool.length; si++) this.shadowPool[si].intensity = 0;
    this.halos.material.uniforms.uNight.value = night;
    this.halos.material.uniforms.uScale.value = window.innerHeight / 900;
    // bulb glass glows brighter at night
    this.M.bulbGlass.emissiveIntensity = 2 + night * 7;

    // puffs
    for (let i = this.puffs.length - 1; i >= 0; i--) {
      const p = this.puffs[i];
      p.life += dt;
      const k = p.life / p.max;
      p.s.position.addScaledVector(p.v, dt);
      p.v.multiplyScalar(1 - dt * 2.5);
      p.s.scale.setScalar(0.2 + k * p.grow);
      p.s.material.opacity = 0.45 * (1 - k) * (1 - k);
      if (k >= 1) { this.scene.remove(p.s); p.s.material.dispose(); this.puffs.splice(i, 1); }
    }
  }

  /** Furniture under Chiba's roof is not drawn from far away: it could hardly be seen, and there is a lot of it. */
  tucked(p, camera) {
    if (Math.abs(p.x - CHIBA[0]) > 745 || p.z < CHIBA[1] - 372 || p.z > CHIBA[1] + 290 || seeUniforms.uSee.value > 0.5) return false;
    return Math.hypot(p.x * IN - camera.position.x, camera.position.y, p.z * IN - camera.position.z) > 45 && !this.design.props.some((q) => q.type === 'chiba' && q.variant === 1);
  }
  pickables() { return [this.group]; }
  /** What furniture can stand on inside the buildings of the real site. */
  floors() {
    const out = [];
    for (const it of this.items.values()) if (it.kind === 'prop' && (KINDS[it.obj.type] || {}).inside) it.group.traverse((m) => { if (m.isMesh && m.visible) out.push(m); });
    return out;
  }
}

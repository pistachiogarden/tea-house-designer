import * as THREE from 'three';
import { IN } from './config.js';
import { seatsOf } from './furniture.js';
import { cellAtPoint, turnedBy } from './layout.js';
import { DOORSTEP } from './site.js';
import { listBuildings, boxOf, middleOf } from './buildings.js';

const SIT_EYE = 0.66, REACH = 2.3; // eye above the seat, and how close you must be to use something
const EYE = 1.45, TALL = 1.55, RADIUS = 0.21, // eyes 4′9″ up, about 5′1″ tall
  STEP = 0.42;

/**
 * First-person walking: WASD / arrows, mouse look, Shift to jog, Space to jump, click to open doors.
 * Collides with simple boxes built from the structure and furniture, so it stays cheap on big builds.
 * Mouse look uses pointer lock; where the browser refuses it, dragging looks around instead.
 */
export class Walker {
  constructor(app) {
    this.app = app;
    this.dom = app.renderer.domElement;
    this.keys = {};
    this.vel = new THREE.Vector3();
    this.feet = new THREE.Vector3();
    this.grounded = true;
    this.stepT = 0;
    this.version = -1;
    this.ray = new THREE.Raycaster();
    const cam = app.camera;
    this.saved = { fov: cam.fov };
    cam.fov = 68; cam.updateProjectionMatrix();

    // for when there is no room to stand where the camera is: outside the front, looking in
    const site = app.design.site, e = app.design.extents();
    this.yaw = 0; this.pitch = 0; // yaw 0 looks toward -z
    if (site) { // outside the building in view, else at Chiba's steps
      const t = app.controls.target, near = listBuildings(app.design).map((b) => boxOf(app.design, b)).map((b) => ({ b, m: middleOf(b) })).map((q) => ({ ...q, far: Math.hypot(q.m.x * IN - t.x, q.m.z * IN - t.z) })).sort((p, q) => p.far - q.far)[0];
      if (near && near.far < 9) {
        const { b } = near, [x, z] = b.f.out((b.x0 + b.x1) / 2 + Math.min(72, (b.x1 - b.x0) / 4), b.z1 + 118);
        this.feet.set(x * IN, 0, z * IN); this.yaw = b.f.a;
      } else { this.feet.set(DOORSTEP.x * IN, 0, DOORSTEP.z * IN); this.yaw = DOORSTEP.yaw; }
    } else if (e) {
      const quarter = (e.x0 + e.x1) / 2 + Math.min(72, (e.x1 - e.x0) / 4);
      this.feet.set(quarter * IN, 0, e.z1 * IN + 3);
    } else this.feet.set(0, 0, 4);
    this.startAt(cam);
    this.y = this.feet.y;

    this._move = (ev) => {
      const locked = document.pointerLockElement === this.dom;
      if (!locked && !(ev.buttons & 3)) return;
      this.yaw -= THREE.MathUtils.clamp(ev.movementX, -200, 200) * 0.0023;
      this.pitch = THREE.MathUtils.clamp(this.pitch - THREE.MathUtils.clamp(ev.movementY, -200, 200) * 0.0021, -1.45, 1.45);
      this.dragged = (this.dragged || 0) + Math.abs(ev.movementX) + Math.abs(ev.movementY);
    };
    this._down = () => { this.dragged = 0; };
    this._up = (ev) => {
      if (ev.button !== 0) return;
      const locked = document.pointerLockElement === this.dom;
      if (locked || (this.dragged || 0) < 6) this.interact();
      if (!locked) this.lock();
    };
    this._lock = () => {
      if (document.pointerLockElement === this.dom) this.wasLocked = true;
      else if (this.wasLocked) app.exitWalk(); // Esc releases the mouse and leaves walk mode
    };
    document.addEventListener('mousemove', this._move);
    this.dom.addEventListener('pointerdown', this._down);
    this.dom.addEventListener('pointerup', this._up);
    document.addEventListener('pointerlockchange', this._lock);
    this.lock();
    this.pose();
  }
  /** Stand under the camera, or on the nearest free floor to it, looking the way it looks. */
  startAt(cam) {
    const dir = cam.getWorldDirection(new THREE.Vector3()), up = new THREE.Vector3(0, 1, 0).applyQuaternion(cam.quaternion);
    if (Math.hypot(dir.x, dir.z) < 0.05) dir.copy(up); // straight down: the top of the screen is ahead
    const yaw = Math.atan2(-dir.x, -dir.z), d = this.app.design, boxes = this.solids(), { x: cx, z: cz } = cam.position;
    const under = (x, z) => cellAtPoint(d, x / IN, z / IN), inside = !!under(cx, cz);
    const stand = (x, z) => {
      const c = under(x, z);
      if (!!c !== inside) return null; // not through a wall: indoors stays indoors
      const fl = c && c.levels.find((l) => d.isFloor(c, l));
      const tops = c ? [fl ? d.surface(c, fl) * IN : 0] : [0, ...boxes.filter((b) => !b.prop && b.max.y < 1.6 && this.over(b, x, z, 0)).map((b) => b.max.y).sort((a, b) => a - b)];
      return tops.find((y) => !this.hits(boxes, x, y, z, RADIUS + 0.05).length) ?? null;
    };
    for (let r = 0; r < 8; r += 0.3) for (let n = Math.max(1, Math.round(r * 12)), k = 0; k < n; k++) {
      const a = yaw + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * (Math.PI * 2 / n), x = cx - Math.sin(a) * r, z = cz - Math.cos(a) * r, y = stand(x, z);
      if (y === null) continue;
      this.feet.set(x, y, z); this.yaw = yaw;
      return;
    }
  }
  lock() {
    try { const p = this.dom.requestPointerLock(); if (p && p.catch) p.catch(() => {}); } catch (e) { /* drag-look still works */ }
  }
  dispose() {
    document.removeEventListener('mousemove', this._move);
    this.dom.removeEventListener('pointerdown', this._down);
    this.dom.removeEventListener('pointerup', this._up);
    document.removeEventListener('pointerlockchange', this._lock);
    this.app.post.outline.show(null);
    if (document.pointerLockElement === this.dom) document.exitPointerLock();
    const cam = this.app.camera;
    cam.fov = this.saved.fov; cam.updateProjectionMatrix();
  }

  /** The door under the crosshair, within reach. */
  interact() {
    const { builder, camera, audio, decor } = this.app;
    this.ray.setFromCamera(new THREE.Vector2(0, 0), camera);
    this.ray.far = 3;
    const h = this.ray.intersectObjects(builder.pickables(), false)[0];
    const near = this.ray.intersectObjects(decor.pickables(), true).find((q) => q.object.isMesh && q.object.visible), door = near && near.object.userData.trailerDoor;
    if (door && !(h && h.distance < near.distance)) {
      door.open = !door.open;
      audio.play(door.open ? 'doorOpen' : 'doorClose', { volume: 0.7 });
      return;
    }
    const ref = h && h.object.userData.pick && h.object.userData.pick(h.faceIndex);
    if (!ref || ref.kind !== 'door') return;
    const r = builder.toggleDoor(ref.key);
    audio.play(r === 'open' ? 'doorOpen' : 'doorClose', { volume: 0.8 });
    if (r === 'open') audio.play('creak', { volume: 0.35, delay: 0.05 });
  }

  /** What F would use right now: the nearest seat on the item you're looking at, or a jug's pump. */
  lookTarget() {
    if (this.sit) return null;
    const { decor, builder, camera } = this.app;
    this.ray.setFromCamera(new THREE.Vector2(0, 0), camera);
    this.ray.far = REACH + 0.6;
    const h = this.ray.intersectObjects(decor.pickables(), true).find((q) => q.object.isMesh && q.object.visible);
    if (!h) return null;
    const wall = this.ray.intersectObjects(builder.pickables(), false)[0];
    if (wall && wall.distance < h.distance) return null;
    const it = decor.items.get(h.object.userData.propId);
    if (!it || it.kind !== 'prop') return null;
    if (it.obj.type === 'jug') return it.obj.variant ? { it, kind: 'pump' } : null;
    let best = null;
    for (const s of seatsOf(it.obj)) {
      const p = it.group.localToWorld(new THREE.Vector3(s.x, s.y, s.z)), d = p.distanceTo(h.point);
      if (!best || d < best.d) best = { d, p, face: s.face + it.obj.rot, part: s.part };
    }
    if (!best || Math.hypot(best.p.x - this.feet.x, best.p.z - this.feet.z) > REACH) return null;
    if (it.obj.type === 'trailer') return best.d < 0.75 ? { it, kind: 'seat', seat: best, shape: it.group.userData.parts[best.part] } : null; // only when looking right at a seat
    return { it, kind: 'seat', seat: best };
  }
  /** F: sit, stand back up, or run the pump. */
  use() {
    if (this.sit) { this.stand(); return; }
    const t = this.lookTarget();
    if (!t) return;
    if (t.kind === 'pump') {
      const pour = t.it.group.userData.pour;
      pour.visible = true;
      clearTimeout(pour.userData.off);
      pour.userData.off = setTimeout(() => { pour.visible = false; }, 3500);
      this.app.audio.play('click', { volume: 0.5 });
      return;
    }
    // yaw 0 looks toward -z, furniture faces +z; turn the short way round
    const want = t.seat.face + Math.PI, turn = Math.atan2(Math.sin(want - this.yaw), Math.cos(want - this.yaw));
    this.sit = { k: 0, dir: 1, back: this.feet.clone(), from: this.app.camera.position.clone(), eye: t.seat.p.clone().add(new THREE.Vector3(0, SIT_EYE, 0)), turn, done: 0 };
    this.vel.set(0, 0, 0);
    this.app.audio.play('cloth', { volume: 0.6, delay: 0.35 });
  }
  stand() {
    const s = this.sit;
    if (s.dir < 0) return;
    s.dir = -1; s.turn = 0; s.from = s.back.clone().add(new THREE.Vector3(0, EYE, 0));
    this.app.audio.play('cloth', { volume: 0.4 });
  }
  /** Seated: glide in, then only the head moves, all the way round. */
  updateSeat(dt) {
    const s = this.sit, k = this.keys;
    if (s.k >= 1 && s.dir > 0 && (k.w || k.a || k.s || k.d || k[' '] || k.arrowup || k.arrowdown || k.arrowleft || k.arrowright)) this.stand();
    s.k = THREE.MathUtils.clamp(s.k + (dt / 0.75) * s.dir, 0, 1);
    const e = s.k * s.k * (3 - 2 * s.k);
    if (s.dir > 0) { this.yaw += (e - s.done) * s.turn; s.done = e; }
    this.app.camera.position.lerpVectors(s.from, s.eye, e);
    this.app.camera.rotation.set(this.pitch, this.yaw, 0, 'YXZ');
    if (s.dir < 0 && s.k <= 0) { this.feet.copy(s.back); this.y = s.back.y; this.vel.set(0, 0, 0); this.grounded = true; this.sit = null; }
  }
  /** Highlight what F would use. */
  frame() {
    const outline = this.app.post.outline, at = { x: innerWidth / 2, y: innerHeight / 2 + 18 };
    if (this.sit) { outline.show(null); this.app.ui.tag(this.sit.k >= 1 ? '<kbd>F</kbd> to stand up' : null, { x: innerWidth / 2, y: innerHeight - 90 }); return; }
    const t = this.lookTarget();
    outline.show(t ? t.shape || t.it.group : null);
    if (!t) { this.app.ui.tag(null); return; }
    this.app.ui.tag(t.kind === 'pump' ? '<kbd>F</kbd> to pour water' : '<kbd>F</kbd> to sit', at);
  }

  solids() {
    const { design, builder, decor, version } = this.app;
    if (this.version !== version) {
      this.version = version;
      const m = (b) => Object.assign(new THREE.Box3(b.min.clone().multiplyScalar(IN), b.max.clone().multiplyScalar(IN)), { f: b.f });
      this.fixed = [];
      for (const { box, ref } of builder.elementBoxes().values()) {
        const p = ref.kind === 'panel' ? design.panels.get(ref.key) : null;
        if (!p || p.type !== 'open') this.fixed.push(m(box));
      }
      this.stairs = []; this.swinging = [];
      for (const it of decor.items.values()) {
        if (it.kind !== 'prop' || it.obj.type === 'rug' || it.obj.type === 'mat') continue;
        if (it.obj.type === 'stairs' || it.obj.type === 'steps') { this.stairs.push(it.group); continue; }
        // use the settled pose, not a mid-bounce one
        const s = it.group.scale.clone(), y = it.group.position.y;
        it.group.scale.set(1, 1, 1); it.group.position.y = it.obj.y;
        // at an angle: measured straight, and turned as a box
        const rot = it.obj.rot || 0, f = Math.abs(Math.sin(rot * 2)) > 0.002 ? turnedBy(it.obj.x, it.obj.z, rot) : null, put = (b, prop = true) => this.fixed.push(Object.assign(b, { f, prop }));
        if (f) it.group.rotation.y = 0;
        it.group.updateWorldMatrix(true, true);
        // couches collide piece by piece, so you can walk into the middle of an L or a U
        const own = it.group.userData;
        if (own.solids) { // trailers and buildings bring their own boxes
          for (const b of own.solids) put(b.clone().applyMatrix4(it.group.matrixWorld), false);
          for (const door of own.doors || []) this.swinging.push({ door, box: Object.assign(door.box.clone().applyMatrix4(it.group.matrixWorld), { f }) });
        } else if (it.obj.type === 'couch' || it.obj.type === 'dining') it.group.traverse((o) => { if (o.isMesh) put(new THREE.Box3().setFromObject(o)); });
        else put(new THREE.Box3().setFromObject(it.group));
        if (f) { it.group.rotation.y = rot; it.group.updateWorldMatrix(true, true); }
        it.group.scale.copy(s); it.group.position.y = y;
      }
    }
    return [...this.fixed, ...this.swinging.filter((s) => !s.door.open).map((s) => s.box), ...builder.doors.map((d) => builder.doorBox(d))];
  }
  /** Is a point on the ground (metres) over a box, give or take r? */
  over(b, x, z, r) {
    if (b.f && b.f.a) { const p = b.f.back(x / IN, z / IN); x = p[0] * IN; z = p[1] * IN; }
    return b.max.x > x - r && b.min.x < x + r && b.max.z > z - r && b.min.z < z + r;
  }
  hits(boxes, x, y, z, r = RADIUS) {
    return boxes.filter((b) => b.max.y > y + STEP && b.min.y < y + TALL && this.over(b, x, z, r));
  }

  update(dt) {
    if (this.sit) { this.updateSeat(dt); return; }
    const k = this.keys, f = this.feet, app = this.app;
    const speed = k.shift ? 4.4 : 2.3;
    const fwd = new THREE.Vector3(-Math.sin(this.yaw), 0, -Math.cos(this.yaw)), right = new THREE.Vector3(-fwd.z, 0, fwd.x);
    const want = new THREE.Vector3();
    if (k.w || k.arrowup) want.add(fwd);
    if (k.s || k.arrowdown) want.sub(fwd);
    if (k.d || k.arrowright) want.add(right);
    if (k.a || k.arrowleft) want.sub(right);
    if (want.lengthSq()) want.normalize().multiplyScalar(speed);
    const a = 1 - Math.exp(-dt * (this.grounded ? 11 : 3));
    this.vel.x += (want.x - this.vel.x) * a;
    this.vel.z += (want.z - this.vel.z) * a;

    const boxes = this.solids();
    const stuck = new Set(this.hits(boxes, f.x, f.y, f.z)); // never trap the player inside something they already overlap
    // one direction at a time, along the sides of what is in the way, so you slide along a wall at any angle
    const wall = this.hits(boxes, f.x + this.vel.x * dt, f.y, f.z + this.vel.z * dt).find((b) => !stuck.has(b)), turn = wall && wall.f ? wall.f.a : 0;
    for (const [ux, uz] of [[Math.cos(turn), -Math.sin(turn)], [Math.sin(turn), Math.cos(turn)]]) {
      const v = this.vel.x * ux + this.vel.z * uz, x = f.x + ux * v * dt, z = f.z + uz * v * dt;
      if (this.hits(boxes, x, f.y, z).some((b) => !stuck.has(b))) { this.vel.x -= ux * v; this.vel.z -= uz * v; } else { f.x = x; f.z = z; }
    }

    // floor under the feet: decks, furniture tops, stair treads or the ground
    let floor = 0;
    for (const b of boxes) if (b.max.y <= f.y + STEP && this.over(b, f.x, f.z, 0.12)) floor = Math.max(floor, b.max.y);
    if (this.stairs.length) {
      this.ray.set(new THREE.Vector3(f.x, f.y + STEP, f.z), new THREE.Vector3(0, -1, 0));
      this.ray.far = 30;
      const h = this.ray.intersectObjects(this.stairs, true)[0];
      if (h) floor = Math.max(floor, h.point.y);
    }
    if (k[' '] && this.grounded) { this.vel.y = 3.6; this.grounded = false; }
    if (this.grounded && floor >= f.y - STEP) f.y = floor;
    else {
      this.grounded = false;
      this.vel.y -= 9.8 * dt;
      let ny = f.y + this.vel.y * dt;
      if (this.vel.y > 0 && boxes.some((b) => !stuck.has(b) && b.min.y >= f.y + TALL - 0.02 && b.min.y < ny + TALL && this.over(b, f.x, f.z, RADIUS))) { this.vel.y = 0; ny = f.y; }
      if (ny <= floor) { ny = floor; this.vel.y = 0; this.grounded = true; app.audio.play('step', { volume: 0.5 }); }
      f.y = ny;
    }

    const sp = Math.hypot(this.vel.x, this.vel.z);
    if (this.grounded && sp > 0.4) {
      this.stepT += dt * sp * 0.75;
      if (this.stepT > 1) { this.stepT = 0; app.audio.play('step', { volume: 0.35 + (f.y > 0.05 ? 0.15 : 0), rate: f.y > 0.05 ? 1 : 0.8 }); }
    }
    this.y += (f.y - this.y) * (1 - Math.exp(-dt * 16)); // smooth out steps
    this.pose(Math.min(1, sp / 2.3) * (this.grounded ? 1 : 0));
  }
  pose(bob = 0) {
    const c = this.app.camera;
    c.position.set(this.feet.x, this.y + EYE + Math.sin(this.stepT * Math.PI * 2) * 0.018 * bob, this.feet.z);
    c.rotation.set(this.pitch, this.yaw, 0, 'YXZ');
  }
}

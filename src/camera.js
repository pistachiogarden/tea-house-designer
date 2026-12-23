import * as THREE from 'three';

/**
 * Damped editor camera combining the industry-standard (Unity / Blender "Industry Compatible" / Maya)
 * bindings with Tiny Glade's damped feel.
 *
 *   Alt + LMB drag ........ orbit around the focus (Unity / Maya)
 *   Alt + MMB / MMB drag .. pan (grabs the ground: the point you grabbed stays under the cursor)
 *   Alt + RMB drag ........ dolly
 *   RMB drag .............. look around in place (Unity)
 *   RMB + WASD / Q E ...... fly-through, mouse looks around (Unity)
 *   Shift + MMB ........... pan (Blender)          Ctrl + MMB ... dolly (Blender)
 *   Wheel ................. zoom in and out of the focus (the selection, or the centre of the build)
 *   LMB drag .............. orbit, in every tool, unless it starts on something movable
 *
 * Input moves a *goal* pose; the real camera glides toward it every frame, so motion never snaps.
 * Code elsewhere may still write camera.position / rig.target directly (fly-tos, landing, walk mode):
 * the rig notices and adopts the new pose as its goal.
 */
export class CameraRig {
  constructor(camera, dom) {
    this.camera = camera;
    this.dom = dom;
    this.target = new THREE.Vector3(0, 1.5, 0);
    this.goalPos = camera.position.clone();
    this.goalTarget = this.target.clone();
    this._lastPos = camera.position.clone();
    this._lastTarget = this.target.clone();
    this.enabled = true; // false while a tool drags with LMB or walk mode runs
    this.minDistance = 0.35;
    this.maxDistance = 180;
    this.maxElev = 1.52;
    this.damping = 14;
    this.leftOrbits = () => false; // (event) -> bool, set by the app: false when the press grabbed something
    this.orbitPivot = null; // () -> Vector3 | null, set by the app
    this.pickPoint = null; // (raycaster) -> Vector3 | null, set by the app
    this.drag = null;
    this.keys = {};
    this.ray = new THREE.Raycaster();
    this._tmpCam = camera.clone();

    dom.addEventListener('pointerdown', (e) => this.onDown(e));
    window.addEventListener('pointermove', (e) => this.onMove(e));
    window.addEventListener('pointerup', (e) => this.onUp(e));
    dom.addEventListener('mousedown', (e) => { if (e.button === 1) e.preventDefault(); }); // no browser autoscroll on middle-drag
    dom.addEventListener('wheel', (e) => this.onWheel(e), { passive: false });
    // Alt alone must not focus the browser menu bar (Firefox / Edge)
    window.addEventListener('keydown', (e) => { if (e.key === 'Alt') e.preventDefault(); });
    window.addEventListener('keyup', (e) => { if (e.key === 'Alt') e.preventDefault(); });
  }

  /** Is this pointer press a camera gesture (rather than a tool action)? */
  isCameraGesture(e) {
    if (e.button === 1 || e.button === 2) return true;
    return e.button === 0 && (e.altKey || this.leftOrbits(e));
  }
  get busy() { return !!this.drag && this.drag.active; }

  // ------------------------------------------------------------------ input
  onDown(e) {
    if (!this.enabled || !this.isCameraGesture(e)) return;
    let mode;
    if (e.button === 0) mode = 'orbit';
    else if (e.button === 1) mode = e.ctrlKey ? 'dolly' : 'pan';
    else mode = e.altKey ? 'dolly' : 'look';
    const pivot = mode === 'orbit' ? this.focus() : (this.pointAt(e.clientX, e.clientY) || this.goalTarget.clone());
    this.drag = {
      mode, button: e.button, x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, active: false,
      pivot, plane: new THREE.Plane(new THREE.Vector3(0, 1, 0), -pivot.y),
    };
    try { this.dom.setPointerCapture(e.pointerId); } catch (err) { /* synthetic events */ }
  }
  onMove(e) {
    const d = this.drag;
    if (!d) return;
    const dx = e.clientX - d.x, dy = e.clientY - d.y;
    d.x = e.clientX; d.y = e.clientY;
    if (!d.active) {
      if (Math.hypot(e.clientX - d.sx, e.clientY - d.sy) < 3) return; // a click is not a drag
      d.active = true;
      this.dom.style.cursor = d.mode === 'pan' ? 'grabbing' : d.mode === 'dolly' ? 'ns-resize' : 'grabbing';
    }
    if (d.mode === 'look') this.look(dx, dy);
    else if (d.mode === 'orbit') this.orbit(dx, dy, d.pivot);
    else if (d.mode === 'pan') this.pan(e.clientX, e.clientY, d);
    else this.dolly(Math.exp(dy * 0.006), this.focus());
  }
  onUp(e) {
    if (!this.drag || e.button !== this.drag.button) return;
    this.drag = null;
    this.dom.style.cursor = '';
  }
  onWheel(e) {
    if (!this.enabled || e.defaultPrevented) return;
    e.preventDefault();
    const dy = e.deltaMode === 1 ? e.deltaY * 33 : e.deltaY;
    this.dolly(Math.exp(Math.max(-200, Math.min(200, dy)) * 0.0014), this.focus());
  }
  /** What zoom and orbit are centred on. */
  focus() { return (this.orbitPivot && this.orbitPivot()) || this.goalTarget.clone(); }

  /** World point under a screen position, as seen from the *goal* pose (keeps grab-pan stable while damping). */
  pointAt(cx, cy) {
    const r = this.dom.getBoundingClientRect();
    const ndc = new THREE.Vector2(((cx - r.left) / r.width) * 2 - 1, -((cy - r.top) / r.height) * 2 + 1);
    const cam = this.goalCamera();
    this.ray.setFromCamera(ndc, cam);
    const p = this.pickPoint ? this.pickPoint(this.ray) : null;
    if (p) return p;
    const hit = new THREE.Vector3();
    if (this.ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), hit) && hit.distanceTo(cam.position) < this.maxDistance * 2) return hit;
    return null;
  }
  goalCamera() {
    const c = this._tmpCam;
    c.fov = this.camera.fov; c.aspect = this.camera.aspect; c.near = this.camera.near; c.far = this.camera.far;
    c.updateProjectionMatrix();
    c.position.copy(this.goalPos);
    c.lookAt(this.goalTarget);
    c.updateMatrixWorld(true);
    return c;
  }

  // ------------------------------------------------------------------ gestures (all act on the goal pose)
  orbit(dx, dy, pivot) {
    const yaw = -dx * 0.0055, pitch = -dy * 0.0045;
    const P = this.goalPos.clone(), T = this.goalTarget.clone();
    const up = new THREE.Vector3(0, 1, 0);
    rotateAbout(P, pivot, up, yaw); rotateAbout(T, pivot, up, yaw);
    const fwd = T.clone().sub(P).normalize();
    const right = new THREE.Vector3().crossVectors(fwd, up).normalize();
    const P2 = P.clone(), T2 = T.clone();
    rotateAbout(P2, pivot, right, pitch); rotateAbout(T2, pivot, right, pitch);
    // when already outside the limits (after looking up), still allow turning back toward them
    if (this.validPose(P2, T2) || (!this.validPose(P, T) && dy > 0 && P2.y > 0.2)) { P.copy(P2); T.copy(T2); }
    this.goalPos.copy(P); this.goalTarget.copy(T);
  }
  /** Unity fly-look: turn the head in place. */
  look(dx, dy) {
    const P = this.goalPos, T = this.goalTarget;
    const up = new THREE.Vector3(0, 1, 0);
    rotateAbout(T, P, up, -dx * 0.0035);
    const fwd = T.clone().sub(P).normalize();
    const right = new THREE.Vector3().crossVectors(fwd, up).normalize();
    const T2 = T.clone();
    rotateAbout(T2, P, right, -dy * 0.003);
    const f2 = T2.clone().sub(P).normalize();
    if (Math.abs(f2.y) < 0.97) T.copy(T2);
  }
  pan(cx, cy, d) {
    const r = this.dom.getBoundingClientRect();
    const ndc = new THREE.Vector2(((cx - r.left) / r.width) * 2 - 1, -((cy - r.top) / r.height) * 2 + 1);
    const cam = this.goalCamera();
    this.ray.setFromCamera(ndc, cam);
    const hit = new THREE.Vector3();
    const dist = this.goalPos.distanceTo(this.goalTarget);
    const px = Math.hypot(cx - (d.lx ?? cx), cy - (d.ly ?? cy));
    const perPx = (dist * 2 * Math.tan(THREE.MathUtils.degToRad(this.camera.fov) / 2)) / r.height;
    // Grab the ground (the grabbed point stays under the cursor) unless the view is too shallow for that to be stable.
    if (Math.abs(this.ray.ray.direction.y) > 0.22 && this.ray.ray.intersectPlane(d.plane, hit)) {
      const delta = d.pivot.clone().sub(hit);
      const cap = Math.max(perPx * px * 4, 0.001);
      if (delta.length() > cap) delta.setLength(cap);
      this.goalPos.add(delta); this.goalTarget.add(delta);
    } else if (d.lx !== undefined) {
      const right = new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 0);
      const upv = new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 1);
      const delta = right.multiplyScalar(-(cx - d.lx) * perPx).add(upv.multiplyScalar((cy - d.ly) * perPx));
      this.goalPos.add(delta); this.goalTarget.add(delta);
      // re-anchor the grab so switching back to ground-grab doesn't jump
      if (this.ray.ray.intersectPlane(d.plane, hit)) d.pivot.copy(hit);
    }
    d.lx = cx; d.ly = cy;
  }
  /** Scale the camera's distance to `about` by s; `about` keeps its place on screen. */
  dolly(s, about) {
    const dist = this.goalPos.distanceTo(about);
    // the limits only stop further travel, they never yank a camera that is already past them
    const nd = s < 1 ? Math.min(dist, Math.max(this.minDistance, dist * s)) : Math.max(dist, Math.min(this.maxDistance, dist * s));
    s = nd / Math.max(1e-6, dist);
    const P = about.clone().add(this.goalPos.clone().sub(about).multiplyScalar(s));
    const T = about.clone().add(this.goalTarget.clone().sub(about).multiplyScalar(s));
    if (P.y < 0.25) { const lift = 0.25 - P.y; P.y += lift; T.y += lift; }
    this.goalPos.copy(P); this.goalTarget.copy(T);
  }
  validPose(P, T) {
    const f = T.clone().sub(P).normalize();
    const elev = Math.asin(-f.y); // positive = looking down
    return elev > -0.12 && elev < this.maxElev && P.y > 0.2;
  }

  /** Smoothly frame a sphere (Unity/Maya "F"). With `clear`, picks a side where nothing blocks the view. */
  frame(center, radius, clear = false) {
    const dir = this.goalPos.clone().sub(this.goalTarget).normalize();
    if (dir.y < 0.25) { dir.y = 0.45; dir.normalize(); }
    const fov = THREE.MathUtils.degToRad(this.camera.fov);
    const fit = Math.min(fov, fov * this.camera.aspect);
    const dist = Math.min(this.maxDistance, Math.max(this.minDistance * 2, (radius / Math.sin(fit / 2)) * 1.05));
    if (clear && this.pickPoint) {
      const flat = Math.hypot(dir.x, dir.z) || 1e-6, base = Math.atan2(dir.z, dir.x);
      const room = (d) => {
        this.ray.set(center.clone().addScaledVector(d, Math.min(radius * 1.02, dist * 0.5)), d);
        const h = this.pickPoint(this.ray);
        return h ? h.distanceTo(center) - 0.15 : Infinity;
      };
      let best = null;
      for (const [turn, y] of [[0, dir.y], [0.6, dir.y], [-0.6, dir.y], [0, 0.12], [1.2, 0.2], [-1.2, 0.2], [2.1, 0.2], [-2.1, 0.2], [Math.PI, 0.2]]) {
        const d = new THREE.Vector3(Math.cos(base + turn) * flat, y, Math.sin(base + turn) * flat).normalize();
        const free = room(d);
        if (free >= dist) { best = { d, dist }; break; }
        if (!best || free > best.dist) best = { d, dist: free };
      }
      this.goalTarget.copy(center);
      this.goalPos.copy(center).addScaledVector(best.d, Math.max(this.minDistance, best.dist));
      if (this.goalPos.y < 0.12) this.goalPos.y = 0.12;
      return;
    }
    this.goalTarget.copy(center);
    this.goalPos.copy(center).addScaledVector(dir, dist);
  }
  /** Slide the view so it is centred on a point, keeping the angle and distance. */
  recenter(p) {
    const d = p.clone().sub(this.goalTarget);
    this.goalPos.add(d); this.goalTarget.add(d);
    if (this.goalPos.y < 0.25) this.goalPos.y = 0.25;
  }
  /** Snap-to-axis views (Blender numpad 1 / 3 / 7), animated. */
  view(axis) {
    const dist = this.goalPos.distanceTo(this.goalTarget);
    const dir = axis === 'front' ? new THREE.Vector3(0, 0.12, 1) : axis === 'right' ? new THREE.Vector3(1, 0.12, 0) : new THREE.Vector3(0.001, 1, 0.02);
    this.goalPos.copy(this.goalTarget).addScaledVector(dir.normalize(), dist);
  }

  /** Keyboard movement: WASD pans along the ground; Q/E lower/raise; with RMB held, WASD flies along the view. */
  keyMove(dt) {
    const k = this.keys;
    if (!(k.w || k.a || k.s || k.d || k.q || k.e)) return;
    const dist = this.goalPos.distanceTo(this.goalTarget);
    const speed = dt * Math.max(3, dist) * 0.9;
    const fwd = this.goalTarget.clone().sub(this.goalPos).normalize();
    const flying = this.drag && this.drag.button === 2;
    if (!flying) { fwd.y = 0; fwd.normalize(); }
    const right = new THREE.Vector3().crossVectors(fwd, new THREE.Vector3(0, 1, 0)).normalize();
    const mv = new THREE.Vector3();
    if (k.w) mv.add(fwd); if (k.s) mv.sub(fwd); if (k.d) mv.add(right); if (k.a) mv.sub(right);
    if (mv.lengthSq()) mv.normalize().multiplyScalar(speed);
    if (k.e) mv.y += speed * 0.7;
    if (k.q) mv.y -= speed * 0.7;
    if (this.goalPos.y + mv.y < 0.25) mv.y = 0.25 - this.goalPos.y;
    this.goalPos.add(mv); this.goalTarget.add(mv);

  }

  // ------------------------------------------------------------------ per frame
  update(dt = 1 / 60) {
    const cam = this.camera;
    // someone else moved the camera (fly-to, landing, walk): adopt it
    if (cam.position.distanceToSquared(this._lastPos) > 1e-8 || this.target.distanceToSquared(this._lastTarget) > 1e-8) {
      this.goalPos.copy(cam.position); this.goalTarget.copy(this.target);
    }
    const a = 1 - Math.exp(-this.damping * Math.min(dt, 0.1));
    cam.position.lerp(this.goalPos, a);
    this.target.lerp(this.goalTarget, a);
    cam.lookAt(this.target);
    this._lastPos.copy(cam.position); this._lastTarget.copy(this.target);
  }
  /** Jump straight to the goal (no glide). */
  snap() { this.camera.position.copy(this.goalPos); this.target.copy(this.goalTarget); this.camera.lookAt(this.target); this._lastPos.copy(this.camera.position); this._lastTarget.copy(this.target); }
}

function rotateAbout(v, pivot, axis, angle) {
  v.sub(pivot).applyAxisAngle(axis, angle).add(pivot);
}

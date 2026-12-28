import * as THREE from 'three';
import { IN } from './config.js';

/** Immediate-mode overlay: dimension lines, ghost boxes and DOM labels. Call begin() → add → end() each frame. */
export class Overlay {
  constructor(scene, labelRoot) {
    this.scene = scene;
    this.root = labelRoot;
    this.group = new THREE.Group();
    this.group.renderOrder = 10;
    scene.add(this.group);
    this.lineGeo = new THREE.BufferGeometry();
    this.lineMat = new THREE.LineBasicMaterial({ color: '#fff4e0', transparent: true, opacity: 0.95, depthTest: false, vertexColors: true });
    this.lines = new THREE.LineSegments(this.lineGeo, this.lineMat);
    this.lines.renderOrder = 20;
    this.lines.frustumCulled = false;
    this.group.add(this.lines);
    this.boxGeo = new THREE.BoxGeometry(1, 1, 1);
    this.edgeGeo = new THREE.EdgesGeometry(this.boxGeo);
    this.boxes = [];
    this.labels = [];
    this.pos = []; this.col = [];
    this.boxN = 0; this.labelN = 0;
    this.labelQueue = [];
  }

  /** Draw on ground turned by a frame (see layout.js) from here on; without one, in the world as it is. */
  at(f = null) { this.f = f && f.a ? f : null; return this; }
  place(p) { if (!this.f) return p; const [x, z] = this.f.out(p.x, p.z); return new THREE.Vector3(x, p.y, z); }

  begin() { this.f = null; this.pos.length = 0; this.col.length = 0; this.boxN = 0; this.labelQueue.length = 0; }

  line(a, b, color = '#fff4e0') {
    const c = new THREE.Color(color);
    a = this.place(a); b = this.place(b);
    this.pos.push(a.x * IN, a.y * IN, a.z * IN, b.x * IN, b.y * IN, b.z * IN);
    this.col.push(c.r, c.g, c.b, c.r, c.g, c.b);
  }

  /** Dimension line between a and b (inches), offset along `off`, with ticks and a centered label. */
  dim(a, b, text, off = new THREE.Vector3(), color = '#fff4e0') {
    const A = a.clone().add(off), B = b.clone().add(off);
    this.line(a, A, color); this.line(b, B, color); this.line(A, B, color);
    const dir = B.clone().sub(A).normalize();
    const n = Math.abs(dir.y) > 0.9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0);
    const t = new THREE.Vector3().crossVectors(dir, n).normalize().add(n).multiplyScalar(2.2);
    this.line(A.clone().sub(t), A.clone().add(t), color);
    this.line(B.clone().sub(t), B.clone().add(t), color);
    this.label(A.clone().add(B).multiplyScalar(0.5), text);
  }

  label(p, text, cls = '') { this.labelQueue.push({ p: this.place(p).clone(), text, cls }); }

  box(min, max, color = '#7fe0a0', opacity = 0.22, through = false) {
    let b = this.boxes[this.boxN];
    if (!b) {
      const mesh = new THREE.Mesh(this.boxGeo, new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false }));
      const edges = new THREE.LineSegments(this.edgeGeo, new THREE.LineBasicMaterial({ transparent: true, depthTest: false }));
      mesh.add(edges);
      mesh.renderOrder = 15;
      edges.renderOrder = 16;
      this.group.add(mesh);
      b = { mesh, edges };
      this.boxes.push(b);
    }
    this.boxN++;
    b.mesh.visible = true;
    b.mesh.position.copy(this.place(new THREE.Vector3((min.x + max.x) / 2, (min.y + max.y) / 2, (min.z + max.z) / 2))).multiplyScalar(IN);
    b.mesh.rotation.y = this.f ? this.f.a : 0;
    b.mesh.scale.set(Math.max(0.01, (max.x - min.x)) * IN, Math.max(0.01, (max.y - min.y)) * IN, Math.max(0.01, (max.z - min.z)) * IN);
    b.mesh.material.color.set(color);
    b.mesh.material.opacity = opacity;
    b.mesh.material.depthTest = !through; // through: also shows where something is in front
    b.edges.material.color.set(color);
    b.edges.material.opacity = Math.min(1, opacity * 3.2);
  }

  end(camera, w, h) {
    // Reuse one growable GPU buffer. Swapping in new BufferAttributes every frame leaked a WebGL buffer per frame.
    const len = this.pos.length;
    if (!this._cap || len > this._cap) {
      this._cap = Math.max(1026, Math.ceil(len * 1.5 / 3) * 3);
      this.lineGeo.dispose(); // frees the old GPU buffers
      this._posAttr = new THREE.BufferAttribute(new Float32Array(this._cap), 3).setUsage(THREE.DynamicDrawUsage);
      this._colAttr = new THREE.BufferAttribute(new Float32Array(this._cap), 3).setUsage(THREE.DynamicDrawUsage);
      this.lineGeo.setAttribute('position', this._posAttr);
      this.lineGeo.setAttribute('color', this._colAttr);
    }
    this._posAttr.array.set(this.pos); this._colAttr.array.set(this.col);
    this._posAttr.clearUpdateRanges(); this._posAttr.addUpdateRange(0, len); this._posAttr.needsUpdate = true;
    this._colAttr.clearUpdateRanges(); this._colAttr.addUpdateRange(0, len); this._colAttr.needsUpdate = true;
    this.lineGeo.setDrawRange(0, len / 3);
    this.lines.visible = len > 0;
    for (let i = this.boxN; i < this.boxes.length; i++) this.boxes[i].mesh.visible = false;
    const v = new THREE.Vector3();
    let n = 0;
    for (const q of this.labelQueue) {
      v.copy(q.p).multiplyScalar(IN).project(camera);
      if (v.z > 1 || v.z < -1) continue;
      let el = this.labels[n];
      if (!el) { el = document.createElement('div'); this.root.appendChild(el); this.labels.push(el); }
      el.className = 'dim-label ' + q.cls;
      if (el.textContent !== q.text) el.textContent = q.text;
      el.style.display = '';
      el.style.left = ((v.x * 0.5 + 0.5) * w).toFixed(1) + 'px';
      el.style.top = ((-v.y * 0.5 + 0.5) * h).toFixed(1) + 'px';
      n++;
    }
    for (let i = n; i < this.labels.length; i++) this.labels[i].style.display = 'none';
  }
}

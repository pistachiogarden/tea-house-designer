// Dev only: photographs every item in the add wheel and posts the pictures to a local server (see public/thumbs).
// In the running app's console: (await import('/src/dev/bakeThumbs.js')).bake('http://127.0.0.1:5199/')
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { IN } from '../config.js';
import { Design } from '../design.js';
import { createMaterials } from '../materials.js';
import { StructureBuilder } from '../builder.js';
import { ClothLayer } from '../cloth.js';
import { buildProp, buildString } from '../furniture.js';
import { CATALOG } from '../actions.js';

const S = 256;
export async function bake(url, only) {
  const r = new THREE.WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true });
  r.setSize(S, S); r.setClearColor(0, 0); r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 1.15; r.shadowMap.enabled = true;
  const M = createMaterials(r), env = new THREE.PMREMGenerator(r).fromScene(new RoomEnvironment(), 0.04).texture;
  const done = [];
  for (const c of CATALOG) for (const [id] of c.items) {
    if (only && id !== only) continue;
    const scene = new THREE.Scene(); scene.environment = env; scene.environmentIntensity = 0.75;
    const sun = new THREE.DirectionalLight('#fff0dc', 3); sun.position.set(4, 7, 5); scene.add(sun);
    const g = subject(id, M); scene.add(g); g.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(g), at = box.getCenter(new THREE.Vector3()), dir = new THREE.Vector3(0.62, 0.5, 1).normalize();
    const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.01, 100); cam.position.copy(at).addScaledVector(dir, 30); cam.lookAt(at); cam.updateMatrixWorld();
    let m = 0; const v = new THREE.Vector3(), inv = cam.matrixWorldInverse;
    for (let i = 0; i < 8; i++) { v.set(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z).applyMatrix4(inv); m = Math.max(m, Math.abs(v.x), Math.abs(v.y)); }
    m *= 1.04; cam.left = cam.bottom = -m; cam.right = cam.top = m; cam.updateProjectionMatrix();
    r.render(scene, cam); await new Promise((q) => setTimeout(q, 60)); r.render(scene, cam);
    const blob = await new Promise((q) => r.domElement.toBlob(q, 'image/webp', 0.9));
    await fetch(url + id, { method: 'POST', body: blob });
    done.push(id);
  }
  r.dispose();
  return done;
}
function subject(id, M) {
  const wrap = new THREE.Group(), structure = (edit) => {
    const d = new Design(); d.layout = 'classic'; d.span = 96; d.depth = 48;
    const cl = edit(d); const b = new StructureBuilder(d, M); b.rebuild(); wrap.add(b.group);
    if (cl) { const c = new ClothLayer(d, M); c.rebuild(true); wrap.add(c.group); if (cl === 'only') b.group.visible = false, wrap.remove(b.group); }
    return wrap;
  };
  const lv = (hole, deck = true) => ({ hole, deck, front: true, back: true });
  if (id === 'rack') return structure((d) => { d.addCell(0, 0, 144, [lv(0), lv(66)]); });
  if (id === 'shelf') return structure((d) => { d.addCell(0, 0, 96, [lv(16)]); });
  if (id === 'beams') return structure((d) => { d.addCell(0, 0, 96, [lv(16, false)]); });
  if (id === 'ply') { const b = new THREE.Group(); b.scale.setScalar(IN); for (let i = 0; i < 3; i++) { const m = new THREE.Mesh(new THREE.BoxGeometry(96, 2, 48), M.plyFace.clone()); m.material.onBeforeCompile = () => {}; m.material.customProgramCacheKey = () => 'thumb'; m.position.set(i * 2, i * 3.2, i * -1.5); m.geometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(m.geometry.attributes.position.count * 3).fill(1), 3)); b.add(m); } wrap.add(b); return wrap; }
  if (['wall', 'window', 'door', 'open'].includes(id)) return structure((d) => { d.addCell(0, 0, 96, [lv(0), lv(43)]); for (const k of [0, 1]) d.setPanel('z', 0, 1, k, 0, { type: id === 'wall' || k === 1 ? id : 'wall', side: 1, paint: 'natural' }); });
  if (['wrap', 'curtain', 'canopy'].includes(id)) return structure((d) => {
    d.layout = 'tea'; d.span = 144; d.addCell(0, 0, 144, [lv(0), lv(62)]);
    const add = (k, color, pattern, variant = 0) => d.cloths.set(k, { color, pattern, variant });
    if (id === 'wrap') add('w|1|0', '#c2453a', 2); if (id === 'curtain') add('c|0|0|1', '#2f8f8b', 1); if (id === 'canopy') add('n|0|0', '#e3b23c', 3);
    return id === 'wrap' ? true : 'only';
  });
  const color = { couch: '#c8873a', armchair: '#3f5d7a', stool: '#b9a58a', rug: '#8a4b3c', floorchair: '#6f7d4f', zafu: '#7b4f6e', mat: '#6f7d4f' }[id];
  const built = id === 'string' ? buildString(M, { id: 't', a: [0, 60, 0], b: [90, 60, 0], sag: 22 }) : buildProp(M, { id: 't', type: id === 'pump' ? 'jug' : id, x: 0, y: 0, z: 0, rot: 0, color, variant: id === 'pump' ? 1 : id === 'couch' ? 1 : id === 'stairs' ? 96 : 0 });
  const g = new THREE.Group(); g.scale.setScalar(IN); g.add(built.group); wrap.add(g);
  return wrap;
}

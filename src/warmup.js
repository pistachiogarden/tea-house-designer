import * as THREE from 'three';
import { Design } from './design.js';
import { StructureBuilder } from './builder.js';
import { buildTeaHouse } from './layout.js';
import { ClothLayer } from './cloth.js';
import { MuralLayer } from './mural.js';
import { buildProp, buildString, PROP_TYPES } from './furniture.js';
import { KINDS } from './site.js';

/**
 * Compile every shader behind the loading screen, so nothing stalls while landing or while the build assembles.
 *
 * Shaders are only reusable if they are compiled exactly as they will be drawn: the world renders into the
 * post-processing buffer (linear colour), the menu and the last pass straight to the screen (sRGB). Compiling for the
 * wrong target makes programs that are never used, and the real ones then freeze the first frame that needs them.
 */
export async function warmUp({ renderer, scene, camera, world, materials, decor, post, menu }) {
  // a throwaway sample of everything that can be built
  const sample = new THREE.Group();
  const design = new Design();
  buildTeaHouse(design);
  const structure = new StructureBuilder(design, materials);
  structure.rebuild();
  sample.add(structure.group);
  for (const k of ['w|0|0', 'c|0|4|1', 'n|0|0']) design.cloths.set(k, { color: '#c2453a', pattern: 2, variant: k[0] === 'c' ? 1 : 0 });
  const cloth = new ClothLayer(design, materials);
  cloth.rebuild(true);
  sample.add(cloth.group);
  design.murals.set([...structure.sheets.keys()][0] + '|1', [['#2f8a84', 3, [40, 40, 90, 90]]]);
  const mural = new MuralLayer(design, structure);
  mural.rebuild();
  sample.add(mural.group);
  const props = new THREE.Group();
  props.scale.copy(structure.group.scale);
  let n = 0;
  const add = (make) => { try { const p = make(); p.group.position.set((n++ % 6) * 90 - 220, 0, 200 + Math.floor(n / 6) * 90); props.add(p.group); } catch (e) { console.warn('warm-up skipped an item', e); } };
  for (const type of Object.keys(PROP_TYPES)) if (!KINDS[type]) add(() => buildProp(materials, { id: 'warm', type, x: 0, y: 0, z: 0, rot: 0, variant: 0, color: '#c8873a' }));
  add(() => buildProp(materials, { id: 'warm', type: 'jug', x: 0, y: 0, z: 0, rot: 0, variant: 1 }));
  add(() => buildString(materials, { id: 'warm', a: [0, 100, 0], b: [100, 100, 0] }));
  sample.add(props, new THREE.Sprite(decor.puffMat)); // and the landing dust
  sample.traverse((o) => { o.frustumCulled = false; });
  scene.add(sample);

  world.update(0.016, 0, camera); // sky light must exist first: it changes the shaders

  const quads = (list) => { const s = new THREE.Scene(), g = new THREE.PlaneGeometry(2, 2); for (const m of list) s.add(new THREE.Mesh(g, m)); return s; };
  const passMats = [...post.materials()], last = post.effectPass.fullscreenMaterial;
  const jobs = [];
  const compile = (target, s, cam) => { renderer.setRenderTarget(target); try { jobs.push(renderer.compileAsync(s, cam)); } catch (e) { console.warn('warm-up', e); } };
  const buffer = post.composer.inputBuffer;
  compile(null, menu.scene, menu.camera);
  compile(null, quads([last]), camera);
  compile(buffer, scene, camera);
  compile(buffer, quads(passMats.filter((m) => m !== last)), camera);
  renderer.setRenderTarget(null);
  await Promise.race([Promise.all(jobs), new Promise((r) => setTimeout(r, 12000))]);

  // one real frame each, unseen: shadow shaders, texture uploads and the driver's own first-draw work
  for (let i = 0; i < 2; i++) { post.update(world, camera, 1); post.render(0.016); }
  menu.render(0, 0);

  scene.remove(sample);
  cloth.group.traverse((o) => { if (o.isMesh) o.geometry.dispose(); });
  structure.group.traverse((o) => { if (o.isMesh) o.geometry.dispose(); });
}

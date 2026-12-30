import * as THREE from 'three';
import { CameraRig } from './camera.js';
import { buildTeaHouse, gapOf, isTea, pitchOf, bayAt, bandOf, plotAt, frameOf, lineZ, isRack, cellAtPoint } from './layout.js';
import { Walker } from './walk.js';
import { IN, POST } from './config.js';
import { Design, encodeDesign, decodeDesign, newId } from './design.js';
import { createMaterials, popUniforms } from './materials.js';
import { setMaxAnisotropy } from './textures.js';
import { StructureBuilder } from './builder.js';
import { Decor } from './decor.js';
import { ClothLayer } from './cloth.js';
import { MuralLayer } from './mural.js';
import { seeUniforms, seenThrough } from './seethrough.js';
import { World } from './world.js';
import { PostFX } from './post.js';
import { Overlay } from './overlay.js';
import { ToolController } from './tools.js';
import { UI } from './ui.js';
import { Wheel } from './wheel.js';
import { Creator } from './creator.js';
import { catalogWheel, cellOf } from './actions.js';
import { marsSite, isSite, KINDS, CHIBA, CENTER, OPEN_ZONE, kindName } from './site.js';
import { Compass } from './compass.js';
import { addBuilding, removeBuilding, canAdd, boxOf, parkTrailer, siteExtents, addAnnex, listBuildings, shapeOf, sizeName, middleOf, straightened, buildingAt, standHouses, namedBuildings, labelOf, setLabel, growAtCamp, contentsOf } from './buildings.js';
import { MenuScene } from './menu.js';
import { audio } from './audio.js';
import { Materials } from './bill.js';
import { Stages } from './stages.js';
import { pressCursors } from './cursor.js';
import { warmUp } from './warmup.js';
import { generate, GENERATOR_VERSION, ROOMS } from './generator.js';
import { specsMarkdown, specsCSV, download } from './exporter.js';
import { randomSeedString } from './rng.js';
import { redesignRoom, sizeTag } from './teaGenerator.js';
import { redesignAnnex, remakeAnnex, annexRoom } from './annex.js';
import { resizeBuilding } from './resize.js';
import { inAnnex, annexCells, annexHome, settleAnnex, keepDoor, placeSteps, raiseFloor } from './dock.js';

const $ = (s) => document.querySelector(s);
const nextFrame = () => new Promise((r) => requestAnimationFrame(() => r()));
const easeOutQuint = (k) => 1 - Math.pow(1 - k, 5);
const easeInOut = (k) => (k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2);

class App {
  async init() {
    pressCursors();
    this.audio = audio;
    const canvas = $('#view');
    const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', stencil: false, depth: true, preserveDrawingBuffer: false });
    renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
    renderer.setSize(innerWidth, innerHeight);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.NoToneMapping;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer = renderer;
    setMaxAnisotropy(renderer.capabilities.getMaxAnisotropy());

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(42, innerWidth / innerHeight, 0.1, 6000);
    this.camera.position.set(16, 11, 22);
    this.controls = new CameraRig(this.camera, canvas);
    this.controls.target.set(0, 1.5, 0);
    // plain left-drag rotates in every tool, unless something movable was pressed
    this.controls.leftOrbits = (e) => this.state === 'build' && !this.walk && !!this.tools && this.tools.leftOrbits(e);
    // zoom and orbit around the selected thing, or else the centre of the build
    this.controls.orbitPivot = () => {
      const b = this.tools && this.tools.selectedBox();
      return b ? b.getCenter(new THREE.Vector3()).multiplyScalar(IN) : this.buildCenter();
    };
    this.controls.pickPoint = (ray) => {
      if (!this.builder) return null;
      const hit = ray.intersectObjects(this.builder.pickables(), false).find((h) => !seenThrough(h, this.camera));
      return hit ? hit.point.clone() : null;
    };

    $('#loading-msg').textContent = 'Milling plywood…';
    await nextFrame();
    this.materials = createMaterials(renderer);
    $('#loading-msg').textContent = 'Dusting off Mars…';
    await nextFrame();

    const ticked = localStorage.getItem('mrd.rooms');
    this.settings = { plan: 'tea:any', rooms: new Set(ticked === null ? ['lounge', 'kitchen', 'desk', 'board', 'fabric'] : ticked.split(',').filter(Boolean)), height: 144, paint: 'brick', wallPaint: 'natural', fabric: '#c8873a', cloth: '#c2453a', clothPattern: 2, brush: '#2f8a84', brushSize: 3, chairStyle: 0, diningSize: 0, stairRise: 96, couchShape: 0, rugStyle: 0, snap: 6, seeThrough: false, grid: localStorage.getItem('mrd.grid') === '1', ring: localStorage.getItem('mrd.ring') !== '0', zone: localStorage.getItem('mrd.zone') !== '0' };
    this.design = new Design();
    this.version = 0;
    this.modified = false;
    this.world = new World(renderer, this.scene, this.materials);
    this.builder = new StructureBuilder(this.design, this.materials);
    this.scene.add(this.builder.group);
    this.decor = new Decor(this.scene, this.design, this.materials);
    this.cloth = new ClothLayer(this.design, this.materials);
    this.mural = new MuralLayer(this.design, this.builder);
    this.scene.add(this.cloth.group, this.mural.group);
    this.overlay = new Overlay(this.scene, $('#labels'));
    this.post = new PostFX(renderer, this.scene, this.camera);
    this.tools = new ToolController(this);
    this.timePlaying = false; // the time stays where it is set
    this.timeSpeed = 1;
    this.ui = new UI(this);
    this.compass = new Compass(this);
    this.wheel = new Wheel(this);
    this.creator = new Creator(this);
    this.stages = new Stages(this);
    this.bill = new Materials(this); // not `materials`: those are the surfaces everything is made with
    this.menu = new MenuScene(renderer);
    this.grid = this.makeGrid();
    this.walk = null;
    this.keys = { shift: false };
    this.state = 'loading';
    this.fx = { canvas: $('#fx-canvas'), streaks: [], mode: null, heat: 0, flash: 0 };
    this.fx.ctx = this.fx.canvas.getContext('2d');

    this.design.onChange((kind) => { if (kind === 'load') this.afterLoad(); });
    this.bindInput();
    this.bindMenu();
    this.selectTool('look', true);
    this.setTime(12);
    this.builder.rebuild();
    this.decor.rebuild();
    this.ui.refreshStats();
    this.setQuality('high');

    $('#loading-msg').textContent = 'Warming up the sun…';
    await nextFrame();
    try { await warmUp({ renderer, scene: this.scene, camera: this.camera, world: this.world, materials: this.materials, decor: this.decor, post: this.post, menu: this.menu }); }
    catch (e) { console.warn('warm-up failed; the first landing may stutter', e); }

    window.addEventListener('resize', () => this.resize());
    this.resize(); // the window may have changed size while loading
    this.clock = new THREE.Clock();
    this.t = 0;
    this.renderer.setAnimationLoop(() => this.frame());
    $('#loading').classList.add('done');
    document.body.classList.add('in-menu');
    this.state = 'title';
    $('#title-screen').classList.remove('hidden');
  }

  // ------------------------------------------------------------------ menu flow
  bindMenu() {
    $('#ts-begin').onclick = async () => {
      await audio.unlock();
      audio.startMusic(5);
      audio.play('confirm', { volume: 0.5 });
      $('#title-screen').classList.add('hidden');
      this.showMenu();
    };
    const hoverSfx = (el) => el.addEventListener('mouseenter', () => audio.play('hover', { volume: 0.22 }));
    document.querySelectorAll('.menu-btn').forEach(hoverSfx);
    $('#m-create').onclick = () => {
      audio.play('confirm', { volume: 0.6 });
      const seed = randomSeedString();
      this.startDive(() => this.createEmpty(seed));
    };
    $('#m-mars').onclick = () => { audio.play('confirm', { volume: 0.6 }); const seed = randomSeedString(); this.startDive(() => this.createMars(seed)); };
    $('#m-load').onclick = () => {
      $('#m-load-panel').classList.toggle('hidden');
      if (!$('#m-seed').value) $('#m-seed').value = randomSeedString();
      this.ui.renderSaves($('#m-saves'));
      // in the menu, loading a save also dives
      audio.play('open', { volume: 0.5 });
    };
    $('#m-plan').onchange = (e) => { this.settings.plan = e.target.value; this.ui.refreshSeed(); audio.play('toggle', { volume: 0.4 }); };
    $('#m-dice').onclick = () => { $('#m-seed').value = randomSeedString(); audio.play('click', { volume: 0.5 }); };
    $('#m-seed').onkeydown = (e) => { e.stopPropagation(); if (e.key === 'Enter') $('#m-land').click(); };
    $('#m-land').onclick = () => {
      const seed = $('#m-seed').value.trim();
      if (!seed) return;
      audio.play('confirm', { volume: 0.6 });
      const mars = $('#m-where').value === 'mars';
      this.startDive(() => this.generateSeed(seed, { deferReveal: true, mars }));
    };
    $('#m-paste').onclick = async () => {
      let code = '';
      try { code = await navigator.clipboard.readText(); } catch (e) { /* not allowed: ask for it */ }
      if (!/MRD1\./.test(code)) code = prompt('Paste a share code (it starts with MRD1.)');
      if (code) this.openShared(code);
    };
    $('#m-continue').onclick = () => {
      const a = localStorage.getItem('mrd.autosave');
      if (!a) return;
      audio.play('confirm', { volume: 0.6 });
      const { json, modified } = JSON.parse(a);
      this.startDive(() => {
        this.loadJSON(json, modified);
        // the Mesa is new: park it once in a design from before it existed. Taken away, it stays away.
        if (!this.design.site && !localStorage.getItem('mrd.mesa') && parkTrailer(this.design)) this.afterLoad();
        // the same for the 12 × 24 structure, beside a lone 24 × 24
        const all = listBuildings(this.design), s = all.length === 1 && shapeOf(this.design, all[0]);
        if (!this.design.site && !localStorage.getItem('mrd.annex') && s && s.w === 2 && s.len === 24 && addAnnex(this.design)) this.afterLoad();
        try { localStorage.setItem('mrd.mesa', '1'); localStorage.setItem('mrd.annex', '1'); } catch (e) { /* private mode */ }
      });
    };
  }

  showMenu() {
    this.state = 'menu';
    document.body.classList.add('in-menu');
    $('#menu').classList.remove('hidden', 'leaving');
    const a = localStorage.getItem('mrd.autosave');
    $('#m-continue').classList.toggle('hidden', !a);
    if (a) { try { const d = JSON.parse(a); $('#m-continue-sub').textContent = `${/"w":"mars"/.test(d.json) ? 'Mars' : 'empty site'} · seed ${d.seed || '—'}${d.modified ? ' · edited' : ''} · ${new Date(d.time).toLocaleDateString()}`; } catch (e) { /* ignore */ } }
  }

  startDive(onSwap) {
    if (this.state !== 'menu') return;
    this.state = 'dive';
    this._lockedSwap = onSwap;
    $('#menu').classList.add('leaving');
    $('#m-load-panel').classList.add('hidden');
    audio.duckMusic(0.55, 1.5);
    audio.muffleMusic(true, 2.2);
    if (audio.entry) audio.entry.begin();
    this.fx.mode = 'warp';
    this.fx.streaks = [];
    this.menu.dive((k) => {
      if (audio.entry) audio.entry.progress(k);
      this.fx.heat = Math.max(0, (k - 0.45) / 0.55);
      this.fx.flash = Math.max(0, (k - 0.8) / 0.2);
      this.fx.speed = 0.3 + k * k * 3.5;
      if (k >= 1 && this.state === 'dive') this.swapToSurface();
    });
  }

  swapToSurface() {
    this.state = 'landing';
    if (audio.entry) audio.entry.break(); // on the flash, before the scene swap can hitch
    audio.muffleMusic(false, 5);
    $('#menu').classList.add('hidden');
    document.body.classList.remove('in-menu');
    document.body.classList.add('landing');
    this.timeTween = null; this.setTime(12); // every visit starts at noon
    if (this._lockedSwap) this._lockedSwap();
    // the ground is bare on the way down; the build assembles itself once we have landed
    if (this.pendingReveal) this.showBuild(false);
    this._lockedSwap = null;
    // camera descends from high above the site
    const T = this.focusPoint();
    this.landing = {
      t: 0, dur: 4.2,
      from: T.clone().add(this.design.site ? new THREE.Vector3(0, 420, 60) : new THREE.Vector3(60, 340, 210)),
      to: T.clone().add(this.viewOffset()),
      lookFrom: T.clone().add(new THREE.Vector3(0, 0, -120)), lookTo: T.clone(),
    };
    this.controls.enabled = false;
    this.fx.mode = 'fall';
    this.fx.streaks = [];
    audio.loop('wind', 0.2, 5).then((w) => { this.wind = w; });
  }

  finishLanding() {
    this.state = 'build';
    this.landing = null;
    this.controls.enabled = true;
    this.controls.target.copy(this.focusPoint());
    document.body.classList.remove('landing');
    this.fx.mode = null;
    this.fx.flash = 0; this.fx.heat = 0;
    if (audio.entry) audio.entry.touchdown();
    audio.unduckMusic(4);
    this.decor.puff(this.focusPoint().setY(0.1), 26, '#c98a62', 3.2);
    if (this.pendingReveal) { this.pendingReveal = false; this.reveal(); }
    if (this.design.site && !this.modified) {
      setTimeout(() => this.toast('Mars as it stands. Click open ground to build, or a floor in Chiba to furnish it.'), 600);
    } else if (isTea(this.design) && !this.modified) {
      setTimeout(() => this.toast('Click a floor, a wall, a rack or the ground to add things there.'), 600);
    } else if (!this.design.cells.size) {
      setTimeout(() => this.toast('Welcome to Mars. Click the ground to build.'), 600);
    }
  }

  backToMenu() {
    this.creator.close(true); this.wheel.close(true); this.selectTool('look', true);
    if (this.walk) this.exitWalk();
    this.autosave();
    this.fx.flash = 1;
    this.state = 'menu-return';
    if (audio.entry) audio.entry.rise(1.6);
    if (this.wind) { this.wind.set(0, 1.5); const w = this.wind; setTimeout(() => w.src.stop(), 1600); this.wind = null; }
    setTimeout(() => {
      this.menu.reset();
      this.showMenu();
      this.returning = 1;
    }, 400);
  }

  // ------------------------------------------------------------------ design lifecycle
  focusPoint() {
    const e = siteExtents(this.design);
    if (!e) return new THREE.Vector3(0, 1.2, 0);
    return new THREE.Vector3((e.x0 + e.x1) / 2 * IN, Math.min(e.h * 0.35, 60) * IN, (e.z0 + e.z1) / 2 * IN);
  }
  viewOffset() {
    const e = siteExtents(this.design);
    let r = 8;
    if (e) r = Math.max(8, (e.x1 - e.x0 + e.z1 - e.z0) * IN * 0.9);
    if (this.design.site) return new THREE.Vector3(0, r * 0.46, r * 0.5); // facing north
    return new THREE.Vector3(r * 0.75, r * 0.6, r * 1.05);
  }
  randomSeed() { return randomSeedString(); }

  /** Open ground: nothing stands there yet. */
  createEmpty(seed) {
    const d = this.design;
    buildTeaHouse(d); d.clear(); // for its rack sizes only
    d.site = ''; d.seed = seed; d.plan = 'empty'; d.name = '';
    d.undoStack.length = 0;
    this.layGround(seed);
    this.modified = false; this.pendingReveal = false;
    try { localStorage.setItem('mrd.mesa', '1'); localStorage.setItem('mrd.annex', '1'); } catch (e) { /* private mode */ } // nothing is to be added later either
    d.emit('load');
  }
  /** Projects used to start as two frames, 24 × 24 and 12 × 24, with the Mesa beside them. */
  createTeaHouse(seed) {
    this.design.site = '';
    buildTeaHouse(this.design);
    parkTrailer(this.design);
    addAnnex(this.design);
    this.pendingReveal = true;
    this.design.seed = seed; this.design.plan = 'frame'; this.design.name = '';
    this.design.undoStack.length = 0;
    this.layGround(seed);
    this.modified = false;
    this.design.emit('load');
  }
  /** Or on top of what stands at Mars right now, see site.js. */
  createMars(seed = 'mars', grow = '') {
    const d = this.design;
    buildTeaHouse(d); // for its rack sizes only
    this.layCamp();
    d.seed = seed; d.plan = grow || 'mars'; d.name = '';
    const arch = grow && growAtCamp(d, seed, grow);
    if (!grow) d.undoStack.length = 0;
    this.layGround(seed);
    this.modified = false; this.pendingReveal = false;
    d.emit('load');
    return arch;
  }
  layCamp() {
    const d = this.design, { props, strings } = marsSite();
    d.clear();
    d.site = 'mars'; d.props = props.map((p) => ({ id: newId(), ...p })); d.strings = strings.map((s) => ({ id: newId(), ...s }));
    d.layout = 'tea'; d.span = 144; d.depth = 48;
    standHouses(d);
  }
  /** The ground of the site: level and clear of rocks where the real camp is. */
  layGround(seed) {
    const w = this.world, R = (CENTER.r + 20) * IN, near = [CHIBA, ...this.design.props.filter((p) => p.type === 'workshop').map((p) => [p.x, p.z])];
    w.site = this.design.site ? (x, z) => Math.hypot(x - CENTER.x * IN, z - CENTER.z * IN) < R || near.some(([a, b], i) => Math.abs(x / IN - a) < (i ? 300 : 860) && Math.abs(z / IN - b) < (i ? 300 : 440)) : null;
    w.setSiteSeed(seed);
  }
  /** The chosen layout plus the ticked rooms, e.g. 'tea:four+kitchen,desk'. */
  fullPlan() { const { plan, rooms } = this.settings; return plan.startsWith('tea:') ? `${plan}+${ROOMS.map((r) => r[0]).filter((r) => rooms.has(r)).join(',')}` : plan; }
  clearAll() {
    if (!this.design.cells.size && !this.design.props.length) return;
    const camp = this.design.site;
    this.design.checkpoint(); if (camp) this.layCamp(); else this.design.clear(); this.tools.selected = null; this.edited('clear');
    this.selectTool('look', true);
    if (camp) { this.toast('Mars is back as it stands. Ctrl+Z brings your build back'); audio.play('remove', { volume: 0.5 }); return; }
    this.toast('Cleared everything. Click the ground to build, or Ctrl+Z to bring it back'); audio.play('remove', { volume: 0.5 });
  }
  /** Keep the building, take out everything in it. */
  emptyRooms() {
    const d = this.design;
    const theirs = (x, z) => d.site && !cellAtPoint(d, x, z); // the camp's own things
    const stay = d.props.filter((p) => isSite(p) || theirs(p.x, p.z)), lights = d.strings.filter((s) => theirs(s.a[0], s.a[2]));
    if (d.props.length === stay.length && d.strings.length === lights.length && !d.cloths.size) return;
    d.checkpoint(); d.props = stay; d.strings = lights; d.cloths.clear(); this.tools.selected = null; this.edited('clear');
    this.toast('Emptied the rooms. Ctrl+Z brings it back'); audio.play('remove', { volume: 0.5 });
  }
  /** Build a seed. `plan` is what to make: a tea house layout or a random building (see PLANS in generator.js). */
  generateSeed(seed, { deferReveal = false, plan = this.fullPlan(), mars = !!this.design.site } = {}) {
    if (this.state === 'build' && (this.design.cells.size || this.design.site)) this.design.checkpoint();
    if (mars) {
      const { rooms } = this.settings, arch = this.createMars(seed, plan.startsWith('tea:') ? plan : `tea:any+${[...rooms].join(',')}`);
      this.toast(`${seed}: ${arch || 'the camp as it stands'}`);
      audio.play('confirm', { volume: 0.5 });
      return;
    }
    this.design.name = ''; this.design.site = '';
    const arch = generate(this.design, seed, plan); // emits 'load'
    if (parkTrailer(this.design)) this.afterLoad();
    this.layGround(seed);
    this.modified = false;
    this.pendingReveal = deferReveal;
    if (!deferReveal) this.reveal();
    this.toast(`${seed}: ${arch}`);
    audio.play('confirm', { volume: 0.5 });
  }
  loadJSON(json, modified) {
    this.design.load(json);
    this.layGround(this.design.seed || 'mars');
    this.modified = !!modified;
    this.pendingReveal = !this.design.site;
  }
  afterLoad() {
    this.version++;
    if (!!this.world.site !== !!this.design.site) this.layGround(this.design.seed || 'mars'); // also when undo crosses over
    this.builder.rebuild();
    this.decor.skipPop = true;
    this.decor.rebuild();
    this.decor.skipPop = false;
    this.cloth.rebuild(true);
    this.mural.rebuild();
    this.ui.refreshStats();
    this.fitShadows();
    this.autosave();
  }
  /** Cascade the whole build in, Tiny Glade style. */
  showBuild(on) {
    this.builder.group.visible = on;
    this.decor.group.visible = on;
    this.decor.halos.visible = on;
    this.cloth.group.visible = on;
    this.mural.visible = on;
  }
  /** With `at`, only what was just added arrives, spreading out from there. */
  reveal(at = null) {
    this.showBuild(true);
    const from = popUniforms.uNow.value, had = at && new Set([...this.decor.items.keys(), ...this.cloth.items.keys()]);
    this.builder.rebuild({ cascade: at || true });
    if (at) { this.decor.rebuild(); this.cloth.rebuild(); }
    const now = performance.now() / 1000;
    const end = this.builder.lastCascadeEnd - popUniforms.uNow.value;
    let k = 0;
    for (const [id, it] of this.decor.items) if ((!had || !had.has(id)) && !(this.design.site && !had)) it.born = now + Math.max(0.3, end) + 0.2 + (k++) * 0.04;
    if (!had) this.mural.showAt = now + Math.max(0.3, end) + 0.3; // once the walls stand
    this.cloth.reveal(now + Math.max(0.3, end) + 0.5 + k * 0.04, had);
    // sounds land on the animation's real beats: steel clinks as uprights/beams arrive, wood thunks as roofs land
    const t0 = popUniforms.uNow.value;
    const beat = { post: 0.35, frame: 0.3, beam: 0.25, deck: 0.29, panel: 0.62 };
    let evs = [];
    for (const [key, b] of this.builder.births) {
      const kind = key.slice(0, key.indexOf(':'));
      if (kind === 'frame' || b < from) continue;
      evs.push([b - t0 + (beat[kind] || 0.3), kind]);
    }
    evs.sort((p, q) => p[0] - q[0]);
    if (evs.length > 48) { const step = evs.length / 48; evs = Array.from({ length: 48 }, (_, i) => evs[Math.floor(i * step)]); }
    // pops climb a pentatonic scale as the frame goes up, so a whole build plays like a little tune
    const SCALE = [0, 2, 4, 7, 9, 12, 14], pops = evs.filter((e) => e[1] !== 'deck' && e[1] !== 'panel').length;
    let np = 0;
    for (const [at, kind] of evs) {
      const wood = kind === 'deck' || kind === 'panel';
      let o = { volume: kind === 'deck' ? 0.34 : 0.2, pitch: 0.16, throttle: 0, hall: 0.3 };
      if (!wood) {
        const step = Math.floor((np++ / Math.max(1, pops)) * 5) + Math.floor(Math.random() * 3);
        o = { volume: 0.2, pitch: 0.01, rate: 0.62 * Math.pow(2, SCALE[Math.min(6, step)] / 12), throttle: 0, hall: 0.12 };
      }
      setTimeout(() => audio.play(wood ? 'wood' : 'pop', o), Math.max(0, at) * 1000);
    }
  }
  edited(kind, opts = {}) {
    if ((kind === 'wall' || kind === 'bays' || kind === 'beam') && annexCells(this.design).length) {
      if (keepDoor(this.design)) this.toast(`The ${labelOf(this.design, annexCells(this.design))} always keeps a door to the outside`);
      placeSteps(this.design);
    }
    this.version++;
    if (kind !== 'mural') { // brush strokes leave the building alone
      this.builder.noPop = !!opts.noPop;
      this.builder.rebuild();
      this.builder.noPop = false;
      this.decor.rebuild();
      this.cloth.rebuild();
    }
    this.mural.rebuild();
    if (!opts.light) this.ui.refreshStats();
    if (!this.modified) { this.modified = true; this.ui.refreshSeed(); }
    this.fitShadows();
    clearTimeout(this._saveT);
    this._saveT = setTimeout(() => this.autosave(), 1200);
  }
  setGrid(on) {
    this.settings.grid = !!on;
    try { localStorage.setItem('mrd.grid', on ? '1' : '0'); } catch (e) { /* private mode */ }
    this.ui.syncGrid();
    audio.play('toggle', { volume: 0.4 });
  }
  /** The marks on the ground at Mars: 'ring' is the compass circle, 'zone' the open quadrant. */
  setMark(which, on) {
    this.settings[which] = !!on;
    try { localStorage.setItem('mrd.' + which, on ? '1' : '0'); } catch (e) { /* private mode */ }
    this.ui.syncGrid();
    audio.play('toggle', { volume: 0.4 });
  }
  /** Look into the building through its roof and near walls. */
  setSeeThrough(on) {
    this.settings.seeThrough = !!on;

    this.ui.syncGrid();
    audio.play('toggle', { volume: 0.4 });
  }
  fitShadows() {
    const e = siteExtents(this.design);
    if (!e) { this.world.fitShadow(new THREE.Vector3(), 14); return; }
    const c = new THREE.Vector3((e.x0 + e.x1) / 2 * IN, 0, (e.z0 + e.z1) / 2 * IN);
    if (this.design.site) { this.world.fitShadow(c, Math.max(66, Math.hypot(e.x1 - e.x0, e.z1 - e.z0) * IN * 0.5 + 6)); return; }
    const r = Math.hypot(e.x1 - e.x0, e.z1 - e.z0) * IN * 0.5 + e.h * IN + 8;
    this.world.fitShadow(c, r);
  }
  undo() { if (this.tools.moving) { this.selectTool('look'); return; } if (this.design.undo()) { this.toast('Undone'); audio.play('close', { volume: 0.4 }); } }
  redo() { if (this.tools.moving) { this.selectTool('look'); return; } if (this.design.redo()) { this.toast('Redone'); audio.play('open', { volume: 0.4 }); } }

  // ------------------------------------------------------------------ saves
  loadSaves() { try { return JSON.parse(localStorage.getItem('mrd.saves') || '[]'); } catch (e) { return []; } }
  autosave() {
    if (this.state === 'title' || this.state === 'loading') return;
    try { localStorage.setItem('mrd.autosave', JSON.stringify({ json: this.design.serialize(), seed: this.design.seed, modified: this.modified, time: Date.now() })); } catch (e) { /* quota */ }
  }
  thumbnail() {
    this.post.render(0);
    const src = this.renderer.domElement;
    const c = document.createElement('canvas');
    c.width = 168; c.height = 112;
    const ctx = c.getContext('2d');
    const ar = src.width / src.height, tr = c.width / c.height;
    let sw = src.width, sh = src.height, sx = 0, sy = 0;
    if (ar > tr) { sw = sh * tr; sx = (src.width - sw) / 2; } else { sh = sw / tr; sy = (src.height - sh) / 2; }
    ctx.drawImage(src, sx, sy, sw, sh, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', 0.7);
  }
  /** Saving under a name you already used replaces that save. */
  saveSlot(name = '') {
    this.design.name = name;
    const saves = this.loadSaves().filter((s) => !name || s.name !== name);
    name = name || this.design.seed || 'Untitled';
    saves.unshift({ id: Date.now().toString(36), name, seed: this.design.seed, plan: this.design.plan, modified: this.modified, json: this.design.serialize(), time: Date.now(), thumb: this.thumbnail() });
    try { localStorage.setItem('mrd.saves', JSON.stringify(saves.slice(0, 40))); } catch (e) { this.toast('Storage is full. Delete an old save first.'); return; }
    this.toast(`Saved as “${name}” on this computer`);
    this.ui.refreshSeed();
    audio.play('confirm', { volume: 0.5 });
    this.ui.renderSaves();
  }
  loadSlot(s) {
    const apply = () => {
      if (s.json) { this.loadJSON(s.json, s.modified !== false); this.reveal(); this.pendingReveal = false; }
      else if (s.plan === 'mars') this.createMars();
      else if (s.plan === 'frame') { this.createTeaHouse(s.seed); this.reveal(); this.pendingReveal = false; }
      else this.generateSeed(s.seed, { plan: s.plan || 'random', mars: false }); // seeds saved before layouts existed were random buildings
    };
    if (this.state === 'menu') this.startDive(() => { if (s.json) this.loadJSON(s.json, s.modified !== false); else if (s.plan === 'mars') this.createMars(); else if (s.plan === 'frame') this.createTeaHouse(s.seed); else this.generateSeed(s.seed, { deferReveal: true, plan: s.plan || 'random', mars: false }); });
    else { apply(); this.flyTo(); }
  }
  deleteSlot(id) { localStorage.setItem('mrd.saves', JSON.stringify(this.loadSaves().filter((s) => s.id !== id))); audio.play('remove', { volume: 0.4 }); }

  /** Unity/Maya "F": frame the selection, or whatever is under the cursor, or else the whole build. */
  focusSelection() {
    const b = this.tools.focusBox();
    if (!b) return this.frameBuild();
    const c = b.getCenter(new THREE.Vector3());
    if (b.f) [c.x, c.z] = b.f.out(c.x, c.z);
    c.multiplyScalar(IN);
    this.camFly = null;
    this.focused = true;
    this.controls.frame(c, Math.max(0.25, b.getSize(new THREE.Vector3()).length() * 0.5 * IN), true);
    audio.play('swish', { volume: 0.18, pitch: 0.1 });
  }
  buildCenter() {
    const e = this.design && this.design.extents();
    return e ? new THREE.Vector3((e.x0 + e.x1) / 2 * IN, e.h * 0.4 * IN, (e.z0 + e.z1) / 2 * IN) : null;
  }
  /** Clicked off everything: back to the centre of the build (pulling out again if we were zoomed in on an item). */
  releaseFocus() {
    const c = this.buildCenter();
    this.camFly = null;
    if (this.focused) { this.focused = false; this.frameBuild(); } else if (c && !this.design.site) this.controls.recenter(c);
  }
  /** Glide to frame the whole build. */
  frameBuild() {
    const e = siteExtents(this.design);
    if (!e) { this.controls.frame(new THREE.Vector3(0, 1, 0), 6); return; }
    const sx = (e.x1 - e.x0) * IN, sz = (e.z1 - e.z0) * IN, sy = e.h * IN;
    const c = new THREE.Vector3((e.x0 + e.x1) / 2 * IN, sy * 0.4, (e.z0 + e.z1) / 2 * IN);
    this.controls.frame(c, Math.hypot(sx, sy, sz) * 0.5 + 1);
    audio.play('swish', { volume: 0.18, pitch: 0.1 });
  }
  flyTo() {
    const T = this.focusPoint();
    this.camFly = { t: 0, dur: 1.4, fromP: this.camera.position.clone(), fromT: this.controls.target.clone(), toP: T.clone().add(this.viewOffset()), toT: T };
  }

  /** A share code or file from someone else: their exact build, edits and name included. A plain word is a seed. */
  async openShared(text) {
    text = String(text).trim();
    const m = /MRD1\.[A-Za-z0-9_-]+/.exec(text);
    let json = null;
    try { if (m) json = await decodeDesign(m[0]); else if (text.startsWith('{')) { const q = JSON.parse(text); json = JSON.stringify(q.design || q); } if (json && !Array.isArray(JSON.parse(json).c)) throw new Error('not a design'); } catch (e) { json = null; if (m || text.startsWith('{')) { this.toast('That code is incomplete or damaged. Copy the whole text and try again.'); audio.play('error', { volume: 0.4 }); return false; } }
    if (!json) {
      if (!text || text.length > 40 || /[\n{}<>]/.test(text)) { this.toast('That is not a share code or a seed.'); audio.play('error', { volume: 0.4 }); return false; }
      if (this.state === 'menu') this.startDive(() => this.generateSeed(text, { deferReveal: true, mars: $('#m-where').value === 'mars' })); else { this.generateSeed(text); this.flyTo(); }
      return true;
    }
    if (this.state === 'menu') this.startDive(() => this.loadJSON(json, true));
    else { this.design.checkpoint(); this.selectTool('look', true); this.tools.selected = null; this.loadJSON(json, true); this.reveal(); this.pendingReveal = false; this.flyTo(); this.toast(`Opened “${this.design.name || this.design.seed || 'shared build'}”`); audio.play('confirm', { volume: 0.5 }); }
    return true;
  }
  async exportAs(kind) {
    const d = this.design;
    const base = (d.name || d.seed || 'mars-build').replace(/[^a-z0-9-]+/gi, '-');
    if (kind === 'open') { $('#open-file').click(); return; }
    audio.play('confirm', { volume: 0.45 });
    if (kind === 'md') download(base + '-specs.md', specsMarkdown(d, { modified: this.modified, code: await encodeDesign(d) }), 'text/markdown');
    if (kind === 'csv') download(base + '-bom.csv', specsCSV(d), 'text/csv');
    if (kind === 'json') download(base + '.json', JSON.stringify({ generator: GENERATOR_VERSION, modified: this.modified, design: d.toData() }, null, 2), 'application/json');
    if (kind === 'png') { this.post.render(0); this.renderer.domElement.toBlob((b) => download(base + '.png', b)); }
    if (kind === 'file') {
      download(base + '.txt', `${d.name || d.seed || 'Mars build'}\n\nOpen this in Tea House Designer: click Paste code at the top left and paste this whole text, or use Settings > Share and export > Open a share file.\n\n${await encodeDesign(d)}\n`, 'text/plain');
      this.toast('Share file saved to your downloads. Send it to anyone.');
    }
    if (kind === 'code') {
      const code = await encodeDesign(d);
      try { await navigator.clipboard.writeText(code); this.toast('Share code copied. Paste it into a message; they click Paste code.'); } catch (e) { prompt('Copy this share code:', code); }
    }
    if (kind === 'import') {
      const code = prompt('Paste a design code (MRD1.…)');
      if (!code) return;
      try { const json = await decodeDesign(code); this.design.checkpoint(); this.loadJSON(json, true); this.reveal(); this.pendingReveal = false; this.flyTo(); }
      catch (e) { this.toast('That design code could not be read.'); audio.play('error'); }
    }
  }

  saveRooms() { try { localStorage.setItem('mrd.rooms', [...this.settings.rooms].join(',')); } catch (e) { /* private mode */ } }
  cellOf(t) { return cellOf(this, t); }
  /** A generated building at a spot, next to whatever stands there already (or instead of one building). */
  createBuilding({ w, len, layout, seed, spot, replace, still = false }) {
    const d = this.design, plan = `tea:${layout}${sizeTag(w, len)}+${ROOMS.map((r) => r[0]).filter((r) => this.settings.rooms.has(r)).join(',')}`;
    if (d.cells.size || d.props.length) d.checkpoint();
    this.tools.selected = null;
    if (!canAdd(d)) d.clear();
    const label = replace ? labelOf(d, replace) : '';
    const joined = replace && inAnnex(d, replace[0]) && { hole: Math.max(...replace.map((c) => (c.levels.find((l) => d.isFloor(c, l)) || { hole: 0 }).hole)) };
    if (replace) removeBuilding(d, replace);
    const first = !d.cells.size, { name, cells } = addBuilding(d, seed, plan, spot);
    setLabel(d, cells, label);
    if (joined) { // at the Mesa: the floor goes back to the height it had, and the way in stays clear
      if (joined.hole > 6) raiseFloor(d, cells, joined.hole, contentsOf(d, cells));
      const [hx, hz] = annexHome(d.props.find((p) => p.type === 'trailer'));
      d.props = d.props.filter((p) => isSite(p) || Math.hypot(p.x - hx, p.z - hz) > 62 || p.y < 1 || !buildingAt(d, cells[0].i, cells[0].j).includes(cellAtPoint(d, p.x, p.z)));
      settleAnnex(d);
    }
    if (first) { d.seed = seed; d.plan = plan; }
    const b = boxOf(d, cells), { x: cx, z: cz } = middleOf(b);
    this.version++;
    this.reveal({ x: cx, z: cz });
    this.mural.rebuild();
    this.modified = true;
    this.ui.refreshStats(); this.fitShadows();
    clearTimeout(this._saveT); this._saveT = setTimeout(() => this.autosave(), 1200);
    this.camFly = null;
    if (!still) this.controls.frame(new THREE.Vector3(cx * IN, 1.6, cz * IN), Math.hypot(b.x1 - b.x0, 144, b.z1 - b.z0) * 0.5 * IN + 0.6);
    this.decor.puff(new THREE.Vector3(cx * IN, 0.1, cz * IN), 14, '#c98a62', 2.6);
    this.toast(name[0].toUpperCase() + name.slice(1));
    audio.play('confirm', { volume: 0.5 });
    return cells;
  }
  /** Another size for a building that stands; what is in it stays. Returns its bays, or null when there is no room. */
  resizeBuilding(cells, w, len) {
    const d = this.design;
    if (inAnnex(d, cells[0]) && !shapeOf(d, cells)) return this.redesignAnnex(this.randomSeed(), this.creator.annexPlan, [w, len]);
    d.checkpoint();
    const done = resizeBuilding(d, cells, w, len);
    if (!done) { d.undoStack.pop(); this.toast(`No room for ${sizeName(w, len)} here.${inAnnex(d, cells[0]) ? ' Something stands in the way.' : ' Move the building first.'}`); audio.play('error', { volume: 0.4 }); return null; }
    this.tools.selected = null;
    this.version++;
    const at = middleOf(boxOf(d, done.cells));
    this.edited('bays', { noCheckpoint: true });
    this.decor.puff(new THREE.Vector3(at.x * IN, 0.1, at.z * IN), 14, '#c98a62', 2.6);
    this.toast(`${inAnnex(d, done.cells[0]) ? `${labelOf(d, done.cells)}, ${sizeName(w, len)}` : `Now ${sizeName(w, len)}`}${done.lost ? `. ${done.lost} thing${done.lost > 1 ? 's' : ''} had no room; Ctrl+Z brings ${done.lost > 1 ? 'them' : 'it'} back` : ''}`);
    audio.play('confirm', { volume: 0.5 });
    return done.cells;
  }
  /** The Dining Car or Clubhouse, designed again where it stands: joined to the Mesa, with an entrance of its own. */
  redesignAnnex(seed, opts, size = null) {
    const d = this.design;
    d.checkpoint();
    const done = size ? remakeAnnex(d, ...size, seed, opts) : redesignAnnex(d, seed, opts);
    if (!done) { d.undoStack.pop(); this.toast(`No room for ${sizeName(...size)} here. Something stands in the way.`); audio.play('error', { volume: 0.4 }); return null; }
    this.tools.selected = null;
    const { cells, missing } = done, at = middleOf(boxOf(d, cells));
    this.version++;
    this.edited('bays', { noCheckpoint: true });
    this.mural.rebuild();
    this.decor.puff(new THREE.Vector3(at.x * IN, 0.1, at.z * IN), 14, '#c98a62', 2.6);
    this.toast(missing.length ? `No space left for: ${missing.map((m) => ROOMS.find((r) => r[0] === m)[1].toLowerCase()).join(', ')}` : `${labelOf(d, cells)} redesigned`);
    audio.play('confirm', { volume: 0.5 });
    return cells;
  }
  /** New furniture in one room; the building around it stays. */
  redesignRoom(cells, seed, rooms) {
    this.design.checkpoint();
    const d = this.design, missing = straightened(d, buildingAt(d, cells[0].i, cells[0].j), () => redesignRoom(d, cells, seed, rooms, inAnnex(d, cells[0]) ? annexRoom(d, cells) : {}));
    this.edited('prop', { noCheckpoint: true });
    if (missing.length) this.toast(`No space left for: ${missing.map((m) => ROOMS.find((r) => r[0] === m)[1].toLowerCase()).join(', ')}`);
    audio.play('confirm', { volume: 0.45 });
  }
  openWheel(from, at) {
    const m = this.tools.mouse, mid = from === 'bar';
    setTimeout(() => this.wheel.open(mid ? innerWidth / 2 : this.wheel.x ?? m.x, mid ? innerHeight / 2 : this.wheel.y ?? m.y, { title: 'Add', items: catalogWheel(this), at }), 0);
  }

  // ------------------------------------------------------------------ tools & settings
  selectTool(id, silent = false) {
    this.tools.setTool(id);
    this.ui.setTool(id);
    if (!silent) audio.play('select', { volume: 0.4 });
  }
  setTime(h) { this.world.setTime(h); this.ui.syncTime(); }
  animateTimeTo(h) {
    let from = this.world.time, to = h;
    if (to < from) to += 24;
    this.timeTween = { from, to, t: 0, dur: 1.8 };
  }
  setQuality(q) {
    this.quality = q;
    this.post.setQuality(q);
    this.renderer.setPixelRatio(q === 'low' ? 1 : q === 'high' ? Math.min(devicePixelRatio, 1.5) : Math.min(devicePixelRatio, 2));
    const sm = q === 'low' ? 2048 : 4096;
    const sh = this.world.sun.shadow;
    if (sh.mapSize.x !== sm) { sh.mapSize.set(sm, sm); if (sh.map) { sh.map.dispose(); sh.map = null; } }
    this.resize();
  }
  toast(m) { this.ui.toast(m); }

  makeGrid() {
    const mat = new THREE.ShaderMaterial({
      uniforms: { uPX: { value: 99 * IN }, uPZ: { value: 48 * IN }, uRack: { value: 0 }, uAt: { value: new THREE.Vector2() }, uTurn: { value: 0 }, uCursor: { value: new THREE.Vector3() }, uAlpha: { value: 0 } },
      vertexShader: `varying vec3 vW; void main(){ vec4 w = modelMatrix * vec4(position,1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
      fragmentShader: `uniform float uPX; uniform float uPZ; uniform float uRack; uniform vec2 uAt; uniform float uTurn; uniform vec3 uCursor; uniform float uAlpha; varying vec3 vW;
        void main(){
          vec2 q = vW.xz - uAt;
          float c = cos(uTurn), s = sin(uTurn);
          vec2 p = vec2(q.x * c - q.y * s, q.x * s + q.y * c);
          vec2 g = vec2(p.x / uPX, p.y / uPZ);
          vec2 f = abs(fract(g - 0.5) - 0.5) / fwidth(g);
          if (uRack > 0.0) { float gz = (p.y - uRack) / uPZ; f.y = min(f.y, abs(fract(gz - 0.5) - 0.5) / fwidth(gz)); }
          float line = 1.0 - min(min(f.x, f.y), 1.0);
          float d = length(vW.xz - uCursor.xz);
          float fade = smoothstep(14.0, 2.0, d);
          gl_FragColor = vec4(vec3(1.0, 0.93, 0.8), line * fade * uAlpha * 0.55 + fade * uAlpha * 0.03);
        }`,
      transparent: true, depthWrite: false,
    });
    const m = new THREE.Mesh(new THREE.PlaneGeometry(400, 400).rotateX(-Math.PI / 2), mat);
    m.position.y = 0.01;
    m.renderOrder = 5;
    this.scene.add(m);
    return m;
  }

  // ------------------------------------------------------------------ walk mode
  enterWalk() {
    if (this.walk || this.state !== 'build') return;
    this.creator.close(true); this.wheel.close(true); this.ui.toggleSettings(false); this.bill.close(true);
    this.selectTool('look', true); this.tools.selected = null;
    this.camFly = null;
    this.tools.cancel();
    this.walk = new Walker(this);
    this.controls.enabled = false;
    this.controls.keys = {};
    document.body.classList.add('walking');
    $('#walk-hint').classList.remove('hidden');
    audio.play('step', { volume: 0.5 });
  }
  exitWalk() {
    if (!this.walk) return;
    const w = this.walk;
    this.walk = null;
    w.dispose();
    // the view stays where the eyes were, looking the same way; it turns around what was straight ahead
    const c = this.camera, eye = c.position.clone(), dir = c.getWorldDirection(new THREE.Vector3()), hit = this.controls.pickPoint && this.controls.pickPoint(new THREE.Raycaster(eye, dir));
    const far = hit ? hit.distanceTo(eye) : dir.y < -0.01 ? -eye.y / dir.y : 6;
    this.controls.target.copy(eye).addScaledVector(dir, THREE.MathUtils.clamp(far, 1.5, 8));
    this.controls.enabled = true;
    document.body.classList.remove('walking');
    $('#walk-hint').classList.add('hidden');
  }

  // ------------------------------------------------------------------ input
  bindInput() {
    const el = this.renderer.domElement;
    el.addEventListener('pointerdown', (e) => {
      if (this.state !== 'build' || this.walk) return;
      const k = this.controls.keys, flying = k.w || k.a || k.s || k.d || k.q || k.e;
      this.tools.pointerDown(e);
    });
    window.addEventListener('pointermove', (e) => {
      this.menu.setMouse(e.clientX, e.clientY);
      if (this.state === 'build' && !this.walk && e.target === el) this.tools.pointerMove(e);
    });
    el.addEventListener('pointerleave', () => { this.tools.over = null; });
    window.addEventListener('pointerup', (e) => { if (this.state === 'build' && !this.walk) this.tools.pointerUp(e); });
    el.addEventListener('wheel', (e) => {
      if (this.state !== 'build') return;
      if (this.tools.wheel(e)) { e.preventDefault(); e.stopImmediatePropagation(); }
    }, { capture: true, passive: false });
    document.addEventListener('contextmenu', (e) => { if (e.target.tagName !== 'INPUT') e.preventDefault(); });
    window.addEventListener('keydown', (e) => {
      const k = e.key.toLowerCase();
      if (e.target.tagName === 'INPUT' && !['range', 'checkbox', 'color'].includes(e.target.type)) { if (k === 'escape') e.target.blur(); return; }
      if (this.stages.isOpen) { this.stages.key(e); return; }
      this.keys.shift = e.shiftKey;
      if (this.walk) { this.walk.keys[k] = true; if (k === ' ' || k.startsWith('arrow')) e.preventDefault(); if (k === 'f' && !e.repeat) this.walk.use(); if (k === 'v' || k === 'escape') this.exitWalk(); return; }
      if (this.state !== 'build') return;
      if ((e.ctrlKey || e.metaKey) && k === 'z') { e.preventDefault(); e.shiftKey ? this.redo() : this.undo(); return; }
      if ((e.ctrlKey || e.metaKey) && k === 'y') { e.preventDefault(); this.redo(); return; }
      if ((e.ctrlKey || e.metaKey) && (k === 'c' || k === 'v')) {
        if (String(getSelection())) return; // copying text from a panel
        e.preventDefault();
        if (this.creator.isOpen || this.tools.moving || this.tools.carry) return;
        if (k === 'c') this.tools.copyThing(); else this.tools.paste();
        return;
      }
      if (k === 'escape' && this.bill.mode && !this.wheel.isOpen) { this.bill.close(); return; }
      if (k === 'escape') {
        // one step back at a time; with nothing left to close, Esc opens the settings in the middle of the screen
        if (this.wheel.isOpen) this.wheel.close();
        else if (this.creator.isOpen) this.creator.close();
        else if (this.ui.setOpen) this.ui.toggleSettings(false);
        else if (this.ui.pasteOpen) this.ui.togglePaste(false);
        else if (this.ui.popId) this.ui.closePop();
        else if (!this.tools.keyDown(e)) this.ui.toggleSettings(true, true);
        e.preventDefault();
        return;
      }
      if (k === ' ') { e.preventDefault(); return; }
      if (this.creator.isOpen && !e.ctrlKey && k === 'enter' && this.creator.w) { this.creator.create(); return; }
      if (this.tools.keyDown(e)) { e.preventDefault(); return; }
      // Blender numpad views / frame (checked by code so NumLock digits don't switch tools)
      if (e.code === 'Numpad1') { this.controls.view('front'); return; }
      if (e.code === 'Numpad3') { this.controls.view('right'); return; }
      if (e.code === 'Numpad7') { this.controls.view('top'); return; }
      if (e.code === 'Home' || (k === 'f' && e.shiftKey)) { this.frameBuild(); return; }
      if (e.code === 'NumpadDecimal' || k === 'f') { this.focusSelection(); return; }
      if (k === 'v') { this.enterWalk(); return; }
      if (k === 't') { this.timePlaying = !this.timePlaying; this.ui.syncTime(); return; }
      if (k === 'g') { this.setGrid(!this.settings.grid); return; }
      if (k === 'c' && !e.ctrlKey && !e.metaKey) { this.setSeeThrough(!this.settings.seeThrough); return; }
      if (k === 'm') { audio.toggleMute(); this.ui.syncMute(); return; }
      if (this.wheel.press) this.wheel.cancel(); // holding the button to fly
      if (k.length === 1 && 'wasdqe'.includes(k) && !e.ctrlKey && !e.metaKey) this.controls.keys[k] = true;
    });
    window.addEventListener('keyup', (e) => {
      const k = e.key.toLowerCase();
      this.keys.shift = e.shiftKey;
      if (this.walk) this.walk.keys[k] = false;
      this.controls.keys[k] = false;
    });
    window.addEventListener('blur', () => { this.controls.keys = {}; if (this.walk) this.walk.keys = {}; });
  }

  resize() {
    const w = innerWidth, h = innerHeight;
    this.renderer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.post.setSize(w, h);
    this.menu.resize(w, h);
    const pr = Math.min(devicePixelRatio, 2);
    this.fx.canvas.width = w * pr; this.fx.canvas.height = h * pr;
  }

  // ------------------------------------------------------------------ frame
  frame() {
    const rawDt = Math.min(0.1, this.clock.getDelta());
    // cinematic states follow wall-clock time even on slow GPUs
    const dt = this.state === 'build' ? Math.min(0.05, rawDt) : rawDt;
    this.t += dt;
    popUniforms.uNow.value = this.t;
    if (this.stages && this.stages.isOpen) { this.stages.frame(rawDt); return; } // Mars waits behind the white

    if (this.state === 'title' || this.state === 'menu' || this.state === 'dive' || this.state === 'menu-return') {
      if (this.state === 'menu-return') this.state = 'menu';
      if (this.returning) { this.fx.flash = Math.max(0, this.fx.flash - dt * 1.5); if (!this.fx.flash) this.returning = 0; }
      this.menu.render(dt, this.t);
      this.drawFx(dt);
      return;
    }

    // time of day
    if (this.timeTween) {
      const tw = this.timeTween;
      tw.t += dt;
      const k = easeInOut(Math.min(1, tw.t / tw.dur));
      this.world.setTime(tw.from + (tw.to - tw.from) * k);
      if (k >= 1) this.timeTween = null;
      this.ui.syncTime();
    } else if (this.timePlaying) {
      this.world.setTime(this.world.time + (dt / 60) * this.timeSpeed);
      this._uiT = (this._uiT || 0) + dt;
      if (this._uiT > 0.5) { this._uiT = 0; this.ui.syncTime(); }
    }

    // camera
    if (this.landing) {
      const L = this.landing;
      L.t += dt;
      const k = Math.min(1, L.t / L.dur);
      const e = easeOutQuint(k);
      this.camera.position.lerpVectors(L.from, L.to, e);
      const look = L.lookFrom.clone().lerp(L.lookTo, easeInOut(Math.min(1, k * 1.4)));
      this.camera.lookAt(look);
      this.controls.target.copy(look);
      this.fx.flash = Math.max(0, 1 - k * 3.2);
      this.fx.speed = (1 - e) * 4;
      if (audio.entry) audio.entry.fallSpeed(Math.pow(1 - k, 1.6)); // gentler than the camera's own curve, so the air lasts to the ground
      if (k >= 1) this.finishLanding();
    } else if (this.walk) {
      this.walk.update(dt);
    } else {
      if (this.camFly) {
        const f = this.camFly;
        f.t += dt;
        const k = easeInOut(Math.min(1, f.t / f.dur));
        this.camera.position.lerpVectors(f.fromP, f.toP, k);
        this.controls.target.lerpVectors(f.fromT, f.toT, k);
        if (k >= 1) this.camFly = null;
      }
      if (!this.camFly) this.controls.keyMove(rawDt);
      this.controls.update(rawDt);
    }

    // ceiling window; a redesign always looks inside
    const see = (this.settings.seeThrough || (this.creator.isOpen && this.creator.replace)) && this.state === 'build' && !this.walk && !this.landing ? 1 : 0;
    seeUniforms.uSee.value += (see - seeUniforms.uSee.value) * Math.min(1, dt * 6);
    this.renderer.getDrawingBufferSize(seeUniforms.uSeeRes.value);
    // grid
    const gt = this.settings.grid && this.state === 'build' ? 1 : 0;
    const gu = this.grid.material.uniforms;
    gu.uAlpha.value += (gt - gu.uAlpha.value) * Math.min(1, dt * 6);
    const gp = this.tools.ground && this.state === 'build' ? this.tools.ground() : null;
    const row = gt && gp ? bayAt(this.design, gp.x, gp.z).j : this._gridRow || 0, own = plotAt(this.design, bandOf(row)); // the grid of the building it is near
    this._gridRow = row;
    gu.uPX.value = pitchOf(this.design) * IN; gu.uPZ.value = (this.design.depth + gapOf(this.design, row)) * IN; const gf = frameOf(this.design, row), [ox, oz] = gf.out(own.x, lineZ(this.design, isRack(this.design, row) ? row : row - 1));
    gu.uAt.value.set(ox * IN, oz * IN); gu.uTurn.value = gf.a;
    gu.uRack.value = isTea(this.design) ? (this.design.depth - POST) * IN : 0;
    if (gp) gu.uCursor.value.copy(gp).multiplyScalar(IN);
    this.grid.visible = gu.uAlpha.value > 0.01;

    for (const [u, on] of [['uRing', this.settings.ring], ['uZone', this.settings.zone]]) { const m = this.world.marks[u]; m.value += ((on && this.design.site ? 1 : 0) - m.value) * Math.min(1, dt * 6); }

    this.builder.update(dt);
    // from high up nothing is right in front of the lens: starting to measure further out tells far surfaces apart better
    const near = this.walk ? 0.1 : THREE.MathUtils.clamp(Math.min(this.camera.position.y, this.camera.position.distanceTo(this.controls.target)) * 0.02, 0.1, 0.6);
    if (Math.abs(near - this.camera.near) > 0.01) { this.camera.near = near; this.camera.updateProjectionMatrix(); }
    this.world.update(dt, this.t, this.camera);
    this.decor.update(dt, this.t, this.camera, this.world.night);
    this.cloth.update();
    this.mural.update();

    this.overlay.begin();
    this.compass.update();
    if (this.state === 'build' && !this.walk) { this.tools.frame(this.overlay); this.namePlaces(); }
    else if (this.walk) this.walk.frame(this.overlay);
    else this.ui.tag(null);
    this.overlay.end(this.camera, innerWidth, innerHeight);

    const exposure = 1.0 + this.world.night * 0.9;
    this.post.update(this.world, this.camera, exposure);
    this.post.render(dt);
    this.drawFx(dt);
  }

  /** From high up, the places of the camp carry their names. */
  namePlaces() {
    this.overlay.at();
    for (const { name, box } of namedBuildings(this.design)) { const { x, z } = middleOf(box); this.overlay.label(new THREE.Vector3(x, box.h + 20, z), name, 'place'); }
    if (!this.design.site || this.camera.position.y < 24) return;
    if (this.settings.zone) this.overlay.label(new THREE.Vector3(CENTER.x + OPEN_ZONE.w * 0.62, 20, CENTER.z - OPEN_ZONE.d * 0.3), 'Open quadrant (proposed)', 'place zone');
    let pod = false;
    for (const p of this.design.props) if (['trailer', 'chiba', 'workshop', 'dome', 'eagle'].includes(p.type) || (p.type === 'pod' && !pod && (pod = true))) this.overlay.label(p.type === 'trailer' ? new THREE.Vector3(p.x - Math.sin(p.rot) * 150, 130, p.z - Math.cos(p.rot) * 150) : new THREE.Vector3(p.x, KINDS[p.type].h(p) + 14, p.z), // the Mesa's over its nose, clear of the Clubhouse's
      p.type === 'pod' ? 'Pods' : kindName(p), 'place');
  }

  // ------------------------------------------------------------------ 2D VFX (warp streaks, heat, flash)
  drawFx(dt) {
    const fx = this.fx, c = fx.canvas, ctx = fx.ctx;
    $('#fx-heat').style.opacity = (fx.mode === 'warp' ? fx.heat : 0).toFixed(3);
    $('#fx-flash').style.opacity = fx.flash.toFixed(3);
    if (!fx.mode) { if (fx.drawn) { ctx.clearRect(0, 0, c.width, c.height); fx.drawn = false; } return; }
    fx.drawn = true;
    const W = c.width, H = c.height;
    ctx.clearRect(0, 0, W, H);
    const speed = fx.speed || 1;
    const spawn = Math.floor((fx.mode === 'warp' ? 40 : 30) * speed * dt * 10);
    for (let i = 0; i < spawn && fx.streaks.length < 600; i++) {
      if (fx.mode === 'warp') {
        const a = Math.random() * Math.PI * 2, r = Math.random() * 0.25 + 0.03;
        fx.streaks.push({ a, r, life: 0, w: Math.random() * 1.8 + 0.6, hue: Math.random() });
      } else {
        fx.streaks.push({ x: Math.random() * W, y: H + Math.random() * H * 0.3, len: Math.random() * 140 + 40, life: 0, w: Math.random() * 2 + 0.5 });
      }
    }
    ctx.lineCap = 'round';
    for (let i = fx.streaks.length - 1; i >= 0; i--) {
      const s = fx.streaks[i];
      s.life += dt;
      if (fx.mode === 'warp') {
        const r0 = s.r;
        s.r *= 1 + dt * (1.2 + speed * 1.6);
        const R = Math.max(W, H) * 0.75;
        const x0 = W / 2 + Math.cos(s.a) * r0 * R, y0 = H / 2 + Math.sin(s.a) * r0 * R;
        const x1 = W / 2 + Math.cos(s.a) * s.r * R, y1 = H / 2 + Math.sin(s.a) * s.r * R;
        const al = Math.min(1, s.r * 2.2) * 0.7;
        ctx.strokeStyle = s.hue > 0.6 ? `rgba(255,190,140,${al})` : `rgba(255,236,214,${al})`;
        ctx.lineWidth = s.w * (1 + s.r * 2);
        ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke();
        if (s.r > 1.3) fx.streaks.splice(i, 1);
      } else {
        const v = (900 + speed * 1600) * dt;
        s.y -= v;
        const al = Math.min(0.5, speed * 0.2);
        ctx.strokeStyle = `rgba(230,180,140,${al})`;
        ctx.lineWidth = s.w;
        ctx.beginPath(); ctx.moveTo(s.x, s.y); ctx.lineTo(s.x, s.y + s.len * (0.4 + speed * 0.4)); ctx.stroke();
        if (s.y + s.len < 0) fx.streaks.splice(i, 1);
      }
    }
  }
}

const app = new App();
window.app = app;
app.init().catch((e) => {
  console.error(e);
  $('#loading-msg').textContent = 'Something went wrong: ' + e.message;
});

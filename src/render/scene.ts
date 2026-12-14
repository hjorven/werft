// Szene "Kupferstich-Hafen": Three.js, orthografische Kamera, Stichpixel, Farbindex + Kennung, Umriss im Ausgabe-Durchgang.
import * as THREE from 'three';
import { CLASSES, GOALS, type GoalId } from '../core/balance';
import { bottleneck, storageCap } from '../core/economy';
import type { GameState } from '../core/state';
import type { GameEvent } from '../core/sim';
import { BOX, CONE, CYL, CYL_T, PLANE, Parts, SPHERE, gable, house } from './geo';
import { finishedShipGeometry, frameMatrices, keelParts, plankMatrices, rigLayout, sailMatrix, visibleCount, type RigLayout } from './hull';
import { engraveFrag, engraveVert, outFrag, outVert, waterFrag } from './shaders';
import { ANIM_FPS, CAMERA, LOOKS, SHORE_Z, SLIP_GAP, SLIP_X0, SLIP_Z, T, WATER_Y, spacing, zoomHeights, type Tone } from './style';

export interface SceneTheme { paper: string; ink: string; accent: string; night: boolean }
export interface SceneOptions { reducedMotion: boolean; calm: boolean; phone: boolean }
export interface SceneApi {
  resize(): void;
  frame(s: GameState, events: GameEvent[], now: number): void;
  setTheme(t: SceneTheme): void;
  setOptions(o: SceneOptions): void;
  hitTest(clientX: number, clientY: number): { kind: 'ship'; slip: number } | { kind: 'bottle' } | null;
  anchor(what: { slip: number } | { kontor: true } | { bottle: true }): { x: number; y: number; visible: boolean } | null;
  focusSlip(i: number): void;
  pan(dxCss: number): void;
  zoom(dir: 1 | -1): void;
  tapFx(clientX: number, clientY: number, kind: 'material' | 'time' | 'none'): void;
  dispose(): void;
}

const MAX_BERTHS = [2, 4, 7, 10];
const HULL_Y = 0.55;
// Segel mit leichtem Bauch (waagerecht gewoelbt)
const SAIL = (() => {
  const g = new THREE.PlaneGeometry(1, 1, 6, 3);
  const pa = g.attributes.position;
  for (let i = 0; i < pa.count; i++) { const x = pa.getX(i); pa.setZ(i, 0.18 * (1 - 4 * x * x)); }
  g.computeVertexNormals();
  return g;
})();
const FLEET_CAP = 24;
const UP = new THREE.Vector3(0, 1, 0);

type MatOpts = { id?: number; accent?: boolean; sketch?: boolean; thick?: boolean; inst?: boolean; idAttr?: boolean; tone?: Tone; strake?: number };

interface SlipView {
  cls: number;
  group: THREE.Group;
  base: THREE.Mesh;
  planks: THREE.InstancedMesh;
  frames: THREE.InstancedMesh;
  perStrake: number;
  spars: THREE.InstancedMesh;
  sails: THREE.InstancedMesh;
  rig: RigLayout;
  accent: THREE.Mesh;
  lastPlankT: number;
  shown: number;
}

interface Flyer { a: THREE.Vector3; b: THREE.Vector3; t0: number; dur: number; h: number; s: number; slip: number }
interface Speck { p: THREE.Vector3; v: THREE.Vector3; t0: number; life: number }
interface Ghost { cls: number; x: number; t0: number; kept: boolean }

function hexColor(c: string): THREE.Color {
  return new THREE.Color().setStyle(c, THREE.LinearSRGBColorSpace);
}

class Engraving implements SceneApi {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private cam = new THREE.OrthographicCamera(-1, 1, 1, -1, -300, 300);
  private U = {
    uRes: { value: new THREE.Vector2(1, 1) },
    uSpacing: { value: 4 },
    uNight: { value: 0 },
    uPass: { value: 0 },
    uSnow: { value: 0 },
  };
  private rt!: THREE.WebGLRenderTarget;
  private rtPrev!: THREE.WebGLRenderTarget;
  private rtSk!: THREE.WebGLRenderTarget;
  private outScene = new THREE.Scene();
  private outCam = new THREE.Camera();
  private outMat: THREE.ShaderMaterial;
  private waterMat: THREE.ShaderMaterial;
  private W = 1; private H = 1; private p = 1; private devW = 1; private devH = 1; private dpr = 1; private cssW = 1; private cssH = 1;
  private nextIdV = 3;
  private opts: SceneOptions = { reducedMotion: false, calm: false, phone: false };
  private theme: SceneTheme = { paper: '#f4ebe9', ink: '#2b130f', accent: '#e53311', night: false };
  private lost = false;
  private dirty = true;
  private lastTick = -1;
  private lastSig = '';

  // Welt
  private world = new THREE.Group();
  private worldKey = '';
  private layoutKey = '';
  private slipViews: SlipView[] = [];
  private sketchSlip: THREE.Mesh;
  private buildings = new Map<string, THREE.Mesh>();
  private reveal = new Map<string, number>();
  private fleetIM: THREE.InstancedMesh[] = [];
  private figBody: THREE.InstancedMesh;
  private figHead: THREE.InstancedMesh;
  private figArm: THREE.InstancedMesh;
  private logsIM: THREE.InstancedMesh;
  private planksIM: THREE.InstancedMesh;
  private ropeIM: THREE.InstancedMesh;
  private driftIM: THREE.InstancedMesh;
  private flyIM: THREE.InstancedMesh;
  private dustIM: THREE.InstancedMesh;
  private gullIM: THREE.InstancedMesh;
  private snowIM: THREE.InstancedMesh;
  private bottle: THREE.Mesh;
  private barge: THREE.Mesh;
  private arrow: THREE.Mesh;
  private pennant: THREE.Mesh;
  private beam: THREE.Mesh;
  private flyers: Flyer[] = [];
  private specks: Speck[] = [];
  private ghosts: Ghost[] = [];
  private bargeT0 = -1e9;
  private nextBarge = 0;
  private stateRef: GameState | null = null;
  private rightEdge = 10;
  private gap = 5.6;

  // Kamera
  private camX = 0; private camXGoal = 0; private userPanned = false;
  private zoomLevel = 1; private userZoom = false;
  private viewH = 22;
  private mixStart = -1e9;
  private now = 0;

  constructor(private canvas: HTMLCanvasElement, renderer: THREE.WebGLRenderer) {
    this.renderer = renderer;
    renderer.setPixelRatio(1);
    renderer.autoClear = true;
    renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
    this.scene.background = null;
    this.scene.add(this.world);
    this.outMat = new THREE.ShaderMaterial({
      vertexShader: outVert, fragmentShader: outFrag, depthTest: false, depthWrite: false,
      uniforms: {
        tSrc: { value: null }, tPrev: { value: null }, tSk: { value: null }, uRes: this.U.uRes,
        cPaper: { value: new THREE.Color() }, cInk: { value: new THREE.Color() }, cAcc: { value: new THREE.Color() },
        uMix: { value: 1 }, uFog: { value: 0 }, uSketchOn: { value: 0 },
      },
    });
    this.outScene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.outMat));
    this.waterMat = new THREE.ShaderMaterial({
      vertexShader: engraveVert, fragmentShader: waterFrag,
      uniforms: {
        uTime: { value: 0 }, uSpacing: this.U.uSpacing, uCamOff: { value: new THREE.Vector2() }, uMode: { value: 0 }, uNight: this.U.uNight,
        uRes: this.U.uRes, uInstAnchor: { value: 0 }, uUseAttr: { value: 0 }, uMat: { value: new THREE.Vector4() }, uIdAttr: { value: 0 }, uId: { value: 2 },
      },
    });
    // feste Pools
    this.figBody = this.im(CYL_T, 48, { tone: T.figure, inst: true });
    this.figHead = this.im(SPHERE, 48, { tone: T.head, inst: true });
    this.figArm = this.im(BOX, 48, { tone: T.post, inst: true });
    this.logsIM = this.im(CYL, 60, { tone: T.log, inst: false });
    this.planksIM = this.im(BOX, 60, { tone: T.plank, inst: false });
    this.ropeIM = this.im(new THREE.CylinderGeometry(0.5, 0.5, 1, 10), 24, { tone: T.rope });
    this.driftIM = this.im(CYL, 30, { tone: T.log });
    this.flyIM = this.im(BOX, 40, { tone: T.plank, inst: true });
    this.dustIM = this.im(BOX, 80, { tone: T.paper, inst: true });
    const gull = new Parts().add(BOX, T.post, -0.22, 0.05, 0, 0, 0, 0.35, 0.45, 0.04, 0.08).add(BOX, T.post, 0.22, 0.05, 0, 0, 0, -0.35, 0.45, 0.04, 0.08).merge();
    this.gullIM = this.im(gull, 6, { inst: true });
    this.snowIM = this.im(BOX, 120, { tone: T.paper, inst: true });
    this.bottle = this.mesh(new Parts().add(CYL, T.fill, 0, 0, 0, 0, 0, Math.PI / 2.3, 0.28, 0.8, 0.28).add(CYL, T.post, 0.42, 0.2, 0, 0, 0, Math.PI / 2.3, 0.12, 0.3, 0.12).merge(), { accent: true });
    this.barge = this.mesh(new Parts()
      .add(BOX, T.woodDark, 0, 0.2, 0, 0, 0, 0, 4, 0.5, 1.8)
      .add(CYL, T.log, 0, 0.7, -0.4, 0, 0, Math.PI / 2, 0.36, 3.2, 0.36)
      .add(CYL, T.log, 0, 0.7, 0.4, 0, 0, Math.PI / 2, 0.36, 3.2, 0.36)
      .add(CYL, T.log, 0, 1.05, 0, 0, 0, Math.PI / 2, 0.36, 3.2, 0.36).merge(), {});
    this.arrow = this.mesh(new Parts().add(CONE, T.fill, 0, 0, 0, Math.PI, 0, 0, 0.9, 1.3, 0.9).add(CYL, T.fill, 0, 1.0, 0, 0, 0, 0, 0.3, 1.0, 0.3).merge(), { accent: true });
    this.pennant = this.mesh(new Parts().add(PLANE, T.paper, 0.6, 0, 0, 0, 0, 0, 1.2, 0.5, 1).merge(), {});
    this.beam = this.mesh(new Parts().add(BOX, T.paper, 6, 0, 0, 0, 0, 0.04, 12, 0.08, 0.08).add(BOX, T.paper, 6, 0, 0, 0, 0, -0.04, 12, 0.08, 0.08).merge(), {});
    this.sketchSlip = this.mesh(this.rampGeometry(12), { sketch: true });
    for (const o of [this.figBody, this.figHead, this.figArm, this.logsIM, this.planksIM, this.ropeIM, this.driftIM, this.flyIM, this.dustIM, this.gullIM, this.snowIM, this.bottle, this.barge, this.arrow, this.pennant, this.beam, this.sketchSlip]) this.scene.add(o);
    for (let k = 0; k < CLASSES.length; k++) {
      const im = this.im(finishedShipGeometry(k), FLEET_CAP, { inst: true, thick: true, idAttr: true, strake: LOOKS[k].S / LOOKS[k].D });
      const ids = new Float32Array(FLEET_CAP);
      for (let i = 0; i < FLEET_CAP; i++) ids[i] = this.nextId();
      im.geometry.setAttribute('aInstId', new THREE.InstancedBufferAttribute(ids, 1));
      im.count = 0;
      this.fleetIM.push(im);
      this.scene.add(im);
    }
    for (const im of [this.flyIM, this.dustIM, this.snowIM, this.gullIM]) im.count = 0;
    this.makeTargets();
    canvas.addEventListener('webglcontextlost', this.onLost, false);
    canvas.addEventListener('webglcontextrestored', this.onRestored, false);
    this.resize();
  }

  // ---------- Materialien ----------
  private nextId(): number {
    const v = this.nextIdV;
    this.nextIdV = this.nextIdV >= 254 ? 3 : this.nextIdV + 1;
    return v;
  }

  private mat(o: MatOpts): THREE.ShaderMaterial {
    const t = o.tone;
    return new THREE.ShaderMaterial({
      vertexShader: engraveVert, fragmentShader: engraveFrag, side: THREE.DoubleSide,
      uniforms: {
        uRes: this.U.uRes, uSpacing: this.U.uSpacing, uNight: this.U.uNight, uPass: this.U.uPass, uSnow: this.U.uSnow,
        uInstAnchor: { value: o.inst ? 1 : 0 }, uUseAttr: { value: t ? 0 : 1 }, uMat: { value: new THREE.Vector4(...(t ?? [0, 0, 0, 0])) },
        uId: { value: o.id ?? this.nextId() }, uIdAttr: { value: o.idAttr ? 1 : 0 }, uAccent: { value: o.accent ? 1 : 0 },
        uSketch: { value: o.sketch ? 1 : 0 }, uThick: { value: o.thick ? 1 : 0 }, uClipY: { value: -1e9 }, uStrake: { value: o.strake ?? 1 },
      },
    });
  }

  private mesh(g: THREE.BufferGeometry, o: MatOpts): THREE.Mesh {
    const m = new THREE.Mesh(g, this.mat(o));
    if (o.sketch) m.layers.set(1);
    m.frustumCulled = false;
    return m;
  }

  private im(g: THREE.BufferGeometry, n: number, o: MatOpts): THREE.InstancedMesh {
    const m = new THREE.InstancedMesh(g, this.mat(o), n);
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    m.count = 0;
    m.frustumCulled = false;
    return m;
  }

  private setSketch(m: THREE.Mesh, sketch: boolean): void {
    const u = (m.material as THREE.ShaderMaterial).uniforms;
    u.uSketch.value = sketch ? 1 : 0;
    m.layers.set(sketch ? 1 : 0);
  }

  private setAccent(m: THREE.Mesh, on: boolean): void {
    (m.material as THREE.ShaderMaterial).uniforms.uAccent.value = on ? 1 : 0;
  }

  // ---------- Renderziele ----------
  private makeTargets(): void {
    const mk = () => new THREE.WebGLRenderTarget(this.W, this.H, {
      minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: true, type: THREE.UnsignedByteType, generateMipmaps: false,
    });
    this.rt?.dispose(); this.rtPrev?.dispose(); this.rtSk?.dispose();
    this.rt = mk(); this.rtPrev = mk(); this.rtSk = mk();
  }

  private onLost = (e: Event) => { e.preventDefault(); this.lost = true; };
  private onRestored = () => { this.lost = false; this.makeTargets(); this.dirty = true; };

  resize(): void {
    const r = this.canvas.getBoundingClientRect();
    this.cssW = Math.max(1, r.width || this.canvas.clientWidth || 1);
    this.cssH = Math.max(1, r.height || this.canvas.clientHeight || 1);
    this.dpr = window.devicePixelRatio || 1;
    const phone = this.opts.phone || this.cssW < 600;
    const k = phone ? 1.5 : 2;
    this.p = Math.max(1, Math.round(k * this.dpr));
    this.devW = Math.max(1, Math.round(this.cssW * this.dpr));
    this.devH = Math.max(1, Math.round(this.cssH * this.dpr));
    this.renderer.setSize(this.devW, this.devH, false);
    const W = Math.max(1, Math.floor(this.devW / this.p)), H = Math.max(1, Math.floor(this.devH / this.p));
    if (W !== this.W || H !== this.H || !this.rt) {
      this.W = W; this.H = H;
      this.makeTargets();
    }
    this.U.uRes.value.set(this.W, this.H);
    this.U.uSpacing.value = spacing(phone, this.opts.calm);
    this.dirty = true;
  }

  setTheme(t: SceneTheme): void {
    this.theme = t;
    const u = this.outMat.uniforms;
    u.cPaper.value = hexColor(t.paper);
    u.cInk.value = hexColor(t.ink);
    u.cAcc.value = hexColor(t.accent);
    this.U.uNight.value = t.night ? 1 : 0;
    this.renderer.setClearColor(hexColor(t.paper), 1);
    this.dirty = true;
  }

  setOptions(o: SceneOptions): void {
    const resize = o.phone !== this.opts.phone || o.calm !== this.opts.calm;
    this.opts = { ...o };
    if (resize) this.resize();
    this.dirty = true;
  }

  // ---------- Welt aufbauen ----------
  private rampGeometry(len: number): THREE.BufferGeometry {
    const p = new Parts();
    p.add(BOX, T.wood, 0.6, 0.12, 0, 0, 0, -0.05, len, 0.24, 1.7);
    for (let i = 0; i < 7; i++) p.add(BOX, T.woodDark, -len / 2 + 0.8 + i * (len - 1.2) / 6, 0.26 - i * 0.05, 0, 0, 0, 0, 0.18, 0.12, 2.3);
    return p.merge();
  }

  private clearWorld(): void {
    for (const c of [...this.world.children]) {
      this.world.remove(c);
      c.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.geometry && m.geometry !== BOX && m.geometry !== CYL) m.geometry.dispose();
        if (m.material) (m.material as THREE.Material).dispose();
      });
    }
    this.slipViews = [];
    this.buildings.clear();
  }

  /** Landschaft je Kueste (einmal je Kueste). */
  private buildWorld(s: GameState): void {
    this.clearWorld();
    const coast = s.coast;
    const rnd = (() => { let x = 7; return () => (x = (x * 16807) % 2147483647) / 2147483647; })();
    const ground = new Parts().add(BOX, T.ground, 20, -0.5, -40 + SHORE_Z / 2, 0, 0, 0, 220, 1, 86 + SHORE_Z).merge();
    this.world.add(this.mesh(ground, { id: 1 }));
    const water = new THREE.Mesh(new THREE.PlaneGeometry(260, 90), this.waterMat);
    water.rotation.x = -Math.PI / 2;
    water.position.set(20, WATER_Y, SHORE_Z + 45);
    water.frustumCulled = false;
    this.world.add(water);
    this.waterMat.uniforms.uMode.value = { home: 0, fjord: 1, fog: 2, reef: 3, ice: 4 }[coast];
    this.U.uSnow.value = coast === 'ice' ? 1 : 0;
    this.outMat.uniforms.uFog.value = coast === 'fog' ? 1 : 0;

    // Baeume
    const trees: [number, number, number][] = [];
    for (let i = 0; i < 34; i++) trees.push([-34 + rnd() * 12, -16 + rnd() * 12, 0.8 + rnd() * 0.5]);
    for (let i = 0; i < 46; i++) trees.push([-24 + rnd() * 90, -21 - rnd() * 5, 0.7 + rnd() * 0.5]);
    const trunk = new Parts().add(CYL, T.trunk, 0, 0.6, 0, 0, 0, 0, 0.26, 1.2, 0.26).merge();
    let crown: THREE.BufferGeometry;
    if (coast === 'fjord' || coast === 'ice') crown = new Parts().add(CONE, T.crownDark, 0, 2.2, 0, 0, 0, 0, 1.3, 3.2, 1.3).add(CONE, T.crownDark, 0, 3.4, 0, 0, 0, 0, 0.9, 2.2, 0.9).merge();
    else if (coast === 'reef') {
      const pp = new Parts();
      for (let k = 0; k < 6; k++) pp.add(BOX, T.crown, Math.cos(k) * 0.7, 2.9, Math.sin(k) * 0.7, 0, -k, 0.35, 1.6, 0.06, 0.4);
      crown = pp.merge();
    } else if (coast === 'fog') crown = new Parts().add(SPHERE, T.crown, 0, 2.0, 0, 0, 0, 0, 1.6, 1.4, 1.6).merge();
    else crown = new Parts().add(CONE, T.crown, 0, 2.2, 0, 0, 0, 0, 1.8, 2.4, 1.8).add(CONE, T.crown, 0, 3.1, 0, 0, 0, 0, 1.4, 1.8, 1.4).merge();
    const tIM = this.im(trunk, trees.length, { inst: false });
    const cIM = this.im(crown, trees.length, { inst: true });
    const m = new THREE.Matrix4();
    trees.forEach(([x, z, sc], i) => {
      m.compose(new THREE.Vector3(x, 0, z), new THREE.Quaternion().setFromAxisAngle(UP, rnd() * 6), new THREE.Vector3(sc, coast === 'reef' ? sc * 1.6 : sc, sc));
      tIM.setMatrixAt(i, m); cIM.setMatrixAt(i, m);
    });
    tIM.count = cIM.count = trees.length;
    this.world.add(tIM, cIM);

    // Landschaft je Kueste
    const land = new Parts();
    if (coast === 'fjord') {
      for (let i = 0; i < 9; i++) land.add(BOX, T.rock, -40 + i * 14 + rnd() * 4, 4 + rnd() * 4, -28 - rnd() * 4, 0, rnd(), 0.08, 12, 10 + rnd() * 10, 6);
      land.add(BOX, T.rock, -38, 2, -6, 0, 0.3, 0, 6, 6, 8);
      land.add(PLANE, [0, 0, 0, 5], 24, 7, -24.5, 0, 0, 0, 1.6, 14, 1);
    } else if (coast === 'fog') {
      for (let i = 0; i < 70; i++) land.add(CYL, T.reed, -30 + rnd() * 30, 0.5, SHORE_Z - 0.6 + rnd() * 0.5, rnd() * 0.2, 0, rnd() * 0.2, 0.06, 1 + rnd(), 0.06);
      for (let i = 0; i < 70; i++) land.add(CYL, T.reed, 80 + rnd() * 40, 0.5, SHORE_Z - 0.6 + rnd() * 0.5, rnd() * 0.2, 0, rnd() * 0.2, 0.06, 1 + rnd(), 0.06);
    } else if (coast === 'reef') {
      for (let i = 0; i < 6; i++) land.add(BOX, T.paper, -20 + i * 22 + rnd() * 6, WATER_Y + 0.1, 22 + rnd() * 6, 0, rnd(), 0, 5 + rnd() * 4, 0.15, 1.2);
    } else if (coast === 'ice') {
      for (let i = 0; i < 12; i++) land.add(BOX, T.paper, -30 + i * 12 + rnd() * 8, WATER_Y + 0.08, 14 + rnd() * 20, 0, rnd() * 3, 0, 2 + rnd() * 4, 0.3, 1.5 + rnd() * 3);
      for (let i = 0; i < 8; i++) land.add(BOX, T.rock, -38 + rnd() * 100, 0.8, -24 - rnd() * 4, rnd(), rnd(), rnd(), 3 + rnd() * 3, 2 + rnd() * 2, 3);
    }
    if (land.list.length) this.world.add(this.mesh(land.merge(), {}));
  }

  private building(key: string, make: () => THREE.BufferGeometry, x: number, z: number, opts: MatOpts = {}): THREE.Mesh {
    let b = this.buildings.get(key);
    if (!b) {
      b = this.mesh(make(), opts);
      this.buildings.set(key, b);
      this.world.add(b);
    }
    b.position.set(x, 0, z);
    return b;
  }

  /** Hafen-Anordnung abhaengig von Hellingstufe und Bauplaetzen. */
  private layout(s: GameState): void {
    this.gap = SLIP_GAP[s.tier];
    this.rightEdge = SLIP_X0 + MAX_BERTHS[s.tier] * this.gap;
    const R = this.rightEdge;
    // Stationen
    this.building('hut', () => {
      const p = new Parts();
      p.add(BOX, T.wallDark, 0, 0.7, 0, 0, 0, 0, 2.0, 1.4, 1.6);
      p.add(BOX, T.roof, 0, 1.55, 0.1, 0.35, 0, 0, 2.4, 0.12, 2.0);
      p.add(BOX, T.wood, 0.9, 0.4, 1.2, 0, 0, 0, 0.6, 0.8, 0.6);
      return p.merge();
    }, -22, -8.2);
    this.building('sawpit', () => {
      const p = new Parts();
      for (const [x, z] of [[-1.4, -0.9], [1.4, -0.9], [-1.4, 0.9], [1.4, 0.9]]) p.add(BOX, T.post, x, 0.8, z, 0, 0, 0, 0.16, 1.6, 0.16);
      const r = gable(3.2, 2.2, 0.9); p.add(r, T.roof, 0, 1.6, 0); r.dispose();
      p.add(BOX, T.woodDark, 0, 0.45, 0, 0, 0, 0, 2.6, 0.2, 0.6);
      p.add(CYL, T.log, 0, 0.75, 0, 0, 0, Math.PI / 2, 0.36, 2.8, 0.36);
      return p.merge();
    }, -14.5, -7.2);
    this.building('bench', () => {
      const p = new Parts();
      p.add(BOX, T.wood, 0, 0.55, 0, 0, 0, 0, 1.8, 0.14, 0.7);
      for (const x of [-0.7, 0.7]) p.add(BOX, T.post, x, 0.27, 0, 0, 0, 0, 0.12, 0.55, 0.6);
      p.add(BOX, T.wallDark, 0, 0.9, -0.9, 0, 0, 0, 2.2, 1.8, 0.5);
      return p.merge();
    }, SLIP_X0 - 3.2, -4.6);
    const rope = this.building('ropewalk', () => {
      const p = new Parts();
      p.add(BOX, T.wall, 0, 0.5, 0, 0, 0, 0, 18, 1.0, 1.4);
      const r = gable(18, 1.4, 0.6); p.add(r, T.roofDark, 0, 1.0, 0); r.dispose();
      return p.merge();
    }, 2, -13);
    rope.visible = s.plans >= 2;
    // Kontor mit Flaggenmast
    const kontor = this.building('kontor', () => {
      const p = new Parts();
      house(p, 0, 0, 3.4, 2.8, 2.6, T.wall, T.roof);
      p.add(BOX, T.wallDark, 0.9, 3.3, 0, 0, 0, 0, 0.4, 1.4, 0.4);
      p.add(CYL, T.mast, 2.6, 2.6, 1.6, 0, 0, 0, 0.12, 5.2, 0.12);
      return p.merge();
    }, R + 3, -2.6);
    this.setSketch(kontor, !s.kontor);
    kontor.visible = s.kontor || s.tier >= 1;
    this.pennant.position.set(R + 3 + 2.6, 5.0, -2.6 + 1.6);
    this.pennant.visible = s.kontor;

    // Werftziele
    const goalPos: Record<GoalId, [number, number]> = {
      crane: [SLIP_X0 - 3.4, -2.0],
      lighthouse: [R + 34, 9],
      market: [R + 10, -11],
      sailloft: [14.5, -13],
      quay: [R + 6, 4],
      customs: [R + 22, -1.5],
    };
    for (const g of GOALS) {
      const [x, z] = goalPos[g.id];
      this.building('goal:' + g.id, () => this.goalGeometry(g.id), x, z);
    }
    // Landzunge fuer den Leuchtturm
    this.building('spit', () => new Parts().add(BOX, T.ground, 0, -0.45, 0, 0, 0.3, 0, 9, 1, 6).merge(), R + 34, 9, { id: 1 });
    // Holzsteg bis zur Kaimauer
    this.building('jetty', () => {
      const p = new Parts();
      p.add(BOX, T.wood, 13, 0.05, 1.0, 0, 0, 0, 28, 0.16, 1.6);
      for (let i = 0; i < 10; i++) p.add(BOX, T.post, i * 3, -0.3, 1.8, 0, 0, 0, 0.18, 0.9, 0.18);
      return p.merge();
    }, R + 6, 4);
    this.beam.position.set(R + 34, 8.4, 9);
  }

  private goalGeometry(id: GoalId): THREE.BufferGeometry {
    const p = new Parts();
    switch (id) {
      case 'crane':
        p.add(BOX, T.stone, 0, 0.6, 0, 0, 0, 0, 1.8, 1.2, 1.8);
        p.add(BOX, T.post, 0, 5.2, 0, 0, 0, 0, 0.4, 8, 0.4);
        p.add(BOX, T.post, 3.2, 9.0, 0, 0, 0, 0.06, 9.5, 0.3, 0.3);
        p.add(BOX, T.stone, -1.6, 8.8, 0, 0, 0, 0, 1.0, 0.9, 0.9);
        p.add(CYL, T.rope, 7.2, 7.4, 0, 0, 0, 0, 0.05, 3.0, 0.05);
        break;
      case 'lighthouse':
        p.add(CYL_T, T.wall, 0, 3.6, 0, 0, 0, 0, 2.0, 7.2, 2.0);
        p.add(CYL, T.roof, 0, 7.4, 0, 0, 0, 0, 2.0, 0.25, 2.0);
        p.add(CYL, T.wallDark, 0, 8.1, 0, 0, 0, 0, 1.2, 1.1, 1.2);
        p.add(CONE, T.roofDark, 0, 9.1, 0, 0, 0, 0, 1.5, 1.0, 1.5);
        break;
      case 'market': {
        p.add(BOX, T.stone, 0, 0.15, 0, 0, 0, 0, 7, 0.3, 4);
        for (let i = 0; i < 5; i++) for (const z of [-1.7, 1.7]) p.add(BOX, T.post, -3 + i * 1.5, 1.4, z, 0, 0, 0, 0.3, 2.4, 0.3);
        const r = gable(7.2, 4, 1.6); p.add(r, T.roof, 0, 2.6, 0); r.dispose();
        p.add(BOX, T.wood, -1.5, 0.6, 0, 0, 0, 0, 0.8, 0.6, 0.8).add(BOX, T.wood, 1.2, 0.6, 0.6, 0, 0, 0, 0.8, 0.6, 0.8);
        break;
      }
      case 'sailloft':
        house(p, 0, 0, 4, 2.6, 3.6, T.wall, T.roofDark);
        p.add(PLANE, T.sail, 0.6, 2.0, 1.35, 0, 0, 0, 0.9, 2.2, 1).add(PLANE, T.sail, -0.8, 1.8, 1.35, 0, 0, 0, 0.9, 1.8, 1);
        break;
      case 'quay':
        p.add(BOX, T.stone, 13, -0.15, 1.0, 0, 0, 0, 28, 0.9, 2.2);
        for (let i = 0; i < 8; i++) p.add(CYL, T.post, i * 3.8, 0.5, 1.9, 0, 0, 0, 0.3, 0.5, 0.3);
        p.add(BOX, T.stone, -1.2, 0.0, -1.2, 0.3, 0, 0, 1.6, 0.3, 2.4);
        break;
      case 'customs':
        house(p, 0, 0, 3.2, 3.2, 3.4, T.wall, T.roof);
        p.add(CYL, T.paper, 0, 3.0, 1.62, Math.PI / 2, 0, 0, 1.0, 0.08, 1.0);
        p.add(CYL, T.mast, 1.9, 2.8, 1.9, 0, 0, 0, 0.1, 5.6, 0.1);
        p.add(PLANE, T.paper, 2.5, 5.2, 1.9, 0, 0, 0, 1.1, 0.7, 1);
        break;
    }
    return p.merge();
  }

  private makeSlipView(i: number, cls: number): SlipView {
    const look = LOOKS[cls];
    const group = new THREE.Group();
    group.rotation.y = -Math.PI / 2;
    const bp = new Parts();
    const len = look.L + 3;
    bp.add(BOX, T.ramp, 0.5, 0.12, 0, 0, 0, -0.04, len, 0.24, 1.6);
    for (let k = 0; k < 6; k++) bp.add(BOX, T.wood, -len / 2 + 1 + k * (len - 1.5) / 5, 0.3 - k * 0.03, 0, 0, 0, 0, 0.2, 0.16, look.B + 0.5);
    for (let k = -2; k <= 2; k++) for (const sd of [-1, 1]) bp.add(BOX, T.post, k * look.L / 5.5, HULL_Y - 0.1, sd * (look.B / 2 + 0.18), 0, 0, sd * 0.0, 0.1, 0.8, 0.1);
    keelParts(bp, cls, HULL_Y);
    if (look.highStern) {
      // Achterkastell erscheint mit dem obersten Gang (fester Teil, sehr schlicht)
    }
    const base = this.mesh(bp.merge(), {});
    const pm = plankMatrices(cls);
    const planks = this.im(BOX, pm.length, { tone: T.plank, thick: true });
    pm.forEach((m, k) => planks.setMatrixAt(k, m));
    planks.position.y = HULL_Y;
    const fm = frameMatrices(cls);
    const frames = this.im(BOX, Math.max(1, fm.list.length), { tone: T.frame, thick: true });
    fm.list.forEach((m, k) => frames.setMatrixAt(k, m));
    frames.position.y = HULL_Y;
    (frames.material as THREE.ShaderMaterial).uniforms.uId.value = (planks.material as THREE.ShaderMaterial).uniforms.uId.value;
    const rig = rigLayout(cls);
    const spars = this.im(CYL, Math.max(1, rig.spars.length), { tone: T.mast });
    rig.spars.forEach((m, k) => spars.setMatrixAt(k, m));
    spars.position.y = HULL_Y;
    const sails = this.im(PLANE, Math.max(1, rig.sails.length), { tone: T.sail, idAttr: true });
    const sids = new Float32Array(Math.max(1, rig.sails.length));
    for (let k = 0; k < sids.length; k++) sids[k] = this.nextId();
    sails.geometry = SAIL.clone();
    sails.geometry.setAttribute('aInstId', new THREE.InstancedBufferAttribute(sids, 1));
    sails.position.y = HULL_Y;
    const ap = new Parts();
    const bowX = look.L / 2;
    ap.add(BOX, T.fill, bowX - 0.1, HULL_Y + look.D * 0.85, 0, 0, 0, 0, 0.5, 0.4, look.B * 0.45);
    for (const sd of [-1, 1]) ap.add(BOX, T.fill, look.L * 0.15, HULL_Y - 0.2, sd * (look.B / 2 + 0.35), 0, 0, 0, 0.9, 0.35, 0.3);
    const accent = this.mesh(ap.merge(), { accent: true });
    group.add(base, planks, frames, spars, sails, accent);
    this.world.add(group);
    const v: SlipView = { cls, group, base, planks, frames, perStrake: fm.perStrake, spars, sails, rig, accent, lastPlankT: -1e9, shown: 0 };
    void i;
    return v;
  }

  private disposeSlipView(v: SlipView): void {
    this.world.remove(v.group);
    v.group.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.geometry && m.geometry !== BOX && m.geometry !== CYL && m.geometry !== PLANE) m.geometry.dispose();
      if (m.material) (m.material as THREE.Material).dispose();
    });
  }

  slipX(i: number): number { return SLIP_X0 + i * this.gap; }

  // ---------- Zustand -> Szene ----------
  private sync(s: GameState, tq: number): void {
    const wk = s.coast;
    if (wk !== this.worldKey) { this.buildWorld(s); this.worldKey = wk; this.layoutKey = ''; }
    const lk = `${s.tier}|${s.plans >= 2}|${s.kontor}`;
    if (lk !== this.layoutKey) { this.layout(s); this.layoutKey = lk; }
    // Hellinge
    while (this.slipViews.length > s.slips.length) this.disposeSlipView(this.slipViews.pop()!);
    s.slips.forEach((sl, i) => {
      let v = this.slipViews[i];
      if (!v || v.cls !== sl.cls) {
        if (v) this.disposeSlipView(v);
        v = this.makeSlipView(i, sl.cls);
        this.slipViews[i] = v;
      }
      v.group.position.set(this.slipX(i), 0, SLIP_Z);
      const c = CLASSES[sl.cls];
      const N = visibleCount(sl.cls);
      const shown = sl.ready ? N : Math.min(N, Math.round(sl.planks / c.planks * N));
      v.planks.count = shown;
      v.shown = shown;
      const look = LOOKS[sl.cls];
      const done = Math.floor(shown / (look.F * 2));
      v.frames.count = shown >= N ? 0 : Math.max(0, (look.S - done) * v.perStrake);
      const hullDone = shown >= N;
      const rf = c.rig > 0 ? Math.min(1, sl.rig / c.rig) : 0;
      const showRig = hullDone && c.rig > 0 && rf > 0;
      v.spars.count = showRig ? v.rig.spars.length : 0;
      const tmp = new THREE.Matrix4();
      let n = 0;
      if (showRig) {
        const ns = v.rig.sails.length;
        v.rig.sails.forEach((sa, k) => {
          const f = Math.max(0, Math.min(1, rf * ns - k));
          if (f > 0.02) v.sails.setMatrixAt(n++, sailMatrix(sa, f, tmp));
        });
        v.sails.instanceMatrix.needsUpdate = true;
      }
      v.sails.count = n;
      v.accent.visible = sl.ready;
    });
    // naechster Bauplatz als Vorzeichnung
    const nextFree = s.berths < MAX_BERTHS[s.tier] && s.firstLaunchAt !== null;
    this.sketchSlip.visible = nextFree;
    this.sketchSlip.position.set(this.slipX(s.berths), 0, SLIP_Z);
    this.sketchSlip.rotation.y = -Math.PI / 2;

    // Werftziele: gebaut oder naechstes als Vorzeichnung
    const next = GOALS.find((g) => !s.goals.includes(g.id));
    const showGoals = s.tier >= 1 || s.goals.length > 0;
    for (const g of GOALS) {
      const b = this.buildings.get('goal:' + g.id)!;
      const built = s.goals.includes(g.id);
      b.visible = built || (showGoals && next?.id === g.id);
      this.setSketch(b, !built);
      const rv = this.reveal.get(g.id);
      const u = (b.material as THREE.ShaderMaterial).uniforms;
      if (rv !== undefined) {
        const t = (this.now - rv) / 800;
        if (t >= 1) { this.reveal.delete(g.id); u.uClipY.value = -1e9; } else u.uClipY.value = 12 * (1 - t) - 1;
      } else u.uClipY.value = -1e9;
    }
    this.buildings.get('jetty')!.visible = s.kontor && !s.goals.includes('quay');
    this.buildings.get('spit')!.visible = true;
    this.beam.visible = s.goals.includes('lighthouse');
    this.beam.rotation.y = tq * 0.6;
    if (this.opts.reducedMotion) this.beam.rotation.y = 0.8;

    // Engpass in Akzent
    const bn = bottleneck(s);
    const accKey: Record<string, string> = { woodcutter: 'hut', sawpit: 'sawpit', carpenter: 'bench' };
    for (const k of ['hut', 'sawpit', 'bench']) {
      const b = this.buildings.get(k)!;
      this.setAccent(b, bn !== null && accKey[bn] === k);
      b.visible = k === 'bench' ? s.stations.carpenter > 0 : s.gifted || s.driftwood <= 0;
    }
    if (bn && accKey[bn]) {
      const b = this.buildings.get(accKey[bn])!;
      this.arrow.visible = true;
      const bob = this.opts.reducedMotion ? 0 : Math.round(Math.sin(tq * 4) * 2) * 0.1;
      this.arrow.position.set(b.position.x, 3.6 + bob, b.position.z);
    } else this.arrow.visible = false;

    this.syncStacks(s);
    this.syncFigures(s, tq);
    this.syncFleet(s, tq);
    this.syncAmbient(s, tq);
  }

  private syncStacks(s: GameState): void {
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), pos = new THREE.Vector3();
    const cap = storageCap(s);
    const lvl = (v: number, c: number) => Math.min(6, Math.ceil(v / Math.max(1, c) * 6 - 1e-9));
    // Staemme (6 Stufen x 4)
    let n = 0;
    if (s.driftwood <= 0) {
      const L = lvl(s.logs, cap.p) || 1;
      q.setFromEuler(new THREE.Euler(Math.PI / 2, 0, 0));
      for (let r = 0; r < L; r++) for (let c = 0; c < 4 - (r % 2); c++) {
        m.compose(pos.set(-19.5 + (c - 1.5) * 0.4 + (r % 2) * 0.2, 0.2 + r * 0.34, -5.2), q, sc.set(0.4, 2.4, 0.4));
        this.logsIM.setMatrixAt(n++, m);
      }
    }
    this.logsIM.count = n; this.logsIM.instanceMatrix.needsUpdate = true;
    // Planken
    n = 0;
    if (s.driftwood <= 0) {
      const L = lvl(s.stockP, cap.p) * 2 || 1;
      q.identity();
      for (let r = 0; r < L; r++) for (let c = 0; c < 4; c++) {
        m.compose(pos.set(-10.2, 0.07 + r * 0.14, -5.0 + (c - 1.5) * 0.4), q, sc.set(2.6, 0.12, 0.36));
        this.planksIM.setMatrixAt(n++, m);
      }
    }
    this.planksIM.count = n; this.planksIM.instanceMatrix.needsUpdate = true;
    // Taurollen
    n = 0;
    if (s.plans >= 2) {
      const L = Math.max(1, lvl(s.stockR, cap.r) * 2);
      for (let k = 0; k < L; k++) {
        m.compose(pos.set(12 + (k % 4) * 0.9, 0.18 + Math.floor(k / 4) * 0.32, -10.8), q.identity(), sc.set(0.75, 0.3, 0.75));
        this.ropeIM.setMatrixAt(n++, m);
      }
    }
    this.ropeIM.count = n; this.ropeIM.instanceMatrix.needsUpdate = true;
    // Treibholz (Groesse nach Menge)
    n = 0;
    if (s.driftwood > 0) {
      const cnt = Math.ceil(s.driftwood / 300 * 22);
      let x = 11;
      for (let k = 0; k < cnt; k++) {
        x = (x * 16807) % 2147483647;
        const r1 = x / 2147483647;
        const row = Math.floor(k / 6), col = k % 6;
        q.setFromEuler(new THREE.Euler(0, 0.35 + (r1 - 0.5) * 0.5, Math.PI / 2));
        m.compose(pos.set(SLIP_X0 - 4.4 + (r1 - 0.5) * 0.5 + row * 0.12, 0.11 + row * 0.2, SLIP_Z + 0.4 + (col - 2.5) * 0.24 + row * 0.1), q, sc.set(0.2, 1.4 + r1 * 0.8, 0.2));
        this.driftIM.setMatrixAt(n++, m);
      }
    }
    this.driftIM.count = n; this.driftIM.instanceMatrix.needsUpdate = true;
  }

  private figure(n: number, x: number, z: number, ry: number, swing: number): number {
    if (n >= 48) return n;
    const m = new THREE.Matrix4(), q = new THREE.Quaternion().setFromAxisAngle(UP, ry);
    m.compose(new THREE.Vector3(x, 0.36, z), q, new THREE.Vector3(0.42, 0.72, 0.42));
    this.figBody.setMatrixAt(n, m);
    m.compose(new THREE.Vector3(x, 0.86, z), q, new THREE.Vector3(0.3, 0.3, 0.3));
    this.figHead.setMatrixAt(n, m);
    const arm = new THREE.Vector3(0.25, 0, 0.12).applyQuaternion(q);
    const aq = q.clone().multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), -0.4 - swing * 1.1));
    m.compose(new THREE.Vector3(x + arm.x, 0.62 + swing * 0.1, z + arm.z), aq, new THREE.Vector3(0.48, 0.07, 0.07));
    this.figArm.setMatrixAt(n, m);
    return n + 1;
  }

  private syncFigures(s: GameState, tq: number): void {
    const cap = this.opts.phone || this.cssW < 600 ? 3 : 5;
    const winter = s.coast === 'ice' && s.t % 600 >= 420;
    const beat = Math.floor(tq * ANIM_FPS / (winter ? 3 : 2));
    const sw = (k: number) => (this.opts.reducedMotion ? 0.3 : ((beat + k) % 3 === 0 ? 1 : 0));
    let n = 0;
    const wc = Math.min(cap, s.stations.woodcutter);
    for (let k = 0; k < wc; k++) n = this.figure(n, -21 - (k % 3) * 1.2, -5.8 - Math.floor(k / 3) * 1.3 + (k % 2) * 0.4, 0.8, sw(k));
    const sp = Math.min(cap, s.stations.sawpit);
    for (let k = 0; k < sp; k++) n = this.figure(n, -14.6 + (k - (sp - 1) / 2) * 1.0, -5.6, 0, sw(k + 1));
    const cp = Math.min(cap, s.stations.carpenter);
    for (let k = 0; k < cp; k++) {
      const i = k % Math.max(1, s.slips.length);
      const look = LOOKS[s.slips[i]?.cls ?? 0];
      const side = Math.floor(k / Math.max(1, s.slips.length)) % 2 === 0 ? -1 : 1;
      n = this.figure(n, this.slipX(i) + side * (look.B / 2 + 0.7), SLIP_Z + (k % 3) * 0.9 - 0.9, side > 0 ? -Math.PI / 2 : Math.PI / 2, sw(k + 2));
    }
    if (s.plans >= 2) {
      const rw = Math.min(cap, s.stations.ropewalk);
      for (let k = 0; k < rw; k++) {
        const walk = this.opts.reducedMotion ? 0 : ((beat + k * 7) % 24) / 24;
        n = this.figure(n, -6 + k * 3.4 + walk * 2, -11.6, Math.PI, 0);
      }
    }
    this.figBody.count = this.figHead.count = this.figArm.count = n;
    for (const im of [this.figBody, this.figHead, this.figArm]) im.instanceMatrix.needsUpdate = true;
  }

  /** Flotte im Hafen: wartende Schiffe an der Kaimauer, aus- und einlaufende Schiffe, Stapellauf. */
  private syncFleet(s: GameState, tq: number): void {
    const counts = new Array(CLASSES.length).fill(0);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), one = new THREE.Vector3(1, 1, 1);
    const qx0 = this.rightEdge + 7;
    const slot = (k: number, cls: number) => {
      const L = LOOKS[cls];
      return new THREE.Vector3(qx0 + k * 4.8, WATER_Y + 0.15, 5.4 + L.L / 2);
    };
    const exit = new THREE.Vector3(this.rightEdge + 46, WATER_Y + 0.15, 36);
    const put = (cls: number, p: THREE.Vector3, dir: THREE.Vector3) => {
      const im = this.fleetIM[cls];
      if (counts[cls] >= FLEET_CAP) return;
      const ang = Math.atan2(-dir.z, dir.x);
      q.setFromAxisAngle(UP, ang);
      m.compose(p, q, one);
      im.setMatrixAt(counts[cls]++, m);
    };
    const toWater = new THREE.Vector3(0, 0, 1);
    let shown = 0;
    s.fleet.forEach((sh, i) => {
      if (shown >= 16) return;
      const k = i % 12;
      const at = slot(k, sh.cls);
      if (sh.rem <= 0) { put(sh.cls, at, toWater); shown++; return; }
      const el = sh.dur - sh.rem;
      if (el < 6 && !this.opts.reducedMotion) {
        const e = (el / 6) ** 2;
        const p = at.clone().lerp(exit, e);
        put(sh.cls, p, exit.clone().sub(at)); shown++;
      } else if (sh.rem < 5 && !this.opts.reducedMotion) {
        const e = 1 - (1 - (5 - sh.rem) / 5) ** 2;
        const p = exit.clone().lerp(at, e);
        put(sh.cls, p, exit.clone().sub(at)); shown++;
      }
    });
    // Stapellauf-Geister
    this.ghosts = this.ghosts.filter((g) => this.now - g.t0 < 4600);
    for (const g of this.ghosts) {
      const t = (this.now - g.t0) / 1000;
      const L = LOOKS[g.cls];
      const z0 = SLIP_Z, z1 = SHORE_Z + L.L / 2 + 1.2;
      let p: THREE.Vector3;
      if (t < 0.2) p = new THREE.Vector3(g.x, HULL_Y, z0);
      else if (t < 1.4) {
        const e = ((t - 0.2) / 1.2) ** 2;
        p = new THREE.Vector3(g.x, HULL_Y + (WATER_Y + 0.15 - HULL_Y) * e, z0 + (z1 - z0) * e);
      } else {
        const e = Math.min(1, (t - 1.4) / 3.2);
        const from = new THREE.Vector3(g.x, WATER_Y + 0.15, z1);
        const to = g.kept ? slot(0, g.cls).add(new THREE.Vector3(0, 0, 6)) : exit;
        p = from.lerp(to, e * e);
        if (e >= 1) continue;
        put(g.cls, p, to.clone().sub(new THREE.Vector3(g.x, 0, z1)));
        continue;
      }
      put(g.cls, p, toWater);
    }
    this.fleetIM.forEach((im, k) => { im.count = counts[k]; im.instanceMatrix.needsUpdate = true; });
    void tq;
  }

  private syncAmbient(s: GameState, tq: number): void {
    const still = this.opts.reducedMotion;
    // Moewen
    const g = still ? 0 : 4;
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), v = new THREE.Vector3(), sc = new THREE.Vector3(1, 1, 1);
    for (let k = 0; k < g; k++) {
      const a = tq * 0.35 + k * 1.7;
      v.set(this.camX + Math.cos(a) * (6 + k * 2), 7 + k * 0.8 + Math.sin(a * 2.3) * 0.4, 4 + Math.sin(a) * 4);
      q.setFromAxisAngle(UP, -a);
      const flap = Math.floor(tq * ANIM_FPS + k) % 4 < 2 ? 1 : 0.4;
      m.compose(v, q, sc.set(1, flap, 1));
      this.gullIM.setMatrixAt(k, m);
    }
    this.gullIM.count = g; this.gullIM.instanceMatrix.needsUpdate = true;
    // Wimpel (Rueckenwind: staerker)
    const wind = s.tailwindLog.length > 0 && s.t - s.tailwindLog[s.tailwindLog.length - 1] < 2;
    const fl = still ? 0 : Math.floor(tq * ANIM_FPS) % (wind ? 2 : 4);
    this.pennant.rotation.y = (fl === 0 ? 0.25 : -0.15) * (wind ? 2 : 1);
    this.pennant.scale.set(wind ? 1.3 : 1, 1, 1);
    // Flaschenpost
    if (s.bottle) {
      const f = (s.t - s.bottle.at) / Math.max(1, s.bottle.until - s.bottle.at);
      this.bottle.visible = true;
      this.bottle.position.set(this.camX - 14 + f * 28, WATER_Y + 0.1 + (still ? 0 : Math.round(Math.sin(tq * 3)) * 0.05), SHORE_Z + 6);
      this.bottle.rotation.y = still ? 0 : tq;
    } else this.bottle.visible = false;
    // Lastkahn (Bauholz-Export)
    const cap = storageCap(s);
    if (s.driftwood <= 0 && s.stockP >= cap.p * 0.98 && this.now >= this.nextBarge && this.now - this.bargeT0 > 12000) {
      this.bargeT0 = this.now;
      this.nextBarge = this.now + 40000 + Math.random() * 50000;
    }
    const bt = (this.now - this.bargeT0) / 12000;
    if (bt >= 0 && bt < 1 && !still) {
      this.barge.visible = true;
      this.barge.position.set(-12 - bt * 40, WATER_Y + 0.05, SHORE_Z + 3 + bt * 6);
      this.barge.rotation.y = 0.15;
    } else this.barge.visible = false;
    // Schnee im Winter
    const winter = s.coast === 'ice' && s.t % 600 >= 420 && !still;
    let n = 0;
    if (winter) {
      for (let k = 0; k < 100; k++) {
        const x = this.camX - 25 + ((k * 37) % 50);
        const y = 14 - ((tq * 1.5 + k * 0.37) % 14);
        m.compose(v.set(x, y, -8 + ((k * 53) % 24)), q.identity(), sc.set(0.12, 0.12, 0.12));
        this.snowIM.setMatrixAt(n++, m);
      }
    }
    this.snowIM.count = n; this.snowIM.instanceMatrix.needsUpdate = true;
  }

  // ---------- Ereignisse ----------
  private onEvents(s: GameState, events: GameEvent[]): void {
    for (const e of events) {
      switch (e.type) {
        case 'plank': {
          if (this.opts.reducedMotion) break;
          const v = this.slipViews[e.slip];
          if (!v || this.now - v.lastPlankT < 120) break;
          v.lastPlankT = this.now;
          const a = s.driftwood > 0 ? new THREE.Vector3(SLIP_X0 - 4.2, 0.6, SLIP_Z + 1.6) : new THREE.Vector3(-10.2, 0.8, -5);
          const pm = plankMatrices(v.cls);
          const idx = Math.min(pm.length - 1, v.shown);
          const b = new THREE.Vector3().setFromMatrixPosition(pm[idx]);
          b.y += HULL_Y;
          b.applyMatrix4(v.group.matrixWorld);
          const look = LOOKS[v.cls];
          const big = e.n / CLASSES[v.cls].planks * visibleCount(v.cls) > 2.5;
          this.flyers.push({ a, b, t0: this.now, dur: 350, h: Math.max(1.5, look.D * 1.5), s: big ? 1.8 : 1, slip: e.slip });
          if (this.flyers.length > 40) this.flyers.shift();
          break;
        }
        case 'launched': {
          if (this.opts.reducedMotion) break;
          this.ghosts.push({ cls: e.cls, x: this.slipX(e.slip), t0: this.now, kept: e.kept });
          const look = LOOKS[e.cls];
          setTimeout(() => this.splash(new THREE.Vector3(this.slipX(e.slip), WATER_Y + 0.2, SHORE_Z + look.L / 2 + 1), 10), 1400);
          break;
        }
        case 'goal':
          this.reveal.set(e.id, this.now);
          break;
        case 'tripReturned':
          break;
      }
    }
  }

  private splash(p: THREE.Vector3, n: number): void {
    for (let k = 0; k < n; k++) {
      const a = Math.random() * Math.PI * 2;
      this.specks.push({ p: p.clone(), v: new THREE.Vector3(Math.cos(a) * 2, 2 + Math.random() * 2, Math.sin(a) * 2 + 1), t0: this.now, life: 600 });
    }
    if (this.specks.length > 80) this.specks.splice(0, this.specks.length - 80);
    this.dirty = true;
  }

  private animateFx(): boolean {
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), v = new THREE.Vector3(), sc = new THREE.Vector3();
    let n = 0;
    this.flyers = this.flyers.filter((f) => {
      const t = (this.now - f.t0) / f.dur;
      if (t >= 1) {
        for (let k = 0; k < 3; k++) {
          const a = Math.random() * 6.28;
          this.specks.push({ p: f.b.clone(), v: new THREE.Vector3(Math.cos(a), 1.5, Math.sin(a)), t0: this.now, life: 300 });
        }
        return false;
      }
      v.copy(f.a).lerp(f.b, t);
      v.y += Math.sin(Math.PI * t) * f.h;
      q.setFromEuler(new THREE.Euler(0, t * 2, t * 4));
      m.compose(v, q, sc.set(1.4 * f.s, 0.14 * f.s, 0.4 * f.s));
      if (n < 40) this.flyIM.setMatrixAt(n++, m);
      return true;
    });
    this.flyIM.count = n; this.flyIM.instanceMatrix.needsUpdate = true;
    n = 0;
    this.specks = this.specks.filter((sp) => {
      const t = (this.now - sp.t0) / 1000;
      if (t * 1000 >= sp.life) return false;
      v.copy(sp.p).addScaledVector(sp.v, t);
      v.y -= 4.9 * t * t;
      m.compose(v, q.identity(), sc.set(0.16, 0.16, 0.16));
      if (n < 80) this.dustIM.setMatrixAt(n++, m);
      return true;
    });
    this.dustIM.count = n; this.dustIM.instanceMatrix.needsUpdate = true;
    return this.flyers.length > 0 || this.specks.length > 0 || this.ghosts.length > 0 || this.reveal.size > 0;
  }

  // ---------- Kamera ----------
  private defaultCam(s: GameState): void {
    const beach = s.tier === 0 && s.berths <= 2 && !s.kontor;
    const phone = this.opts.phone || this.cssW < 600;
    if (!this.userZoom) this.zoomLevel = beach ? 0 : (s.berths > 4 && !phone && this.cssW >= 900 ? 2 : 1);
    if (!this.userPanned) {
      if (beach) this.camXGoal = SLIP_X0 - 1.2 + (s.berths - 1) * this.gap * 0.5;
      else this.camXGoal = this.zoomLevel === 2 ? (this.slipX(0) + this.rightEdge + 20) / 2 - 6 : this.slipX(Math.max(0, (s.berths - 1) / 2)) - 2;
    }
  }

  private extents(): [number, number] {
    return [-30, this.rightEdge + 34];
  }

  private placeCamera(): void {
    const phone = this.opts.phone || this.cssW < 600;
    const tablet = !phone && this.cssW < 1100;
    const target = zoomHeights(phone, tablet)[this.zoomLevel];
    this.viewH = target;
    const aspect = this.W / this.H;
    // hochkant: Hoehe so begrenzen, dass die Breite reicht
    let vh = this.viewH;
    if (aspect < 1) vh = Math.max(vh * 0.8, this.viewH * 0.9 / Math.max(aspect, 0.6) * 0.75);
    const [lo, hi] = this.extents();
    const halfW = vh * aspect / 2;
    this.camXGoal = Math.min(Math.max(this.camXGoal, lo + halfW * 0.6), hi - halfW * 0.6);
    if (this.opts.reducedMotion) this.camX = this.camXGoal;
    else {
      const d = this.camXGoal - this.camX;
      this.camX = Math.abs(d) < 0.01 ? this.camXGoal : this.camX + d * 0.18;
    }
    const tz = this.zoomLevel === 0 ? SLIP_Z + 0.8 : this.zoomLevel === 1 ? (phone ? -0.6 : -2.5) : -4.5;
    const ty = this.zoomLevel === 0 ? 0.8 : 1.5;
    const tgt = new THREE.Vector3(this.camX, ty, tz);
    const c = this.cam;
    c.left = -vh * aspect / 2; c.right = vh * aspect / 2; c.top = vh / 2; c.bottom = -vh / 2;
    c.updateProjectionMatrix();
    const dir = new THREE.Vector3(Math.sin(CAMERA.yaw) * Math.cos(CAMERA.pitch), Math.sin(CAMERA.pitch), Math.cos(CAMERA.yaw) * Math.cos(CAMERA.pitch));
    c.position.copy(tgt).addScaledVector(dir, CAMERA.dist);
    c.lookAt(tgt);
    c.updateMatrixWorld();
    // auf ganze Stichpixel einrasten
    const o = new THREE.Vector3(0, 0, 0).project(c);
    const px = (o.x * 0.5 + 0.5) * this.W, py = (o.y * 0.5 + 0.5) * this.H;
    const fx = px - Math.round(px), fy = py - Math.round(py);
    const wpp = vh / this.H;
    const right = new THREE.Vector3().setFromMatrixColumn(c.matrixWorld, 0);
    const up = new THREE.Vector3().setFromMatrixColumn(c.matrixWorld, 1);
    c.position.addScaledVector(right, fx * wpp).addScaledVector(up, fy * wpp);
    c.updateMatrixWorld();
    const o2 = new THREE.Vector3(0, 0, 0).project(c);
    (this.waterMat.uniforms.uCamOff.value as THREE.Vector2).set(-Math.round((o2.x * 0.5 + 0.5) * this.W), -Math.round((o2.y * 0.5 + 0.5) * this.H));
  }

  focusSlip(i: number): void {
    this.userPanned = true;
    this.camXGoal = this.slipX(i);
    if (this.zoomLevel === 2) this.setZoom(1);
    this.dirty = true;
  }

  pan(dxCss: number): void {
    this.userPanned = true;
    const wpp = this.viewH / this.H * this.dpr / this.p;
    this.camXGoal -= dxCss * wpp;
    if (this.opts.reducedMotion) this.camX = this.camXGoal;
    else this.camX = this.camXGoal;
    this.dirty = true;
  }

  zoom(dir: 1 | -1): void {
    this.userZoom = true;
    this.setZoom(Math.max(0, Math.min(2, this.zoomLevel + dir)));
  }

  private setZoom(l: number): void {
    if (l === this.zoomLevel) return;
    this.zoomLevel = l;
    // Raster-Ueberblendung: das letzte Bild liegt schon in rtPrev (Tausch nach jedem Bild)
    this.mixStart = this.opts.reducedMotion ? this.now - 1000 : this.now;
    this.dirty = true;
  }

  // ---------- Bild ----------
  frame(s: GameState, events: GameEvent[], now: number): void {
    this.now = now;
    this.stateRef = s;
    if (this.lost) return;
    const tick = Math.floor(now / (1000 / ANIM_FPS));
    const tq = tick / ANIM_FPS;
    if (events.length) this.onEvents(s, events);
    const ambient = !this.opts.reducedMotion && !this.opts.calm;
    const sig = this.signature(s);
    const fxActive = this.animateFx();
    const camMoving = Math.abs(this.camX - this.camXGoal) > 0.01;
    const mixing = now - this.mixStart < 400;
    const changed = sig !== this.lastSig;
    const tickChanged = tick !== this.lastTick;
    if (!(this.dirty || changed || fxActive || camMoving || mixing || (tickChanged && (ambient || s.fleet.length > 0 || s.bottle)))) return;
    this.lastSig = sig;
    this.lastTick = tick;
    this.dirty = false;
    this.defaultCam(s);
    this.sync(s, tq);
    this.waterMat.uniforms.uTime.value = ambient ? tq : 0;
    this.placeCamera();
    this.render(now);
  }

  private signature(s: GameState): string {
    let a = `${s.coast}${s.tier}${s.berths}${s.plans}${s.kontor}${s.goals.length}${s.fleet.length}${s.gifted}${Math.ceil(s.driftwood / 15)}`;
    for (const sl of s.slips) a += `|${sl.cls}${sl.ready ? 'r' : ''}${Math.round(sl.planks / CLASSES[sl.cls].planks * visibleCount(sl.cls))},${Math.round(sl.rig / Math.max(1, CLASSES[sl.cls].rig) * 20)}`;
    a += `|${s.stations.carpenter},${s.stations.woodcutter},${s.stations.sawpit},${s.stations.ropewalk}|${bottleneck(s)}`;
    return a;
  }

  private render(now: number): void {
    const r = this.renderer;
    const U = this.U;
    this.cam.layers.set(0);
    U.uPass.value = 0;
    r.setRenderTarget(this.rt);
    r.setClearColor(0x000000, 0);
    r.clear(true, true, true);
    r.render(this.scene, this.cam);
    // Vorzeichnungs-Durchgang
    let sketch = false;
    this.scene.traverseVisible((o) => { if (o.layers.mask === 2) sketch = true; });
    this.outMat.uniforms.uSketchOn.value = sketch ? 1 : 0;
    if (sketch) {
      U.uPass.value = 1;
      this.cam.layers.enableAll();
      const wv = this.waterMat;
      const water = this.world.children.find((c) => (c as THREE.Mesh).material === wv);
      if (water) water.visible = false;
      r.setRenderTarget(this.rtSk);
      r.clear(true, true, true);
      r.render(this.scene, this.cam);
      if (water) water.visible = true;
      U.uPass.value = 0;
      this.cam.layers.set(0);
    }
    // Ausgabe
    const u = this.outMat.uniforms;
    u.tSrc.value = this.rt.texture;
    u.tPrev.value = this.rtPrev.texture;
    u.tSk.value = this.rtSk.texture;
    u.uMix.value = Math.min(1, (now - this.mixStart) / 400);
    r.setRenderTarget(null);
    r.setClearColor(hexColor(this.theme.paper), 1);
    r.setViewport(0, 0, this.devW, this.devH);
    r.clear(true, true, true);
    r.setViewport(0, this.devH - this.H * this.p, this.W * this.p, this.H * this.p);
    r.render(this.outScene, this.outCam);
    r.setViewport(0, 0, this.devW, this.devH);
    // fuer die Ueberblendung: aktuelles Bild auch in rtPrev, sobald fertig gemischt
    if (u.uMix.value >= 1) { const t = this.rt; this.rt = this.rtPrev; this.rtPrev = t; }
  }

  // ---------- Eingabe-Hilfen ----------
  private ndc(clientX: number, clientY: number): THREE.Vector2 {
    const rect = this.canvas.getBoundingClientRect();
    const w = this.W * this.p / this.dpr, h = this.H * this.p / this.dpr;
    return new THREE.Vector2(((clientX - rect.left) / w) * 2 - 1, 1 - ((clientY - rect.top) / h) * 2);
  }

  hitTest(clientX: number, clientY: number): { kind: 'ship'; slip: number } | { kind: 'bottle' } | null {
    const s = this.stateRef;
    if (!s) return null;
    const rc = new THREE.Raycaster();
    rc.setFromCamera(this.ndc(clientX, clientY), this.cam);
    if (s.bottle && this.bottle.visible) {
      const sp = new THREE.Sphere(this.bottle.position.clone(), 1.6);
      if (rc.ray.intersectsSphere(sp)) return { kind: 'bottle' };
    }
    let best: { slip: number; d: number } | null = null;
    s.slips.forEach((sl, i) => {
      if (!sl.ready) return;
      const v = this.slipViews[i];
      if (!v) return;
      const look = LOOKS[sl.cls];
      const inv = new THREE.Matrix4().copy(v.group.matrixWorld).invert();
      const ray = rc.ray.clone().applyMatrix4(inv);
      const top = HULL_Y + look.D * (look.masts ? 3.6 : 1.6) + 0.5;
      const box = new THREE.Box3(new THREE.Vector3(-look.L / 2 - 0.5, 0, -look.B / 2 - 0.6), new THREE.Vector3(look.L / 2 + 0.5, top, look.B / 2 + 0.6));
      const hit = ray.intersectBox(box, new THREE.Vector3());
      if (hit) {
        const d = hit.applyMatrix4(v.group.matrixWorld).distanceTo(rc.ray.origin);
        if (!best || d < best.d) best = { slip: i, d };
      }
    });
    const b = best as { slip: number; d: number } | null;
    return b ? { kind: 'ship', slip: b.slip } : null;
  }

  private toCss(p: THREE.Vector3): { x: number; y: number; visible: boolean } {
    const v = p.clone().project(this.cam);
    const w = this.W * this.p / this.dpr, h = this.H * this.p / this.dpr;
    const x = (v.x * 0.5 + 0.5) * w, y = (1 - (v.y * 0.5 + 0.5)) * h;
    return { x, y, visible: x >= 0 && y >= 0 && x <= w && y <= h };
  }

  anchor(what: { slip: number } | { kontor: true } | { bottle: true }): { x: number; y: number; visible: boolean } | null {
    if ('slip' in what) {
      const v = this.slipViews[what.slip];
      if (!v) return null;
      const look = LOOKS[v.cls];
      const p = new THREE.Vector3(look.L / 2 - 0.3, HULL_Y + look.D * 1.4, 0).applyMatrix4(v.group.matrixWorld);
      return this.toCss(p);
    }
    if ('kontor' in what) return this.toCss(this.pennant.getWorldPosition(new THREE.Vector3()).add(new THREE.Vector3(0, 0.6, 0)));
    if (!this.bottle.visible) return null;
    return this.toCss(this.bottle.position.clone().add(new THREE.Vector3(0, 0.8, 0)));
  }

  tapFx(clientX: number, clientY: number, kind: 'material' | 'time' | 'none'): void {
    if (this.opts.reducedMotion) return;
    const rc = new THREE.Raycaster();
    rc.setFromCamera(this.ndc(clientX, clientY), this.cam);
    const hit = rc.ray.intersectPlane(new THREE.Plane(UP, -0.3), new THREE.Vector3());
    if (!hit) return;
    const n = kind === 'material' ? 4 : kind === 'time' ? 2 : 1;
    for (let k = 0; k < n; k++) {
      const a = Math.random() * 6.28;
      this.specks.push({ p: hit.clone(), v: new THREE.Vector3(Math.cos(a) * 1.4, 2.2, Math.sin(a) * 1.4), t0: this.now, life: 350 });
    }
    this.dirty = true;
  }

  dispose(): void {
    this.canvas.removeEventListener('webglcontextlost', this.onLost);
    this.canvas.removeEventListener('webglcontextrestored', this.onRestored);
    this.clearWorld();
    this.rt.dispose(); this.rtPrev.dispose(); this.rtSk.dispose();
    this.renderer.dispose();
  }
}

export function createScene(canvas: HTMLCanvasElement): SceneApi | null {
  try {
    const probe = canvas.getContext('webgl2', { antialias: false, alpha: false, preserveDrawingBuffer: false });
    if (!probe) return null;
    const renderer = new THREE.WebGLRenderer({ canvas, context: probe, antialias: false, alpha: false, powerPreference: 'low-power' });
    return new Engraving(canvas, renderer);
  } catch {
    return null;
  }
}

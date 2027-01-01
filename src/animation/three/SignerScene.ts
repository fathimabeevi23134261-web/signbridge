import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { HumanRig, loadHuman } from "./HumanRig";
import { HeroRig, loadHero } from "./HeroRig";
import type { Pose3D } from "./pose3d";

// Imperative three.js renderer for the 3D signer: camera, lights, motion trail
// and drawing on demand. The character is in HeroRig.ts; HumanRig.ts
// is the earlier one.

export type Character = "signer" | "hero";
const load = (c: Character): Promise<HumanRig | HeroRig> => (c === "hero" ? loadHero().then((m) => new HeroRig(m)) : loadHuman().then((m) => new HumanRig(m)));

export type CameraPreset = "front" | "threeQuarter" | "side" | "signer";
/** "portrait" is the closer picture on the home page. */
export type CameraView = CameraPreset | "portrait";

const PRESETS: Record<CameraView, { pos: THREE.Vector3; target: THREE.Vector3; fov: number }> = {
  front: { pos: new THREE.Vector3(0, 240, 880), target: new THREE.Vector3(0, 226, 30), fov: 28 },
  threeQuarter: { pos: new THREE.Vector3(-560, 262, 690), target: new THREE.Vector3(-10, 226, 40), fov: 28 },
  side: { pos: new THREE.Vector3(-860, 250, 180), target: new THREE.Vector3(0, 226, 40), fov: 28 },
  // first person: from the signer's (hidden) eyes looking down into the signing
  // space, so left and right are as the signer sees their own hands
  signer: { pos: new THREE.Vector3(0, 322, 4), target: new THREE.Vector3(0, 160, 64), fov: 52 },
  portrait: { pos: new THREE.Vector3(-32, 242, 500), target: new THREE.Vector3(-32, 236, 30), fov: 28 },
};
/** The hero is smaller than the signer the presets above were made for. */
const HERO_PRESETS: typeof PRESETS = {
  front: { pos: new THREE.Vector3(0, 218, 690), target: new THREE.Vector3(0, 210, 30), fov: 28 },
  threeQuarter: { pos: new THREE.Vector3(-420, 240, 540), target: new THREE.Vector3(-8, 210, 30), fov: 28 },
  side: { pos: new THREE.Vector3(-660, 230, 140), target: new THREE.Vector3(0, 210, 30), fov: 28 },
  signer: { pos: new THREE.Vector3(0, 292, 30), target: new THREE.Vector3(0, 150, 92), fov: 60 },
  portrait: PRESETS.portrait,
};
const CLOSEUP_TARGET = new THREE.Vector3(0, 175, 0);

function materials() {
  return {
    trail: new THREE.MeshBasicMaterial({ color: 0x7a55e0, transparent: true, opacity: 0.22, depthWrite: false }),
    trailDone: new THREE.MeshBasicMaterial({ color: 0x7a55e0, transparent: true, opacity: 0.7, depthWrite: false }),
  };
}
type Mats = ReturnType<typeof materials>;

// ---- Scene ----------------------------------------------------------------------

export class SignerScene {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(28, 480 / 420, 10, 6000);
  private controls: OrbitControls;
  private root = new THREE.Group(); // mirrored for a left-dominant signer
  private human: HumanRig | HeroRig | null = null;
  private pose: Pose3D | null = null;
  private disposed = false;
  private compiling: Promise<unknown> | null = null;
  private trailAll: THREE.Mesh | null = null;
  private trailDone: THREE.Mesh | null = null;
  private mats: Mats;
  private raf = 0;
  private dirty = true;
  private tween: { from: { pos: THREE.Vector3; target: THREE.Vector3; fov: number }; to: { pos: THREE.Vector3; target: THREE.Vector3; fov: number }; t0: number; ms: number } | null = null;
  private preset: CameraView = "front";
  private view: Pose3D["view"] = "avatar";

  constructor(canvas: HTMLCanvasElement, onError: (message: string) => void = () => {}, private character: Character = "hero", onReady: () => void = () => {}) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: "high-performance" });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.mats = materials();

    // lighting: soft key from the front left, cool fill, rim from behind
    this.scene.add(new THREE.HemisphereLight(0xf3f6ff, 0x5b4a40, 1.15));
    const key = new THREE.DirectionalLight(0xfff0de, 2.3);
    key.position.set(-240, 540, 640);
    key.target.position.set(0, 200, 0);
    key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048);
    Object.assign(key.shadow.camera, { left: -300, right: 300, top: 300, bottom: -300, near: 200, far: 1600 });
    key.shadow.bias = -0.0004;
    key.shadow.normalBias = 0.9;
    key.shadow.radius = 3;
    const fill = new THREE.DirectionalLight(0xdbe6ff, 0.75);
    fill.position.set(420, 260, 380);
    const rim = new THREE.DirectionalLight(0xffffff, 0.9);
    rim.position.set(60, 420, -520);
    // it casts no shadow, so it would shine through the hero's hair onto the forehead
    rim.visible = character !== "hero";
    this.scene.add(key, key.target, fill, rim);

    // a faint backdrop catches the signer's shadow (depth cue)
    const backdrop = new THREE.Mesh(new THREE.PlaneGeometry(2400, 1600), new THREE.ShadowMaterial({ opacity: 0.1 }));
    backdrop.position.set(0, 300, -80);
    backdrop.receiveShadow = true;
    this.scene.add(backdrop);

    this.scene.add(this.root);
    load(character)
      .then(async (human) => {
        if (this.disposed) return;
        // the hero has many materials: compiling them on the first frame would freeze the page
        if (character === "hero") await (this.compiling = this.renderer.compileAsync(human.group, this.camera, this.scene));
        if (this.disposed) return;
        this.human = human;
        this.root.add(human.group);
        human.setMirrored(this.root.scale.x < 0);
        if (this.pose) human.setPose(this.pose);
        this.applyPreset(this.preset, false);
        onReady();
      })
      .catch((e) => {
        if (!this.disposed) onError(e instanceof Error ? e.message : "The 3D signer could not be loaded");
      });

    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.12;
    this.controls.enablePan = false;
    // wheel and pinch zoom would trap page scrolling; zoom has its own buttons
    this.controls.enableZoom = false;
    this.controls.minDistance = 160;
    this.controls.maxDistance = 1500;
    // the hero character is only complete from the waist up: no views from below
    if (character === "hero") this.controls.maxPolarAngle = Math.PI / 2 + 0.05;
    // OrbitControls sets touch-action:none, which would trap page scrolling on
    // phones; keep vertical swipes for the page, horizontal drags turn the signer
    canvas.style.touchAction = "pan-y";
    this.controls.addEventListener("start", () => (this.tween = null));
    this.controls.addEventListener("change", () => this.invalidate());
    this.applyPreset("front", false);
  }

  /** Apply a resolved pose (called every frame while playing). */
  setPose(pose: Pose3D) {
    this.pose = pose;
    this.human?.setPose(pose);
    if (pose.view !== this.view) {
      this.view = pose.view;
      this.applyPreset(this.preset, false);
    }
    this.invalidate();
  }

  /** Motion path of the dominant hand for the current clip (null hides it). */
  setTrail(points: THREE.Vector3[] | null, progress: number) {
    if (!points || points.length < 2) {
      if (this.trailAll) this.trailAll.visible = false;
      if (this.trailDone) this.trailDone.visible = false;
      this.invalidate();
      return;
    }
    if (!this.trailAll || this.trailAll.userData.points !== points) {
      this.trailAll?.geometry.dispose();
      this.trailDone?.geometry.dispose();
      if (this.trailAll) this.root.remove(this.trailAll);
      if (this.trailDone) this.root.remove(this.trailDone);
      const curve = new THREE.CatmullRomCurve3(points);
      const n = Math.max(16, points.length * 2);
      this.trailAll = new THREE.Mesh(new THREE.TubeGeometry(curve, n, 1.3, 6, false), this.mats.trail);
      this.trailDone = new THREE.Mesh(new THREE.TubeGeometry(curve, n, 1.6, 6, false), this.mats.trailDone);
      this.trailAll.userData.points = points;
      this.trailDone.userData.segments = n;
      this.root.add(this.trailAll, this.trailDone);
    }
    this.trailAll.visible = true;
    this.trailDone!.visible = true;
    const per = 6 * 6; // indices per tubular segment (radial segments x 6)
    this.trailDone!.geometry.setDrawRange(0, Math.round(this.trailDone!.userData.segments * Math.min(1, Math.max(0, progress))) * per);
    this.invalidate();
  }

  /** Move the camera toward (factor < 1) or away from (factor > 1) what it looks at. */
  zoom(factor: number) {
    this.tween = null;
    const offset = this.camera.position.clone().sub(this.controls.target);
    const len = Math.min(this.controls.maxDistance, Math.max(this.controls.minDistance, offset.length() * factor));
    this.camera.position.copy(this.controls.target).add(offset.setLength(len));
    this.controls.update();
    this.invalidate();
  }

  setMirrored(mirrored: boolean) {
    this.root.scale.x = mirrored ? -1 : 1;
    this.human?.setMirrored(mirrored);
    this.invalidate();
  }

  setPreset(preset: CameraView, animate = true) {
    this.preset = preset;
    this.applyPreset(preset, animate);
  }

  private applyPreset(preset: CameraView, animate: boolean) {
    let p = (this.character === "hero" ? HERO_PRESETS : PRESETS)[preset];
    if (this.view === "closeup") {
      // close-up hand: same viewing angles, aimed at the hand, no body to look out from
      const base = preset === "signer" ? PRESETS.front : p;
      const offset = base.pos.clone().sub(base.target).setLength(preset === "signer" ? 760 : 820);
      p = { pos: CLOSEUP_TARGET.clone().add(offset), target: CLOSEUP_TARGET, fov: 28 };
    }
    // the first-person view looks out from inside the head
    this.human?.setFirstPerson(preset === "signer" && this.view === "avatar");
    const to = { pos: p.pos.clone(), target: p.target.clone(), fov: p.fov };
    if (!animate) {
      this.tween = null;
      this.camera.position.copy(to.pos);
      this.controls.target.copy(to.target);
      this.camera.fov = to.fov;
      this.camera.updateProjectionMatrix();
      this.controls.update();
    } else {
      this.tween = { from: { pos: this.camera.position.clone(), target: this.controls.target.clone(), fov: this.camera.fov }, to, t0: performance.now(), ms: 550 };
    }
    this.invalidate();
  }

  resize(width: number, height: number) {
    if (width <= 0 || height <= 0) return;
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.invalidate();
  }

  /** Request a frame; frames are only drawn when something changed. */
  invalidate() {
    this.dirty = true;
    if (!this.raf) this.raf = requestAnimationFrame(this.frame);
  }

  private frame = (now: number) => {
    this.raf = 0;
    let more = false;
    if (this.tween) {
      const { from, to, t0, ms } = this.tween;
      const k = Math.min(1, (now - t0) / ms);
      const e = k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
      this.camera.position.lerpVectors(from.pos, to.pos, e);
      this.controls.target.lerpVectors(from.target, to.target, e);
      this.camera.fov = from.fov + (to.fov - from.fov) * e;
      this.camera.updateProjectionMatrix();
      if (k >= 1) this.tween = null;
      this.dirty = true;
      more = !!this.tween;
    }
    if (this.controls.update()) {
      this.dirty = true;
      more = true;
    }
    if (this.dirty) {
      this.dirty = false;
      this.renderer.render(this.scene, this.camera);
    }
    if (more) this.raf = requestAnimationFrame(this.frame);
  };

  dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    this.human?.dispose();
    this.controls.dispose();
    this.scene.traverse((o) => {
      if (o instanceof THREE.Mesh) o.geometry.dispose();
    });
    Object.values(this.mats).forEach((m) => m.dispose());
    // three.js still polls the shaders it is compiling, so let it finish first
    if (this.compiling) void this.compiling.finally(() => this.renderer.dispose());
    else this.renderer.dispose();
  }
}

/** True if this browser can create a WebGL context. */
export function webglAvailable(): boolean {
  try {
    const c = document.createElement("canvas");
    return !!(c.getContext("webgl2") || c.getContext("webgl"));
  } catch {
    return false;
  }
}

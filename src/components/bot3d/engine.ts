// One shared WebGL renderer draws every 3D companion on screen. Each view owns a
// plain 2D canvas; per frame the renderer draws that view's bot into a corner of
// its own canvas and the pixels are copied over. This keeps a single GPU context
// no matter how many bots are visible.
import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";

export type Mood = "idle" | "happy" | "sad" | "think" | "wow" | "talk";

export interface BotLook {
  color: string;
  shape: string;
}

const MAX = 512; // largest view, in device pixels
const EYE = "#d9fbff";

let renderer: THREE.WebGLRenderer | null = null;
let failed = false;
let scene: THREE.Scene;
let camera: THREE.PerspectiveCamera;
let rim: THREE.DirectionalLight;
const pointer = { x: -1, y: -1, t: 0 };

function init(): boolean {
  if (renderer) return true;
  if (failed) return false;
  try {
    const canvas = document.createElement("canvas");
    renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, premultipliedAlpha: false, powerPreference: "low-power" });
    renderer.setPixelRatio(1);
    renderer.setSize(MAX, MAX, false);
    renderer.setClearColor(0x000000, 0);
    // Neutral tone mapping keeps the companion colors saturated (ACES washes them out).
    renderer.toneMapping = THREE.NeutralToneMapping;
    renderer.toneMappingExposure = 1.0;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    canvas.addEventListener("webglcontextlost", (e) => {
      e.preventDefault();
      failed = true;
      renderer = null;
      for (const v of views) v.onFail();
    });
    scene = new THREE.Scene();
    const pmrem = new THREE.PMREMGenerator(renderer);
    scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environmentIntensity = 0.55;
    const key = new THREE.DirectionalLight(0xffffff, 1.9);
    key.position.set(2, 3, 4);
    scene.add(key);
    rim = new THREE.DirectionalLight(0x7c5cff, 2.2);
    rim.position.set(-3, 1.5, -2.5);
    scene.add(rim);
    scene.add(new THREE.AmbientLight(0xffffff, 0.25));
    camera = new THREE.PerspectiveCamera(30, 1, 0.1, 50);
    camera.position.set(0, 0.1, 6.2);
    camera.lookAt(0, -0.05, 0);
    window.addEventListener("pointermove", (e) => {
      pointer.x = e.clientX;
      pointer.y = e.clientY;
      pointer.t = performance.now();
    });
    return true;
  } catch {
    failed = true;
    renderer = null;
    return false;
  }
}

export const webglAvailable = () => init();

// ---------------- shared resources ----------------

const geoCache = new Map<string, THREE.BufferGeometry>();
function geo(key: string, make: () => THREE.BufferGeometry) {
  let g = geoCache.get(key);
  if (!g) {
    g = make();
    geoCache.set(key, g);
  }
  return g;
}

function radialTexture(inner: string, outer: string) {
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const g = c.getContext("2d")!;
  const grd = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grd.addColorStop(0, inner);
  grd.addColorStop(1, outer);
  g.fillStyle = grd;
  g.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
let glowTex: THREE.Texture | null = null;
let shadowTex: THREE.Texture | null = null;

function roundedRect(w: number, h: number, r: number) {
  const s = new THREE.Shape();
  const x = -w / 2;
  const y = -h / 2;
  s.moveTo(x + r, y);
  s.lineTo(x + w - r, y);
  s.quadraticCurveTo(x + w, y, x + w, y + r);
  s.lineTo(x + w, y + h - r);
  s.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  s.lineTo(x + r, y + h);
  s.quadraticCurveTo(x, y + h, x, y + h - r);
  s.lineTo(x, y + r);
  s.quadraticCurveTo(x, y, x + r, y);
  return s;
}

function polygon(points: Array<[number, number]>) {
  const s = new THREE.Shape();
  points.forEach(([x, y], i) => (i ? s.lineTo(x, y) : s.moveTo(x, y)));
  s.closePath();
  return s;
}

const EXTRUDE = { depth: 0.7, bevelEnabled: true, bevelThickness: 0.28, bevelSize: 0.22, bevelSegments: 8, curveSegments: 32 };

interface BodySpec {
  body: THREE.BufferGeometry;
  /** front surface depth at the face, and the face centre */
  faceZ: number;
  faceY: number;
  visor: THREE.BufferGeometry;
  curved: boolean;
  antenna: number | null; // top y, or null for none
  ring: boolean;
}

function bodySpec(shape: string): BodySpec {
  switch (shape) {
    case "cube":
      return {
        body: geo("cube", () => new RoundedBoxGeometry(1.75, 1.6, 1.5, 6, 0.42)),
        faceZ: 0.75,
        faceY: 0.02,
        visor: geo("visor-rect", () => new THREE.ShapeGeometry(roundedRect(1.3, 0.78, 0.3), 16)),
        curved: false,
        antenna: 0.8,
        ring: false,
      };
    case "prism":
      return {
        body: geo("prism", () => {
          const g = new THREE.ExtrudeGeometry(polygon([[0, 1.25], [-1.2, -0.85], [1.2, -0.85]]), EXTRUDE);
          g.center();
          g.translate(0, -0.1, 0);
          return g;
        }),
        faceZ: EXTRUDE.depth / 2 + EXTRUDE.bevelThickness,
        faceY: -0.32,
        visor: geo("visor-small", () => new THREE.ShapeGeometry(roundedRect(1.05, 0.56, 0.26), 16)),
        curved: false,
        antenna: null,
        ring: false,
      };
    case "bolt": {
      const pts: Array<[number, number]> = [];
      for (let i = 0; i < 6; i++) pts.push([Math.cos((i * Math.PI) / 3 + Math.PI / 6) * 1.12, Math.sin((i * Math.PI) / 3 + Math.PI / 6) * 1.12]);
      return {
        body: geo("hex", () => {
          const g = new THREE.ExtrudeGeometry(polygon(pts), EXTRUDE);
          g.center();
          return g;
        }),
        faceZ: EXTRUDE.depth / 2 + EXTRUDE.bevelThickness,
        faceY: 0,
        visor: geo("visor-rect-s", () => new THREE.ShapeGeometry(roundedRect(1.2, 0.68, 0.3), 16)),
        curved: false,
        antenna: null,
        ring: false,
      };
    }
    case "spark": {
      const pts: Array<[number, number]> = [];
      for (let i = 0; i < 8; i++) {
        const r = i % 2 ? 0.62 : 1.35;
        const a = (i * Math.PI) / 4 + Math.PI / 2;
        pts.push([Math.cos(a) * r, Math.sin(a) * r]);
      }
      return {
        body: geo("spark", () => {
          const s = polygon(pts);
          const g = new THREE.ExtrudeGeometry(s, { ...EXTRUDE, bevelSize: 0.16 });
          g.center();
          return g;
        }),
        faceZ: EXTRUDE.depth / 2 + EXTRUDE.bevelThickness,
        faceY: 0,
        visor: geo("visor-small", () => new THREE.ShapeGeometry(roundedRect(1.05, 0.56, 0.26), 16)),
        curved: false,
        antenna: null,
        ring: false,
      };
    }
    case "ring":
      return {
        body: geo("sphere-s", () => new THREE.SphereGeometry(0.92, 64, 48)),
        faceZ: 0.92,
        faceY: 0,
        visor: geo("cap-s", () => new THREE.SphereGeometry(0.935, 48, 24, Math.PI / 2 - 0.7, 1.4, Math.PI / 2 - 0.38, 0.76)),
        curved: true,
        antenna: null,
        ring: true,
      };
    default:
      return {
        body: geo("sphere", () => new THREE.SphereGeometry(1, 64, 48)),
        faceZ: 1,
        faceY: 0,
        visor: geo("cap", () => new THREE.SphereGeometry(1.015, 48, 24, Math.PI / 2 - 0.72, 1.44, Math.PI / 2 - 0.4, 0.8)),
        curved: true,
        antenna: 0.98,
        ring: false,
      };
  }
}

// ---------------- the rig ----------------

class Rig {
  group = new THREE.Group();
  body!: THREE.Mesh;
  bodyMat: THREE.MeshPhysicalMaterial;
  face = new THREE.Group();
  eyes: THREE.Mesh[] = [];
  happyEyes: THREE.Mesh[] = [];
  mouth!: THREE.Mesh;
  mouthOpen!: THREE.Mesh;
  antennaTip: THREE.Mesh | null = null;
  antenna: THREE.Group | null = null;
  ring: THREE.Mesh | null = null;
  glow: THREE.Sprite;
  shadow: THREE.Mesh;
  spec!: BodySpec;
  color = new THREE.Color();
  shape = "";

  constructor(look: BotLook) {
    this.bodyMat = new THREE.MeshPhysicalMaterial({ roughness: 0.34, metalness: 0.0, clearcoat: 1, clearcoatRoughness: 0.1 });
    glowTex ??= radialTexture("rgba(255,255,255,0.9)", "rgba(255,255,255,0)");
    shadowTex ??= radialTexture("rgba(0,0,0,0.55)", "rgba(0,0,0,0)");
    this.glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, transparent: true, depthWrite: false, opacity: 0.32 }));
    this.glow.scale.set(4.2, 4.2, 1);
    this.glow.position.set(0, 0, -1.6);
    this.shadow = new THREE.Mesh(geo("shadow", () => new THREE.PlaneGeometry(1, 1)), new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false }));
    this.shadow.rotation.x = -Math.PI / 2;
    this.shadow.position.y = -1.42;
    this.group.add(this.glow, this.shadow);
    this.setLook(look);
  }

  setLook(look: BotLook) {
    this.color.set(look.color);
    this.bodyMat.color.copy(this.color);
    (this.glow.material as THREE.SpriteMaterial).color.copy(this.color);
    if (look.shape === this.shape) return;
    this.shape = look.shape;
    if (this.body) this.group.remove(this.body);
    this.spec = bodySpec(look.shape);
    this.body = new THREE.Mesh(this.spec.body, this.bodyMat);
    this.body.add(this.face);
    this.group.add(this.body);
    this.buildFace();
  }

  private buildFace() {
    this.face.clear();
    this.eyes = [];
    this.happyEyes = [];
    const s = this.spec;
    const visorMat = new THREE.MeshPhysicalMaterial({ color: 0x05060a, roughness: 0.18, metalness: 0.4, clearcoat: 1, clearcoatRoughness: 0.05 });
    const visor = new THREE.Mesh(s.visor, visorMat);
    if (!s.curved) visor.position.set(0, s.faceY, s.faceZ + 0.004);
    this.face.add(visor);
    const eyeMat = new THREE.MeshBasicMaterial({ color: EYE });
    const surfaceZ = (x: number, y: number) => (s.curved ? Math.sqrt(Math.max(0, (s.faceZ + 0.02) ** 2 - x * x - y * y)) + 0.012 : s.faceZ + 0.02);
    const eyeY = s.faceY + 0.04;
    for (const side of [-1, 1]) {
      const x = side * 0.24;
      const eye = new THREE.Mesh(geo("eye", () => new THREE.CapsuleGeometry(0.075, 0.12, 6, 12)), eyeMat);
      eye.position.set(x, eyeY, surfaceZ(x, eyeY));
      this.eyes.push(eye);
      const happy = new THREE.Mesh(geo("eye-happy", () => new THREE.TorusGeometry(0.095, 0.032, 8, 24, Math.PI)), eyeMat);
      happy.position.set(x, eyeY - 0.02, surfaceZ(x, eyeY));
      happy.visible = false;
      this.happyEyes.push(happy);
      this.face.add(eye, happy);
    }
    const mouthY = s.faceY - 0.17;
    this.mouth = new THREE.Mesh(geo("smile", () => new THREE.TorusGeometry(0.085, 0.022, 8, 24, Math.PI)), eyeMat);
    this.mouth.position.set(0, mouthY + 0.05, surfaceZ(0, mouthY));
    this.mouth.rotation.z = Math.PI;
    this.mouthOpen = new THREE.Mesh(geo("mouth-o", () => new THREE.CircleGeometry(0.065, 24)), eyeMat);
    this.mouthOpen.position.set(0, mouthY, surfaceZ(0, mouthY) + 0.002);
    this.mouthOpen.visible = false;
    this.face.add(this.mouth, this.mouthOpen);

    if (this.antenna) this.body.remove(this.antenna);
    this.antenna = null;
    this.antennaTip = null;
    if (s.antenna != null) {
      const a = new THREE.Group();
      const stalk = new THREE.Mesh(geo("stalk", () => new THREE.CylinderGeometry(0.03, 0.04, 0.38, 12)), this.bodyMat);
      stalk.position.y = 0.19;
      const tip = new THREE.Mesh(geo("tip", () => new THREE.SphereGeometry(0.1, 24, 16)), new THREE.MeshStandardMaterial({ color: this.color, emissive: this.color, emissiveIntensity: 1.4 }));
      tip.position.y = 0.42;
      a.add(stalk, tip);
      a.position.y = s.antenna;
      this.body.add(a);
      this.antenna = a;
      this.antennaTip = tip;
    }
    if (this.ring) this.group.remove(this.ring);
    this.ring = null;
    if (s.ring) {
      const ring = new THREE.Mesh(
        geo("ring", () => new THREE.TorusGeometry(1.3, 0.07, 16, 120)),
        new THREE.MeshPhysicalMaterial({ color: this.color, emissive: this.color, emissiveIntensity: 0.35, roughness: 0.2, clearcoat: 1 }),
      );
      ring.rotation.x = 1.25;
      this.group.add(ring);
      this.ring = ring;
    }
  }

  // Animation state
  mood: Mood = "idle";
  moodAt = 0;
  nextBlink = 1.5;
  blinkAt = -10;
  yaw = 0;
  pitch = 0;

  setMood(m: Mood, now: number) {
    if (m === this.mood) return;
    this.mood = m;
    this.moodAt = now;
  }

  update(t: number, look: { x: number; y: number } | null, reduced: boolean) {
    const m = this.mood;
    const since = t - this.moodAt;
    const float = reduced ? 0 : Math.sin(t * 1.7) * 0.07;
    let y = float;
    let sx = 1;
    let sy = 1;
    let spin = 0;
    let tiltZ = 0;
    let tiltX = 0;
    let shake = 0;
    if (!reduced) {
      if (m === "happy" && since < 1.1) {
        const p = since / 1.1;
        y += Math.sin(Math.min(1, p * 1.6) * Math.PI) * 0.45;
        const squash = since < 0.12 ? since / 0.12 : Math.max(0, 1 - (since - 0.12) / 0.25);
        sx = 1 + 0.12 * squash * (since < 0.12 ? 1 : -0.5);
        sy = 1 - 0.12 * squash * (since < 0.12 ? 1 : -0.5);
        spin = p < 0.7 ? easeInOut(p / 0.7) * Math.PI * 2 : Math.PI * 2;
      } else if (m === "sad") {
        tiltX = 0.28 * Math.min(1, since * 3);
        y -= 0.12 * Math.min(1, since * 3);
        if (since < 0.6) shake = Math.sin(since * 40) * 0.12 * (1 - since / 0.6);
      } else if (m === "think") {
        tiltZ = Math.sin(t * 1.2) * 0.12 + 0.12;
      } else if (m === "wow" && since < 0.6) {
        const p = since / 0.6;
        const k = 1 + Math.sin(p * Math.PI) * 0.16;
        sx = sy = k;
      }
    }
    // Look toward the pointer.
    const targetYaw = look ? look.x * 0.55 : Math.sin(t * 0.45) * 0.22;
    const targetPitch = look ? look.y * 0.35 : 0;
    this.yaw += (targetYaw - this.yaw) * 0.08;
    this.pitch += (targetPitch - this.pitch) * 0.08;

    this.body.position.set(shake, y, 0);
    this.body.scale.set(sx, sy, sx);
    this.body.rotation.set(this.pitch + tiltX, this.yaw + spin, tiltZ);
    const sh = 1.7 - y * 0.8;
    this.shadow.scale.set(sh, sh * 0.45, 1);
    (this.shadow.material as THREE.MeshBasicMaterial).opacity = 0.75 - y * 0.6;
    if (this.ring) {
      this.ring.rotation.z = t * 0.6;
      this.ring.position.y = y;
    }
    if (this.antenna) {
      this.antenna.rotation.z = Math.sin(t * 2.3) * 0.12 + (m === "happy" && since < 1 ? Math.sin(since * 18) * 0.3 * (1 - since) : 0);
      const pulse = m === "think" ? 1.2 + Math.sin(t * 6) * 0.9 : 1.3;
      (this.antennaTip!.material as THREE.MeshStandardMaterial).emissiveIntensity = pulse;
    }
    (this.glow.material as THREE.SpriteMaterial).opacity = 0.26 + Math.sin(t * 1.3) * 0.05 + (m === "happy" && since < 1 ? 0.2 * (1 - since) : 0);

    // Face
    const happy = m === "happy";
    for (const e of this.eyes) e.visible = !happy;
    for (const e of this.happyEyes) e.visible = happy;
    if (t > this.nextBlink) {
      this.blinkAt = t;
      this.nextBlink = t + 2.5 + Math.random() * 3.5;
    }
    const b = t - this.blinkAt;
    const blink = b < 0.14 ? 1 - Math.sin((b / 0.14) * Math.PI) * 0.9 : 1;
    const eyeH = m === "wow" ? 1.35 : m === "sad" ? 0.55 : 1;
    const lookUp = m === "think" ? 0.07 : 0;
    const lookSide = m === "think" ? 0.05 : this.yaw * 0.06;
    this.eyes.forEach((e, i) => {
      e.scale.set(m === "wow" ? 1.2 : 1, blink * eyeH, 1);
      e.position.x = (i ? 0.24 : -0.24) + lookSide;
      e.position.y = this.spec.faceY + 0.04 + lookUp;
    });
    const talking = m === "talk";
    this.mouth.visible = !talking && m !== "think";
    this.mouth.rotation.z = m === "sad" ? 0 : Math.PI;
    this.mouth.position.y = this.spec.faceY - 0.17 + (m === "sad" ? -0.06 : 0.05);
    this.mouthOpen.visible = talking || m === "wow" || m === "think";
    const open = talking ? 0.35 + Math.abs(Math.sin(t * 11)) * 0.75 : m === "wow" ? 1.1 : 0.25;
    this.mouthOpen.scale.set(m === "think" ? 1.4 : 1, open, 1);
  }
}

function easeInOut(x: number) {
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
}

// ---------------- views ----------------

export interface ViewHandle {
  setLook(l: BotLook): void;
  setMood(m: Mood): void;
  destroy(): void;
}

interface View {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  rig: Rig;
  animate: boolean;
  dirty: boolean;
  visible: boolean;
  io: IntersectionObserver;
  onFail: () => void;
  look: BotLook;
}

const views = new Set<View>();
let raf = 0;
let reduced = false;
const start = performance.now();

export function setReducedMotion(v: boolean) {
  reduced = v;
  for (const view of views) view.dirty = true;
}

function renderView(v: View, t: number) {
  if (!renderer) return;
  const w = Math.min(MAX, v.canvas.width);
  const h = Math.min(MAX, v.canvas.height);
  if (!w || !h) return;
  let look: { x: number; y: number } | null = null;
  if (v.animate && pointer.t && t - (pointer.t - start) / 1000 < 6) {
    const r = v.canvas.getBoundingClientRect();
    const dx = pointer.x - (r.left + r.width / 2);
    const dy = pointer.y - (r.top + r.height / 2);
    look = { x: Math.max(-1, Math.min(1, dx / 500)), y: Math.max(-1, Math.min(1, dy / 500)) };
  }
  v.rig.update(v.animate ? t : 0.4, look, reduced || !v.animate);
  rim.color.copy(v.rig.color);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  scene.add(v.rig.group);
  renderer.setViewport(0, 0, w, h);
  renderer.setScissor(0, 0, w, h);
  renderer.setScissorTest(true);
  renderer.clear();
  renderer.render(scene, camera);
  scene.remove(v.rig.group);
  v.ctx.clearRect(0, 0, v.canvas.width, v.canvas.height);
  v.ctx.drawImage(renderer.domElement, 0, MAX - h, w, h, 0, 0, v.canvas.width, v.canvas.height);
  v.dirty = false;
}

/** Views behind the full-screen lesson don't need to animate. */
function covered(v: View) {
  const overlay = document.querySelector("[data-lesson-root]");
  return !!overlay && !overlay.contains(v.canvas);
}

function loop() {
  raf = 0;
  if (document.hidden || !renderer) return;
  const t = (performance.now() - start) / 1000;
  let any = false;
  for (const v of views) {
    if (!v.visible) continue;
    if (v.animate && !covered(v)) {
      renderView(v, t);
      any = true;
    } else if (v.dirty) renderView(v, t);
  }
  if (any) raf = requestAnimationFrame(loop);
}

function kick() {
  if (!raf) raf = requestAnimationFrame(loop);
}
document.addEventListener("visibilitychange", () => !document.hidden && kick());

export function attach(canvas: HTMLCanvasElement, look: BotLook, mood: Mood, animate: boolean, onFail: () => void): ViewHandle | null {
  if (!init()) return null;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  const rig = new Rig(look);
  rig.setMood(mood, 0);
  const view: View = {
    canvas,
    ctx,
    rig,
    animate,
    dirty: true,
    visible: true,
    look,
    onFail,
    io: new IntersectionObserver((entries) => {
      view.visible = entries.some((e) => e.isIntersecting);
      if (view.visible) {
        view.dirty = true;
        kick();
      }
    }),
  };
  view.io.observe(canvas);
  views.add(view);
  kick();
  return {
    setLook(l) {
      rig.setLook(l);
      view.dirty = true;
      kick();
    },
    setMood(m) {
      rig.setMood(m, (performance.now() - start) / 1000);
      view.dirty = true;
      kick();
    },
    destroy() {
      view.io.disconnect();
      views.delete(view);
    },
  };
}

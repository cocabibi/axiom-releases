// One shared WebGL renderer draws every 3D companion on screen. Each view owns a
// plain 2D canvas; per frame the renderer draws that view's bot into a corner of
// its own canvas and the pixels are copied over. This keeps a single GPU context
// no matter how many bots are visible.
//
// The look is flat: every part is one solid, unlit color (no lights, shine, glow
// or shadows). Shape and motion carry the 3D feel.
//
// Accessories are placed by measuring the body with rays, so a hat rests on top
// of any shape, glasses sit on any face, and a tie follows the curve of the body.
// They never inherit the body's stretch, so nothing gets squashed.
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import type { CompanionLook, ItemFit } from "@shared/types";

export type Mood = "idle" | "happy" | "sad" | "think" | "wow" | "talk";

export interface BotLook {
  color: string;
  shape: string;
  look: CompanionLook;
}

const MAX = 512; // largest view, in device pixels
const BASE_DIST = 6.2;

let renderer: THREE.WebGLRenderer | null = null;
let failed = false;
let scene: THREE.Scene;
let camera: THREE.PerspectiveCamera;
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
    // No tone mapping, so each part shows exactly the color that was picked.
    renderer.toneMapping = THREE.NoToneMapping;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    canvas.addEventListener("webglcontextlost", (e) => {
      e.preventDefault();
      failed = true;
      renderer = null;
      for (const v of views) v.onFail();
    });
    scene = new THREE.Scene();
    camera = new THREE.PerspectiveCamera(30, 1, 0.1, 50);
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
const shared = new WeakSet<THREE.BufferGeometry>();
function geo(key: string, make: () => THREE.BufferGeometry) {
  let g = geoCache.get(key);
  if (!g) {
    g = make();
    geoCache.set(key, g);
    shared.add(g);
  }
  return g;
}

/** Frees geometry made for one bot (draped or measured shapes); shared shapes stay cached. */
function release(o: THREE.Object3D) {
  o.traverse((x) => {
    const g = (x as THREE.Mesh).geometry;
    if (g && !shared.has(g)) g.dispose();
  });
}

const flat = (color: THREE.ColorRepresentation) => new THREE.MeshBasicMaterial({ color });

/**
 * Accessory material: flat and double-sided, and drawn a hair toward the camera.
 * Where an accessory rests on the body, the body can't poke through it; the body
 * still hides anything that is really behind it.
 */
const ITEM_BIAS = 0.06;
function itemMat(color: THREE.ColorRepresentation) {
  const m = new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide });
  m.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader.replace(
      "#include <project_vertex>",
      `#include <project_vertex>
      gl_Position = projectionMatrix * vec4( mvPosition.xyz * ( 1.0 - ${ITEM_BIAS.toFixed(3)} / max( length( mvPosition.xyz ), 0.5 ) ), 1.0 );`,
    );
  };
  m.customProgramCacheKey = () => "axiom-item";
  return m;
}

/** A second tone for an accessory's details: deeper for light colors, lighter for dark ones. */
function detailOf(c: THREE.Color, out: THREE.Color) {
  const hsl = { h: 0, s: 0, l: 0 };
  c.getHSL(hsl);
  out.setHSL(hsl.h, hsl.s, hsl.l > 0.42 ? hsl.l * 0.66 : Math.min(0.9, hsl.l * 1.7 + 0.16));
}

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

function star(points: number, outer: number, inner: number) {
  const pts: Array<[number, number]> = [];
  for (let i = 0; i < points * 2; i++) {
    const r = i % 2 ? inner : outer;
    const a = (i * Math.PI) / points + Math.PI / 2;
    pts.push([Math.cos(a) * r, Math.sin(a) * r]);
  }
  return polygon(pts);
}

/** The same outline with points every `step`, so a draped slab bends smoothly. */
function dense(shape: THREE.Shape, step = 0.025) {
  const n = Math.max(12, Math.ceil(shape.getLength() / step));
  return new THREE.Shape(shape.getSpacedPoints(n));
}

/** A solid from a flat outline, with softly rounded edges. */
function slab(shape: THREE.Shape, depth = 0.05, bevel = 0.008) {
  const g = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 2, curveSegments: 20 });
  g.translate(0, 0, -depth / 2);
  return g;
}

/** A tube whose radius shrinks from r0 to r1 along the curve (horns, wizard hats). */
function taperTube(curve: THREE.Curve<THREE.Vector3>, r0: number, r1: number, seg = 28, radial = 20) {
  const g = new THREE.TubeGeometry(curve, seg, 1, radial, false);
  const pos = g.attributes.position;
  const v = new THREE.Vector3();
  const c = new THREE.Vector3();
  for (let i = 0; i <= seg; i++) {
    curve.getPointAt(i / seg, c);
    const t = i / seg;
    const r = r0 + (r1 - r0) * Math.pow(t, 0.9);
    for (let j = 0; j <= radial; j++) {
      const k = i * (radial + 1) + j;
      v.fromBufferAttribute(pos, k).sub(c).multiplyScalar(r).add(c);
      pos.setXYZ(k, v.x, v.y, v.z);
    }
  }
  pos.needsUpdate = true;
  return g;
}

const dome = (r: number, flatten = 1) => {
  const g = new THREE.SphereGeometry(r, 40, 20, 0, Math.PI * 2, 0, Math.PI / 2);
  if (flatten !== 1) g.scale(1, flatten, 1);
  return g;
};

/**
 * A rounded-rectangle screen laid onto a sphere of radius R. From the front it
 * has the same soft corners as the screens on the flat-faced bots.
 */
function roundedVisor(w: number, h: number, r: number, R: number) {
  const ring = roundedRect(w, h, r).getSpacedPoints(120).slice(0, -1);
  const RINGS = 12;
  const n = ring.length;
  const pos: number[] = [];
  for (let k = 1; k <= RINGS; k++) {
    const t = k / RINGS;
    for (const p of ring) {
      const x = p.x * t;
      const y = p.y * t;
      pos.push(x, y, Math.sqrt(Math.max(0, R * R - x * x - y * y)));
    }
  }
  const centre = pos.length / 3;
  pos.push(0, 0, R);
  const idx: number[] = [];
  for (let j = 0; j < n; j++) idx.push(centre, j, (j + 1) % n);
  for (let k = 0; k < RINGS - 1; k++)
    for (let j = 0; j < n; j++) {
      const a = k * n + j;
      const b = k * n + ((j + 1) % n);
      const c = (k + 1) * n + j;
      const d = (k + 1) * n + ((j + 1) % n);
      idx.push(a, c, b, b, c, d);
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  return g;
}

const EXTRUDE = { depth: 0.7, bevelEnabled: true, bevelThickness: 0.28, bevelSize: 0.22, bevelSegments: 8, curveSegments: 32 };

interface BodySpec {
  body: THREE.BufferGeometry;
  /** A lighter copy of the body used only for measuring. */
  probe: THREE.BufferGeometry;
  /** front surface depth at the face, and the face centre */
  faceZ: number;
  faceY: number;
  /** half the visor's height */
  visorHalf: number;
  visor: THREE.BufferGeometry;
  curved: boolean;
  ring: boolean;
}

function bodySpec(shape: string): BodySpec {
  switch (shape) {
    case "cube": {
      const body = geo("cube", () => new RoundedBoxGeometry(1.75, 1.6, 1.5, 6, 0.42));
      return {
        body,
        probe: geo("cube-probe", () => new RoundedBoxGeometry(1.75, 1.6, 1.5, 4, 0.42)),
        faceZ: 0.75,
        faceY: 0.02,
        visorHalf: 0.39,
        visor: geo("visor-rect", () => new THREE.ShapeGeometry(roundedRect(1.3, 0.78, 0.3), 16)),
        curved: false,
        ring: false,
      };
    }
    case "prism": {
      const body = geo("prism", () => {
        const g = new THREE.ExtrudeGeometry(polygon([[0, 1.25], [-1.2, -0.85], [1.2, -0.85]]), EXTRUDE);
        g.center();
        g.translate(0, -0.1, 0);
        return g;
      });
      return {
        body,
        probe: body,
        faceZ: EXTRUDE.depth / 2 + EXTRUDE.bevelThickness,
        faceY: -0.32,
        visorHalf: 0.28,
        visor: geo("visor-small", () => new THREE.ShapeGeometry(roundedRect(1.05, 0.56, 0.26), 16)),
        curved: false,
        ring: false,
      };
    }
    case "bolt": {
      const pts: Array<[number, number]> = [];
      for (let i = 0; i < 6; i++) pts.push([Math.cos((i * Math.PI) / 3 + Math.PI / 6) * 1.12, Math.sin((i * Math.PI) / 3 + Math.PI / 6) * 1.12]);
      const body = geo("hex", () => {
        const g = new THREE.ExtrudeGeometry(polygon(pts), EXTRUDE);
        g.center();
        return g;
      });
      return {
        body,
        probe: body,
        faceZ: EXTRUDE.depth / 2 + EXTRUDE.bevelThickness,
        faceY: 0,
        visorHalf: 0.34,
        visor: geo("visor-rect-s", () => new THREE.ShapeGeometry(roundedRect(1.2, 0.68, 0.3), 16)),
        curved: false,
        ring: false,
      };
    }
    case "spark": {
      const body = geo("spark", () => {
        const g = new THREE.ExtrudeGeometry(star(4, 1.35, 0.62), { ...EXTRUDE, bevelSize: 0.16 });
        g.center();
        return g;
      });
      return {
        body,
        probe: body,
        faceZ: EXTRUDE.depth / 2 + EXTRUDE.bevelThickness,
        faceY: 0,
        visorHalf: 0.28,
        visor: geo("visor-small", () => new THREE.ShapeGeometry(roundedRect(1.05, 0.56, 0.26), 16)),
        curved: false,
        ring: false,
      };
    }
    case "ring":
      return {
        body: geo("sphere-s", () => new THREE.SphereGeometry(0.92, 64, 48)),
        probe: geo("sphere-s-probe", () => new THREE.SphereGeometry(0.92, 32, 24)),
        faceZ: 0.92,
        faceY: 0,
        visorHalf: 0.34,
        visor: geo("visor-round-s", () => roundedVisor(1.2, 0.7, 0.27, 0.935)),
        curved: true,
        ring: true,
      };
    default:
      return {
        body: geo("sphere", () => new THREE.SphereGeometry(1, 64, 48)),
        probe: geo("sphere-probe", () => new THREE.SphereGeometry(1, 32, 24)),
        faceZ: 1,
        faceY: 0,
        visorHalf: 0.39,
        visor: geo("visor-round", () => roundedVisor(1.36, 0.8, 0.3, 1.015)),
        curved: true,
        ring: false,
      };
  }
}

// ---------------- measuring a body ----------------

interface Hit {
  p: THREE.Vector3;
  n: THREE.Vector3;
}

const ray = new THREE.Raycaster();
const probe = new THREE.Mesh(undefined, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
const q = (n: number) => Math.round(n * 200) / 200;

/** Answers questions about one body shape at one set of proportions, in the body's own (stretched) space. */
class Measure {
  private hits = new Map<string, Hit | null>();
  private memo = new Map<string, number>();
  constructor(
    readonly s: BodySpec,
    readonly scale: THREE.Vector3,
  ) {}

  hit(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number): Hit | null {
    const k = `${q(ox)},${q(oy)},${q(oz)},${q(dx)},${q(dy)},${q(dz)}`;
    if (this.hits.has(k)) return this.hits.get(k)!;
    probe.geometry = this.s.probe;
    probe.scale.copy(this.scale);
    probe.updateMatrixWorld(true);
    const dir = new THREE.Vector3(dx, dy, dz).normalize();
    ray.set(new THREE.Vector3(ox, oy, oz), dir);
    const h = ray.intersectObject(probe, false)[0];
    let out: Hit | null = null;
    if (h) {
      const n = h.face ? h.face.normal.clone() : dir.clone().negate();
      n.set(n.x / this.scale.x, n.y / this.scale.y, n.z / this.scale.z).normalize();
      if (n.dot(dir) > 0) n.negate();
      out = { p: h.point.clone(), n };
    }
    this.hits.set(k, out);
    return out;
  }

  private remember(k: string, f: () => number) {
    let v = this.memo.get(k);
    if (v === undefined) {
      v = f();
      this.memo.set(k, v);
    }
    return v;
  }

  top(x = 0) {
    return this.hit(x, 8, 0, 0, -1, 0)?.p.y ?? this.scale.y;
  }
  centerY() {
    const g = this.s.body;
    if (!g.boundingBox) g.computeBoundingBox();
    return ((g.boundingBox!.min.y + g.boundingBox!.max.y) / 2) * this.scale.y;
  }
  bottom() {
    return this.hit(0, -8, 0, 0, 1, 0)?.p.y ?? -this.scale.y;
  }
  side(y: number) {
    return this.hit(8, y, 0, -1, 0, 0)?.p.x ?? 0;
  }
  front(x: number, y: number): Hit {
    return this.hit(x, y, 8, 0, 0, -1) ?? { p: new THREE.Vector3(x, y, this.s.faceZ * this.scale.z), n: new THREE.Vector3(0, 0, 1) };
  }
  frontZ(x: number, y: number) {
    return this.front(x, y).p.z;
  }
  /** Horizontal hit at height y, coming from angle phi (0 is straight ahead, PI/2 is the right side). */
  around(y: number, phi: number) {
    return this.hit(Math.sin(phi) * 8, y, Math.cos(phi) * 8, -Math.sin(phi), 0, -Math.cos(phi));
  }

  /** How far the body reaches from its vertical axis at height y (widest direction). */
  radius(y: number) {
    return this.remember(`r${q(y)}`, () => {
      let best = 0;
      for (let k = 0; k < 12; k++) {
        const a = (k * Math.PI) / 6;
        const h = this.hit(Math.cos(a) * 8, y, Math.sin(a) * 8, -Math.cos(a), 0, -Math.sin(a));
        if (h) best = Math.max(best, Math.hypot(h.p.x, h.p.z));
      }
      return best;
    });
  }

  /**
   * Where a hat's opening sits: as low as it can go while the body above the
   * opening stays inside the hat (`inside(h)` is the hat's inner radius h above
   * the opening), stopping as soon as the rim rests on the body.
   */
  seat(rim: number, inside: (h: number) => number, id: string) {
    return this.remember(`seat${id}${q(rim)}`, () => {
      const top = this.top();
      let best = top;
      for (let d = 0.01; d <= 0.8; d += 0.01) {
        const y0 = top - d;
        let fits = true;
        for (let h = 0.01; h <= d + 1e-6; h += 0.02) {
          if (this.radius(y0 + h) > inside(h) + 0.025) {
            fits = false;
            break;
          }
        }
        if (!fits) break;
        best = y0;
        if (this.radius(y0) >= rim * 0.97) break;
      }
      return best;
    });
  }
}

const measures = new Map<string, Measure>();
function measureFor(shape: string, s: BodySpec, sx: number, sy: number, sz: number) {
  const key = `${shape}|${sx.toFixed(2)}|${sy.toFixed(2)}|${sz.toFixed(2)}`;
  let m = measures.get(key);
  if (!m) {
    if (measures.size > 48) measures.clear();
    m = new Measure(s, new THREE.Vector3(sx, sy, sz));
    measures.set(key, m);
  }
  return m;
}

// ---------------- the face ----------------

/** Where the face features go, in the body's stretched space. */
interface FaceLayout {
  fy: number;
  eyeX: number;
  eyeY: number;
  mouthY: number;
  /** how far eyes and mouth sit above the body surface */
  lift: number;
  k: number;
}

function faceLayout(s: BodySpec, scale: THREE.Vector3, mustache: boolean): FaceLayout {
  const k = Math.min(1, scale.y);
  const fy = s.faceY * scale.y;
  return {
    fy,
    eyeX: 0.24,
    eyeY: fy + 0.04 * k,
    mouthY: fy - (mustache ? 0.24 : 0.17) * k,
    lift: s.curved ? 0.015 * scale.z + 0.016 : 0.004 * scale.z + 0.016,
    k,
  };
}

// ---------------- accessories ----------------

interface Mats {
  main: THREE.Material;
  detail: THREE.Material;
  trim: THREE.Material;
}

interface Placed {
  /** The point the item is attached at; moves, turns and sizing happen around it. */
  anchor: THREE.Vector3;
  content: THREE.Object3D;
  /** Part that wiggles with the antenna animation. */
  wiggle?: THREE.Object3D;
}

function mesh(g: THREE.BufferGeometry, m: THREE.Material, x = 0, y = 0, z = 0) {
  const o = new THREE.Mesh(g, m);
  o.position.set(x, y, z);
  return o;
}

/** Turns an object so its +z faces along `n`. */
function face(o: THREE.Object3D, n: THREE.Vector3) {
  o.rotation.set(-Math.asin(Math.max(-1, Math.min(1, n.y))), Math.atan2(n.x, n.z), 0, "YXZ");
  return o;
}

/**
 * Lays a flat item over the front of the body like a sticker with thickness:
 * every vertex keeps its height above the surface, so it follows the curve.
 */
function drape(g: THREE.BufferGeometry, m: Measure, ax: number, ay: number, lift: number) {
  const out = g.clone();
  const pos = out.attributes.position;
  const az = m.frontZ(ax, ay);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const hit = m.hit(ax + x, ay + y, 8, 0, 0, -1);
    const sz = hit ? hit.p.z : az;
    pos.setZ(i, sz - az + lift + pos.getZ(i));
  }
  pos.needsUpdate = true;
  out.computeBoundingBox();
  out.computeBoundingSphere();
  return out;
}

/** Where a hat sits: the opening's centre, after the learner's size change. */
function hatAnchor(m: Measure, fit: ItemFit, rim: number, inside: (h: number) => number, id: string) {
  const r = Math.min(fit.sx, fit.sz) * fit.s;
  const hy = fit.sy * fit.s;
  return new THREE.Vector3(0, m.seat(rim * r, (h) => inside(h / hy) * r, `${id}${r.toFixed(2)}${hy.toFixed(2)}`), 0);
}

const domeInside = (r: number, height: number, base = 0) => (h: number) => (h < base ? r : h - base > height ? 0 : r * Math.sqrt(Math.max(0, 1 - ((h - base) / height) ** 2)));
const coneInside = (r: number, height: number) => (h: number) => Math.max(0, r * (1 - h / height));

/** Upper outline of the body around height cy, pushed out by `margin` (headphone bands follow it). */
function upperHull(m: Measure, cy: number, margin: number): THREE.Vector3[] {
  const pts: Array<[number, number]> = [];
  for (let i = 0; i <= 48; i++) {
    const a = (i / 48) * Math.PI;
    const dx = Math.cos(a);
    const dy = Math.sin(a);
    const h = m.hit(dx * 8, cy + dy * 8, 0, -dx, -dy, 0);
    pts.push(h ? [h.p.x, h.p.y - cy] : [dx, dy]);
  }
  const sorted = pts.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const hull: Array<[number, number]> = [];
  for (const p of sorted) {
    while (hull.length >= 2) {
      const [o, r] = [hull[hull.length - 2], hull[hull.length - 1]];
      if ((r[0] - o[0]) * (p[1] - o[1]) - (r[1] - o[1]) * (p[0] - o[0]) >= 0) hull.pop();
      else break;
    }
    hull.push(p);
  }
  return hull.map(([x, y]) => {
    const len = Math.hypot(x, y) || 1;
    return new THREE.Vector3(x + (x / len) * margin, y + (y / len) * margin, 0);
  });
}

interface CapParts {
  crown: THREE.BufferGeometry;
  brim: THREE.BufferGeometry;
  seams: THREE.BufferGeometry[];
  top: number;
  button: number;
}
const capCache = new WeakMap<Measure, CapParts>();

/**
 * A baseball cap shaped to the body it sits on. The crown is the top of the
 * head grown outward by the cap's thickness, so it touches everywhere and can't
 * float or poke through; it stops a little above the screen. The brim leaves
 * the front of the rim, reaches forward and curves down at the sides.
 */
function moldedCap(m: Measure, f: FaceLayout): CapParts {
  const hit = capCache.get(m);
  if (hit) return hit;
  const T = 0.04; // cap thickness above the head
  const top = m.top();
  const screenTop = (m.s.faceY + m.s.visorHalf) * m.scale.y;
  // Down to where the head is about as wide as a cap, but never over the screen.
  let reach = 0.6;
  for (let d = 0.05; d <= 0.6; d += 0.025)
    if (m.radius(top - d) >= 0.72) {
      reach = d;
      break;
    }
  const depth = Math.max(0.22, Math.min(Math.max(0.3, reach), top - screenTop - 0.07));
  const rimY = top - depth;
  void f;

  // Crown: rings around the vertical axis from the rim up to the top.
  const RINGS = 16;
  const AROUND = 64;
  const rings: THREE.Vector3[][] = [];
  for (let i = 0; i < RINGS; i++) {
    const u = i / (RINGS - 1);
    const y = rimY + (top - 0.004 - rimY) * (1 - (1 - u) * (1 - u));
    const ring: THREE.Vector3[] = [];
    for (let j = 0; j < AROUND; j++) {
      const phi = (j / AROUND) * Math.PI * 2;
      const h = m.around(y, phi);
      ring.push(h ? h.p.clone().addScaledVector(h.n, T) : new THREE.Vector3(0, y + T, 0));
    }
    rings.push(ring);
  }
  const apex = new THREE.Vector3(0, top + T, 0);
  const pos: number[] = [];
  const idx: number[] = [];
  for (const ring of rings) for (const p of ring) pos.push(p.x, p.y, p.z);
  pos.push(apex.x, apex.y, apex.z);
  const at = (i: number, j: number) => i * AROUND + (j % AROUND);
  for (let i = 0; i < RINGS - 1; i++)
    for (let j = 0; j < AROUND; j++) idx.push(at(i, j), at(i + 1, j), at(i, j + 1), at(i, j + 1), at(i + 1, j), at(i + 1, j + 1));
  const tip = RINGS * AROUND;
  for (let j = 0; j < AROUND; j++) idx.push(at(RINGS - 1, j), tip, at(RINGS - 1, j + 1));
  const crown = new THREE.BufferGeometry();
  crown.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  crown.setIndex(idx);

  // Seams: thin lines down the crown at the panel edges.
  const seams = [-0.62, 0.62, -1.75, 1.75].map((phi) => {
    const j = Math.round(((phi + Math.PI * 2) % (Math.PI * 2)) / ((Math.PI * 2) / AROUND)) % AROUND;
    const pts = rings.map((r) => r[j].clone()).concat([apex.clone()]);
    for (const p of pts) {
      const out = new THREE.Vector3(p.x, 0, p.z);
      if (out.lengthSq() > 1e-6) p.addScaledVector(out.normalize(), 0.006);
      p.y += 0.004;
    }
    return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 40, 0.011, 6, false);
  });

  // Brim: from the front of the rim, forward and down, drooping at the sides.
  const SPAN = 1.12;
  const N = 33;
  const upper: THREE.Vector3[] = [];
  const outer: THREE.Vector3[] = [];
  for (let k = 0; k < N; k++) {
    const s = (k / (N - 1)) * 2 - 1;
    const phi = s * SPAN;
    const h = m.around(rimY + 0.01, phi);
    const root = h ? h.p.clone().addScaledVector(h.n, T * 0.6) : new THREE.Vector3(Math.sin(phi) * 0.5, rimY, Math.cos(phi) * 0.5);
    root.y = rimY + 0.012;
    const dir = new THREE.Vector3(Math.sin(phi) * 0.5, 0, Math.cos(phi) * 0.5 + 0.5).normalize();
    dir.y = -0.3;
    dir.normalize();
    const len = 0.56 * Math.pow(Math.max(0, 1 - s * s), 0.55);
    const end = root.clone().addScaledVector(dir, len);
    end.y -= 0.07 * s * s;
    upper.push(root);
    outer.push(end);
  }
  const bp: number[] = [];
  const bi: number[] = [];
  const TH = 0.032;
  for (let k = 0; k < N; k++) {
    for (const p of [upper[k], outer[k]]) bp.push(p.x, p.y, p.z);
    for (const p of [upper[k], outer[k]]) bp.push(p.x, p.y - TH, p.z);
  }
  for (let k = 0; k < N - 1; k++) {
    const a = k * 4;
    const b = (k + 1) * 4;
    bi.push(a, a + 1, b, b, a + 1, b + 1); // top
    bi.push(a + 2, b + 2, a + 3, a + 3, b + 2, b + 3); // underside
    bi.push(a + 1, a + 3, b + 1, b + 1, a + 3, b + 3); // front edge
  }
  const brim = new THREE.BufferGeometry();
  brim.setAttribute("position", new THREE.Float32BufferAttribute(bp, 3));
  brim.setIndex(bi);

  const parts = { crown, brim, seams, top, button: top + T + 0.035 };
  for (const g of [crown, brim, ...seams]) shared.add(g);
  capCache.set(m, parts);
  return parts;
}

function buildHead(id: string, m: Measure, M: Mats, fit: ItemFit, f: FaceLayout): Placed | null {
  const c = new THREE.Group();
  switch (id) {
    case "antenna": {
      const top = m.top();
      c.add(mesh(geo("stalk", () => new THREE.CylinderGeometry(0.03, 0.04, 0.4, 12)), M.trim, 0, 0.2));
      c.add(mesh(geo("tip", () => new THREE.SphereGeometry(0.1, 24, 16)), M.main, 0, 0.44));
      return { anchor: new THREE.Vector3(0, top - 0.02, 0), content: c, wiggle: c };
    }
    case "cap": {
      // Molded to this head, so it sits flush on any shape: crown, panel seams,
      // top button, and a curved brim that grows out of the front of the rim.
      const cap = moldedCap(m, f);
      const at = new THREE.Vector3(0, cap.top, 0);
      const place = (g: THREE.BufferGeometry, mat: THREE.Material) => {
        const o = mesh(g, mat);
        o.position.sub(at);
        return o;
      };
      c.add(place(cap.crown, M.main), place(cap.brim, M.detail));
      for (const s of cap.seams) c.add(place(s, M.detail));
      c.add(mesh(geo("cap-button", () => new THREE.SphereGeometry(0.06, 16, 10)), M.detail, 0, cap.button - cap.top));
      return { anchor: at, content: c };
    }
    case "tophat":
      c.add(mesh(geo("hat-brim", () => new THREE.CylinderGeometry(0.6, 0.6, 0.04, 48)), M.main, 0, 0.02));
      c.add(mesh(geo("hat-crown", () => new THREE.CylinderGeometry(0.37, 0.34, 0.62, 48)), M.main, 0, 0.35));
      c.add(mesh(geo("hat-band", () => new THREE.CylinderGeometry(0.352, 0.345, 0.11, 48)), M.detail, 0, 0.1));
      return { anchor: hatAnchor(m, fit, 0.34, (h) => (h <= 0.66 ? 0.34 + 0.05 * h : 0), "tophat"), content: c };
    case "beanie":
      c.add(mesh(geo("beanie-dome", () => dome(0.62, 0.9)), M.main, 0, 0.12));
      c.add(mesh(geo("beanie-cuff", () => new THREE.CylinderGeometry(0.65, 0.66, 0.21, 48)), M.detail, 0, 0.105));
      c.add(mesh(geo("beanie-pom", () => new THREE.SphereGeometry(0.14, 20, 14)), M.detail, 0, 0.12 + 0.56 + 0.08));
      return { anchor: hatAnchor(m, fit, 0.66, (h) => (h < 0.21 ? 0.65 : domeInside(0.62, 0.56, 0.12)(h)), "beanie"), content: c };
    case "crown": {
      c.add(mesh(geo("crown-band", () => new THREE.CylinderGeometry(0.42, 0.38, 0.22, 48, 1, true)), M.main, 0, 0.11));
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * Math.PI * 2;
        const point = mesh(geo("crown-point", () => new THREE.ConeGeometry(0.1, 0.24, 20)), M.main, Math.sin(a) * 0.4, 0.34, Math.cos(a) * 0.4);
        point.rotation.set(Math.cos(a) * 0.17, 0, -Math.sin(a) * 0.17);
        c.add(point);
        c.add(mesh(geo("crown-tip", () => new THREE.SphereGeometry(0.04, 12, 8)), M.detail, Math.sin(a) * 0.43, 0.47, Math.cos(a) * 0.43));
      }
      const gem = mesh(geo("crown-gem", () => new THREE.SphereGeometry(0.06, 16, 10)), M.detail, 0, 0.11, 0.41);
      gem.scale.z = 0.5;
      c.add(gem);
      // Open on top, so whatever pokes above the band shows, as on a real crown.
      return { anchor: hatAnchor(m, fit, 0.38, (h) => (h <= 0.22 ? 0.38 + 0.18 * h : 9), "crown"), content: c };
    }
    case "party": {
      const hat = new THREE.Group();
      hat.add(mesh(geo("party-cone", () => new THREE.ConeGeometry(0.32, 0.82, 48)), M.main, 0, 0.41));
      for (const [h0, h1] of [
        [0.16, 0.26],
        [0.44, 0.54],
      ]) {
        const r = (h: number) => 0.32 * (1 - h / 0.82) + 0.006;
        hat.add(mesh(geo(`party-stripe-${h0}`, () => new THREE.CylinderGeometry(r(h1), r(h0), h1 - h0, 48, 1, true)), M.detail, 0, (h0 + h1) / 2));
      }
      hat.add(mesh(geo("party-pom", () => new THREE.SphereGeometry(0.09, 16, 12)), M.detail, 0, 0.84));
      const anchor = hatAnchor(m, fit, 0.32, coneInside(0.32, 0.82), "party");
      if (m.s.curved) {
        // A jaunty tilt, rolled along the curve of the head so the rim stays flush.
        const t = 0.24;
        const r = anchor.y;
        hat.rotation.z = -t;
        hat.position.set(Math.sin(t) * r, (Math.cos(t) - 1) * r, 0);
      }
      c.add(hat);
      return { anchor, content: c };
    }
    case "wizard": {
      c.add(mesh(geo("wiz-brim", () => new THREE.CylinderGeometry(0.62, 0.62, 0.035, 48)), M.main, 0, 0.018));
      c.add(
        mesh(
          geo("wiz-cone", () =>
            taperTube(new THREE.CatmullRomCurve3([new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 0.45, -0.02), new THREE.Vector3(-0.04, 0.82, -0.1), new THREE.Vector3(-0.16, 1.04, -0.2)]), 0.36, 0.015, 40, 36),
          ),
          M.main,
        ),
      );
      c.add(mesh(geo("wiz-band", () => new THREE.CylinderGeometry(0.33, 0.355, 0.1, 48, 1, true)), M.detail, 0, 0.08));
      const badge = mesh(geo("wiz-star", () => slab(star(5, 0.08, 0.035), 0.02, 0.004)), M.detail, 0, 0.34, 0.24);
      badge.rotation.x = -0.33;
      c.add(badge);
      return { anchor: hatAnchor(m, fit, 0.36, coneInside(0.36, 1.0), "wizard"), content: c };
    }
    case "halo": {
      const h = mesh(geo("halo", () => new THREE.TorusGeometry(0.38, 0.045, 14, 56)), M.main, 0, 0.3);
      h.rotation.x = Math.PI / 2 + 0.42;
      c.add(h);
      return { anchor: new THREE.Vector3(0, m.top(), 0), content: c };
    }
    case "headphones": {
      const cy = f.eyeY;
      const hull = upperHull(m, cy, 0.085);
      c.add(
        mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(hull, false, "centripetal"), 96, 0.05, 12, false), M.main),
      );
      for (const end of [hull[0], hull[hull.length - 1]]) {
        const out = Math.sign(end.x) || 1;
        const cup = mesh(geo("phones-cup", () => new THREE.CylinderGeometry(0.23, 0.23, 0.15, 32)), M.main, end.x + out * 0.02, end.y, 0);
        cup.rotation.z = Math.PI / 2;
        const pad = mesh(geo("phones-pad", () => new THREE.CylinderGeometry(0.19, 0.19, 0.06, 32)), M.detail, end.x - out * 0.075, end.y, 0);
        pad.rotation.z = Math.PI / 2;
        c.add(cup, pad);
      }
      return { anchor: new THREE.Vector3(0, cy, 0), content: c };
    }
    case "catears":
    case "horns": {
      // Ears sit a third of the way down from the top, aimed out from the body's
      // centre, so pointed heads get them on their slopes instead of the tip.
      const top = m.top();
      const cy = m.centerY();
      for (const sx of [-1, 1]) {
        const dx = sx * Math.sin(0.55);
        const dy = Math.cos(0.55);
        const hit = m.hit(dx * 8, cy + dy * 8, 0, -dx, -dy, 0);
        if (!hit) continue;
        const n = hit.n.clone();
        n.z = 0;
        n.normalize();
        const lean = Math.max(-0.9, Math.min(0.9, Math.atan2(n.x, n.y)));
        const part = new THREE.Group();
        part.rotation.z = -lean - sx * 0.1;
        part.position.copy(hit.p).addScaledVector(n, -0.07).sub(new THREE.Vector3(0, top, 0));
        if (id === "catears") {
          const ear = new THREE.Shape();
          ear.moveTo(-0.21, 0);
          ear.lineTo(0.21, 0);
          ear.quadraticCurveTo(0.12, 0.2, 0.02, 0.43);
          ear.quadraticCurveTo(0, 0.46, -0.02, 0.43);
          ear.quadraticCurveTo(-0.12, 0.2, -0.21, 0);
          part.add(mesh(geo("cat-ear", () => slab(ear, 0.1, 0.02)), M.main));
          const inner = mesh(geo("cat-ear-in", () => slab(polygon([[-0.11, 0.05], [0.11, 0.05], [0, 0.3]]), 0.02, 0.004)), M.detail, 0, 0.02, 0.065);
          part.add(inner);
        } else {
          const horn = mesh(
            geo("horn", () => taperTube(new THREE.CatmullRomCurve3([new THREE.Vector3(0, 0, 0), new THREE.Vector3(0.06, 0.18, 0), new THREE.Vector3(0.1, 0.36, 0.02), new THREE.Vector3(0.03, 0.5, 0.05)]), 0.09, 0.008, 28, 18)),
            M.main,
          );
          horn.scale.x = sx;
          part.add(horn);
        }
        c.add(part);
      }
      return { anchor: new THREE.Vector3(0, top, 0), content: c };
    }
    default:
      return null;
  }
}

function buildFace(id: string, m: Measure, M: Mats, f: FaceLayout): Placed | null {
  const c = new THREE.Group();
  const y = f.eyeY;
  switch (id) {
    case "glasses":
    case "shades": {
      const anchor = new THREE.Vector3(0, y, m.frontZ(0, y));
      const rimR = id === "glasses" ? 0.15 : 0.17;
      const frame = id === "glasses" ? M.main : M.detail;
      const edges: THREE.Vector3[] = [];
      for (const sx of [-1, 1]) {
        const h = m.front(sx * f.eyeX, y);
        const centre = h.p.clone().addScaledVector(h.n, 0.055 + f.lift * 0.3);
        const lens =
          id === "glasses"
            ? mesh(geo("glass-rim", () => new THREE.TorusGeometry(0.15, 0.024, 10, 40)), M.main)
            : mesh(geo("shade-lens", () => slab(roundedRect(0.34, 0.24, 0.09), 0.028, 0.006)), M.main);
        face(lens, h.n);
        lens.position.copy(centre).sub(anchor);
        c.add(lens);
        const right = new THREE.Vector3(1, 0, 0).applyEuler(lens.rotation);
        edges.push(centre.clone().addScaledVector(right, -sx * rimR), centre.clone().addScaledVector(right, sx * rimR));
        // A short arm that runs back along the face and tucks into the head, so
        // the frames read as worn without a strap across the cheeks.
        const pts = [edges[edges.length - 1].clone()];
        const phi0 = Math.atan2(Math.abs(pts[0].x), pts[0].z);
        for (const [dphi, off] of [
          [0.07, 0.03],
          [0.14, 0.015],
          [0.24, -0.14],
        ]) {
          const phi = phi0 + dphi;
          const g = m.around(y, phi);
          if (!g) continue;
          pts.push(new THREE.Vector3(sx * Math.abs(g.p.x), y, g.p.z).addScaledVector(new THREE.Vector3(sx * Math.sin(phi), 0, Math.cos(phi)), off));
        }
        if (pts.length > 2) c.add(mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map((p) => p.clone().sub(anchor))), 32, 0.016, 8, false), frame));
      }
      // Bridge over the nose.
      const [, l, r] = [0, edges[0], edges[2]];
      const mid = l.clone().add(r).multiplyScalar(0.5);
      mid.y += 0.035;
      mid.z += 0.012;
      c.add(mesh(new THREE.TubeGeometry(new THREE.QuadraticBezierCurve3(l.clone().sub(anchor), mid.sub(anchor), r.clone().sub(anchor)), 12, 0.02, 8, false), frame));
      if (id === "shades") {
        // A bar across the top of both lenses.
        const tl = edges[1].clone().setY(y + 0.1);
        const tr = edges[3].clone().setY(y + 0.1);
        const midTop = tl.clone().add(tr).multiplyScalar(0.5);
        midTop.z = m.frontZ(0, y + 0.1) + 0.07;
        c.add(mesh(new THREE.TubeGeometry(new THREE.QuadraticBezierCurve3(tl.sub(anchor), midTop.sub(anchor), tr.sub(anchor)), 20, 0.022, 8, false), M.detail));
      }
      return { anchor, content: c };
    }
    case "mustache": {
      const my = f.fy - 0.15 * f.k;
      const shape = new THREE.Shape();
      const half: Array<[number, number, number, number, number, number]> = [
        [0.03, 0.035, 0.08, 0.045, 0.13, 0.03],
        [0.18, 0.015, 0.215, -0.005, 0.24, 0.012],
        [0.255, 0.022, 0.262, 0.04, 0.268, 0.055],
        [0.29, 0.04, 0.29, -0.01, 0.26, -0.04],
        [0.22, -0.08, 0.12, -0.09, 0.06, -0.07],
        [0.03, -0.06, 0.01, -0.045, 0, -0.035],
      ];
      shape.moveTo(0, 0);
      for (const [a, b, cc, d, e, g] of half) shape.bezierCurveTo(a, b, cc, d, e, g);
      // The left half retraces the right one, mirrored.
      const starts: Array<[number, number]> = [[0, 0], ...half.map((s) => [s[4], s[5]] as [number, number])];
      for (let i = half.length - 1; i >= 0; i--) {
        const [a, b, cc, d] = half[i];
        const [ex, ey] = starts[i];
        shape.bezierCurveTo(-cc, d, -a, b, -ex, ey);
      }
      const base = geo("stache", () => {
        const g = slab(dense(shape, 0.012), 0.035, 0.01);
        g.scale(0.9, 0.9, 1);
        return g;
      });
      c.add(mesh(drape(base, m, 0, my, f.lift + 0.02), M.main));
      return { anchor: new THREE.Vector3(0, my, m.frontZ(0, my)), content: c };
    }
    default:
      return null;
  }
}

function buildExtra(id: string, m: Measure, M: Mats, f: FaceLayout): Placed | null {
  const c = new THREE.Group();
  const s = m.s;
  const top = (s.faceY - s.visorHalf) * m.scale.y - 0.06;
  const floor = m.bottom() + 0.1;
  const lift = 0.03;
  void f;
  switch (id) {
    case "bowtie": {
      const y = Math.max(floor + 0.12, top - 0.12);
      const wing = (sx: number) => {
        const w = new THREE.Shape();
        w.moveTo(sx * 0.04, 0.035);
        w.bezierCurveTo(sx * 0.12, 0.09, sx * 0.2, 0.14, sx * 0.25, 0.12);
        w.bezierCurveTo(sx * 0.285, 0.1, sx * 0.285, -0.1, sx * 0.25, -0.12);
        w.bezierCurveTo(sx * 0.2, -0.14, sx * 0.12, -0.09, sx * 0.04, -0.035);
        w.closePath();
        return w;
      };
      for (const sx of [-1, 1]) c.add(mesh(drape(geo(`bow-${sx}`, () => slab(dense(wing(sx)), 0.05, 0.01)), m, 0, y, lift), M.main));
      c.add(mesh(drape(geo("bow-knot", () => new RoundedBoxGeometry(0.1, 0.1, 0.07, 2, 0.025)), m, 0, y, lift + 0.012), M.detail));
      return { anchor: new THREE.Vector3(0, y, m.frontZ(0, y)), content: c };
    }
    case "necktie": {
      const y = Math.max(floor + 0.3, top);
      const length = Math.max(0.5, Math.min(1, (y - floor) / 0.46));
      const knot = geo("tie-knot", () => slab(dense(polygon([[-0.075, 0], [0.075, 0], [0.05, -0.08], [-0.05, -0.08]]), 0.02), 0.05, 0.01));
      const blade = geo("tie-blade", () => slab(dense(polygon([[-0.05, -0.07], [0.05, -0.07], [0.11, -0.36], [0, -0.46], [-0.11, -0.36]]), 0.02), 0.04, 0.008));
      const scaled = (g: THREE.BufferGeometry) => {
        const out = g.clone();
        out.scale(1, length, 1);
        return out;
      };
      c.add(mesh(drape(scaled(blade), m, 0, y, lift), M.main));
      c.add(mesh(drape(scaled(knot), m, 0, y, lift + 0.01), M.detail));
      return { anchor: new THREE.Vector3(0, y, m.frontZ(0, y)), content: c };
    }
    case "badge": {
      const y = Math.max(floor + 0.15, top - 0.16);
      const x = Math.min(0.36, m.side(y) * 0.5);
      c.add(mesh(drape(geo("badge-back", () => slab(new THREE.Shape().absarc(0, 0, 0.15, 0, Math.PI * 2, false), 0.025, 0.006)), m, x, y, lift), M.detail));
      c.add(mesh(drape(geo("badge", () => slab(dense(star(5, 0.12, 0.05), 0.015), 0.035, 0.006)), m, x, y, lift + 0.025), M.main));
      return { anchor: new THREE.Vector3(x, y, m.frontZ(x, y)), content: c };
    }
    default:
      return null;
  }
}

/** Puts an item at its anchor with the learner's move, turn and size on top. */
function mount(p: Placed, fit: ItemFit) {
  const outer = new THREE.Group();
  outer.position.set(p.anchor.x + fit.x, p.anchor.y + fit.y, p.anchor.z + fit.z);
  outer.rotation.set(fit.rx, fit.ry, fit.rz, "YXZ");
  outer.scale.set(fit.s * fit.sx, fit.s * fit.sy, fit.s * fit.sz);
  outer.add(p.content);
  return outer;
}

// ---------------- the rig ----------------

class Rig {
  group = new THREE.Group();
  body!: THREE.Mesh;
  /** Follows the body's motion without its stretch: eyes, mouth and accessories live here. */
  attachments = new THREE.Group();
  // One flat color per part.
  bodyMat = flat(0xffffff);
  trimMat = flat(0xffffff);
  visorMat = new THREE.MeshBasicMaterial({ color: 0x0b0d12, side: THREE.DoubleSide });
  eyeMat = flat(0xe9fdff);
  trimItem = itemMat(0xffffff);
  mats = {
    head: { main: itemMat(0xffffff), detail: itemMat(0xffffff) },
    face: { main: itemMat(0xffffff), detail: itemMat(0xffffff) },
    extra: { main: itemMat(0xffffff), detail: itemMat(0xffffff) },
  };
  visor: THREE.Mesh | null = null;
  eyes: THREE.Mesh[] = [];
  happyEyes: THREE.Mesh[] = [];
  mouth!: THREE.Mesh;
  mouthOpen!: THREE.Mesh;
  /** A wide open grin (a "D" on its side) for happy moments. */
  grin!: THREE.Mesh;
  items: THREE.Object3D[] = [];
  wiggle: THREE.Object3D | null = null;
  ringWrap: THREE.Group | null = null;
  ring: THREE.Mesh | null = null;
  spec!: BodySpec;
  measure!: Measure;
  layout!: FaceLayout;
  color = new THREE.Color();
  look!: CompanionLook;
  shape = "";
  built = "";
  fit = { cy: 0, dist: BASE_DIST };

  constructor(l: BotLook) {
    this.group.add(this.attachments);
    this.setLook(l);
  }

  setLook(l: BotLook) {
    this.look = l.look;
    this.color.set(l.color);
    this.bodyMat.color.copy(this.color);
    if (l.look.trim) this.trimMat.color.set(l.look.trim);
    else {
      const hsl = { h: 0, s: 0, l: 0 };
      this.color.getHSL(hsl);
      this.trimMat.color.setHSL(hsl.h, hsl.s, Math.max(0.12, hsl.l * 0.62));
    }
    (this.trimItem as THREE.MeshBasicMaterial).color.copy(this.trimMat.color);
    this.visorMat.color.set(l.look.screen);
    this.eyeMat.color.set(l.look.eyes);
    for (const slot of ["head", "face", "extra"] as const) {
      const main = this.mats[slot].main as THREE.MeshBasicMaterial;
      main.color.set(l.look[`${slot}Color`]);
      detailOf(main.color, (this.mats[slot].detail as THREE.MeshBasicMaterial).color);
    }
    const { sx, sy, sz } = l.look;
    const key = JSON.stringify([l.shape, sx, sy, sz, l.look.head, l.look.face, l.look.extra, l.look.fit]);
    if (key !== this.built) {
      this.built = key;
      if (l.shape !== this.shape || !this.body) {
        this.shape = l.shape;
        if (this.body) this.group.remove(this.body);
        this.spec = bodySpec(l.shape);
        this.body = new THREE.Mesh(this.spec.body, this.bodyMat);
        this.group.add(this.body);
        this.visor = new THREE.Mesh(this.spec.visor, this.visorMat);
        if (!this.spec.curved) this.visor.position.set(0, this.spec.faceY, this.spec.faceZ + 0.004);
        this.body.add(this.visor);
        this.buildRing();
      }
      this.measure = measureFor(l.shape, this.spec, sx, sy, sz);
      this.layout = faceLayout(this.spec, this.measure.scale, l.look.face === "mustache");
      this.buildFace();
      this.buildItems();
    }
    this.refit();
  }

  private buildFace() {
    for (const o of [...this.eyes, ...this.happyEyes, this.mouth, this.mouthOpen, this.grin]) if (o) this.attachments.remove(o);
    this.eyes = [];
    this.happyEyes = [];
    for (let i = 0; i < 2; i++) {
      const eye = new THREE.Mesh(geo("eye", () => new THREE.CapsuleGeometry(0.075, 0.12, 6, 12)), this.eyeMat);
      this.eyes.push(eye);
      const happy = new THREE.Mesh(geo("eye-happy", () => new THREE.TorusGeometry(0.095, 0.032, 8, 24, Math.PI)), this.eyeMat);
      happy.visible = false;
      this.happyEyes.push(happy);
      this.attachments.add(eye, happy);
    }
    this.mouth = new THREE.Mesh(geo("smile", () => new THREE.TorusGeometry(0.085, 0.022, 8, 24, Math.PI)), this.eyeMat);
    this.mouthOpen = new THREE.Mesh(geo("mouth-o", () => new THREE.CircleGeometry(0.065, 24)), this.eyeMat);
    this.mouthOpen.visible = false;
    // Flat edge on top, round below.
    this.grin = new THREE.Mesh(geo("grin", () => new THREE.CircleGeometry(0.1, 32, Math.PI, Math.PI)), this.eyeMat);
    this.grin.visible = false;
    this.attachments.add(this.mouth, this.mouthOpen, this.grin);
    this.placeFace(0, 0, "idle");
  }

  /** Eyes and mouth sit on the visor; they move a little with the mood. */
  private placeFace(lookSide: number, lookUp: number, mood: Mood) {
    const L = this.layout;
    const m = this.measure;
    const ey = L.eyeY + lookUp * L.k;
    this.eyes.forEach((e, i) => {
      const x = (i ? L.eyeX : -L.eyeX) + lookSide;
      e.position.set(x, ey, m.frontZ(x, ey) + L.lift);
    });
    this.happyEyes.forEach((e, i) => {
      const x = i ? L.eyeX : -L.eyeX;
      e.position.set(x, L.eyeY - 0.02, m.frontZ(x, L.eyeY) + L.lift);
    });
    const sad = mood === "sad";
    const smileY = L.mouthY + (sad ? -0.06 : 0.05) * L.k;
    this.mouth.position.set(0, smileY, m.frontZ(0, smileY) + L.lift);
    this.mouth.rotation.z = sad ? 0 : Math.PI;
    this.mouthOpen.position.set(0, L.mouthY, m.frontZ(0, L.mouthY) + L.lift + 0.002);
    const grinY = L.mouthY + 0.045 * L.k;
    this.grin.position.set(0, grinY, m.frontZ(0, grinY) + L.lift + 0.002);
  }

  private buildRing() {
    if (this.ringWrap) this.group.remove(this.ringWrap);
    this.ringWrap = null;
    this.ring = null;
    if (!this.spec.ring) return;
    const wrap = new THREE.Group();
    const ring = new THREE.Mesh(geo("ring", () => new THREE.TorusGeometry(1.3, 0.07, 16, 120)), this.trimMat);
    ring.rotation.x = 1.25;
    wrap.add(ring);
    this.group.add(wrap);
    this.ringWrap = wrap;
    this.ring = ring;
  }

  private buildItems() {
    for (const o of this.items) {
      this.attachments.remove(o);
      release(o);
    }
    this.items = [];
    this.wiggle = null;
    const L = this.look;
    const m = this.measure;
    const placed: Array<[Placed | null, ItemFit]> = [
      [buildHead(L.head, m, { ...this.mats.head, trim: this.trimItem }, L.fit.head, this.layout), L.fit.head],
      [buildFace(L.face, m, { ...this.mats.face, trim: this.trimItem }, this.layout), L.fit.face],
      [buildExtra(L.extra, m, { ...this.mats.extra, trim: this.trimItem }, this.layout), L.fit.extra],
    ];
    for (const [p, fit] of placed) {
      if (!p) continue;
      const o = mount(p, fit);
      if (p.wiggle) this.wiggle = p.wiggle;
      this.items.push(o);
      this.attachments.add(o);
    }
  }

  /**
   * Frames the camera. The body always fits inside the view's box (a sphere of
   * radius 1 fills it at the base distance) and stays centred, so faces line up
   * across bots. Hats, rings and jumps may use the extra margin of the canvas,
   * which is 1.5 times the box; the camera only pulls back when they need more.
   */
  private refit() {
    const { sx, sy, sz } = this.look;
    for (const o of [this.body, this.attachments]) {
      o.position.set(0, 0, 0);
      o.rotation.set(0, 0, 0);
    }
    this.body.scale.set(sx, sy, sz);
    this.attachments.scale.set(1, 1, 1);
    if (this.wiggle) this.wiggle.rotation.z = 0;
    if (this.ringWrap) {
      this.ringWrap.position.set(0, 0, 0);
      this.ringWrap.rotation.set(0, 0, 0);
      this.ringWrap.scale.set(sx, sy, sz);
    }
    this.group.updateMatrixWorld(true);
    const g = this.spec.body;
    if (!g.boundingBox) g.computeBoundingBox();
    const b = g.boundingBox!;
    const cy = ((b.min.y + b.max.y) / 2) * sy;
    const bodyHalf = Math.max(((b.max.y - b.min.y) / 2) * sy, Math.max(-b.min.x, b.max.x) * sx, Math.max(-b.min.z, b.max.z) * sz);
    const all = new THREE.Box3().setFromObject(this.group);
    const BOX = 1.1; // half the box at the base distance
    const CANVAS = 1.62; // half the canvas at the base distance
    const k = Math.max(
      1,
      bodyHalf / BOX,
      Math.max(-all.min.x, all.max.x, -all.min.z, all.max.z) / CANVAS,
      (all.max.y + 0.25 - cy) / CANVAS, // 0.25 of headroom for the happy jump
      (cy - all.min.y) / CANVAS,
    );
    this.fit = { cy, dist: BASE_DIST * k };
  }

  // Animation state
  mood: Mood = "idle";
  moodAt = 0;
  nextBlink = 1.5;
  blinkAt = -10;
  yaw = 0;
  pitch = 0;
  userYaw = 0;
  userPitch = 0;
  dragging = false;
  releasedAt = -10;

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
    // After the learner lets go of a drag, ease back to facing forward.
    if (!this.dragging && t - this.releasedAt > 1.6) {
      this.userYaw = Math.atan2(Math.sin(this.userYaw), Math.cos(this.userYaw)) * 0.92;
      this.userPitch *= 0.92;
    }

    const L = this.look;
    this.body.position.set(shake, y, 0);
    this.body.scale.set(sx * L.sx, sy * L.sy, sx * L.sz);
    this.body.rotation.set(this.pitch + tiltX + this.userPitch, this.yaw + spin + this.userYaw, tiltZ);
    this.attachments.position.copy(this.body.position);
    this.attachments.rotation.copy(this.body.rotation);
    this.attachments.scale.set(sx, sy, sx);
    if (this.ringWrap && this.ring) {
      this.ring.rotation.z = t * 0.6;
      this.ringWrap.position.y = y;
      this.ringWrap.rotation.set(this.userPitch, this.userYaw, 0);
    }
    if (this.wiggle) {
      this.wiggle.rotation.z = Math.sin(t * 2.3) * 0.12 + (m === "happy" && since < 1 ? Math.sin(since * 18) * 0.3 * (1 - since) : 0);
      // The tip bobs in size while thinking (a shape change, not a light).
      const pulse = m === "think" && !reduced ? 1 + Math.sin(t * 6) * 0.25 : 1;
      this.wiggle.children[1]?.scale.setScalar(pulse);
    }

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
    const lookSide = m === "think" ? 0.05 : Math.round(this.yaw * 0.06 * 100) / 100;
    this.placeFace(lookSide, lookUp, m);
    for (const e of this.eyes) e.scale.set(m === "wow" ? 1.2 : 1, blink * eyeH, 1);
    const talking = m === "talk";
    // Exactly one mouth at a time: a grin when happy, an O when talking,
    // surprised or thinking, otherwise the smile (or frown when sad).
    this.grin.visible = happy;
    this.mouthOpen.visible = !happy && (talking || m === "wow" || m === "think");
    this.mouth.visible = !happy && !this.mouthOpen.visible;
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
  /** Rotate by a drag of dx, dy pixels (or arrow keys). */
  drag(dx: number, dy: number): void;
  release(): void;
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
}

const views = new Set<View>();
let raf = 0;
let reduced = false;
const start = performance.now();
const now = () => (performance.now() - start) / 1000;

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
  if (v.rig.dragging) look = { x: 0, y: 0 };
  else if (v.animate && pointer.t && t - (pointer.t - start) / 1000 < 6) {
    const r = v.canvas.getBoundingClientRect();
    const dx = pointer.x - (r.left + r.width / 2);
    const dy = pointer.y - (r.top + r.height / 2);
    look = { x: Math.max(-1, Math.min(1, dx / 500)), y: Math.max(-1, Math.min(1, dy / 500)) };
  }
  v.rig.update(v.animate ? t : 0.4, look, reduced || !v.animate);
  const { cy, dist } = v.rig.fit;
  camera.aspect = w / h;
  camera.position.set(0, cy + 0.1, dist);
  camera.lookAt(0, cy - 0.05, 0);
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
  const t = now();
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
      rig.setMood(m, now());
      view.dirty = true;
      kick();
    },
    drag(dx, dy) {
      rig.dragging = true;
      rig.userYaw += dx * 0.012;
      rig.userPitch = Math.max(-1.1, Math.min(1.1, rig.userPitch + dy * 0.012));
      view.dirty = true;
      kick();
    },
    release() {
      rig.dragging = false;
      rig.releasedAt = now();
      view.dirty = true;
      kick();
    },
    destroy() {
      view.io.disconnect();
      views.delete(view);
    },
  };
}

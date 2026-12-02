// One shared WebGL renderer draws every 3D companion on screen. Each view owns a
// plain 2D canvas; per frame the renderer draws that view's bot into a corner of
// its own canvas and the pixels are copied over. This keeps a single GPU context
// no matter how many bots are visible.
//
// The look is flat: every part is one solid, unlit color (no lights, shine, glow
// or shadows). Shape and motion carry the 3D feel.
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import type { CompanionLook } from "@shared/types";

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
function geo(key: string, make: () => THREE.BufferGeometry) {
  let g = geoCache.get(key);
  if (!g) {
    g = make();
    geoCache.set(key, g);
  }
  return g;
}

const flat = (color: THREE.ColorRepresentation) => new THREE.MeshBasicMaterial({ color });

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

/** A thin solid from a flat outline, so accessories read from the side too. */
const slab = (shape: THREE.Shape, depth = 0.05) => {
  const g = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false, curveSegments: 16 });
  g.translate(0, 0, -depth / 2);
  return g;
};

const EXTRUDE = { depth: 0.7, bevelEnabled: true, bevelThickness: 0.28, bevelSize: 0.22, bevelSegments: 8, curveSegments: 32 };

interface BodySpec {
  body: THREE.BufferGeometry;
  /** front surface depth at the face, and the face centre */
  faceZ: number;
  faceY: number;
  visor: THREE.BufferGeometry;
  curved: boolean;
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
        ring: false,
      };
    }
    case "spark":
      return {
        body: geo("spark", () => {
          const g = new THREE.ExtrudeGeometry(star(4, 1.35, 0.62), { ...EXTRUDE, bevelSize: 0.16 });
          g.center();
          return g;
        }),
        faceZ: EXTRUDE.depth / 2 + EXTRUDE.bevelThickness,
        faceY: 0,
        visor: geo("visor-small", () => new THREE.ShapeGeometry(roundedRect(1.05, 0.56, 0.26), 16)),
        curved: false,
        ring: false,
      };
    case "ring":
      return {
        body: geo("sphere-s", () => new THREE.SphereGeometry(0.92, 64, 48)),
        faceZ: 0.92,
        faceY: 0,
        visor: geo("cap-s", () => new THREE.SphereGeometry(0.935, 48, 24, Math.PI / 2 - 0.7, 1.4, Math.PI / 2 - 0.38, 0.76)),
        curved: true,
        ring: true,
      };
    default:
      return {
        body: geo("sphere", () => new THREE.SphereGeometry(1, 64, 48)),
        faceZ: 1,
        faceY: 0,
        visor: geo("cap", () => new THREE.SphereGeometry(1.015, 48, 24, Math.PI / 2 - 0.72, 1.44, Math.PI / 2 - 0.4, 0.8)),
        curved: true,
        ring: false,
      };
  }
}

// ---------------- measuring a body ----------------
// Accessories are placed by casting rays at the body, so a hat sits on top of
// any shape and glasses sit on any face without hand-tuned numbers per shape.

const ray = new THREE.Raycaster();
const probe = new THREE.Mesh(undefined, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
const hitCache = new Map<string, number>();

function cast(g: THREE.BufferGeometry, key: string, origin: [number, number, number], dir: [number, number, number], axis: "x" | "y" | "z", fallback: number) {
  const k = `${key}|${origin.join(",")}|${dir.join(",")}`;
  const cached = hitCache.get(k);
  if (cached !== undefined) return cached;
  probe.geometry = g;
  probe.updateMatrixWorld();
  ray.set(new THREE.Vector3(...origin), new THREE.Vector3(...dir));
  const hit = ray.intersectObject(probe, false)[0];
  const v = hit ? hit.point[axis] : fallback;
  hitCache.set(k, v);
  return v;
}

const r2 = (n: number) => Math.round(n * 100) / 100;
const topAt = (s: BodySpec, key: string, x = 0) => cast(s.body, key, [r2(x), 5, 0], [0, -1, 0], "y", 1);
const bottomOf = (s: BodySpec, key: string) => cast(s.body, key, [0, -5, 0], [0, 1, 0], "y", -1);
const sideAt = (s: BodySpec, key: string, y: number) => cast(s.body, key, [5, r2(y), 0], [-1, 0, 0], "x", 1);
const frontAt = (s: BodySpec, key: string, x: number, y: number) => cast(s.body, key, [r2(x), r2(y), 5], [0, 0, -1], "z", s.faceZ);

// ---------------- accessories ----------------

interface Mats {
  item: THREE.MeshBasicMaterial;
  trim: THREE.MeshBasicMaterial;
}

function mesh(g: THREE.BufferGeometry, m: THREE.Material, x = 0, y = 0, z = 0) {
  const o = new THREE.Mesh(g, m);
  o.position.set(x, y, z);
  return o;
}

const dome = (r: number) => new THREE.SphereGeometry(r, 32, 16, 0, Math.PI * 2, 0, Math.PI / 2);

/**
 * The outline of the upper half of the body around (0, cy), as a convex hull
 * pushed out by `margin`. Headphone bands follow it, so they clear any shape.
 */
function upperHull(s: BodySpec, key: string, cy: number, margin: number): THREE.Vector3[] {
  const pts: Array<[number, number]> = [];
  for (let i = 0; i <= 48; i++) {
    const a = (i / 48) * Math.PI;
    const k = `${key}|rim|${r2(cy)}|${i}`;
    let p = rimCache.get(k);
    if (!p) {
      const dir = new THREE.Vector3(Math.cos(a), Math.sin(a), 0);
      probe.geometry = s.body;
      probe.updateMatrixWorld();
      ray.set(new THREE.Vector3(0, cy, 0).addScaledVector(dir, 6), dir.clone().negate());
      const hit = ray.intersectObject(probe, false)[0];
      p = hit ? [hit.point.x, hit.point.y - cy] : [Math.cos(a), Math.sin(a)];
      rimCache.set(k, p);
    }
    pts.push(p);
  }
  // Upper convex hull, left to right (monotone chain).
  const sorted = pts.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const hull: Array<[number, number]> = [];
  for (const p of sorted) {
    while (hull.length >= 2) {
      const [o, q] = [hull[hull.length - 2], hull[hull.length - 1]];
      if ((q[0] - o[0]) * (p[1] - o[1]) - (q[1] - o[1]) * (p[0] - o[0]) >= 0) hull.pop();
      else break;
    }
    hull.push(p);
  }
  return hull.map(([x, y]) => {
    const len = Math.hypot(x, y) || 1;
    return new THREE.Vector3(x + (x / len) * margin, y + (y / len) * margin, 0);
  });
}
const rimCache = new Map<string, [number, number]>();

/** Head items. The group's origin sits on the top of the head (or the head centre for headphones). */
function buildHead(id: string, s: BodySpec, key: string, m: Mats): THREE.Group | null {
  const g = new THREE.Group();
  const top = topAt(s, key);
  // Round heads wear a hat snugly, sunk a little. A flat top (cube) gets the hat
  // resting on it. Pointed tops (prism, hex, star) end in a thin ridge about 0.35
  // deep, so each hat sinks only as far as its inside stays wider than that ridge.
  const pointed = !s.curved && sideAt(s, key, top - 0.1) < 0.3;
  const sit = (sink: number, onPoint = 0) => {
    if (s.curved) {
      g.position.set(0, top - sink, 0);
      return;
    }
    g.position.set(0, 0, 0);
    const box = new THREE.Box3().setFromObject(g);
    g.position.set(0, top - (pointed ? onPoint : 0.03) - box.min.y, 0);
  };
  switch (id) {
    case "antenna":
      g.add(mesh(geo("stalk", () => new THREE.CylinderGeometry(0.03, 0.04, 0.38, 12)), m.trim, 0, 0.19));
      g.add(mesh(geo("tip", () => new THREE.SphereGeometry(0.1, 24, 16)), m.item, 0, 0.42));
      g.position.set(0, top - 0.02, 0);
      g.userData.antenna = true;
      return g;
    case "cap": {
      const d = mesh(geo("cap-dome", () => dome(0.62)), m.item, 0, -0.2);
      d.scale.y = 0.7;
      const brim = mesh(geo("cap-brim", () => new THREE.CylinderGeometry(0.5, 0.5, 0.04, 32, 1, false, -Math.PI / 2, Math.PI)), m.item, 0, -0.18, 0.3);
      brim.rotation.x = 0.14;
      g.add(d, brim);
      sit(0, 0.18);
      return g;
    }
    case "tophat":
      g.add(mesh(geo("hat-brim", () => new THREE.CylinderGeometry(0.62, 0.62, 0.05, 40)), m.item, 0, -0.06));
      g.add(mesh(geo("hat-crown", () => new THREE.CylinderGeometry(0.4, 0.42, 0.7, 40)), m.item, 0, 0.3));
      sit(0.06, 0.2);
      return g;
    case "beanie": {
      const d = mesh(geo("beanie-dome", () => dome(0.7)), m.item, 0, -0.3);
      d.scale.y = 0.85;
      g.add(d);
      g.add(mesh(geo("beanie-cuff", () => new THREE.CylinderGeometry(0.73, 0.73, 0.2, 40)), m.item, 0, -0.3));
      g.add(mesh(geo("beanie-pom", () => new THREE.SphereGeometry(0.15, 20, 14)), m.item, 0, 0.38));
      sit(0, 0.22);
      return g;
    }
    case "crown":
      g.add(mesh(geo("crown-band", () => new THREE.CylinderGeometry(0.42, 0.46, 0.24, 40)), m.item, 0, 0.02));
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * Math.PI * 2;
        g.add(mesh(geo("crown-point", () => new THREE.ConeGeometry(0.1, 0.26, 16)), m.item, Math.sin(a) * 0.36, 0.26, Math.cos(a) * 0.36));
      }
      sit(0.08, 0.12);
      return g;
    case "party": {
      g.add(mesh(geo("party-cone", () => new THREE.ConeGeometry(0.34, 0.85, 32)), m.item, 0, 0.42));
      g.add(mesh(geo("party-pom", () => new THREE.SphereGeometry(0.1, 16, 12)), m.item, 0, 0.87));
      if (s.curved) {
        // Jaunty tilt, seated on the curve so the base stays flush with the head.
        const tilt = 0.26;
        const r = top - 0.04;
        g.rotation.z = -tilt;
        g.position.set(Math.sin(tilt) * r, Math.cos(tilt) * r, 0);
        return g;
      }
      sit(0);
      return g;
    }
    case "wizard": {
      g.add(mesh(geo("wiz-brim", () => new THREE.CylinderGeometry(0.62, 0.62, 0.04, 40)), m.item, 0, 0));
      const cone = mesh(geo("wiz-cone", () => new THREE.ConeGeometry(0.4, 1.0, 40)), m.item, 0.04, 0.5);
      cone.rotation.z = -0.12;
      g.add(cone);
      sit(0.14, 0.05);
      return g;
    }
    case "halo": {
      const h = mesh(geo("halo", () => new THREE.TorusGeometry(0.42, 0.05, 12, 48)), m.item, 0, 0.42);
      h.rotation.x = Math.PI / 2;
      g.add(h);
      g.position.set(0, top, 0);
      return g;
    }
    case "headphones": {
      const cy = s.faceY + 0.04;
      const hull = upperHull(s, key, cy, 0.09);
      const band = mesh(
        geo(`phones-band-${key}`, () => new THREE.TubeGeometry(new THREE.CatmullRomCurve3(hull, false, "centripetal"), 96, 0.055, 10, false)),
        m.item,
      );
      g.add(band);
      for (const end of [hull[0], hull[hull.length - 1]]) {
        const cup = mesh(geo("phones-cup", () => new THREE.CylinderGeometry(0.24, 0.24, 0.16, 28)), m.item, end.x, end.y, 0);
        cup.rotation.z = Math.PI / 2;
        g.add(cup);
      }
      g.position.set(0, cy, 0);
      return g;
    }
    case "catears":
    case "horns": {
      const half = sideAt(s, key, s.faceY);
      for (const sx of [-1, 1]) {
        const x = sx * Math.min(0.45, half * 0.5);
        const y = topAt(s, key, x);
        const ear =
          id === "catears"
            ? mesh(geo("cat-ear", () => new THREE.ConeGeometry(0.2, 0.42, 16)), m.item, x, y + 0.1)
            : mesh(geo("horn", () => new THREE.ConeGeometry(0.1, 0.42, 16)), m.item, x * 1.05, y + 0.1);
        ear.rotation.z = -sx * (id === "catears" ? 0.32 : 0.5);
        g.add(ear);
      }
      return g;
    }
    default:
      return null;
  }
}

/** Face items, placed over the eyes on the front of the body. */
function buildFace(id: string, s: BodySpec, key: string, m: Mats): THREE.Group | null {
  const g = new THREE.Group();
  const eyeY = s.faceY + 0.04;
  const z = (x: number, y: number) => frontAt(s, key, x, y) + 0.06;
  switch (id) {
    case "glasses":
    case "shades":
      for (const sx of [-1, 1]) {
        const x = sx * 0.24;
        const lens =
          id === "glasses"
            ? mesh(geo("glass-rim", () => new THREE.TorusGeometry(0.15, 0.028, 8, 32)), m.item, x, eyeY, z(x, eyeY))
            : mesh(geo("shade-lens", () => slab(roundedRect(0.34, 0.24, 0.08), 0.03)), m.item, x, eyeY, z(x, eyeY) + 0.01);
        g.add(lens);
      }
      {
        const bridge = mesh(geo("glass-bridge", () => new THREE.CylinderGeometry(0.022, 0.022, 0.2, 8)), m.item, 0, eyeY + 0.03, z(0, eyeY));
        bridge.rotation.z = Math.PI / 2;
        g.add(bridge);
      }
      return g;
    case "mustache": {
      const y = s.faceY - 0.075;
      for (const sx of [-1, 1]) {
        const lobe = mesh(geo("stache", () => slab(new THREE.Shape().absarc(0, 0, 1, 0, Math.PI * 2, false), 0.03)), m.item, sx * 0.11, y, z(sx * 0.11, y) + 0.01);
        lobe.scale.set(0.16, 0.05, 1);
        lobe.rotation.z = sx * 0.2;
        g.add(lobe);
      }
      return g;
    }
    default:
      return null;
  }
}

/** Chest items, on the lower front of the body. */
function buildExtra(id: string, s: BodySpec, key: string, m: Mats): THREE.Group | null {
  const g = new THREE.Group();
  const y = s.faceY - (s.faceY - bottomOf(s, key)) * 0.62;
  switch (id) {
    case "bowtie": {
      const z = frontAt(s, key, 0, y) + 0.04;
      g.add(mesh(geo("bow-l", () => slab(polygon([[0, 0], [-0.24, 0.13], [-0.24, -0.13]]))), m.item, 0, y, z));
      g.add(mesh(geo("bow-r", () => slab(polygon([[0, 0], [0.24, 0.13], [0.24, -0.13]]))), m.item, 0, y, z));
      g.add(mesh(geo("bow-knot", () => new THREE.BoxGeometry(0.09, 0.11, 0.08)), m.item, 0, y, z + 0.01));
      return g;
    }
    case "necktie": {
      const z = frontAt(s, key, 0, y + 0.06) + 0.04;
      g.add(mesh(geo("tie-knot", () => slab(polygon([[-0.07, 0.06], [0.07, 0.06], [0.045, -0.05], [-0.045, -0.05]]))), m.item, 0, y + 0.06, z));
      g.add(mesh(geo("tie-blade", () => slab(polygon([[-0.045, 0], [0.045, 0], [0.1, -0.3], [0, -0.42], [-0.1, -0.3]]), 0.04)), m.item, 0, y, z));
      return g;
    }
    case "badge": {
      const x = Math.min(0.38, sideAt(s, key, y) * 0.5);
      g.add(mesh(geo("badge", () => slab(star(5, 0.14, 0.06), 0.04)), m.item, x, y + 0.08, frontAt(s, key, x, y + 0.08) + 0.03));
      return g;
    }
    default:
      return null;
  }
}

// ---------------- the rig ----------------

class Rig {
  group = new THREE.Group();
  body!: THREE.Mesh;
  // One flat color per part.
  bodyMat = flat(0xffffff);
  trimMat = flat(0xffffff);
  visorMat = flat(0x0b0d12);
  eyeMat = flat(0xe9fdff);
  headMat = flat(0xffffff);
  faceMat = flat(0xffffff);
  extraMat = flat(0xffffff);
  face = new THREE.Group();
  eyes: THREE.Mesh[] = [];
  happyEyes: THREE.Mesh[] = [];
  mouth!: THREE.Mesh;
  mouthOpen!: THREE.Mesh;
  head: THREE.Group | null = null;
  faceItem: THREE.Group | null = null;
  extra: THREE.Group | null = null;
  ringWrap: THREE.Group | null = null;
  ring: THREE.Mesh | null = null;
  spec!: BodySpec;
  color = new THREE.Color();
  look!: CompanionLook;
  built = "";
  fit = { cy: 0, dist: BASE_DIST };

  constructor(l: BotLook) {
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
    this.visorMat.color.set(l.look.screen);
    this.eyeMat.color.set(l.look.eyes);
    this.headMat.color.set(l.look.headColor);
    this.faceMat.color.set(l.look.faceColor);
    this.extraMat.color.set(l.look.extraColor);
    const key = `${l.shape}|${l.look.head}|${l.look.face}|${l.look.extra}`;
    if (key !== this.built) {
      this.built = key;
      if (!this.spec || this.body.geometry !== bodySpec(l.shape).body) {
        if (this.body) this.group.remove(this.body);
        this.spec = bodySpec(l.shape);
        this.body = new THREE.Mesh(this.spec.body, this.bodyMat);
        this.body.add(this.face);
        this.group.add(this.body);
        this.buildFace();
        this.buildRing();
      }
      this.buildItems(l.shape);
    }
    this.refit();
  }

  private buildFace() {
    this.face.clear();
    this.eyes = [];
    this.happyEyes = [];
    const s = this.spec;
    const eyeMat = this.eyeMat;
    const visor = new THREE.Mesh(s.visor, this.visorMat);
    if (!s.curved) visor.position.set(0, s.faceY, s.faceZ + 0.004);
    this.face.add(visor);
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

  private buildItems(shape: string) {
    for (const o of [this.head, this.faceItem, this.extra]) if (o) this.body.remove(o);
    const s = this.spec;
    this.head = buildHead(this.look.head, s, shape, { item: this.headMat, trim: this.trimMat });
    this.faceItem = buildFace(this.look.face, s, shape, { item: this.faceMat, trim: this.trimMat });
    this.extra = buildExtra(this.look.extra, s, shape, { item: this.extraMat, trim: this.trimMat });
    for (const o of [this.head, this.faceItem, this.extra]) if (o) this.body.add(o);
  }

  /**
   * Frames the camera. The body always fits inside the view's box (a sphere of
   * radius 1 fills it at the base distance) and stays centred, so faces line up
   * across bots. Hats, rings and jumps may use the extra margin of the canvas,
   * which is 1.5 times the box; the camera only pulls back when they need more.
   */
  private refit() {
    const { sx, sy, sz } = this.look;
    this.body.position.set(0, 0, 0);
    this.body.rotation.set(0, 0, 0);
    this.body.scale.set(sx, sy, sz);
    if (this.ringWrap) {
      this.ringWrap.position.set(0, 0, 0);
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
    if (this.ringWrap && this.ring) {
      this.ring.rotation.z = t * 0.6;
      this.ringWrap.position.y = y;
      this.ringWrap.rotation.set(this.userPitch, this.userYaw, 0);
    }
    if (this.head?.userData.antenna) {
      this.head.rotation.z = Math.sin(t * 2.3) * 0.12 + (m === "happy" && since < 1 ? Math.sin(since * 18) * 0.3 * (1 - since) : 0);
      // The tip bobs in size while thinking (a shape change, not a light).
      const pulse = m === "think" && !reduced ? 1 + Math.sin(t * 6) * 0.25 : 1;
      this.head.children[1]?.scale.setScalar(pulse);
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
      kick();
    },
    destroy() {
      view.io.disconnect();
      views.delete(view);
    },
  };
}

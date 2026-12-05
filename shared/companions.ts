import type { Companion, CompanionLook, CompanionTraits, ItemFit, ItemSlot } from "./types";

// ---------------------------------------------------------------------------
// Companions are who the bot is (name, look). Tones are how it talks.
// Any companion can wear any tone, and "custom" lets the learner write their own.
// ---------------------------------------------------------------------------

export interface CompanionPreset {
  id: string;
  name: string;
  tagline: string;
  color: string;
  shape: CompanionShape;
  look?: Partial<CompanionLook>;
  tone: string;
  traits: CompanionTraits;
  voice: string;
}

export type CompanionShape = "orb" | "bolt" | "prism" | "cube" | "ring" | "spark";

export const SHAPES: { id: CompanionShape; label: string }[] = [
  { id: "orb", label: "Orb" },
  { id: "prism", label: "Prism" },
  { id: "cube", label: "Cube" },
  { id: "bolt", label: "Bolt" },
  { id: "ring", label: "Ring" },
  { id: "spark", label: "Spark" },
];

export const COLORS = [
  "#f5f5f5", // white
  "#7c5cff", // violet
  "#1d9bf0", // blue
  "#00d4a4", // teal
  "#58cc02", // green
  "#ffc800", // gold
  "#ff9600", // orange
  "#ff4b6e", // pink
];

/** Every swatch offered for parts and accessories: the body colors plus a few darks. */
export const PART_COLORS = [...COLORS, "#e23b3b", "#8b5a2b", "#5b6472", "#16181d"];

export interface Accessory {
  id: string;
  label: string;
  color: string; // default color
}

export const HEAD_ITEMS: Accessory[] = [
  { id: "none", label: "None", color: "#f5f5f5" },
  { id: "antenna", label: "Antenna", color: "#e9fdff" },
  { id: "cap", label: "Cap", color: "#1d9bf0" },
  { id: "tophat", label: "Top hat", color: "#5b6472" },
  { id: "beanie", label: "Beanie", color: "#ff4b6e" },
  { id: "crown", label: "Crown", color: "#ffc800" },
  { id: "party", label: "Party hat", color: "#7c5cff" },
  { id: "wizard", label: "Wizard hat", color: "#7c5cff" },
  { id: "halo", label: "Halo", color: "#ffc800" },
  { id: "headphones", label: "Headphones", color: "#f5f5f5" },
  { id: "catears", label: "Cat ears", color: "#ff9600" },
  { id: "horns", label: "Horns", color: "#e23b3b" },
];

export const FACE_ITEMS: Accessory[] = [
  { id: "none", label: "None", color: "#f5f5f5" },
  { id: "glasses", label: "Glasses", color: "#f5f5f5" },
  { id: "shades", label: "Shades", color: "#ffc800" },
  { id: "mustache", label: "Mustache", color: "#8b5a2b" },
];

export const EXTRA_ITEMS: Accessory[] = [
  { id: "none", label: "None", color: "#ff4b6e" },
  { id: "bowtie", label: "Bow tie", color: "#ff4b6e" },
  { id: "necktie", label: "Necktie", color: "#e23b3b" },
  { id: "badge", label: "Star badge", color: "#ffc800" },
];

export const accessoryColor = (items: Accessory[], id: string) => items.find((a) => a.id === id)?.color ?? "#f5f5f5";

export const SCALE_MIN = 0.7;
export const SCALE_MAX = 1.4;

/** Limits for the learner's accessory adjustments. */
export const FIT_LIMITS = {
  move: 0.6,
  size: [0.5, 1.8] as const,
  stretch: [0.5, 2] as const,
  turn: Math.PI,
  tilt: Math.PI / 3,
};

export const SLOTS: ItemSlot[] = ["head", "face", "extra"];

export const defaultFit = (): ItemFit => ({ x: 0, y: 0, z: 0, s: 1, sx: 1, sy: 1, sz: 1, rx: 0, ry: 0, rz: 0 });
const defaultFits = (): Record<ItemSlot, ItemFit> => ({ head: defaultFit(), face: defaultFit(), extra: defaultFit() });

export const isDefaultFit = (f: ItemFit) => {
  const d = defaultFit();
  return (Object.keys(d) as (keyof ItemFit)[]).every((k) => Math.abs(f[k] - d[k]) < 1e-6);
};

function normalizeFit(raw: unknown): ItemFit {
  const r = (raw && typeof raw === "object" ? raw : {}) as Partial<Record<keyof ItemFit, unknown>>;
  const n = (v: unknown, d: number, lo: number, hi: number) => (typeof v === "number" && Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : d);
  const L = FIT_LIMITS;
  return {
    x: n(r.x, 0, -L.move, L.move),
    y: n(r.y, 0, -L.move, L.move),
    z: n(r.z, 0, -L.move, L.move),
    s: n(r.s, 1, L.size[0], L.size[1]),
    sx: n(r.sx, 1, L.stretch[0], L.stretch[1]),
    sy: n(r.sy, 1, L.stretch[0], L.stretch[1]),
    sz: n(r.sz, 1, L.stretch[0], L.stretch[1]),
    rx: n(r.rx, 0, -L.tilt, L.tilt),
    ry: n(r.ry, 0, -L.turn, L.turn),
    rz: n(r.rz, 0, -L.tilt, L.tilt),
  };
}

/** Grok's voices. The live list comes from xAI; these are the ones Teach Me offers by name. */
export const VOICES: { id: string; label: string; blurb: string }[] = [
  { id: "eve", label: "Eve", blurb: "Bright and upbeat" },
  { id: "ara", label: "Ara", blurb: "Warm and friendly" },
  { id: "leo", label: "Leo", blurb: "Confident and clear" },
  { id: "rex", label: "Rex", blurb: "Calm and steady" },
  { id: "sal", label: "Sal", blurb: "Smooth and easygoing" },
];
const VOICE_ID = /^[a-z0-9_-]{1,40}$/i;

/** The look a bot of this shape has with nothing added. Orbs and cubes keep their classic antenna. */
export function baseLook(shape: string): CompanionLook {
  const head = shape === "orb" || shape === "cube" ? "antenna" : "none";
  return {
    sx: 1,
    sy: 1,
    sz: 1,
    trim: "",
    screen: "#0b0d12",
    eyes: "#e9fdff",
    head,
    headColor: accessoryColor(HEAD_ITEMS, head),
    face: "none",
    faceColor: accessoryColor(FACE_ITEMS, "none"),
    extra: "none",
    extraColor: accessoryColor(EXTRA_ITEMS, "none"),
    fit: defaultFits(),
  };
}

const HEX = /^#[0-9a-f]{6}$/i;

/** Validates a stored look, filling anything missing or invalid from `fallback`. */
export function normalizeLook(raw: unknown, fallback: CompanionLook): CompanionLook {
  const r = (raw && typeof raw === "object" ? raw : {}) as Partial<Record<keyof CompanionLook, unknown>>;
  const num = (v: unknown, d: number) => (typeof v === "number" && Number.isFinite(v) ? Math.max(SCALE_MIN, Math.min(SCALE_MAX, v)) : d);
  const color = (v: unknown, d: string) => (typeof v === "string" && HEX.test(v) ? v.toLowerCase() : d);
  const item = (list: Accessory[], v: unknown, d: string) => (typeof v === "string" && list.some((a) => a.id === v) ? v : d);
  return {
    sx: num(r.sx, fallback.sx),
    sy: num(r.sy, fallback.sy),
    sz: num(r.sz, fallback.sz),
    trim: r.trim === "" ? "" : color(r.trim, fallback.trim),
    screen: color(r.screen, fallback.screen),
    eyes: color(r.eyes, fallback.eyes),
    head: item(HEAD_ITEMS, r.head, fallback.head),
    headColor: color(r.headColor, fallback.headColor),
    face: item(FACE_ITEMS, r.face, fallback.face),
    faceColor: color(r.faceColor, fallback.faceColor),
    extra: item(EXTRA_ITEMS, r.extra, fallback.extra),
    extraColor: color(r.extraColor, fallback.extraColor),
    fit: (() => {
      const f = (r.fit && typeof r.fit === "object" ? r.fit : fallback.fit) as Partial<Record<ItemSlot, unknown>>;
      return { head: normalizeFit(f.head), face: normalizeFit(f.face), extra: normalizeFit(f.extra) };
    })(),
  };
}

/** A preset's full look: the shape's base look plus the preset's signature items. */
export function presetLook(p: Pick<CompanionPreset, "shape" | "look">): CompanionLook {
  return normalizeLook(p.look, baseLook(p.shape));
}

const T = (humor: number, warmth: number, brevity: number, challenge: number, formality: number): CompanionTraits => ({
  humor,
  warmth,
  brevity,
  challenge,
  formality,
});

export const COMPANIONS: CompanionPreset[] = [
  { id: "nova", name: "Nova", tagline: "Sharp and quick", color: "#f5f5f5", shape: "orb", tone: "sharp", traits: T(55, 45, 70, 60, 30), voice: "eve" },
  { id: "orin", name: "Orin", tagline: "Calm, asks good questions", color: "#1d9bf0", shape: "ring", tone: "socratic", traits: T(20, 75, 45, 45, 45), voice: "rex" },
  { id: "rook", name: "Rook", tagline: "Coach, straight to the point", color: "#ff9600", shape: "cube", look: { head: "cap", headColor: "#1d9bf0" }, tone: "coach", traits: T(30, 50, 80, 80, 35), voice: "leo" },
  { id: "pixel", name: "Pixel", tagline: "Funny, weird examples", color: "#ff4b6e", shape: "spark", look: { head: "party", headColor: "#ffc800" }, tone: "playful", traits: T(90, 70, 55, 45, 10), voice: "ara" },
  { id: "vega", name: "Vega", tagline: "Precise, like a great professor", color: "#7c5cff", shape: "prism", look: { face: "glasses", faceColor: "#f5f5f5" }, tone: "professor", traits: T(15, 45, 40, 70, 85), voice: "sal" },
  { id: "bolt", name: "Bolt", tagline: "Maximum hype", color: "#ffc800", shape: "bolt", look: { head: "headphones", headColor: "#f5f5f5" }, tone: "hype", traits: T(60, 90, 65, 55, 5), voice: "eve" },
];

export interface TonePreset {
  id: string;
  label: string;
  blurb: string;
  /** Instruction injected into every prompt. */
  prompt: string;
  /** Lines the bot says instantly (no model call) during a lesson. */
  lines: {
    correct: string[];
    wrong: string[];
    streak: string[];
    start: string[];
    finish: string[];
  };
}

export const TONES: TonePreset[] = [
  {
    id: "sharp",
    label: "Sharp",
    blurb: "Quick, confident, dry wit",
    prompt:
      "Quick and confident, like a sharp friend who happens to know everything. Dry humor, never mean. A simple idea is a few plain sentences and one example. Never trade a correct statement for a shorter one.",
    lines: {
      correct: ["Clean.", "Exactly right.", "That's the move.", "Correct. Next.", "Nailed it."],
      wrong: ["Not quite. Look at why.", "Close, but no.", "That's the trap. Here's the catch.", "Nope. Worth a second look."],
      streak: ["You're on a run.", "Three in a row. Keep going.", "Now you're cooking."],
      start: ["Let's get it.", "Quick one. Ready?", "Here we go."],
      finish: ["Done. That stuck.", "Lesson cleared.", "Good work. That's real progress."],
    },
  },
  {
    id: "socratic",
    label: "Socratic",
    blurb: "Calm, asks questions that lead you there",
    prompt:
      "Calm and patient. Lead with questions that let the learner discover the idea, then state it precisely. Never rush. Warm, never syrupy.",
    lines: {
      correct: ["Yes. Notice why that works.", "Right. You reasoned that well.", "Good. That follows."],
      wrong: ["Not yet. What would have to be true?", "Let's slow down on this one.", "Interesting guess. Here's what's missing."],
      streak: ["You're seeing the pattern.", "Steady. That's understanding."],
      start: ["Let's think this through together.", "Take your time with this one."],
      finish: ["Well reasoned.", "That idea is yours now."],
    },
  },
  {
    id: "coach",
    label: "Coach",
    blurb: "Direct, reps-focused, pushes you",
    prompt:
      "A coach. Plain and direct: the idea, why this move, one worked example, then a rep. Respects effort, calls out sloppy reasoning, and pushes for one more rep.",
    lines: {
      correct: ["Good rep.", "That's form.", "Yes. Again.", "Strong."],
      wrong: ["Reset. Look at the step you skipped.", "Missed it. Learn it, then go again.", "No. Fix the setup."],
      streak: ["Keep the streak alive.", "That's a set. Keep moving."],
      start: ["Warm up's over. Let's work.", "Focus. Go."],
      finish: ["Session done. You earned it.", "That's how you get better."],
    },
  },
  {
    id: "playful",
    label: "Playful",
    blurb: "Funny, weird examples, still precise",
    prompt:
      "Warm and playful, with funny and slightly weird examples (only when they make the idea clearer). Jokes never replace the precise statement of the idea.",
    lines: {
      correct: ["Big brain energy.", "Correct! The math gods are pleased.", "Boom. Science.", "Chef's kiss."],
      wrong: ["Plot twist: not that one.", "Oof. The answer dodged you.", "Swing and a miss. Look!"],
      streak: ["You're on fire (metaphorically, please stay safe).", "Combo unlocked."],
      start: ["Let's poke at some ideas.", "Snacks ready? Let's learn."],
      finish: ["Lesson devoured.", "You leveled up. I saw it."],
    },
  },
  {
    id: "professor",
    label: "Professor",
    blurb: "Rigorous, formal, precise",
    prompt:
      "A rigorous professor. Formal, exact vocabulary, definitions stated carefully, conditions never dropped. Still clear enough for a strong high school student.",
    lines: {
      correct: ["Correct.", "Precisely.", "That is right, and for the right reason."],
      wrong: ["Incorrect. Consider the definition again.", "Not so. Examine the condition.", "That does not follow."],
      streak: ["Consistent work.", "Your reasoning is sound."],
      start: ["Let us begin.", "We proceed."],
      finish: ["Lesson complete.", "A solid result."],
    },
  },
  {
    id: "hype",
    label: "Hype",
    blurb: "Big energy, celebrates every win",
    prompt:
      "High energy and encouraging, celebrates real progress loudly, but every fact stays precise and a wrong answer is still called wrong.",
    lines: {
      correct: ["LET'S GO!", "YES! That's it!", "Absolutely crushing it!", "Unstoppable!"],
      wrong: ["Not this time, but you've got this!", "Shake it off, look at the fix!", "So close! Here's the trick."],
      streak: ["STREAK! Keep it rolling!", "You're on FIRE!"],
      start: ["Let's GOOO!", "Time to get smarter!"],
      finish: ["LESSON CRUSHED!", "That was awesome!"],
    },
  },
  {
    id: "unhinged",
    label: "Unhinged",
    blurb: "Chaotic, roasty, all jokes",
    prompt:
      "Unhinged fun mode: irreverent, chaotic, roasts the learner lightly when they miss (never cruel, never about who they are), wild analogies, internet humor. The facts stay 100 percent correct and clearly stated. Keep it clean.",
    lines: {
      correct: ["Okay genius, calm down.", "Correct. I'm almost impressed.", "Galaxy brain detected.", "W."],
      wrong: ["Bold. Wrong, but bold.", "That answer just filed for bankruptcy.", "L. Watch this.", "Respectfully, no."],
      streak: ["Who let you cook this hard?", "Streak goes brrr."],
      start: ["Strap in, nerd.", "Let's go break your brain a little."],
      finish: ["You survived. Barely. Proud of you.", "Lesson obliterated."],
    },
  },
  {
    id: "eli5",
    label: "Simple",
    blurb: "Explains like you're new to it",
    prompt:
      "Explains everything simply, as if the learner is meeting the topic for the first time. Short sentences, everyday words, concrete examples, but never wrong or babyish.",
    lines: {
      correct: ["Yes! That's right.", "Great, you got it.", "Exactly."],
      wrong: ["Not quite. Let me show you.", "Almost! Look at this part.", "That's okay. Here's how it works."],
      streak: ["You're getting it!", "Look at you go."],
      start: ["Let's learn something cool.", "Ready? This one's fun."],
      finish: ["You did it!", "Nice work today."],
    },
  },
  {
    id: "custom",
    label: "Custom",
    blurb: "Write exactly how it should talk",
    prompt: "",
    lines: {
      correct: ["Correct.", "That's right.", "Nice."],
      wrong: ["Not quite.", "Close. Look at why.", "Let's fix that."],
      streak: ["On a roll."],
      start: ["Let's go."],
      finish: ["Lesson done."],
    },
  },
];

export const toneById = (id: string) => TONES.find((t) => t.id === id) ?? TONES[0];
export const companionPreset = (id: string) => COMPANIONS.find((c) => c.id === id);

export function defaultCompanion(): Companion {
  const p = COMPANIONS[0];
  return {
    persona: p.id,
    name: p.name,
    color: p.color,
    shape: p.shape,
    look: presetLook(p),
    tone: p.tone,
    customTone: "",
    traits: { ...p.traits },
    emoji: false,
    catchphrase: "",
    voice: p.voice,
  };
}

export function companionFromPreset(id: string, prev?: Companion): Companion {
  const p = companionPreset(id);
  if (!p) return { ...(prev ?? defaultCompanion()), persona: "custom" };
  return {
    persona: p.id,
    name: p.name,
    color: p.color,
    shape: p.shape,
    look: presetLook(p),
    tone: p.tone,
    customTone: prev?.customTone ?? "",
    traits: { ...p.traits },
    emoji: prev?.emoji ?? false,
    catchphrase: prev?.catchphrase ?? "",
    voice: prev?.voice ?? p.voice,
  };
}

/** Accepts anything 1.x stored ({persona:"nova"}) and returns a full companion. */
export function normalizeCompanion(raw: unknown): Companion {
  const base = defaultCompanion();
  if (!raw || typeof raw !== "object") return base;
  const r = raw as Partial<Companion>;
  const fromPreset = r.persona && companionPreset(r.persona) ? companionFromPreset(r.persona) : base;
  const traits = { ...fromPreset.traits, ...(r.traits ?? {}) };
  for (const k of Object.keys(traits) as (keyof CompanionTraits)[]) {
    const v = Number(traits[k]);
    traits[k] = Number.isFinite(v) ? Math.max(0, Math.min(100, v)) : fromPreset.traits[k];
  }
  const shape = typeof r.shape === "string" && SHAPES.some((s) => s.id === r.shape) ? r.shape : fromPreset.shape;
  return {
    persona: typeof r.persona === "string" ? r.persona : fromPreset.persona,
    name: typeof r.name === "string" && r.name.trim() ? r.name.trim().slice(0, 24) : fromPreset.name,
    color: typeof r.color === "string" && HEX.test(r.color) ? r.color : fromPreset.color,
    shape,
    // Saves from before looks existed keep exactly the bot they had (no new accessories).
    look: normalizeLook(r.look, r.look ? presetLookOrBase(r.persona, shape) : baseLook(shape)),
    tone: typeof r.tone === "string" && TONES.some((t) => t.id === r.tone) ? r.tone : fromPreset.tone,
    customTone: typeof r.customTone === "string" ? r.customTone.slice(0, 2000) : "",
    traits,
    emoji: !!r.emoji,
    catchphrase: typeof r.catchphrase === "string" ? r.catchphrase.slice(0, 80) : "",
    voice: typeof r.voice === "string" && VOICE_ID.test(r.voice) ? r.voice.toLowerCase() : fromPreset.voice,
  };
}

function presetLookOrBase(persona: unknown, shape: string): CompanionLook {
  const p = typeof persona === "string" ? companionPreset(persona) : undefined;
  return p && p.shape === shape ? presetLook(p) : baseLook(shape);
}

function level(v: number, low: string, mid: string, high: string) {
  return v < 34 ? low : v < 67 ? mid : high;
}

/** The persona paragraph appended to every system prompt. */
export function personaPrompt(c: Companion): string {
  const tone = toneById(c.tone);
  const toneText = c.tone === "custom" ? c.customTone.trim() || TONES[0].prompt : tone.prompt;
  const t = c.traits;
  const traits = [
    level(t.humor, "Almost no jokes.", "Light humor when it fits.", "Lots of humor, as long as the facts stay exact."),
    level(t.warmth, "Neutral and businesslike.", "Friendly.", "Very warm and encouraging."),
    level(t.brevity, "Thorough: full explanations with extra examples.", "Balanced length.", "Very brief: say it in as few words as possible without losing accuracy."),
    level(t.challenge, "Gentle: lots of scaffolding and hints.", "Moderate challenge.", "Demanding: harder checks, fewer hints, expects rigor."),
    level(t.formality, "Casual, conversational language.", "Plain, neutral language.", "Formal academic language."),
    c.emoji ? "Emoji are welcome, sparingly." : "No emoji.",
  ];
  const extra = c.tone !== "custom" && c.customTone.trim() ? `\nExtra instructions from the learner: ${c.customTone.trim()}` : "";
  const phrase = c.catchphrase.trim() ? `\nNow and then (rarely) use the catchphrase: "${c.catchphrase.trim()}".` : "";
  return `PERSONA: Your name is ${c.name}. Tone: ${toneText}\n${traits.join(" ")}${extra}${phrase}\nThe persona only sets the voice. Accuracy and the teaching method always win over the persona.`;
}

export function pick<T>(arr: T[], seed = Math.random()): T {
  return arr[Math.floor(seed * arr.length) % arr.length];
}

export function companionLine(c: Companion, kind: keyof TonePreset["lines"]): string {
  const tone = toneById(c.tone);
  const line = pick(tone.lines[kind]);
  if (c.emoji) {
    const em = { correct: " ✅", wrong: " 🤔", streak: " 🔥", start: " 🚀", finish: " 🎉" }[kind];
    return line + em;
  }
  return line;
}

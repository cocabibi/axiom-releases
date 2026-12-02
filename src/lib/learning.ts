// The learning engine: mastery, spaced repetition, the explanation-style
// bandit, XP, streaks, and how a goal's concepts become a path of units.
import { createEmptyCard, fsrs, Rating, type Card, type Grade } from "ts-fsrs";
import type { Arm, Concept, ConceptStatus, Goal, GoalUnit, Learner, Model, SettingsFile, SrsCard } from "@shared/types";
import { addDays, clamp, dayKey } from "./util";

// ---------------- mastery ----------------

export function statusFor(c: Pick<Concept, "mastery" | "evidence">): ConceptStatus {
  const m = c.mastery;
  const last = c.evidence[c.evidence.length - 1];
  const placed = c.evidence.some((e) => e.type === "placement" || e.type === "inferred");
  if (m >= 0.85 && (c.evidence.length >= 2 || placed)) return "mastered";
  if (last && last.score < 0.5 && m >= 0.35) return "shaky";
  if (m > 0.02 || c.evidence.length) return "learning";
  return "unknown";
}

/** Move mastery toward the observed score. Weight > 1 for harder evidence (challenge, review). */
export function applyEvidence(c: Concept, score: number, type: string, weight = 1, now = Date.now()) {
  const alpha = 0.32 * weight;
  c.mastery = clamp(c.mastery + alpha * (clamp(score) - c.mastery));
  c.certainty = clamp((c.certainty ?? 0) + 0.12 * weight);
  c.evidence = [...c.evidence, { ts: now, type, score: clamp(score) }].slice(-60);
  c.status = statusFor(c);
  c.updatedAt = now;
}

/** A level check showed they already know this (or something built on it). */
export function markKnown(c: Concept, type: "placement" | "inferred", now = Date.now()) {
  c.mastery = Math.max(c.mastery, type === "placement" ? 0.92 : 0.86);
  c.evidence = [...c.evidence, { ts: now, type, score: 1 }].slice(-60);
  c.status = statusFor(c);
  c.updatedAt = now;
}

// ---------------- spaced repetition (FSRS) ----------------

const scheduler = fsrs({ enable_fuzz: true });

function toCard(s?: SrsCard): Card {
  if (!s) return createEmptyCard(new Date());
  return {
    ...createEmptyCard(new Date()),
    ...s,
    due: new Date(s.due),
    last_review: s.last_review ? new Date(s.last_review) : undefined,
  } as Card;
}

function fromCard(c: Card): SrsCard {
  return {
    due: c.due.getTime(),
    stability: c.stability,
    difficulty: c.difficulty,
    elapsed_days: (c as { elapsed_days?: number }).elapsed_days ?? 0,
    scheduled_days: c.scheduled_days,
    learning_steps: c.learning_steps,
    reps: c.reps,
    lapses: c.lapses,
    state: c.state,
    last_review: c.last_review ? c.last_review.getTime() : undefined,
  };
}

export function ratingFor(accuracy: number): Grade {
  if (accuracy >= 0.95) return Rating.Easy;
  if (accuracy >= 0.75) return Rating.Good;
  if (accuracy >= 0.5) return Rating.Hard;
  return Rating.Again;
}

export function scheduleReview(c: Concept, accuracy: number, now = Date.now()) {
  try {
    const next = scheduler.next(toCard(c.srs), new Date(now), ratingFor(accuracy));
    c.srs = fromCard(next.card);
  } catch {
    // A damaged card restarts instead of breaking the lesson.
    const next = scheduler.next(createEmptyCard(new Date(now)), new Date(now), ratingFor(accuracy));
    c.srs = fromCard(next.card);
  }
}

export function isDue(c: Concept, now = Date.now()) {
  return !!c.srs && c.srs.due <= now && c.evidence.length > 0;
}

export function dueConcepts(model: Model, now = Date.now()): Concept[] {
  return Object.values(model.concepts)
    .filter((c) => isDue(c, now))
    .sort((a, b) => (a.srs!.due ?? 0) - (b.srs!.due ?? 0));
}

// ---------------- explanation-style bandit ----------------

export const ARM_GROUPS = {
  modality: {
    symbolic: { label: "Notation-first", prompt: "Lead with precise notation and a formal statement, then unpack it." },
    visual: { label: "Diagram-first", prompt: "Use a diagram or an interactive plot in at least one teach card, and let the picture carry the idea." },
    spatial: { label: "Spatial", prompt: "Reason with geometry, positions and shapes wherever the idea allows." },
    example: { label: "Example-first", prompt: "Lead every teach card with a concrete worked example, then state the general rule." },
    analogy: { label: "Analogy", prompt: "Use one precise analogy that maps cleanly onto the idea, then drop it and state the real thing." },
    reverse: { label: "Work backwards", prompt: "Start from the end result and work backwards to why it must be so." },
    socratic: { label: "Question-led", prompt: "Lead with questions so the learner reaches each step themselves before it is stated." },
    narrative: { label: "Story", prompt: "Frame the idea as the problem someone actually faced and how they solved it." },
  },
  length: {
    tight: { label: "Tight", prompt: "Keep teach cards very short: two or three sentences." },
    standard: { label: "Standard", prompt: "Teach cards are a short paragraph or one worked example." },
    deep: { label: "Deep", prompt: "Teach cards may run longer, with a second example when it helps." },
  },
  challenge: {
    gentle: { label: "Gentle", prompt: "Questions are gentle, with a hint on each." },
    stretch: { label: "Stretch", prompt: "Questions stretch a little past what was just shown." },
    hard: { label: "Hard", prompt: "Questions are demanding and test transfer to new situations." },
  },
} as const;

export type ArmGroupName = keyof typeof ARM_GROUPS;
export interface LessonStyle {
  modality: keyof typeof ARM_GROUPS.modality;
  length: keyof typeof ARM_GROUPS.length;
  challenge: keyof typeof ARM_GROUPS.challenge;
}

function gammaSample(k: number): number {
  if (k < 1) return gammaSample(k + 1) * Math.pow(Math.random(), 1 / k);
  const d = k - 1 / 3;
  const c = 1 / Math.sqrt(9 * d);
  for (;;) {
    let x: number;
    let v: number;
    do {
      const u1 = Math.random();
      const u2 = Math.random();
      x = Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
      v = 1 + c * x;
    } while (v <= 0);
    v = v * v * v;
    const u = Math.random();
    if (u < 1 - 0.0331 * x ** 4 || Math.log(u) < 0.5 * x * x + d * (1 - v + Math.log(v))) return d * v;
  }
}

function betaSample(a: number, b: number) {
  const x = gammaSample(Math.max(a, 0.05));
  const y = gammaSample(Math.max(b, 0.05));
  return x / (x + y);
}

/** Thompson sampling: try styles in proportion to how likely each is to be the best. */
export function chooseStyle(learner: Learner, kind?: string): LessonStyle {
  const out: Record<string, string> = {};
  for (const group of Object.keys(ARM_GROUPS) as ArmGroupName[]) {
    const names = Object.keys(ARM_GROUPS[group]);
    const global = learner.arms?.[group] ?? {};
    const byKind = (kind && learner.armsByKind?.[kind]?.[group]) || {};
    let best = names[0];
    let bestV = -1;
    for (const n of names) {
      const g = global[n] ?? { a: 1, b: 1, n: 0 };
      const k = byKind[n] ?? { a: 1, b: 1, n: 0 };
      // Blend kind-specific evidence on top of global evidence.
      const v = betaSample(g.a + (k.a - 1) * 0.5, g.b + (k.b - 1) * 0.5);
      if (v > bestV) {
        bestV = v;
        best = n;
      }
    }
    out[group] = best;
  }
  return out as unknown as LessonStyle;
}

export function rewardStyle(learner: Learner, style: LessonStyle, reward: number, kind?: string, now = Date.now()) {
  const r = clamp(reward);
  const bump = (arms: Record<string, Arm>, name: string) => {
    const a = arms[name] ?? { a: 1, b: 1, n: 0 };
    arms[name] = { a: a.a + r, b: a.b + (1 - r), n: a.n + 1, last: now };
  };
  for (const group of Object.keys(style) as ArmGroupName[]) {
    learner.arms[group] ??= {};
    bump(learner.arms[group], style[group]);
    if (kind) {
      learner.armsByKind ??= {};
      learner.armsByKind[kind] ??= {};
      learner.armsByKind[kind][group] ??= {};
      bump(learner.armsByKind[kind][group], style[group]);
    }
  }
}

export interface Insight {
  group: ArmGroupName;
  arm: string;
  label: string;
  rate: number;
  n: number;
}

/** Ranked styles with enough evidence to say something. */
export function insights(learner: Learner): Insight[] {
  const out: Insight[] = [];
  for (const group of Object.keys(ARM_GROUPS) as ArmGroupName[]) {
    const arms = learner.arms?.[group] ?? {};
    for (const [arm, v] of Object.entries(arms)) {
      if ((v.n ?? 0) < 3) continue;
      const meta = (ARM_GROUPS[group] as Record<string, { label: string }>)[arm];
      if (!meta) continue;
      out.push({ group, arm, label: meta.label, rate: v.a / (v.a + v.b), n: v.n });
    }
  }
  return out.sort((a, b) => b.rate - a.rate);
}

// ---------------- XP, streak, daily ----------------

export const XP = {
  correct: 10,
  retry: 5,
  predict: 3,
  explainMax: 15,
  lessonBonus: 10,
  perfectBonus: 10,
  review: 8,
} as const;

export function addXp(settings: SettingsFile, learner: Learner, amount: number, now = Date.now()) {
  if (amount <= 0) return;
  const day = dayKey(now);
  settings.xp ??= { total: 0, byDay: {} };
  settings.xp.total += amount;
  settings.xp.byDay[day] = (settings.xp.byDay[day] ?? 0) + amount;
  learner.daily ??= {};
  const log = (learner.daily[day] ??= {});
  log.xp = (log.xp ?? 0) + amount;
  touchStreak(settings, day);
}

export function touchStreak(settings: SettingsFile, day = dayKey()) {
  const s = settings.streak;
  if (s.lastDay === day) return false;
  if (s.lastDay === addDays(day, -1)) s.days += 1;
  else if (s.lastDay && s.freezes && s.lastDay === addDays(day, -2)) {
    s.freezes -= 1;
    s.days += 1;
  } else s.days = 1;
  s.lastDay = day;
  s.best = Math.max(s.best ?? 0, s.days);
  return true;
}

/** The streak as it stands today: 0 if yesterday was missed. */
export function liveStreak(settings: SettingsFile, day = dayKey()): number {
  const s = settings.streak;
  if (!s.lastDay) return 0;
  if (s.lastDay === day || s.lastDay === addDays(day, -1)) return s.days;
  return 0;
}

export function logActivity(learner: Learner, patch: { lessons?: number; reviews?: number; correct?: number; answered?: number; minutes?: number }, now = Date.now()) {
  learner.daily ??= {};
  const log = (learner.daily[dayKey(now)] ??= {});
  for (const [k, v] of Object.entries(patch)) (log as Record<string, number>)[k] = ((log as Record<string, number>)[k] ?? 0) + (v ?? 0);
}

export const todayXp = (settings: SettingsFile, day = dayKey()) => settings.xp?.byDay?.[day] ?? 0;

// ---------------- path ----------------

export interface PathUnit extends GoalUnit {
  index: number;
  mastered: number;
}

/** Units for a goal: the mapper's units, or chunks of the plan for 1.x goals. */
export function unitsFor(goal: Goal, model: Model): PathUnit[] {
  const order = (goal.plan?.length ? goal.plan : goal.conceptIds).filter((id) => model.concepts[id]);
  let units: GoalUnit[] = [];
  if (goal.units?.length) {
    const seen = new Set<string>();
    units = goal.units.map((u) => {
      const ids = u.conceptIds.filter((id) => model.concepts[id] && !seen.has(id));
      ids.forEach((id) => seen.add(id));
      return { title: u.title, conceptIds: ids };
    });
    const rest = order.filter((id) => !seen.has(id));
    for (let i = 0; i < rest.length; i += 6) units.push({ title: model.concepts[rest[i]].name, conceptIds: rest.slice(i, i + 6) });
  } else {
    for (let i = 0; i < order.length; i += 6) {
      const ids = order.slice(i, i + 6);
      units.push({ title: model.concepts[ids[0]].name, conceptIds: ids });
    }
  }
  return units
    .filter((u) => u.conceptIds.length)
    .map((u, index) => ({ ...u, index, mastered: u.conceptIds.filter((id) => model.concepts[id].status === "mastered").length }));
}

export function goalProgress(goal: Goal, model: Model) {
  const ids = goal.conceptIds.filter((id) => model.concepts[id]);
  if (!ids.length) return { mastered: 0, total: 0, pct: 0, avg: 0 };
  const mastered = ids.filter((id) => model.concepts[id].status === "mastered").length;
  const avg = ids.reduce((s, id) => s + model.concepts[id].mastery, 0) / ids.length;
  return { mastered, total: ids.length, pct: mastered / ids.length, avg };
}

/** The next concept to learn: first in path order that isn't mastered. */
export function nextConcept(goal: Goal, model: Model): Concept | null {
  for (const u of unitsFor(goal, model)) for (const id of u.conceptIds) if (model.concepts[id].status !== "mastered") return model.concepts[id];
  return null;
}

/** Nothing is ever locked: "upcoming" only means not started yet. */
export type NodeState = "mastered" | "current" | "started" | "upcoming";

export function nodeState(c: Concept, current: Concept | null): NodeState {
  if (c.status === "mastered") return "mastered";
  if (current && c.id === current.id) return "current";
  if (c.evidence.length) return "started";
  return "upcoming";
}

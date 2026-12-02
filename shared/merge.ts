import type { Concept, Goal, Learner, Session, Settings, Streak } from "./types";
import { normalizeCompanion } from "./companions";
import { normalizeVoice } from "./defaults";

/**
 * Preferences that follow the learner to every device. API keys, sign-ins, the
 * model choice and anything about this computer stay where they are.
 */
const PREF_KEYS = ["companion", "dailyGoalXp", "lessonLength", "sound", "reducedMotion", "showReasoning", "prompts", "textScale", "highContrast", "speechRate", "voice"] as const;
export type SyncedPrefs = Partial<Pick<Settings, (typeof PREF_KEYS)[number]>>;

export function pickPrefs(s: Settings): SyncedPrefs {
  const out: Record<string, unknown> = {};
  for (const k of PREF_KEYS) if (s[k] !== undefined) out[k] = s[k];
  return out as SyncedPrefs;
}

export const prefsKey = (s: Settings) => JSON.stringify(pickPrefs(s));

export function mergePrefs(a?: { at: number; prefs: SyncedPrefs }, b?: { at: number; prefs: SyncedPrefs }) {
  if (!a) return b;
  if (!b) return a;
  return (b.at ?? 0) > (a.at ?? 0) ? b : a;
}

/** Copies another device's preferences onto these settings, checking every value. */
export function applyPrefs(s: Settings, p: SyncedPrefs) {
  const num = (v: unknown, lo: number, hi: number) => typeof v === "number" && Number.isFinite(v) && v >= lo && v <= hi;
  if (p.companion) s.companion = normalizeCompanion(p.companion);
  if (num(p.dailyGoalXp, 1, 1000)) s.dailyGoalXp = p.dailyGoalXp!;
  if (p.lessonLength === "short" || p.lessonLength === "standard" || p.lessonLength === "long") s.lessonLength = p.lessonLength;
  for (const k of ["sound", "reducedMotion", "showReasoning", "highContrast"] as const) if (typeof p[k] === "boolean") (s as Record<string, unknown>)[k] = p[k];
  if (num(p.textScale, 0.8, 1.5)) s.textScale = p.textScale;
  if (num(p.speechRate, 0.5, 2)) s.speechRate = p.speechRate;
  if (p.voice) s.voice = normalizeVoice(p.voice);
  if (p.prompts && typeof p.prompts === "object") {
    const prompts: Settings["prompts"] = {};
    for (const [k, v] of Object.entries(p.prompts)) if (typeof v === "string" && v.length < 40000) (prompts as Record<string, string>)[k] = v;
    s.prompts = prompts;
  }
}

/** What one device publishes to the others (API keys and sign-ins never leave the device). */
export interface SyncData {
  version: number;
  updatedAt: number;
  goals: Record<string, Goal>;
  concepts: Record<string, Concept>;
  sessions: Record<string, Session>;
  learner: Learner;
  tombstones: Record<string, number>;
  streak?: Streak;
  xp?: { total: number; byDay: Record<string, number> };
  processedInbox?: string[];
  /** Preferences, newest device wins. */
  prefs?: { at: number; prefs: SyncedPrefs };
}

export interface Snapshot {
  deviceId: string;
  device?: string;
  savedAt?: number;
  data: SyncData;
}

type Stamped = { updatedAt?: number };

function mergeRecords<T extends Stamped>(a: Record<string, T>, b: Record<string, T>, tomb: Record<string, number>, mergeItem?: (x: T, y: T) => T) {
  const out: Record<string, T> = {};
  for (const id of new Set([...Object.keys(a ?? {}), ...Object.keys(b ?? {})])) {
    const x = a?.[id];
    const y = b?.[id];
    let pick: T | undefined;
    if (x && y) pick = mergeItem ? mergeItem(x, y) : (y.updatedAt ?? 0) > (x.updatedAt ?? 0) ? y : x;
    else pick = x ?? y;
    if (!pick) continue;
    const dead = tomb[id];
    if (dead && dead >= (pick.updatedAt ?? 0)) continue;
    out[id] = pick;
  }
  return out;
}

/** Sessions: newest wins, but never lose messages the other copy has. */
function mergeSession(x: Session, y: Session): Session {
  const newer = (y.updatedAt ?? 0) > (x.updatedAt ?? 0) ? y : x;
  const older = newer === x ? y : x;
  const ids = new Set(newer.messages.map((m) => m.id));
  const extra = older.messages.filter((m) => m.id && !ids.has(m.id));
  if (!extra.length) return newer;
  const messages = [...newer.messages, ...extra].sort((p, q) => (p.ts ?? 0) - (q.ts ?? 0));
  return { ...newer, messages };
}

/** Concepts: newest wins, but evidence from both devices is kept. */
function mergeConcept(x: Concept, y: Concept): Concept {
  const newer = (y.updatedAt ?? 0) > (x.updatedAt ?? 0) ? y : x;
  const older = newer === x ? y : x;
  const seen = new Set(newer.evidence.map((e) => `${e.ts}:${e.type}`));
  const extra = (older.evidence ?? []).filter((e) => !seen.has(`${e.ts}:${e.type}`));
  const goalIds = [...new Set([...(newer.goalIds ?? []), ...(older.goalIds ?? [])])];
  return {
    ...newer,
    goalIds,
    evidence: extra.length ? [...newer.evidence, ...extra].sort((p, q) => p.ts - q.ts).slice(-60) : newer.evidence,
  };
}

function mergeLearner(a: Learner, b: Learner): Learner {
  if (!b) return a;
  if (!a) return b;
  const out: Learner = { ...a, arms: { ...a.arms } };
  for (const [group, arms] of Object.entries(b.arms ?? {})) {
    const mine = out.arms[group] ?? {};
    const merged = { ...mine };
    for (const [arm, v] of Object.entries(arms)) {
      const m = mine[arm];
      if (!m || (v.n ?? 0) > (m.n ?? 0)) merged[arm] = v;
    }
    out.arms[group] = merged;
  }
  const daily = { ...(b.daily ?? {}) };
  for (const [day, log] of Object.entries(a.daily ?? {})) {
    const o = daily[day];
    daily[day] = !o ? log : (log.xp ?? 0) >= (o.xp ?? 0) ? log : o;
  }
  out.daily = daily;
  return out;
}

function mergeStreak(a?: Streak, b?: Streak): Streak | undefined {
  if (!a) return b;
  if (!b) return a;
  const later = (b.lastDay ?? "") > (a.lastDay ?? "") ? b : a;
  return { ...later, best: Math.max(a.best ?? 0, b.best ?? 0, later.days ?? 0) };
}

function mergeXp(a?: SyncData["xp"], b?: SyncData["xp"]) {
  if (!a) return b;
  if (!b) return a;
  const byDay: Record<string, number> = { ...b.byDay };
  for (const [d, v] of Object.entries(a.byDay ?? {})) byDay[d] = Math.max(v, byDay[d] ?? 0);
  return { total: Math.max(a.total ?? 0, b.total ?? 0, Object.values(byDay).reduce((s, v) => s + v, 0)), byDay };
}

export function mergeSync(local: SyncData, remote: SyncData): SyncData {
  const tombstones: Record<string, number> = { ...(remote.tombstones ?? {}) };
  for (const [id, ts] of Object.entries(local.tombstones ?? {})) tombstones[id] = Math.max(ts, tombstones[id] ?? 0);
  return {
    version: Math.max(local.version ?? 1, remote.version ?? 1),
    updatedAt: Math.max(local.updatedAt ?? 0, remote.updatedAt ?? 0),
    goals: mergeRecords(local.goals ?? {}, remote.goals ?? {}, tombstones),
    concepts: mergeRecords(local.concepts ?? {}, remote.concepts ?? {}, tombstones, mergeConcept),
    sessions: mergeRecords(local.sessions ?? {}, remote.sessions ?? {}, tombstones, mergeSession),
    learner: mergeLearner(local.learner, remote.learner),
    tombstones,
    streak: mergeStreak(local.streak, remote.streak),
    xp: mergeXp(local.xp, remote.xp),
    processedInbox: [...new Set([...(local.processedInbox ?? []), ...(remote.processedInbox ?? [])])],
    prefs: mergePrefs(local.prefs, remote.prefs),
  };
}

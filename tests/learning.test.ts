import { describe, expect, it } from "vitest";
import type { Concept, SettingsFile } from "../shared/types";
import { defaultLearner, normalizeState } from "../shared/defaults";
import { mergeSync, type SyncData } from "../shared/merge";
import { normalizeCompanion, personaPrompt } from "../shared/companions";
import { applyEvidence, chooseStyle, rewardStyle, scheduleReview, statusFor, addXp, liveStreak, unitsFor } from "../src/lib/learning";
import { addDays, dayKey } from "../src/lib/util";

const concept = (id: string, extra: Partial<Concept> = {}): Concept => ({
  id,
  name: id,
  summary: "",
  kind: "conceptual",
  difficulty: 2,
  prereqs: [],
  goalIds: ["g"],
  mastery: 0,
  status: "unknown",
  evidence: [],
  misconceptions: [],
  createdAt: 1,
  updatedAt: 1,
  ...extra,
});

describe("mastery", () => {
  it("moves toward the score and reaches mastered", () => {
    const c = concept("a");
    for (let i = 0; i < 8; i++) applyEvidence(c, 1, "check");
    expect(c.mastery).toBeGreaterThan(0.85);
    expect(c.status).toBe("mastered");
  });
  it("marks a recent miss on a known idea as shaky", () => {
    const c = concept("a", { mastery: 0.7, evidence: [{ ts: 1, type: "check", score: 1 }] });
    applyEvidence(c, 0, "check");
    expect(c.status).toBe("shaky");
    expect(statusFor({ mastery: 0, evidence: [] })).toBe("unknown");
  });
  it("schedules a review in the future", () => {
    const c = concept("a");
    applyEvidence(c, 1, "check");
    scheduleReview(c, 1);
    expect(c.srs!.due).toBeGreaterThan(Date.now());
  });
});

describe("style bandit", () => {
  it("chooses a valid style and learns from rewards", () => {
    const l = defaultLearner();
    const s = chooseStyle(l);
    expect(Object.keys(l.arms.modality)).toContain(s.modality);
    rewardStyle(l, s, 1, "conceptual");
    expect(l.arms.modality[s.modality].n).toBe(1);
    expect(l.armsByKind!.conceptual.modality[s.modality].a).toBe(2);
  });
});

describe("xp and streak", () => {
  it("extends a streak once per day and resets after a gap", () => {
    const today = dayKey();
    const s: SettingsFile = { settings: {} as SettingsFile["settings"], streak: { days: 3, best: 3, lastDay: addDays(today, -1) } };
    const l = defaultLearner();
    addXp(s, l, 10);
    addXp(s, l, 10);
    expect(s.streak.days).toBe(4);
    expect(s.xp!.byDay[today]).toBe(20);
    expect(liveStreak(s)).toBe(4);
    const old: SettingsFile = { settings: {} as SettingsFile["settings"], streak: { days: 9, best: 9, lastDay: addDays(today, -3) } };
    expect(liveStreak(old)).toBe(0);
  });
});

describe("units", () => {
  it("chunks a 1.x goal without units", () => {
    const st = normalizeState({});
    const ids = Array.from({ length: 14 }, (_, i) => `c${i}`);
    for (const id of ids) st.model.concepts[id] = concept(id);
    const goal = { id: "g", title: "G", createdAt: 1, updatedAt: 1, phase: "teaching", conceptIds: ids, plan: ids };
    const units = unitsFor(goal, st.model);
    expect(units.map((u) => u.conceptIds.length)).toEqual([6, 6, 2]);
  });
});

describe("migration", () => {
  it("loads 1.x settings and drops 1.x prompts", () => {
    const st = normalizeState({
      settings: { settings: { provider: { id: "account-grok", baseUrl: "account://grok", model: "grok-4.7", apiKey: "" }, prompts: { tutor: "old" }, companion: { persona: "pixel" }, dailyGoalMinutes: 20 }, streak: { days: 3, best: 3, lastDay: "2026-11-30" } },
      model: { goals: { g: { id: "g", title: "Old", conceptIds: ["x"], plan: [] } }, concepts: { x: { id: "x", name: "X" } } },
    });
    expect(st.settings.settings.prompts).toEqual({});
    expect(st.settings.settings.companion.name).toBe("Pixel");
    expect(st.settings.settings.onboarded).toBe(true);
    expect(st.settings.settings.dailyGoalXp).toBe(30);
    expect(st.model.goals.g.plan).toEqual(["x"]);
  });
  it("builds a persona prompt for custom tones", () => {
    const c = normalizeCompanion({ persona: "custom", name: "Zed", tone: "custom", customTone: "Talk like a pirate." });
    expect(personaPrompt(c)).toContain("Talk like a pirate.");
    expect(personaPrompt(c)).toContain("Zed");
  });
});

describe("sync merge", () => {
  const base = (): SyncData => ({ version: 1, updatedAt: 1, goals: {}, concepts: {}, sessions: {}, learner: defaultLearner(), tombstones: {} });
  it("keeps the newest copy, unions messages, and respects deletions", () => {
    const a = base();
    const b = base();
    a.sessions.s = { id: "s", title: "A", mode: "chat", createdAt: 1, updatedAt: 5, messages: [{ id: "m1", ts: 1, role: "user", content: "hi" }] };
    b.sessions.s = { id: "s", title: "B", mode: "chat", createdAt: 1, updatedAt: 9, messages: [{ id: "m2", ts: 2, role: "assistant", content: "yo" }] };
    a.concepts.x = concept("x", { updatedAt: 3 });
    b.tombstones.x = 4;
    const m = mergeSync(a, b);
    expect(m.sessions.s.title).toBe("B");
    expect(m.sessions.s.messages.map((x) => x.id)).toEqual(["m1", "m2"]);
    expect(m.concepts.x).toBeUndefined();
  });
});

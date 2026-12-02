import { describe, expect, it } from "vitest";
import type { Concept, Goal, Model } from "../shared/types";
import { emptyModel } from "../shared/defaults";
import { coachAdvice, goalsOverview } from "../src/lib/coach";
import { markKnown, statusFor, nodeState } from "../src/lib/learning";
import { cleanMessage, plainText } from "../src/lib/util";
import { companionFromPreset, normalizeCompanion } from "../shared/companions";

const concept = (id: string, extra: Partial<Concept> = {}): Concept => ({
  id,
  name: id.toUpperCase(),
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

function model(concepts: Concept[], goals: Goal[]): Model {
  const m = emptyModel();
  for (const c of concepts) m.concepts[c.id] = c;
  for (const g of goals) m.goals[g.id] = g;
  return m;
}
const goal = (id: string, ids: string[], title = id): Goal => ({ id, title, createdAt: 1, updatedAt: 1, phase: "teaching", conceptIds: ids, plan: ids });

describe("coach", () => {
  it("suggests a level check on a big untouched path", () => {
    const ids = Array.from({ length: 12 }, (_, i) => `c${i}`);
    const m = model(ids.map((id) => concept(id)), [goal("g", ids)]);
    expect(coachAdvice(m, m.goals.g).action).toBe("placement");
  });
  it("puts a shaky concept first, otherwise the next lesson", () => {
    const m = model([concept("a", { mastery: 0.5, status: "shaky", evidence: [{ ts: 1, type: "check", score: 0 }] }), concept("b")], [goal("g", ["a", "b"])]);
    expect(coachAdvice(m, m.goals.g)).toMatchObject({ action: "fix", conceptId: "a" });
    m.concepts.a.status = "learning";
    expect(coachAdvice(m, m.goals.g)).toMatchObject({ action: "lesson", conceptId: "a" });
  });
  it("describes all goals for the tutor", () => {
    const m = model([concept("a"), concept("b", { goalIds: ["h"] })], [goal("g", ["a"], "Algebra"), goal("h", ["b"], "Chemistry")]);
    const o = goalsOverview(m);
    expect(o).toContain("Algebra");
    expect(o).toContain("Chemistry");
    expect(o).toContain("nothing is locked");
  });
});

describe("open path", () => {
  it("never locks a lesson", () => {
    const c = concept("x");
    expect(nodeState(c, concept("y"))).toBe("upcoming");
  });
  it("a level check marks a concept known", () => {
    const c = concept("x");
    markKnown(c, "placement");
    expect(c.status).toBe("mastered");
    expect(statusFor(c)).toBe("mastered");
  });
});

describe("companion looks", () => {
  it("keeps an older save looking exactly as it did", () => {
    const c = normalizeCompanion({ persona: "rook", name: "Rook", color: "#ff9600", shape: "cube" });
    expect(c.look).toMatchObject({ head: "antenna", face: "none", extra: "none", sx: 1, sy: 1, sz: 1 });
  });
  it("gives presets their signature accessories", () => {
    expect(companionFromPreset("vega").look.face).toBe("glasses");
    expect(companionFromPreset("rook").look.head).toBe("cap");
  });
  it("rejects bad values from a hand-edited file", () => {
    const c = normalizeCompanion({ persona: "rook", shape: "cube", look: { sx: 9, sy: -2, head: "jetpack", eyes: "red", screen: "#ABCDEF", trim: "" } });
    expect(c.look.sx).toBe(1.4);
    expect(c.look.sy).toBe(0.7);
    expect(c.look.head).toBe("cap");
    expect(c.look.eyes).toBe("#e9fdff");
    expect(c.look.screen).toBe("#abcdef");
    expect(c.look.trim).toBe("");
  });
});

describe("text helpers", () => {
  it("hides memory notes from the learner", () => {
    expect(cleanMessage("Great.\n<remember>Loves rockets</remember>")).toBe("Great.");
    expect(cleanMessage("Streaming <remember>half")).toBe("Streaming");
  });
  it("reads math aloud as words", () => {
    expect(plainText("$\\frac{1}{2} \\times 4$")).toBe("1/2 × 4");
  });
});

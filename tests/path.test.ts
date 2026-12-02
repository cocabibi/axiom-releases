import { describe, expect, it } from "vitest";
import type { Goal } from "../shared/types";
import { comesBefore, comesLater, orderGoal } from "../shared/path";
import { baseLook, normalizeLook } from "../shared/companions";
import { mergePrefs, pickPrefs } from "../shared/merge";
import { defaultSettings } from "../shared/defaults";

const goal = (units: string[][], plan?: string[]): Goal => ({
  id: "g",
  title: "Permutations",
  createdAt: 0,
  updatedAt: 0,
  phase: "teaching",
  conceptIds: units.flat(),
  plan: plan ?? units.flat(),
  units: units.map((ids, i) => ({ title: `Unit ${i + 1}`, conceptIds: ids })),
});

const deps = (m: Record<string, string[]>) => Object.fromEntries(Object.entries(m).map(([id, prereqs]) => [id, { prereqs }]));

describe("path order", () => {
  it("moves a formula up to the unit that first needs it", () => {
    // The map saved the formula for the last unit, but unit 2 already uses it.
    const g = goal([["listing", "multiplication"], ["arrangements", "with-repeats"], ["formula"]]);
    const c = deps({ listing: [], multiplication: ["listing"], arrangements: ["formula"], "with-repeats": ["arrangements"], formula: ["multiplication"] });
    expect(orderGoal(g, c)).toBe(true);
    expect(g.units!.map((u) => u.conceptIds)).toEqual([["listing", "multiplication"], ["formula", "arrangements", "with-repeats"]]);
    expect(g.plan).toEqual(["listing", "multiplication", "formula", "arrangements", "with-repeats"]);
  });

  it("puts prerequisites first inside a unit and keeps the map's order otherwise", () => {
    const g = goal([["b", "a", "c"]]);
    const c = deps({ a: [], b: ["a"], c: [] });
    orderGoal(g, c);
    expect(g.plan).toEqual(["a", "b", "c"]);
  });

  it("leaves a good order alone", () => {
    const g = goal([["a", "b"], ["c"]]);
    expect(orderGoal(g, deps({ a: [], b: ["a"], c: ["b"] }))).toBe(false);
  });

  it("survives a cycle", () => {
    const g = goal([["a", "b"]]);
    orderGoal(g, deps({ a: ["b"], b: ["a"] }));
    expect(g.plan.sort()).toEqual(["a", "b"]);
  });

  it("knows what came before and what comes later", () => {
    const g = goal([["a", "b", "c", "d"]]);
    expect(comesBefore(g, "c")).toEqual(["a", "b"]);
    expect(comesLater(g, "b")).toEqual(["c", "d"]);
  });
});

describe("accessory fit", () => {
  it("defaults to no adjustment and clamps wild values", () => {
    const look = normalizeLook({ head: "cap", fit: { head: { x: 9, s: 0.01, ry: 99, sz: "big" } } }, baseLook("orb"));
    expect(look.fit.head.x).toBeLessThanOrEqual(0.6);
    expect(look.fit.head.s).toBeGreaterThanOrEqual(0.5);
    expect(look.fit.head.ry).toBeLessThanOrEqual(Math.PI);
    expect(look.fit.head.sz).toBe(1);
    expect(look.fit.face).toEqual({ x: 0, y: 0, z: 0, s: 1, sx: 1, sy: 1, sz: 1, rx: 0, ry: 0, rz: 0 });
  });
});

describe("settings sync", () => {
  it("shares preferences but never keys or accounts", () => {
    const s = defaultSettings();
    s.provider = { ...s.provider, apiKey: "secret" };
    const prefs = pickPrefs(s);
    expect(JSON.stringify(prefs)).not.toContain("secret");
    expect(prefs).not.toHaveProperty("provider");
    expect(prefs).not.toHaveProperty("savedProviders");
    expect(prefs).toHaveProperty("companion");
  });

  it("takes the newer device's preferences", () => {
    const mine = { ...pickPrefs(defaultSettings()), dailyGoalXp: 10 };
    const theirs = { ...pickPrefs(defaultSettings()), dailyGoalXp: 50 };
    expect(mergePrefs({ at: 1, prefs: mine }, { at: 2, prefs: theirs })?.prefs.dailyGoalXp).toBe(50);
    expect(mergePrefs({ at: 3, prefs: mine }, { at: 2, prefs: theirs })?.prefs.dailyGoalXp).toBe(10);
  });
});

import type { Concept, Goal } from "./types";

/**
 * Puts a goal's units and lessons in teaching order: nothing is taught before
 * the ideas it builds on. A prerequisite that the map placed in a later unit
 * moves up into the unit that first needs it, and inside a unit every lesson
 * follows its prerequisites while otherwise keeping the map's order.
 * Returns true when anything moved.
 */
export function orderGoal(goal: Goal, concepts: Record<string, Pick<Concept, "prereqs">>): boolean {
  const units = (goal.units ?? []).map((u) => ({ title: u.title, ids: u.conceptIds.filter((id) => concepts[id]) }));
  const plan = goal.plan.filter((id) => concepts[id]);
  const pos = new Map<string, number>();
  let n = 0;
  for (const u of units) for (const id of u.ids) if (!pos.has(id)) pos.set(id, n++);
  for (const id of plan) if (!pos.has(id)) pos.set(id, n++);

  // Which unit each lesson is in. Lessons outside every unit sit after the last one.
  const unitOf = new Map<string, number>();
  units.forEach((u, i) => u.ids.forEach((id) => !unitOf.has(id) && unitOf.set(id, i)));
  for (const id of plan) if (!unitOf.has(id)) unitOf.set(id, units.length);

  // Pull prerequisites forward until no lesson's prerequisite is in a later unit.
  for (let pass = 0, moved = true; moved && pass < 50; pass++) {
    moved = false;
    for (const [id, u] of unitOf) {
      for (const p of concepts[id]?.prereqs ?? []) {
        const pu = unitOf.get(p);
        if (pu !== undefined && pu > u) {
          unitOf.set(p, u);
          moved = true;
        }
      }
    }
  }

  // Inside each unit: a stable topological order (map order, prerequisites first).
  const sortUnit = (ids: string[]) => {
    const set = new Set(ids);
    const left = new Set(ids);
    const out: string[] = [];
    const ready = (id: string) => (concepts[id]?.prereqs ?? []).every((p) => !set.has(p) || !left.has(p));
    while (left.size) {
      const byPos = [...left].sort((a, b) => (pos.get(a) ?? 0) - (pos.get(b) ?? 0));
      const next = byPos.find(ready) ?? byPos[0]; // a leftover cycle can't block the path
      out.push(next);
      left.delete(next);
    }
    return out;
  };

  const groups: string[][] = Array.from({ length: units.length + 1 }, () => []);
  for (const [id, u] of unitOf) groups[u].push(id);
  const newUnits = units.map((u, i) => ({ title: u.title, conceptIds: sortUnit(groups[i]) })).filter((u) => u.conceptIds.length);
  const tail = sortUnit(groups[units.length]);
  const newPlan = [...new Set([...newUnits.flatMap((u) => u.conceptIds), ...tail])];

  const before = JSON.stringify([goal.units?.map((u) => u.conceptIds) ?? [], goal.plan]);
  const after = JSON.stringify([goal.units ? newUnits.map((u) => u.conceptIds) : [], newPlan]);
  if (before === after) return false;
  if (goal.units) goal.units = newUnits;
  goal.plan = newPlan;
  return true;
}

/** The lessons right after this one in the goal's path (what not to teach yet). */
export function comesLater(goal: Goal, conceptId: string, count = 6): string[] {
  const i = goal.plan.indexOf(conceptId);
  return i < 0 ? [] : goal.plan.slice(i + 1, i + 1 + count);
}

/** The lessons before this one in the goal's path (what the learner has met). */
export function comesBefore(goal: Goal, conceptId: string, count = 8): string[] {
  const i = goal.plan.indexOf(conceptId);
  return i <= 0 ? [] : goal.plan.slice(Math.max(0, i - count), i);
}

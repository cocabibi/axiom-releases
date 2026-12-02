// Building a goal's learning path with the mapper prompt.
import type { Concept, ConceptKind, Goal, Model } from "@shared/types";
import { completeArrayItems, parseJsonLoose, partialStringField } from "@shared/json";
import { orderGoal } from "@shared/path";
import { ask, prompt } from "./ai";
import { useStore } from "./store";
import { uid } from "./util";

interface MappedConcept {
  id: string;
  name: string;
  summary?: string;
  kind?: string;
  difficulty?: number;
  prereqs?: string[];
}

interface MapResult {
  title?: string;
  emoji?: string;
  summary?: string;
  capstone?: string;
  more?: boolean;
  remaining?: string[];
  units?: Array<{ title: string; conceptIds: string[] }>;
  concepts?: MappedConcept[];
}

const KINDS: ConceptKind[] = ["conceptual", "procedural", "formal", "factual"];
export const slug = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60) || uid("c");

/** Remove prerequisite links that would make a cycle. */
export function breakCycles(concepts: Record<string, Concept>, ids: string[]) {
  const state = new Map<string, 0 | 1 | 2>();
  const visit = (id: string) => {
    state.set(id, 1);
    const c = concepts[id];
    if (c) {
      c.prereqs = c.prereqs.filter((p) => {
        if (!concepts[p] || p === id) return false;
        const s = state.get(p) ?? 0;
        if (s === 1) return false; // back edge: drop it
        if (s === 0) visit(p);
        return true;
      });
    }
    state.set(id, 2);
  };
  for (const id of ids) if (!state.get(id)) visit(id);
}

function existingList(model: Model, limit = 160) {
  return Object.values(model.concepts)
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .slice(0, limit)
    .map((c) => `${c.id}: ${c.name}`)
    .join("\n");
}

export interface MapProgress {
  title?: string;
  names: string[];
  batch: number;
}

/** Merge one mapper batch into the model. Returns ids added in learning order. */
function absorbBatch(goalId: string, r: MapResult, d: { model: Model }) {
  const now = Date.now();
  const goal = d.model.goals[goalId];
  const added: string[] = [];
  const rename = new Map<string, string>();
  for (const raw of r.concepts ?? []) {
    if (!raw || typeof raw.name !== "string" || !raw.name.trim()) continue;
    const id = slug(typeof raw.id === "string" && raw.id ? raw.id : raw.name);
    if (raw.id && raw.id !== id) rename.set(raw.id, id);
    const existing = d.model.concepts[id];
    if (existing) {
      if (!existing.goalIds.includes(goalId)) existing.goalIds.push(goalId);
      existing.updatedAt = now;
    } else {
      d.model.concepts[id] = {
        id,
        name: raw.name.trim().slice(0, 120),
        summary: (raw.summary ?? "").slice(0, 400),
        kind: KINDS.includes(raw.kind as ConceptKind) ? (raw.kind as ConceptKind) : "conceptual",
        difficulty: Math.max(1, Math.min(5, Math.round(Number(raw.difficulty) || 2))),
        prereqs: Array.isArray(raw.prereqs) ? raw.prereqs.filter((p) => typeof p === "string").map((p) => slug(p)) : [],
        related: [],
        goalIds: [goalId],
        mastery: 0,
        certainty: 0,
        status: "unknown",
        evidence: [],
        chains: [],
        misconceptions: [],
        createdAt: now,
        updatedAt: now,
      };
      delete d.model.tombstones[id];
    }
    if (!goal.conceptIds.includes(id)) goal.conceptIds.push(id);
    if (!goal.plan.includes(id)) goal.plan.push(id);
    added.push(id);
  }
  for (const id of added) {
    const c = d.model.concepts[id];
    c.prereqs = c.prereqs.map((p) => rename.get(p) ?? p).filter((p) => d.model.concepts[p] && p !== id);
  }
  breakCycles(d.model.concepts, added);
  const units = (r.units ?? [])
    .filter((u) => u && Array.isArray(u.conceptIds))
    .map((u) => ({ title: String(u.title || "Unit").slice(0, 60), conceptIds: u.conceptIds.map((x) => rename.get(x) ?? slug(x)).filter((x) => d.model.concepts[x]) }))
    .filter((u) => u.conceptIds.length);
  if (units.length) {
    goal.units = [...(goal.units ?? []), ...units];
    // Learning order follows the units.
    const order = goal.units.flatMap((u) => u.conceptIds);
    goal.plan = [...new Set([...order, ...goal.plan])];
  }
  // Never teach an idea before the ones it builds on.
  orderGoal(goal, d.model.concepts);
  if (r.title && !goal.title.trim()) goal.title = r.title;
  if (r.summary && !goal.summary) goal.summary = r.summary;
  if (r.capstone && !goal.capstone) goal.capstone = r.capstone;
  if (r.emoji && !goal.emoji) goal.emoji = r.emoji;
  goal.remaining = r.more && Array.isArray(r.remaining) ? r.remaining.map(String).slice(0, 30) : [];
  goal.phase = goal.remaining.length ? "mapping" : "teaching";
  goal.updatedAt = now;
  return added;
}

async function runMapper(user: string, signal: AbortSignal, onProgress: (p: { title?: string; names: string[] }) => void) {
  const { text, aborted } = await ask({
    system: prompt("mapper"),
    messages: [{ role: "user", content: user }],
    json: true,
    signal,
    onDelta: (_t, full) => {
      const names = (completeArrayItems(full, "concepts") as MappedConcept[]).map((c) => c?.name).filter(Boolean) as string[];
      onProgress({ title: partialStringField(full, "title") ?? undefined, names });
    },
  });
  if (aborted) throw new DOMException("Aborted", "AbortError");
  const r = parseJsonLoose<MapResult>(text);
  if (!r || !Array.isArray(r.concepts) || !r.concepts.length) throw new Error("The model didn't return a usable map. Try again, or rephrase the goal.");
  return r;
}

/** Create a goal and map its first batch. Further batches continue in the background. */
export async function createGoal(text: string, context: string, signal: AbortSignal, onProgress: (p: MapProgress) => void): Promise<string> {
  const goalId = uid("g");
  const now = Date.now();
  const store = useStore.getState();
  const user = [`GOAL: ${text.trim()}`, context ? `CONTEXT FROM THE LEARNER'S FILES:\n${context.slice(0, 60000)}` : "", `EXISTING CONCEPTS:\n${existingList(store.data.model) || "(none)"}`]
    .filter(Boolean)
    .join("\n\n");
  const r = await runMapper(user, signal, (p) => onProgress({ ...p, batch: 1 }));
  useStore.getState().mutate(["model"], (d) => {
    d.model.goals[goalId] = {
      id: goalId,
      title: (r.title || text).trim().slice(0, 80),
      createdAt: now,
      updatedAt: now,
      phase: "teaching",
      conceptIds: [],
      plan: [],
      summary: r.summary,
      capstone: r.capstone,
      emoji: r.emoji,
      request: text.trim().slice(0, 2000),
      context: context ? context.slice(0, 20000) : undefined,
    } as Goal;
    absorbBatch(goalId, r, d);
  });
  return goalId;
}

const continuing = new Map<string, AbortController>();
export const isMapping = (goalId: string) => continuing.has(goalId);

/** Map the remaining areas of a big goal, a batch at a time. */
export async function continueMapping(goalId: string, onUpdate?: () => void, maxBatches = 8) {
  if (continuing.has(goalId)) return;
  const ac = new AbortController();
  continuing.set(goalId, ac);
  onUpdate?.();
  try {
    for (let batch = 0; batch < maxBatches; batch++) {
      const { model } = useStore.getState().data;
      const goal = model.goals[goalId];
      if (!goal || !goal.remaining?.length) break;
      const mapped = goal.conceptIds.map((id) => `${id}: ${model.concepts[id]?.name ?? id}`).join("\n");
      const user = [
        `GOAL: ${(goal.request as string) || goal.title}`,
        goal.context ? `CONTEXT FROM THE LEARNER'S FILES:\n${String(goal.context).slice(0, 20000)}` : "",
        `CONTINUE: map these remaining areas: ${goal.remaining.join("; ")}`,
        `ALREADY MAPPED:\n${mapped}`,
      ]
        .filter(Boolean)
        .join("\n\n");
      const r = await runMapper(user, ac.signal, () => {});
      useStore.getState().mutate(["model"], (d) => {
        if (d.model.goals[goalId]) absorbBatch(goalId, r, d);
      });
      onUpdate?.();
    }
  } finally {
    continuing.delete(goalId);
    useStore.getState().mutate(["model"], (d) => {
      const g = d.model.goals[goalId];
      if (g && g.phase === "mapping" && !continuing.has(goalId)) g.phase = "teaching";
    });
    onUpdate?.();
  }
}

export function stopMapping(goalId: string) {
  continuing.get(goalId)?.abort();
  continuing.delete(goalId);
}

export function deleteGoal(goalId: string) {
  stopMapping(goalId);
  useStore.getState().mutate(["model", "sessions"], (d) => {
    const now = Date.now();
    delete d.model.goals[goalId];
    d.model.tombstones[goalId] = now;
    for (const c of Object.values(d.model.concepts)) {
      if (!c.goalIds.includes(goalId)) continue;
      c.goalIds = c.goalIds.filter((g) => g !== goalId);
      // Concepts nobody has studied and no other goal uses go away with the goal.
      if (!c.goalIds.length && !c.evidence.length) {
        delete d.model.concepts[c.id];
        d.model.tombstones[c.id] = now;
      } else c.updatedAt = now;
    }
    for (const s of Object.values(d.sessions.sessions)) if (s.goalId === goalId) s.goalId = undefined;
  });
}

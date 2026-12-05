import { create } from "zustand";
import type { Concept } from "@shared/types";
import { generateLesson, generateReview, verifyCard, type Card, type LessonCard, type LessonRun } from "@/lib/lesson";
import { shuffle } from "@/lib/util";
import { errorText, hasModel, isAbort } from "@/lib/ai";
import { useStore } from "@/lib/store";
import { uid } from "@/lib/util";

interface LessonState {
  run: LessonRun | null;
  ac: AbortController | null;
  masteryBefore: Record<string, number>;
  startLesson: (conceptId: string, goalId?: string, kind?: "lesson" | "practice") => void;
  startReview: (concepts: Concept[], kind?: "review" | "placement", goalId?: string) => void;
  /** A quick level check across a goal that skips what the learner already knows. */
  startPlacement: (goalId: string) => void;
  retry: () => void;
  close: () => void;
  patch: (fn: (run: LessonRun) => void) => void;
}

function needModel(): boolean {
  if (hasModel()) return true;
  const s = useStore.getState();
  s.toast({ text: "Connect a model first.", tone: "bad", action: { label: "Open settings", run: () => s.setView("settings") } });
  return false;
}

/**
 * Checks each question as it streams in and swaps in a corrected version before
 * the learner answers it. Returns a function that applies known fixes to a list.
 */
function checker(runId: string, concepts: Record<string, Concept>, signal: AbortSignal, get: () => LessonState) {
  const fixes = new Map<string, Card>();
  const started = new Set<string>();
  const apply = (c: LessonCard): LessonCard => {
    const fixed = fixes.get(c.key);
    if (!fixed) return c;
    const order = fixed.type === "choice" || fixed.type === "predict" ? shuffle(fixed.options.map((_, i) => i)) : c.order;
    return { ...c, card: fixed, order };
  };
  const check = (list: LessonCard[]) => {
    for (const lc of list) {
      if (started.has(lc.key) || lc.retry) continue;
      started.add(lc.key);
      void verifyCard(lc.card, concepts[lc.conceptId], signal).then((fixed) => {
        const run = get().run;
        if (!fixed || run?.id !== runId || run.results[lc.key]) return;
        fixes.set(lc.key, fixed);
        get().patch((r) => {
          r.cards = r.cards.map((c) => (c.key === lc.key ? apply(c) : c));
        });
      });
    }
    return list.map(apply);
  };
  return check;
}

export const useLesson = create<LessonState>((set, get) => ({
  run: null,
  ac: null,
  masteryBefore: {},

  startLesson(conceptId, goalId, kind = "lesson") {
    if (!needModel()) return;
    const { data } = useStore.getState();
    const concept = data.model.concepts[conceptId];
    if (!concept) return;
    get().ac?.abort();
    const ac = new AbortController();
    const run: LessonRun = {
      id: uid("l"),
      kind,
      goalId,
      conceptIds: [conceptId],
      title: concept.name,
      emoji: "",
      cards: [],
      streaming: true,
      startedAt: Date.now(),
      results: {},
      streakDay: data.settings.streak.lastDay,
    };
    set({ run, ac, masteryBefore: { [conceptId]: concept.mastery } });
    const goal = goalId ? data.model.goals[goalId] : undefined;
    const check = checker(run.id, data.model.concepts, ac.signal, get);
    generateLesson({
      concept,
      goal,
      signal: ac.signal,
      onCards: (cards: LessonCard[], title?: string, emoji?: string) => {
        if (get().run?.id !== run.id) return;
        get().patch((r) => {
          // Keep any retry cards already appended at the end.
          const retries = r.cards.filter((c) => c.retry);
          r.cards = [...check(cards), ...retries];
          if (title) r.title = title;
          if (emoji) r.emoji = emoji;
        });
      },
    })
      .then((res) => {
        if (get().run?.id !== run.id) return;
        get().patch((r) => {
          r.streaming = false;
          r.style = res.style;
          r.title = res.title;
          r.emoji = res.emoji;
        });
      })
      .catch((e) => {
        if (isAbort(e) || get().run?.id !== run.id) return;
        get().patch((r) => {
          r.streaming = false;
          r.error = errorText(e);
        });
      });
  },

  startPlacement(goalId) {
    const { data } = useStore.getState();
    const goal = data.model.goals[goalId];
    if (!goal) return;
    // Spread the questions across the whole path, skipping what's already mastered.
    const order = (goal.plan?.length ? goal.plan : goal.conceptIds).map((id) => data.model.concepts[id]).filter((c) => c && c.status !== "mastered");
    const n = Math.min(8, order.length);
    const picks: Concept[] = [];
    for (let i = 0; i < n; i++) picks.push(order[Math.floor(((i + 0.5) * order.length) / n)]);
    if (!picks.length) {
      useStore.getState().toast({ text: "You've already mastered everything on this path." });
      return;
    }
    get().startReview(picks, "placement", goalId);
  },

  startReview(concepts, kind = "review", goalId) {
    if (!needModel()) return;
    if (!concepts.length) return;
    get().ac?.abort();
    const ac = new AbortController();
    const pickList = concepts.slice(0, 12);
    const { data } = useStore.getState();
    const run: LessonRun = {
      id: uid("r"),
      kind,
      goalId,
      conceptIds: pickList.map((c) => c.id),
      title: kind === "placement" ? "Find my level" : "Review",
      emoji: kind === "placement" ? "🧭" : "🔁",
      cards: [],
      streaming: true,
      startedAt: Date.now(),
      results: {},
      streakDay: data.settings.streak.lastDay,
    };
    set({ run, ac, masteryBefore: Object.fromEntries(pickList.map((c) => [c.id, c.mastery])) });
    const check = checker(run.id, data.model.concepts, ac.signal, get);
    generateReview(pickList, ac.signal, (cards) => {
      if (get().run?.id !== run.id) return;
      get().patch((r) => {
        r.cards = [...check(cards), ...r.cards.filter((c) => c.retry)];
      });
    })
      .then(() => get().run?.id === run.id && get().patch((r) => void (r.streaming = false)))
      .catch((e) => {
        if (isAbort(e) || get().run?.id !== run.id) return;
        get().patch((r) => {
          r.streaming = false;
          r.error = errorText(e);
        });
      });
  },

  retry() {
    const run = get().run;
    if (!run) return;
    if (run.kind === "review" || run.kind === "placement") {
      const concepts = run.conceptIds.map((id) => useStore.getState().data.model.concepts[id]).filter(Boolean);
      get().startReview(concepts, run.kind, run.goalId);
    } else get().startLesson(run.conceptIds[0], run.goalId, run.kind);
  },

  close() {
    get().ac?.abort();
    set({ run: null, ac: null, masteryBefore: {} });
  },

  patch(fn) {
    const run = get().run;
    if (!run) return;
    const next: LessonRun = { ...run, cards: run.cards.slice(), results: { ...run.results } };
    fn(next);
    set({ run: next });
  },
}));

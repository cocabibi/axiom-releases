import { create } from "zustand";
import type { Concept } from "@shared/types";
import { generateLesson, generateReview, type LessonCard, type LessonRun } from "@/lib/lesson";
import { errorText, hasModel, isAbort } from "@/lib/ai";
import { useStore } from "@/lib/store";
import { uid } from "@/lib/util";

interface LessonState {
  run: LessonRun | null;
  ac: AbortController | null;
  masteryBefore: Record<string, number>;
  startLesson: (conceptId: string, goalId?: string, kind?: "lesson" | "practice") => void;
  startReview: (concepts: Concept[]) => void;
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
    generateLesson({
      concept,
      goal,
      signal: ac.signal,
      onCards: (cards: LessonCard[], title?: string, emoji?: string) => {
        if (get().run?.id !== run.id) return;
        get().patch((r) => {
          // Keep any retry cards already appended at the end.
          const retries = r.cards.filter((c) => c.retry);
          r.cards = [...cards, ...retries];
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

  startReview(concepts) {
    if (!needModel()) return;
    if (!concepts.length) return;
    get().ac?.abort();
    const ac = new AbortController();
    const pickList = concepts.slice(0, 12);
    const { data } = useStore.getState();
    const run: LessonRun = {
      id: uid("r"),
      kind: "review",
      conceptIds: pickList.map((c) => c.id),
      title: "Review",
      emoji: "🔁",
      cards: [],
      streaming: true,
      startedAt: Date.now(),
      results: {},
      streakDay: data.settings.streak.lastDay,
    };
    set({ run, ac, masteryBefore: Object.fromEntries(pickList.map((c) => [c.id, c.mastery])) });
    generateReview(pickList, ac.signal, (cards) => {
      if (get().run?.id !== run.id) return;
      get().patch((r) => {
        r.cards = [...cards, ...r.cards.filter((c) => c.retry)];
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
    if (run.kind === "review") {
      const concepts = run.conceptIds.map((id) => useStore.getState().data.model.concepts[id]).filter(Boolean);
      get().startReview(concepts);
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

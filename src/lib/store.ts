import { create } from "zustand";
import { produce, setAutoFreeze } from "immer";
import type { AppState } from "@shared/types";
import { emptyState, normalizeState } from "@shared/defaults";
import { orderGoal } from "@shared/path";
import { prefsKey } from "@shared/merge";
import { getJson, sendJson } from "./api";
import { addDays, dayKey, debounce } from "./util";
import { statusFor } from "./learning";

setAutoFreeze(false);

export type View = "learn" | "review" | "chat" | "knowledge" | "progress" | "bot" | "settings";
type Part = "model" | "sessions" | "settings";

export interface Toast {
  id: number;
  text: string;
  tone?: "info" | "good" | "bad";
  action?: { label: string; run: () => void };
}

interface Store {
  ready: boolean;
  loadError: string | null;
  saveError: string | null;
  data: AppState;
  view: View;
  /** Selected goal on the Learn screen. */
  goalId: string | null;
  chatId: string | null;
  calcOpen: boolean;
  sidebarCollapsed: boolean;
  /** Opens the New goal dialog with this text. */
  newGoalDraft: string | null;
  toasts: Toast[];
  load: () => Promise<void>;
  /** Change app data. `parts` says which files changed so only those are saved. */
  mutate: (parts: Part[], fn: (d: AppState) => void) => void;
  setView: (v: View) => void;
  set: (patch: Partial<Pick<Store, "goalId" | "chatId" | "calcOpen" | "sidebarCollapsed" | "newGoalDraft">>) => void;
  toast: (t: Omit<Toast, "id">) => void;
  dismissToast: (id: number) => void;
  flush: () => Promise<void>;
}

const dirty = new Set<Part>();
let saving: Promise<void> | null = null;

async function save(get: () => Store, set: (p: Partial<Store>) => void) {
  if (!dirty.size) return;
  const parts = [...dirty];
  dirty.clear();
  const d = get().data;
  const body: Record<string, unknown> = {};
  for (const p of parts) {
    if (p === "model") body.model = { ...d.model, updatedAt: Date.now() };
    if (p === "sessions") body.sessions = d.sessions;
    if (p === "settings") body.settings = d.settings;
  }
  try {
    await sendJson("/api/state", "PUT", body);
    if (get().saveError) set({ saveError: null });
  } catch (e) {
    for (const p of parts) dirty.add(p);
    set({ saveError: e instanceof Error ? e.message : String(e) });
    setTimeout(() => scheduleSave(get, set), 3000);
  }
}

let scheduled: ReturnType<typeof debounce> | null = null;
function scheduleSave(get: () => Store, set: (p: Partial<Store>) => void) {
  scheduled ??= debounce(() => {
    saving = (saving ?? Promise.resolve()).then(() => save(get, set));
  }, 500);
  scheduled();
}

let toastId = 1;

export const useStore = create<Store>((set, get) => ({
  ready: false,
  loadError: null,
  saveError: null,
  data: emptyState(),
  view: (localStorage.getItem("axiom.view") as View) || "learn",
  goalId: localStorage.getItem("axiom.goal"),
  chatId: null,
  calcOpen: false,
  sidebarCollapsed: localStorage.getItem("axiom.sidebar") === "1",
  newGoalDraft: null,
  toasts: [],

  async load() {
    try {
      const raw = await getJson<Partial<AppState>>("/api/state");
      const data = normalizeState(raw);
      // Statuses written by 1.x used different rules; derive them from the evidence.
      for (const c of Object.values(data.model.concepts)) c.status = statusFor(c);
      // Paths mapped before lessons were ordered by what they build on get fixed here.
      for (const g of Object.values(data.model.goals)) orderGoal(g, data.model.concepts);
      // 1.x logged daily "checks"; turn those days into XP and answer counts once.
      const xp = (data.settings.xp ??= { total: 0, byDay: {} });
      for (const [day, log] of Object.entries(data.model.learner.daily ?? {})) {
        const checks = Number(log.checks ?? 0);
        if (!checks || log.answered != null || xp.byDay[day] != null) continue;
        const pass = Number(log.checkPass ?? 0);
        log.answered = checks;
        log.correct = pass;
        log.xp = pass * 10;
        xp.byDay[day] = pass * 10;
        xp.total += pass * 10;
      }
      // A streak is never shorter than the run of active days in the history.
      const active = (d: string) => (xp.byDay[d] ?? 0) > 0 || Number(data.model.learner.daily?.[d]?.answered ?? 0) > 0;
      const today = dayKey();
      let end = active(today) ? today : addDays(today, -1);
      let run = 0;
      while (active(end)) {
        run++;
        end = addDays(end, -1);
      }
      const st = data.settings.streak;
      if (run > (st.lastDay === today || st.lastDay === addDays(today, -1) ? st.days : 0)) {
        st.days = run;
        st.lastDay = active(today) ? today : addDays(today, -1);
        st.best = Math.max(st.best ?? 0, run);
      }
      let goalId = get().goalId;
      const goals = Object.values(data.model.goals).filter((g) => !g.archived);
      if (!goalId || !data.model.goals[goalId]) goalId = goals.sort((a, b) => b.updatedAt - a.updatedAt)[0]?.id ?? null;
      set({ data, ready: true, loadError: null, goalId });
    } catch (e) {
      set({ loadError: e instanceof Error ? e.message : String(e) });
    }
  },

  mutate(parts, fn) {
    const prev = get().data;
    const next = produce(prev, (d) => {
      fn(d);
    });
    // Note when a preference that syncs to other devices changed.
    if (parts.includes("settings") && next.settings.settings !== prev.settings.settings && prefsKey(next.settings.settings) !== prefsKey(prev.settings.settings)) {
      next.settings.settings.prefsUpdatedAt = Date.now();
    }
    for (const p of parts) dirty.add(p);
    set({ data: next });
    scheduleSave(get, set);
  },

  setView(view) {
    try {
      localStorage.setItem("axiom.view", view);
    } catch {
      /* private mode */
    }
    set({ view });
  },

  set(patch) {
    if ("goalId" in patch) {
      try {
        if (patch.goalId) localStorage.setItem("axiom.goal", patch.goalId);
      } catch {
        /* ignore */
      }
    }
    if ("sidebarCollapsed" in patch) {
      try {
        localStorage.setItem("axiom.sidebar", patch.sidebarCollapsed ? "1" : "0");
      } catch {
        /* ignore */
      }
    }
    set(patch);
  },

  toast(t) {
    const id = toastId++;
    set({ toasts: [...get().toasts, { ...t, id }].slice(-4) });
    setTimeout(() => get().dismissToast(id), t.action ? 7000 : 4200);
  },
  dismissToast(id) {
    set({ toasts: get().toasts.filter((t) => t.id !== id) });
  },

  async flush() {
    scheduled?.flush();
    await saving;
    await save(get, set);
  },
}));

// Let the desktop shell save before it closes the window.
(window as unknown as { __axiomFlush?: () => Promise<void> }).__axiomFlush = () => useStore.getState().flush();
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "hidden") void useStore.getState().flush();
});

export const useData = <T,>(sel: (d: AppState) => T) => useStore((s) => sel(s.data));
export const settingsOf = () => useStore.getState().data.settings.settings;

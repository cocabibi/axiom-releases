import { useEffect } from "react";
import { create } from "zustand";
import { applyPrefs, mergeSync, pickPrefs, type Snapshot, type SyncData } from "@shared/merge";
import { getJson, sendJson } from "./api";
import { useStore } from "./store";

export interface SyncStatus {
  enabled?: boolean;
  folder?: string;
  device?: string;
  devices?: number;
  lastSync?: number;
  note?: string;
  error?: string;
  via?: string;
  accounts?: Array<{ id: string; label: string; who: string | null }>;
}

export const useSyncStatus = create<{ status: SyncStatus | null; busy: boolean; set: (p: Partial<{ status: SyncStatus | null; busy: boolean }>) => void }>((set) => ({
  status: null,
  busy: false,
  set: (p) => set(p),
}));

function localData(): SyncData {
  const d = useStore.getState().data;
  return {
    version: d.model.version,
    updatedAt: d.model.updatedAt,
    goals: d.model.goals,
    concepts: d.model.concepts,
    sessions: d.sessions.sessions,
    learner: d.model.learner,
    tombstones: d.model.tombstones,
    streak: d.settings.streak,
    xp: d.settings.xp,
    processedInbox: d.settings.processedInbox,
    prefs: { at: d.settings.settings.prefsUpdatedAt ?? 0, prefs: pickPrefs(d.settings.settings) },
  };
}

function fingerprint(x: SyncData) {
  let n = 0;
  for (const g of Object.values(x.goals)) n += g.updatedAt % 100000;
  for (const c of Object.values(x.concepts)) n += c.updatedAt % 100000;
  for (const s of Object.values(x.sessions)) n += (s.updatedAt % 100000) + s.messages.length;
  return `${Object.keys(x.goals).length}:${Object.keys(x.concepts).length}:${Object.keys(x.sessions).length}:${Object.keys(x.tombstones).length}:${n}:${x.xp?.total ?? 0}:${x.prefs?.at ?? 0}`;
}

let lastPushed = "";
let running = false;

export async function syncNow(force = false) {
  if (running) return;
  running = true;
  const ui = useSyncStatus.getState();
  ui.set({ busy: true });
  try {
    const pulled = await getJson<{ config: SyncStatus; remotes: Snapshot[] }>("/api/sync");
    ui.set({ status: pulled.config });
    if (!pulled.config.enabled) return;
    let merged = localData();
    const before = fingerprint(merged);
    for (const r of pulled.remotes) if (r?.data) merged = mergeSync(merged, r.data);
    if (fingerprint(merged) !== before) {
      useStore.getState().mutate(["model", "sessions", "settings"], (d) => {
        d.model.goals = merged.goals;
        d.model.concepts = merged.concepts;
        d.model.learner = merged.learner;
        d.model.tombstones = merged.tombstones;
        d.sessions.sessions = merged.sessions;
        if (merged.streak) d.settings.streak = merged.streak;
        if (merged.xp) d.settings.xp = merged.xp;
        d.settings.processedInbox = merged.processedInbox ?? d.settings.processedInbox;
      });
    }
    // Newer preferences from another device (your bot, voice, goals, accessibility).
    const mine = useStore.getState().data.settings.settings.prefsUpdatedAt ?? 0;
    if (merged.prefs && merged.prefs.at > mine) {
      const remote = merged.prefs;
      useStore.getState().mutate(["settings"], (d) => applyPrefs(d.settings.settings, remote.prefs));
      // Keep the other device's time, so this change isn't sent back as new.
      useStore.getState().mutate(["settings"], (d) => void (d.settings.settings.prefsUpdatedAt = remote.at));
    }
    const now = localData();
    const fp = fingerprint(now);
    if (force || fp !== lastPushed) {
      const r = await sendJson<{ ok: boolean; note?: string }>("/api/sync", "POST", { data: now });
      lastPushed = fp;
      ui.set({ status: { ...pulled.config, lastSync: Date.now(), note: r.note || pulled.config.note } });
    }
  } catch (e) {
    ui.set({ status: { ...(ui.status ?? {}), error: e instanceof Error ? e.message : String(e) } });
  } finally {
    running = false;
    useSyncStatus.getState().set({ busy: false });
  }
}

/** Sync shortly after start, every few minutes, and when the window comes back. */
export function useSync(ready: boolean) {
  useEffect(() => {
    if (!ready) return;
    const enabled = () => useStore.getState().data.settings.settings.syncEnabled !== false;
    let last = 0;
    const tick = () => {
      if (!enabled() || Date.now() - last < 60000) return;
      last = Date.now();
      void syncNow();
    };
    const first = setTimeout(tick, 4000);
    const every = setInterval(tick, 4 * 60 * 1000);
    window.addEventListener("focus", tick);
    return () => {
      clearTimeout(first);
      clearInterval(every);
      window.removeEventListener("focus", tick);
    };
  }, [ready]);
}

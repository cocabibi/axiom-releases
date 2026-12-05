// Events other AI assistants logged through Teach Me's MCP server
// (resources/mcp/axiom-mcp.mjs) arrive in ~/.axiom/inbox.jsonl.
import { useEffect } from "react";
import { getJson } from "./api";
import { useStore } from "./store";
import { applyEvidence } from "./learning";

interface InboxEvent {
  id: string;
  ts: number;
  type: string;
  payload: Record<string, unknown>;
  source?: string;
}

export async function processInbox() {
  let events: InboxEvent[] = [];
  try {
    events = (await getJson<{ events: InboxEvent[] }>("/api/inbox")).events;
  } catch {
    return;
  }
  const done = new Set(useStore.getState().data.settings.processedInbox ?? []);
  const fresh = events.filter((e) => e?.id && !done.has(e.id));
  if (!fresh.length) return;
  const goals: string[] = [];
  useStore.getState().mutate(["model", "settings"], (d) => {
    for (const e of fresh) {
      const p = e.payload ?? {};
      if (e.type === "learning_event") {
        const key = String(p.concept ?? p.conceptId ?? "").trim().toLowerCase();
        const c = Object.values(d.model.concepts).find((x) => x.id === key || x.name.toLowerCase() === key);
        if (c) {
          const outcome = String(p.outcome ?? "");
          const score = typeof p.score === "number" ? p.score : ({ applied: 0.95, understood: 0.8, struggled: 0.3, forgot: 0.15 } as Record<string, number>)[outcome] ?? 0.5;
          applyEvidence(c, score, "external", 0.5, e.ts || Date.now());
          const style = String(p.style ?? "");
          if (style && d.model.learner.arms.modality?.[style]) {
            const a = d.model.learner.arms.modality[style];
            d.model.learner.arms.modality[style] = { a: a.a + score * 0.5, b: a.b + (1 - score) * 0.5, n: a.n + 0.5, last: Date.now() };
          }
        }
      } else if (e.type === "add_goal") {
        const g = String(p.goal ?? p.title ?? "").trim();
        if (g) goals.push(g);
      } else if (e.type === "learner_note") {
        const note = String(p.note ?? "").trim();
        if (note) d.model.learner.notes = [...((d.model.learner.notes as unknown[]) ?? []), { ts: e.ts, text: note, source: e.source }].slice(-50);
      }
      d.settings.processedInbox = [...(d.settings.processedInbox ?? []), e.id].slice(-500);
    }
  });
  for (const g of goals.slice(0, 3)) {
    const s = useStore.getState();
    s.toast({ text: `An assistant suggested a goal: "${g}"`, action: { label: "Add it", run: () => { s.setView("learn"); s.set({ newGoalDraft: g }); } } });
  }
}

export function useInbox(ready: boolean) {
  useEffect(() => {
    if (!ready) return;
    const t = setTimeout(() => void processInbox(), 2500);
    const onFocus = () => void processInbox();
    window.addEventListener("focus", onFocus);
    return () => {
      clearTimeout(t);
      window.removeEventListener("focus", onFocus);
    };
  }, [ready]);
}

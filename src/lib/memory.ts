// What the tutor remembers about the learner across lessons and chats.
// Stored in the learner model (synced, never sent anywhere else), visible and
// editable on the My bot page.
import type { Learner } from "@shared/types";
import { useStore } from "./store";
import { uid } from "./util";

export interface Memory {
  id: string;
  text: string;
  ts: number;
  source: "chat" | "lesson" | "you";
}

export const MAX_MEMORIES = 40;

export function memories(learner: Learner): Memory[] {
  const m = learner.memory;
  return Array.isArray(m) ? (m as Memory[]).filter((x) => x && typeof x.text === "string") : [];
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9 ]+/g, "").replace(/\s+/g, " ").trim();

export function remember(text: string, source: Memory["source"]) {
  const clean = text.replace(/\s+/g, " ").trim().slice(0, 200);
  if (clean.length < 4) return;
  useStore.getState().mutate(["model"], (d) => {
    const list = memories(d.model.learner);
    const key = norm(clean);
    if (list.some((m) => norm(m.text) === key)) return;
    d.model.learner.memory = [...list, { id: uid("mem"), text: clean, ts: Date.now(), source }].slice(-MAX_MEMORIES);
  });
}

export function forget(id: string) {
  useStore.getState().mutate(["model"], (d) => {
    d.model.learner.memory = memories(d.model.learner).filter((m) => m.id !== id);
  });
}

/** Pull <remember>…</remember> notes out of a model reply and save them. */
export function absorbMemories(reply: string, source: Memory["source"]): string {
  const found = [...reply.matchAll(/<remember>([\s\S]*?)<\/remember>/gi)].map((m) => m[1]);
  for (const f of found.slice(0, 2)) remember(f, source);
  return reply;
}

export function memoryPrompt(learner: Learner, withInstruction: boolean): string {
  const list = memories(learner).slice(-20);
  const facts = list.length ? `WHAT YOU REMEMBER ABOUT THE LEARNER (use it: their interests make the best examples; never recite this list back):\n${list.map((m) => `- ${m.text}`).join("\n")}` : "";
  const how =
    "MEMORY: when you learn something lasting about the learner (an interest, their grade or class, a goal, what confuses them, how they like to learn), add it on the last line as <remember>one short fact</remember>. At most one per reply, only for things worth remembering next week. The learner never sees this tag.";
  return [facts, withInstruction ? how : ""].filter(Boolean).join("\n\n");
}

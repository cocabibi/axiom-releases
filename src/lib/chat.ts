// Chat sessions: sending, streaming, titles and memory.
import { create } from "zustand";
import type { Attachment, ChatMessage, Session, WireMessage } from "@shared/types";
import { SUMMARIZER_PROMPT, TITLE_PROMPT } from "@shared/prompts";
import { ask, errorText, learnerContext, prompt } from "./ai";
import { legacyAttachments, wirePayload } from "./attachments";
import { useStore } from "./store";
import { cleanMessage, uid } from "./util";
import { goalsOverview } from "./coach";
import { absorbMemories } from "./memory";

interface Live {
  text: string;
  reasoning: string;
  ac: AbortController;
}

export const useLive = create<{ live: Record<string, Live>; set: (id: string, v: Live | null) => void }>((set, get) => ({
  live: {},
  set(id, v) {
    const live = { ...get().live };
    if (v) live[id] = v;
    else delete live[id];
    set({ live });
  },
}));

export function newSession(opts: { goalId?: string; title?: string; seed?: ChatMessage[] } = {}): string {
  const id = uid("s");
  const now = Date.now();
  useStore.getState().mutate(["sessions"], (d) => {
    d.sessions.sessions[id] = { id, title: opts.title ?? "New chat", goalId: opts.goalId, mode: "chat", createdAt: now, updatedAt: now, messages: opts.seed ?? [] };
    d.sessions.activeSessionId = id;
  });
  return id;
}

export function deleteSession(id: string) {
  useLive.getState().live[id]?.ac.abort();
  useStore.getState().mutate(["sessions", "model"], (d) => {
    delete d.sessions.sessions[id];
    d.model.tombstones[id] = Date.now();
    if (d.sessions.activeSessionId === id) d.sessions.activeSessionId = null;
  });
}

const MAX_TURNS = 30;

const VOICE_NOTE =
  'VOICE MODE: the learner is talking to you out loud and hears your reply spoken. Answer in one to four short spoken sentences. No markdown, lists, tables, code or LaTeX: say math in words ("x squared plus three"). If a picture would really help, say so and offer to show it in the chat. End with a short question when it keeps them thinking.';

async function buildContext(s: Session, voice = false): Promise<WireMessage[]> {
  const { model } = useStore.getState().data;
  const goal = s.goalId ? model.goals[s.goalId] : undefined;
  const sys = [prompt("tutor"), learnerContext({ remember: true })];
  const overview = goalsOverview(model);
  if (overview) sys.push(overview);
  if (goal) {
    const learned = goal.conceptIds
      .map((id) => model.concepts[id])
      .filter((c) => c && c.evidence.length)
      .slice(-25)
      .map((c) => `${c.name} (${Math.round(c.mastery * 100)}%)`)
      .join(", ");
    sys.push(`THIS CHAT IS ABOUT THE GOAL: ${goal.title}. ${goal.summary ?? ""}${learned ? `\nWhat they have studied: ${learned}` : ""}`);
  }
  if (s.summary) sys.push(`MEMORY OF EARLIER IN THIS CHAT:\n${s.summary}`);
  if (voice) sys.push(VOICE_NOTE);
  const recent = s.messages.filter((m) => m.role !== "system" && (m.content.trim() || m.attachments?.length || (m.images as unknown[])?.length)).slice(-MAX_TURNS);
  const wire: WireMessage[] = [{ role: "system", content: sys.join("\n\n") }];
  for (const [i, m] of recent.entries()) {
    const atts: Attachment[] = m.attachments ?? legacyAttachments(m.images);
    // Only the latest few user turns carry their images, to keep requests small.
    const heavy = i >= recent.length - 6;
    if (m.role === "user" && atts.length && heavy) {
      const { images, text } = await wirePayload(atts);
      wire.push({ role: "user", content: [cleanMessage(m.content), text].filter(Boolean).join("\n\n"), images });
    } else {
      const note = atts.length ? `\n\n[${atts.map((a) => a.name).join(", ")} attached earlier]` : "";
      wire.push({ role: m.role === "assistant" ? "assistant" : "user", content: cleanMessage(m.content) + note });
    }
  }
  return wire;
}

export async function send(sessionId: string, text: string, attachments: Attachment[] = [], opts: { voice?: boolean } = {}) {
  const store = useStore.getState();
  const now = Date.now();
  const userMsg: ChatMessage = { id: uid("m"), ts: now, role: "user", content: text, attachments: attachments.length ? attachments : undefined };
  store.mutate(["sessions"], (d) => {
    const s = d.sessions.sessions[sessionId];
    if (!s) return;
    s.messages.push(userMsg);
    s.updatedAt = now;
  });
  await respond(sessionId, opts);
}

/** Generate the assistant's reply to the conversation as it stands. */
export async function respond(sessionId: string, opts: { voice?: boolean } = {}) {
  const store = useStore.getState();
  const session = store.data.sessions.sessions[sessionId];
  if (!session) return;
  useLive.getState().live[sessionId]?.ac.abort();
  const ac = new AbortController();
  const live = { text: "", reasoning: "", ac };
  useLive.getState().set(sessionId, live);
  let text = "";
  let reasoning = "";
  let error: string | undefined;
  try {
    const messages = await buildContext(session, !!opts.voice);
    const r = await ask({
      system: messages[0].content,
      messages: messages.slice(1),
      signal: ac.signal,
      onDelta: (_t, full) => {
        text = full;
        useLive.getState().set(sessionId, { ...live, text, reasoning });
      },
      onReasoning: (t) => {
        reasoning += t;
        useLive.getState().set(sessionId, { ...live, text, reasoning });
      },
    });
    text = r.text;
    absorbMemories(text, "chat");
    if (!cleanMessage(text).trim() && !r.aborted) error = "The model sent an empty reply. Try again.";
  } catch (e) {
    error = errorText(e);
  } finally {
    useLive.getState().set(sessionId, null);
  }
  if (!text.trim() && !error) return; // stopped before anything arrived
  useStore.getState().mutate(["sessions"], (d) => {
    const s = d.sessions.sessions[sessionId];
    if (!s) return;
    s.messages.push({ id: uid("m"), ts: Date.now(), role: "assistant", content: text, reasoning: reasoning || undefined, error });
    s.updatedAt = Date.now();
  });
  void afterReply(sessionId);
}

export function stop(sessionId: string) {
  useLive.getState().live[sessionId]?.ac.abort();
}

/** Drop the last reply and ask again. */
export async function regenerate(sessionId: string) {
  useStore.getState().mutate(["sessions"], (d) => {
    const s = d.sessions.sessions[sessionId];
    if (!s) return;
    while (s.messages.length && s.messages[s.messages.length - 1].role === "assistant") s.messages.pop();
  });
  await respond(sessionId);
}

/** Edit an earlier user message: everything after it is replaced. */
export async function editAndResend(sessionId: string, messageId: string, text: string) {
  useStore.getState().mutate(["sessions"], (d) => {
    const s = d.sessions.sessions[sessionId];
    if (!s) return;
    const i = s.messages.findIndex((m) => m.id === messageId);
    if (i < 0) return;
    s.messages[i] = { ...s.messages[i], content: text, ts: Date.now() };
    s.messages.splice(i + 1);
  });
  await respond(sessionId);
}

async function afterReply(sessionId: string) {
  const s = useStore.getState().data.sessions.sessions[sessionId];
  if (!s) return;
  // Name the chat after the first exchange.
  if ((s.title === "New chat" || !s.title.trim()) && s.messages.length >= 2) {
    try {
      const first = s.messages.find((m) => m.role === "user")?.content ?? "";
      const { text } = await ask({ system: TITLE_PROMPT, messages: [{ role: "user", content: first.slice(0, 1500) }], fast: true, maxTokens: 30 });
      const title = text.replace(/["*#\n]/g, "").trim().slice(0, 60);
      if (title)
        useStore.getState().mutate(["sessions"], (d) => {
          const x = d.sessions.sessions[sessionId];
          if (x) x.title = title;
        });
    } catch {
      /* a missing title is fine */
    }
  }
  // Fold old turns into memory once the chat grows past the window.
  const summarizedTo = Number(s.summarizedTo ?? 0);
  if (s.messages.length - summarizedTo > MAX_TURNS + 10) {
    const cut = s.messages.length - MAX_TURNS;
    const old = s.messages.slice(summarizedTo, cut);
    try {
      const transcript = old.map((m) => `${m.role.toUpperCase()}: ${cleanMessage(m.content).slice(0, 2000)}`).join("\n\n");
      const { text } = await ask({
        system: prompt("summarizer") || SUMMARIZER_PROMPT,
        messages: [{ role: "user", content: `EXISTING MEMORY:\n${s.summary ?? "(none)"}\n\nNEW TRANSCRIPT:\n${transcript}` }],
        fast: true,
      });
      if (text.trim())
        useStore.getState().mutate(["sessions"], (d) => {
          const x = d.sessions.sessions[sessionId];
          if (!x) return;
          x.summary = text.trim();
          x.summarizedTo = cut;
        });
    } catch {
      /* try again next time */
    }
  }
}

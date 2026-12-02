import { useEffect, useRef, useState } from "react";
import { ArrowUp, MessageSquare, Square, X } from "lucide-react";
import type { Concept, WireMessage } from "@shared/types";
import type { LessonCard } from "@/lib/lesson";
import { ask, errorText, learnerContext, prompt } from "@/lib/ai";
import { newSession } from "@/lib/chat";
import { useStore } from "@/lib/store";
import { cleanMessage, uid } from "@/lib/util";
import { absorbMemories } from "@/lib/memory";
import { useLesson } from "./state";
import { Markdown } from "@/components/Markdown";
import { Bot } from "@/components/Bot";
import { Dots, IconButton } from "@/components/ui";

interface Msg {
  role: "user" | "assistant";
  content: string;
}

function describe(lc: LessonCard): string {
  const c = lc.card;
  switch (c.type) {
    case "teach":
      return `TEACH CARD: ${c.title ?? ""}\n${c.body}`;
    case "recap":
      return `RECAP:\n${c.body}`;
    case "choice":
    case "predict":
      return `QUESTION: ${c.prompt}\nOPTIONS:\n${c.options.map((o, i) => `${i + 1}. ${o}`).join("\n")}`;
    case "input":
      return `QUESTION: ${c.prompt}`;
    case "order":
      return `PUT IN ORDER: ${c.prompt}\n${c.items.join("\n")}`;
    case "explain":
      return `EXPLAIN PROMPT: ${c.prompt}`;
  }
}

export function AskPanel({ lc, concept, answer, onClose }: { lc: LessonCard; concept?: Concept; answer?: string; onClose: () => void }) {
  const companion = useStore((s) => s.data.settings.settings.companion);
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const ac = useRef<AbortController | null>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
    return () => ac.current?.abort();
  }, []);
  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" });
  }, [msgs]);

  const context = `The learner is in a lesson${concept ? ` on "${concept.name}" (${concept.summary})` : ""} and has a question about this card. Answer briefly and precisely. If the card is an unanswered question, help them think without giving the answer away.\n\n${describe(lc)}${answer ? `\n\nTHEIR ANSWER: ${answer}` : ""}`;

  const send = async (q: string) => {
    if (!q.trim() || busy) return;
    const history: Msg[] = [...msgs, { role: "user", content: q.trim() }];
    setMsgs([...history, { role: "assistant", content: "" }]);
    setText("");
    setBusy(true);
    ac.current = new AbortController();
    try {
      const wire: WireMessage[] = history.map((m) => ({ role: m.role, content: m.content }));
      const { text: out } = await ask({
        system: `${prompt("tutor")}\n\n${learnerContext({ remember: true })}\n\n${context}`,
        messages: wire,
        signal: ac.current.signal,
        onDelta: (_t, full) => setMsgs([...history, { role: "assistant", content: cleanMessage(full) }]),
      });
      absorbMemories(out, "chat");
      setMsgs([...history, { role: "assistant", content: cleanMessage(out) || "(stopped)" }]);
    } catch (e) {
      setMsgs([...history, { role: "assistant", content: `⚠️ ${errorText(e)}` }]);
    } finally {
      setBusy(false);
    }
  };

  const toChat = () => {
    const now = Date.now();
    const id = newSession({
      title: concept ? `About ${concept.name}` : "Lesson question",
      seed: [
        { id: uid("m"), ts: now - 1, role: "user", content: `From my lesson:\n\n${describe(lc)}` },
        ...msgs.map((m, i) => ({ id: uid("m"), ts: now + i, role: m.role, content: m.content })),
      ],
    });
    useLesson.getState().close();
    useStore.getState().set({ chatId: id });
    useStore.getState().setView("chat");
  };

  return (
    <aside className="flex w-full max-w-[420px] shrink-0 flex-col border-l border-line bg-side animate-fade max-md:fixed max-md:inset-0 max-md:z-50 max-md:max-w-none">
      <div className="flex items-center gap-3 border-b border-line-soft px-4 py-3">
        <Bot companion={companion} size={34} float={false} mood={busy ? "talk" : "idle"} />
        <div className="min-w-0 flex-1 font-bold">Ask {companion.name}</div>
        {msgs.length > 0 && (
          <IconButton label="Continue in Chat" onClick={toChat}>
            <MessageSquare size={17} />
          </IconButton>
        )}
        <IconButton label="Close" onClick={onClose}>
          <X size={18} />
        </IconButton>
      </div>
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 py-4">
        {!msgs.length && (
          <div className="space-y-2">
            <div className="text-sm text-dim">Stuck or curious? Ask anything about this card.</div>
            {["Why does this work?", "Give me a simpler example", "What's the trick here?"].map((s) => (
              <button key={s} onClick={() => void send(s)} className="block w-full rounded-2xl border border-line px-4 py-2.5 text-left text-sm hover:bg-hover">
                {s}
              </button>
            ))}
          </div>
        )}
        {msgs.map((m, i) =>
          m.role === "user" ? (
            <div key={i} className="ml-8 rounded-2xl rounded-br-md bg-accent/20 px-4 py-2.5 text-[15px] break-words">
              {m.content}
            </div>
          ) : (
            <div key={i} className="text-[15px]">
              {m.content ? <Markdown text={m.content} /> : <Dots className="text-accent-2" />}
            </div>
          ),
        )}
        <div ref={endRef} />
      </div>
      <div className="border-t border-line-soft p-3">
        <div className="flex items-end gap-2 rounded-2xl border border-line bg-[#0b0b0c] p-2 focus-within:border-accent">
          <textarea
            ref={inputRef}
            rows={1}
            className="max-h-32 min-h-[36px] flex-1 resize-none bg-transparent px-2 py-1.5 text-[15px] outline-none placeholder:text-mute"
            placeholder="Ask a question…"
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                e.stopPropagation();
                void send(text);
              }
            }}
          />
          {busy ? (
            <IconButton label="Stop" onClick={() => ac.current?.abort()} className="bg-card-2">
              <Square size={14} fill="currentColor" />
            </IconButton>
          ) : (
            <IconButton label="Send" onClick={() => void send(text)} disabled={!text.trim()} className="bg-ink text-black hover:bg-white hover:text-black">
              <ArrowUp size={17} />
            </IconButton>
          )}
        </div>
      </div>
    </aside>
  );
}

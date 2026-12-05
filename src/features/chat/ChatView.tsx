import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import { ArrowUp, Copy, Check, FileText, Paperclip, Pencil, Plus, RefreshCw, Search, Square, Trash2, X, Sigma, MessageSquare, AlertTriangle, Brain, AudioLines, Volume2 } from "lucide-react";
import { readAloud, speaker, stopVoice, useReading, type Speaker } from "@/lib/voice";

const VoiceMode = lazy(() => import("@/features/voice/VoiceMode").then((m) => ({ default: m.VoiceMode })));
import type { Attachment, ChatMessage, Session } from "@shared/types";
import { useStore } from "@/lib/store";
import { deleteSession, editAndResend, newSession, regenerate, send, stop, useLive } from "@/lib/chat";
import { attach, FILE_ACCEPT, isAttachable, legacyAttachments } from "@/lib/attachments";
import { fileUrl } from "@/lib/api";
import { errorText, hasModel } from "@/lib/ai";
import { Markdown } from "@/components/Markdown";
import { Bot } from "@/components/Bot";
import { Button, Dots, Empty, IconButton, Modal } from "@/components/ui";
import { cleanMessage, cx, timeAgo } from "@/lib/util";

const SYMBOLS = ["π", "√", "²", "³", "×", "÷", "≤", "≥", "≠", "±", "∞", "θ", "Δ", "∑", "∫", "→", "°", "α", "β", "λ", "μ", "σ"];
const STARTERS = ["Explain derivatives like I'm smart but new to it", "Quiz me on what I learned this week", "Help me with this worksheet (attach it)", "Why is the sky blue, really?"];

export function ChatView() {
  const sessions = useStore((s) => s.data.sessions.sessions);
  const chatId = useStore((s) => s.chatId);
  const set = useStore((s) => s.set);
  const [query, setQuery] = useState("");
  const list = useMemo(
    () =>
      Object.values(sessions)
        .filter((s) => !query.trim() || s.title.toLowerCase().includes(query.toLowerCase()) || s.messages.some((m) => m.content.toLowerCase().includes(query.toLowerCase())))
        .sort((a, b) => b.updatedAt - a.updatedAt),
    [sessions, query],
  );
  const active = chatId && sessions[chatId] ? sessions[chatId] : null;

  return (
    <div className="flex h-full min-h-0">
      <aside className="hidden w-72 shrink-0 flex-col border-r border-line-soft md:flex">
        <div className="space-y-2 p-3">
          <Button variant="primary" block onClick={() => set({ chatId: null })}>
            <Plus size={16} /> New chat
          </Button>
          <div className="relative">
            <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-mute" />
            <input
              className="h-9 w-full rounded-xl border border-line bg-[#0b0b0c] pl-9 pr-3 text-sm outline-none placeholder:text-mute focus:border-accent"
              placeholder="Find a chat"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-3">
          {list.map((s) => (
            <SessionRow key={s.id} s={s} active={s.id === active?.id} onClick={() => set({ chatId: s.id })} />
          ))}
          {!list.length && <div className="px-3 py-6 text-center text-sm text-mute">{query ? "No chats match." : "No chats yet."}</div>}
        </div>
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">{active ? <Conversation key={active.id} session={active} /> : <NewChat />}</div>
    </div>
  );
}

function SessionRow({ s, active, onClick }: { s: Session; active: boolean; onClick: () => void }) {
  const live = useLive((x) => !!x.live[s.id]);
  const [confirm, setConfirm] = useState(false);
  return (
    <div className={cx("group relative mb-0.5 flex items-center rounded-xl", active ? "bg-hover" : "hover:bg-hover/60")}>
      <button onClick={onClick} className="min-w-0 flex-1 px-3 py-2.5 text-left">
        <div className="flex items-center gap-2">
          {live && <Dots className="shrink-0 scale-75 text-accent-2" />}
          <span className={cx("min-w-0 truncate text-sm", active ? "font-semibold text-ink" : "text-dim")}>{s.title}</span>
        </div>
        <div className="mt-0.5 text-xs text-mute">{timeAgo(s.updatedAt)}</div>
      </button>
      <button
        onClick={() => setConfirm(true)}
        className="mr-1 hidden h-7 w-7 shrink-0 items-center justify-center rounded-lg text-mute hover:bg-card-2 hover:text-bad group-hover:flex"
        aria-label={`Delete ${s.title}`}
      >
        <Trash2 size={14} />
      </button>
      <Modal
        open={confirm}
        onClose={() => setConfirm(false)}
        title="Delete this chat?"
        footer={
          <>
            <Button variant="ghost" onClick={() => setConfirm(false)}>
              Cancel
            </Button>
            <Button
              variant="bad"
              onClick={() => {
                deleteSession(s.id);
                setConfirm(false);
                if (active) useStore.getState().set({ chatId: null });
              }}
            >
              Delete
            </Button>
          </>
        }
      >
        <p className="text-dim">"{s.title}" will be removed on every device you sync.</p>
      </Modal>
    </div>
  );
}

function NewChat() {
  const companion = useStore((s) => s.data.settings.settings.companion);
  const set = useStore((s) => s.set);
  const [talking, setTalking] = useState<string | null>(null);
  const start = async (text: string, atts: Attachment[]) => {
    const id = newSession();
    set({ chatId: id });
    await send(id, text, atts);
  };
  const talk = () => {
    const id = newSession({ title: "Voice chat" });
    setTalking(id);
  };
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto flex max-w-2xl flex-col items-center px-6 pt-[12vh] text-center">
          <Bot companion={companion} size={88} />
          <div className="mt-5 text-3xl font-extrabold tracking-tight">What's on your mind?</div>
          <div className="mt-2 text-dim">Ask {companion.name} anything. Attach a worksheet, notes, or a photo of a problem.</div>
          <Button variant="soft" className="mt-5" onClick={talk}>
            <AudioLines size={16} /> Talk out loud instead
          </Button>
          <div className="mt-8 grid w-full gap-2 sm:grid-cols-2">
            {STARTERS.map((s) => (
              <button key={s} onClick={() => void start(s, [])} className="rounded-2xl border border-line bg-card px-4 py-3 text-left text-sm text-dim transition-colors hover:bg-card-2 hover:text-ink">
                {s}
              </button>
            ))}
          </div>
        </div>
      </div>
      <Composer onSend={start} busy={false} />
      {talking && (
        <Suspense fallback={null}>
          <VoiceMode
            sessionId={talking}
            onClose={() => {
              set({ chatId: talking });
              setTalking(null);
            }}
          />
        </Suspense>
      )}
    </div>
  );
}

function Conversation({ session }: { session: Session }) {
  const live = useLive((x) => x.live[session.id]);
  const companion = useStore((s) => s.data.settings.settings.companion);
  const goal = useStore((s) => (session.goalId ? s.data.model.goals[session.goalId] : undefined));
  const scrollRef = useRef<HTMLDivElement>(null);
  const [stick, setStick] = useState(true);
  const [talking, setTalking] = useState(false);
  useReadAloud(session.id, !talking);

  useEffect(() => {
    const el = scrollRef.current;
    if (el && stick) el.scrollTop = el.scrollHeight;
  }, [session.messages.length, live?.text, stick]);

  const onScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    setStick(el.scrollHeight - el.scrollTop - el.clientHeight < 80);
  };

  const lastAssistant = [...session.messages].reverse().find((m) => m.role === "assistant");

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex h-12 shrink-0 items-center gap-3 border-b border-line-soft px-5">
        <MessageSquare size={16} className="shrink-0 text-mute" />
        <div className="min-w-0 flex-1 truncate font-semibold">{session.title}</div>
        {goal && <span className="hidden shrink-0 truncate rounded-full border border-line px-2.5 py-0.5 text-xs text-dim sm:inline">{goal.emoji} {goal.title}</span>}
        <Button size="sm" variant="ghost" onClick={() => setTalking(true)} title={`Talk with ${companion.name} out loud`}>
          <AudioLines size={15} /> Talk
        </Button>
      </div>
      {talking && (
        <Suspense fallback={null}>
          <VoiceMode sessionId={session.id} onClose={() => setTalking(false)} />
        </Suspense>
      )}
      <div ref={scrollRef} onScroll={onScroll} className="min-h-0 flex-1 overflow-y-auto" data-read>
        <div className="mx-auto w-full max-w-3xl space-y-6 px-5 py-6">
          {session.messages.length === 0 && !live && <Empty title="Say hi" body={`${companion.name} is ready.`} />}
          {session.messages.map((m) => (
            <MessageView key={m.id} m={m} sessionId={session.id} isLast={m.id === lastAssistant?.id} busy={!!live} />
          ))}
          {live && (
            <div className="flex gap-3">
              <Bot companion={companion} size={32} float={false} mood="talk" className="mt-0.5" />
              <div className="min-w-0 flex-1">
                {live.reasoning && !live.text && (
                  <div className="mb-2 flex items-center gap-2 text-sm text-mute">
                    <Brain size={14} /> Thinking…
                  </div>
                )}
                {live.text ? <Markdown text={live.text} /> : <Dots className="mt-2 text-accent-2" />}
              </div>
            </div>
          )}
        </div>
      </div>
      <Composer onSend={(t, a) => send(session.id, t, a)} busy={!!live} onStop={() => stop(session.id)} />
    </div>
  );
}

function ReadButton({ id, text }: { id: string; text: string }) {
  const on = useReading((s) => s.id === id);
  return (
    <IconButton label={on ? "Stop reading" : "Read aloud"} className={cx("h-7 w-7", on && "text-accent-2")} onClick={() => readAloud(id, text)}>
      {on ? <Square size={13} /> : <Volume2 size={14} />}
    </IconButton>
  );
}

/** Reads replies aloud as they stream in, when that's turned on in My bot → Voice. */
function useReadAloud(sessionId: string, enabled: boolean) {
  const on = useStore((s) => s.data.settings.settings.voice?.replies && s.data.settings.settings.voice.engine !== "off");
  useEffect(() => {
    if (!on || !enabled) return;
    let talk: Speaker | null = null;
    let said = 0;
    // A reply may already be streaming when this chat opens (a brand-new chat).
    const now = useLive.getState().live[sessionId];
    if (now) {
      talk = speaker();
      talk.push(now.text);
      said = now.text.length;
    }
    const unsub = useLive.subscribe((st, prev) => {
      const live = st.live[sessionId];
      const was = prev.live[sessionId];
      if (live && !was) {
        talk = speaker();
        said = 0;
      }
      if (live?.text && talk) {
        talk.push(live.text.slice(said));
        said = live.text.length;
      }
      if (!live && was && talk) {
        const last = useStore.getState().data.sessions.sessions[sessionId]?.messages.at(-1);
        if (last?.role === "assistant" && !last.error) talk.push(last.content.slice(said));
        talk.end();
        talk = null;
      }
    });
    return () => {
      unsub();
      if (talk) stopVoice();
    };
  }, [on, enabled, sessionId]);
}

function AttachmentChip({ a }: { a: Attachment }) {
  if (a.kind === "image")
    return (
      <a href={fileUrl(a.id)} target="_blank" rel="noreferrer" className="block overflow-hidden rounded-xl border border-line">
        <img src={fileUrl(a.id)} alt={a.name} className="h-28 max-w-[220px] object-cover" loading="lazy" />
      </a>
    );
  return (
    <a href={fileUrl(a.id)} target="_blank" rel="noreferrer" className="inline-flex max-w-[260px] items-center gap-2 rounded-xl border border-line bg-card-2 px-3 py-2 text-sm hover:bg-hover">
      <FileText size={15} className="shrink-0 text-mute" />
      <span className="min-w-0 truncate">{a.name}</span>
    </a>
  );
}

function MessageView({ m, sessionId, isLast, busy }: { m: ChatMessage; sessionId: string; isLast: boolean; busy: boolean }) {
  const companion = useStore((s) => s.data.settings.settings.companion);
  const showReasoning = useStore((s) => s.data.settings.settings.showReasoning);
  const [copied, setCopied] = useState(false);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(m.content);
  const atts = m.attachments ?? legacyAttachments(m.images);
  const text = cleanMessage(m.content);

  if (m.role === "user")
    return (
      <div className="group flex flex-col items-end gap-2">
        {atts.length > 0 && (
          <div className="flex flex-wrap justify-end gap-2">
            {atts.map((a) => (
              <AttachmentChip key={a.id} a={a} />
            ))}
          </div>
        )}
        {editing ? (
          <div className="w-full max-w-[85%] rounded-2xl border border-accent bg-card p-3">
            <textarea className="min-h-[80px] w-full resize-y bg-transparent text-[15px] outline-none" value={draft} onChange={(e) => setDraft(e.target.value)} autoFocus />
            <div className="mt-2 flex justify-end gap-2">
              <Button size="sm" variant="ghost" onClick={() => setEditing(false)}>
                Cancel
              </Button>
              <Button
                size="sm"
                variant="primary"
                disabled={!draft.trim() || busy}
                onClick={() => {
                  setEditing(false);
                  void editAndResend(sessionId, m.id, draft.trim());
                }}
              >
                Send
              </Button>
            </div>
          </div>
        ) : (
          text && (
            <div className="max-w-[85%] break-words rounded-3xl rounded-br-lg bg-[#1f1f24] px-4 py-2.5 text-[15px]">
              <Markdown text={text} />
            </div>
          )
        )}
        {!editing && !busy && (
          <button onClick={() => (setDraft(m.content), setEditing(true))} className="invisible inline-flex items-center gap-1 text-xs text-mute hover:text-ink group-hover:visible">
            <Pencil size={12} /> Edit
          </button>
        )}
      </div>
    );

  return (
    <div className="group flex gap-3">
      <Bot companion={companion} size={32} float={false} className="mt-0.5" />
      <div className="min-w-0 flex-1">
        {showReasoning && m.reasoning && (
          <details className="mb-2 rounded-xl border border-line-soft bg-card px-3 py-2 text-sm text-mute">
            <summary className="cursor-pointer select-none">Reasoning</summary>
            <div className="mt-2 whitespace-pre-wrap">{m.reasoning}</div>
          </details>
        )}
        {text && <Markdown text={text} />}
        {m.error && (
          <div className="mt-2 flex items-start gap-2 rounded-2xl border border-bad/40 bg-bad/10 px-4 py-3 text-sm text-bad">
            <AlertTriangle size={16} className="mt-0.5 shrink-0" />
            <span className="min-w-0 break-words">{m.error}</span>
          </div>
        )}
        <div className={cx("mt-2 flex items-center gap-1", !isLast && "invisible group-hover:visible")}>
          <IconButton
            label="Copy"
            className="h-7 w-7"
            onClick={() => {
              void navigator.clipboard.writeText(text);
              setCopied(true);
              setTimeout(() => setCopied(false), 1200);
            }}
          >
            {copied ? <Check size={14} /> : <Copy size={14} />}
          </IconButton>
          <ReadButton id={`msg-${m.id}`} text={text} />
          {isLast && !busy && (
            <IconButton label="Try again" className="h-7 w-7" onClick={() => void regenerate(sessionId)}>
              <RefreshCw size={14} />
            </IconButton>
          )}
        </div>
      </div>
    </div>
  );
}

export function Composer({ onSend, busy, onStop }: { onSend: (text: string, atts: Attachment[]) => void | Promise<void>; busy: boolean; onStop?: () => void }) {
  const [text, setText] = useState("");
  const [atts, setAtts] = useState<Attachment[]>([]);
  const [reading, setReading] = useState(0);
  const [symbols, setSymbols] = useState(false);
  const [drag, setDrag] = useState(false);
  const ref = useRef<HTMLTextAreaElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const companion = useStore((s) => s.data.settings.settings.companion);
  const toast = useStore((s) => s.toast);
  const setView = useStore((s) => s.setView);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 240)}px`;
  }, [text]);
  useEffect(() => {
    ref.current?.focus();
  }, []);

  const addFiles = async (files: File[]) => {
    const ok = files.filter(isAttachable);
    if (ok.length < files.length) toast({ text: "Some files were skipped. Teach Me reads images, PDFs and text files.", tone: "bad" });
    for (const f of ok) {
      setReading((n) => n + 1);
      try {
        const a = await attach(f);
        setAtts((x) => [...x, ...a]);
      } catch (e) {
        toast({ text: `Couldn't read ${f.name}: ${errorText(e)}`, tone: "bad" });
      } finally {
        setReading((n) => n - 1);
      }
    }
  };

  const submit = () => {
    if (busy || reading) return;
    if (!text.trim() && !atts.length) return;
    if (!hasModel()) {
      toast({ text: "Connect a model first.", tone: "bad", action: { label: "Settings", run: () => setView("settings") } });
      return;
    }
    const t = text.trim() || "(see attached)";
    const a = atts;
    setText("");
    setAtts([]);
    void onSend(t, a);
  };

  const insert = (sym: string) => {
    const el = ref.current;
    if (!el) return setText((t) => t + sym);
    const s = el.selectionStart ?? text.length;
    const e = el.selectionEnd ?? text.length;
    const next = text.slice(0, s) + sym + text.slice(e);
    setText(next);
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(s + sym.length, s + sym.length);
    });
  };

  return (
    <div
      className="shrink-0 px-4 pb-4 pt-2"
      onDragOver={(e) => {
        e.preventDefault();
        setDrag(true);
      }}
      onDragLeave={() => setDrag(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDrag(false);
        void addFiles(Array.from(e.dataTransfer.files));
      }}
    >
      <div className={cx("mx-auto max-w-3xl rounded-3xl border bg-card p-2 transition-colors focus-within:border-accent/70", drag ? "border-accent bg-accent/5" : "border-line")}>
        {(atts.length > 0 || reading > 0) && (
          <div className="flex flex-wrap gap-2 px-2 pb-2 pt-1">
            {atts.map((a) => (
              <span key={a.id} className="relative">
                {a.kind === "image" ? (
                  <img src={fileUrl(a.id)} alt={a.name} className="h-16 w-16 rounded-xl border border-line object-cover" />
                ) : (
                  <span className="inline-flex h-16 max-w-[200px] items-center gap-2 rounded-xl border border-line bg-card-2 px-3 text-sm">
                    <FileText size={16} className="shrink-0 text-mute" />
                    <span className="min-w-0 truncate">{a.name}</span>
                  </span>
                )}
                <button onClick={() => setAtts(atts.filter((x) => x.id !== a.id))} className="absolute -right-1.5 -top-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-ink text-black" aria-label={`Remove ${a.name}`}>
                  <X size={12} />
                </button>
              </span>
            ))}
            {reading > 0 && (
              <span className="inline-flex h-16 items-center gap-2 rounded-xl border border-line px-3 text-sm text-mute">
                <Dots /> Reading…
              </span>
            )}
          </div>
        )}
        {symbols && (
          <div className="flex flex-wrap gap-1 px-2 pb-2">
            {SYMBOLS.map((s) => (
              <button key={s} onClick={() => insert(s)} className="h-8 min-w-8 rounded-lg border border-line px-2 font-mono text-sm hover:bg-hover">
                {s}
              </button>
            ))}
          </div>
        )}
        <div className="flex items-end gap-1">
          <input
            ref={fileRef}
            type="file"
            multiple
            accept={FILE_ACCEPT}
            className="hidden"
            onChange={(e) => {
              if (e.target.files) void addFiles(Array.from(e.target.files));
              e.target.value = "";
            }}
          />
          <IconButton label="Attach files" onClick={() => fileRef.current?.click()}>
            <Paperclip size={18} />
          </IconButton>
          <IconButton label="Math symbols" active={symbols} onClick={() => setSymbols(!symbols)}>
            <Sigma size={18} />
          </IconButton>
          <textarea
            ref={ref}
            rows={1}
            className="min-h-[40px] flex-1 resize-none bg-transparent px-2 py-2 text-[15px] leading-relaxed outline-none placeholder:text-mute"
            placeholder={`Message ${companion.name}…`}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                submit();
              }
            }}
            onPaste={(e) => {
              const files = Array.from(e.clipboardData.files);
              if (files.length) {
                e.preventDefault();
                void addFiles(files);
              }
            }}
          />
          {busy ? (
            <IconButton label="Stop" onClick={onStop} className="bg-card-2 text-ink">
              <Square size={14} fill="currentColor" />
            </IconButton>
          ) : (
            <IconButton label="Send" onClick={submit} disabled={(!text.trim() && !atts.length) || reading > 0} className="bg-ink text-black hover:bg-white hover:text-black disabled:bg-card-2 disabled:text-mute">
              <ArrowUp size={18} />
            </IconButton>
          )}
        </div>
      </div>
      <div className="mx-auto mt-1.5 max-w-3xl text-center text-[11px] text-mute">Enter to send, Shift+Enter for a new line. Drop files anywhere here.</div>
    </div>
  );
}

import { useEffect, useRef, useState } from "react";
import { Mic, MicOff, X, Settings as SettingsIcon } from "lucide-react";
import { useStore } from "@/lib/store";
import { send, stop as stopChat, useLive } from "@/lib/chat";
import { checkVoice, listenOnce, speaker, stopVoice, useVoice, type Speaker } from "@/lib/voice";
import { hasModel } from "@/lib/ai";
import { Bot, type Mood } from "@/components/Bot";
import { Button, Spinner } from "@/components/ui";
import { cx } from "@/lib/util";

type Phase = "checking" | "unavailable" | "listening" | "hearing" | "thinking" | "talking" | "paused" | "error";

/**
 * Talk to your bot: it listens, answers out loud in its Grok voice, then
 * listens again. Everything said is kept in the chat.
 */
export function VoiceMode({ sessionId, onClose }: { sessionId: string; onClose: () => void }) {
  const companion = useStore((s) => s.data.settings.settings.companion);
  const setView = useStore((s) => s.setView);
  const [phase, setPhase] = useState<Phase>("checking");
  const [heard, setHeard] = useState("");
  const [reply, setReply] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [level, setLevel] = useState(0);
  const alive = useRef(true);
  const rec = useRef<ReturnType<typeof listenOnce> | null>(null);
  const talk = useRef<Speaker | null>(null);
  const empty = useRef(0);
  const speaking = useVoice((s) => s.speaking);

  const listen = async () => {
    if (!alive.current) return;
    setPhase("listening");
    setLevel(0);
    try {
      rec.current = listenOnce({ onLevel: setLevel, onSpeech: () => setPhase("hearing") });
      const text = (await rec.current.done).trim();
      rec.current = null;
      if (!alive.current) return;
      if (!text) {
        // Nothing heard twice in a row: wait for a tap instead of listening forever.
        if (++empty.current >= 2) return setPhase("paused");
        return void listen();
      }
      empty.current = 0;
      setHeard(text);
      await answer(text);
    } catch (e) {
      rec.current = null;
      if (!alive.current) return;
      const msg = e instanceof Error ? e.message : String(e);
      setError(/denied|NotAllowed|Permission/i.test(msg) ? "Teach Me can't use the microphone. Allow it in your system's privacy settings, then try again." : msg);
      setPhase("error");
    }
  };

  const answer = async (text: string) => {
    setPhase("thinking");
    setReply("");
    const s = speaker(companion.voice);
    talk.current = s;
    let said = 0;
    const unsub = useLive.subscribe((st) => {
      const live = st.live[sessionId];
      if (!live?.text) return;
      setPhase("talking");
      setReply(live.text);
      s.push(live.text.slice(said));
      said = live.text.length;
    });
    try {
      await send(sessionId, text, [], { voice: true });
    } finally {
      unsub();
    }
    if (!alive.current || s.stopped) return;
    // The final text (in case the last delta arrived with the saved message).
    const last = useStore.getState().data.sessions.sessions[sessionId]?.messages.at(-1);
    if (last?.role === "assistant") {
      if (last.error) {
        setError(last.error);
        s.stop();
        return setPhase("error");
      }
      setReply(last.content);
      s.push(last.content.slice(said));
    }
    s.onDone = () => {
      if (alive.current && talk.current === s) void listen();
    };
    s.end();
  };

  /** Tap the bot or the mic: interrupt, pause, or start listening again. */
  const toggle = () => {
    if (phase === "talking" || phase === "thinking") {
      talk.current?.stop();
      talk.current = null;
      stopChat(sessionId);
      empty.current = 0;
      return void listen();
    }
    if (phase === "listening" || phase === "hearing") {
      if (phase === "hearing") return rec.current?.finish();
      rec.current?.cancel();
      return setPhase("paused");
    }
    if (phase === "paused" || phase === "error") {
      setError(null);
      empty.current = 0;
      return void listen();
    }
  };

  useEffect(() => {
    alive.current = true;
    void (async () => {
      const ok = await checkVoice(true);
      if (!alive.current) return;
      if (!ok || !hasModel()) return setPhase("unavailable");
      void listen();
    })();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      alive.current = false;
      window.removeEventListener("keydown", onKey);
      rec.current?.cancel();
      talk.current?.stop();
      stopVoice();
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const mood: Mood = phase === "talking" && speaking ? "talk" : phase === "thinking" ? "think" : phase === "hearing" ? "wow" : phase === "error" ? "sad" : "idle";
  const status = {
    checking: "Getting ready…",
    unavailable: "",
    listening: "Listening…",
    hearing: "Listening…",
    thinking: "Thinking…",
    talking: `${companion.name} is talking. Tap to interrupt.`,
    paused: "Paused. Tap the mic to talk.",
    error: "",
  }[phase];

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-black animate-fade" role="dialog" aria-modal="true" aria-label={`Talk with ${companion.name}`}>
      <div className="drag flex h-[max(56px,var(--titlebar-h))] shrink-0 items-center justify-between pl-5 pr-[max(20px,var(--titlebar-right))]">
        <div className="text-sm font-semibold text-dim">Voice mode</div>
        <button onClick={onClose} className="no-drag rounded-xl p-2 text-mute hover:bg-hover hover:text-ink" aria-label="End voice mode">
          <X size={22} />
        </button>
      </div>
      <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-8 px-6 pb-10">
        <button onClick={toggle} className="rounded-full outline-none" aria-label={status || "Voice mode"} disabled={phase === "checking" || phase === "unavailable"}>
          <div style={{ transform: `scale(${1 + (phase === "hearing" ? level * 0.12 : 0)})`, transition: "transform 80ms linear" }}>
            <Bot companion={companion} size={230} mood={mood} />
          </div>
        </button>
        <div className="min-h-[5.5rem] w-full max-w-xl text-center">
          {phase === "unavailable" ? (
            <div className="space-y-4">
              <p className="text-lg text-dim">
                {hasModel() ? `Voice mode uses Grok's voices. Sign in with Grok, or add an xAI API key, in Settings → Model.` : "Connect a model in Settings → Model first."}
              </p>
              <Button
                variant="primary"
                onClick={() => {
                  onClose();
                  setView("settings");
                }}
              >
                <SettingsIcon size={16} /> Open Settings
              </Button>
            </div>
          ) : phase === "error" ? (
            <p className="text-lg text-bad">{error}</p>
          ) : (
            <>
              <div className="text-sm font-semibold text-mute">{status}</div>
              {heard && <p className="mt-3 text-dim">“{heard}”</p>}
              {reply && phase !== "listening" && phase !== "hearing" && <p className="mt-3 line-clamp-4 text-lg leading-snug text-ink">{reply.replace(/[*_#`$]/g, "")}</p>}
            </>
          )}
        </div>
        {phase !== "unavailable" && (
          <button
            onClick={toggle}
            disabled={phase === "checking"}
            className={cx(
              "grid h-16 w-16 place-items-center rounded-full transition-colors",
              phase === "listening" || phase === "hearing" ? "bg-accent text-white" : "bg-hover text-dim hover:text-ink",
            )}
            aria-label={phase === "listening" || phase === "hearing" ? "Pause listening" : "Start listening"}
          >
            {phase === "checking" ? <Spinner size={20} /> : phase === "paused" || phase === "error" ? <MicOff size={24} /> : <Mic size={24} />}
          </button>
        )}
      </div>
    </div>
  );
}

import { useEffect, useState, type ReactNode } from "react";
import { ArrowLeft, Check, LogIn, Loader2, KeyRound } from "lucide-react";
import type { AccountInfo } from "@shared/types";
import { COLORS, SHAPES, TONES, baseLook, companionLine } from "@shared/companions";
import { PROVIDER_PRESETS } from "@shared/defaults";
import { useStore } from "@/lib/store";
import { getJson, sendJson } from "@/lib/api";
import { remember } from "@/lib/memory";
import { Bot, SpeechBubble, type Mood } from "@/components/Bot";
import { Button, ProgressBar, inputCls } from "@/components/ui";
import { Logo } from "@/components/Logo";
import { cx } from "@/lib/util";
import { localProvider, useLocalModels } from "@/features/settings/SettingsView";

type Step = "welcome" | "topic" | "why" | "level" | "daily" | "look" | "tone" | "model" | "ready";
const STEPS: Step[] = ["welcome", "topic", "why", "level", "daily", "look", "tone", "model", "ready"];

const TOPICS = ["Algebra", "Calculus", "Physics", "Chemistry", "Biology", "Python", "Spanish", "Statistics", "AP US History", "Music theory"];
const WHY = [
  { id: "school", label: "For a class I'm taking", note: "studying for a class" },
  { id: "test", label: "A test is coming up", note: "preparing for a test" },
  { id: "career", label: "For my job or career", note: "learning it for their career" },
  { id: "curious", label: "Just curious", note: "learning it out of curiosity" },
  { id: "fun", label: "For fun", note: "learning it for fun" },
];
const LEVELS = [
  { id: "new", label: "I'm new to it", note: "is completely new to" },
  { id: "some", label: "I know a little", note: "knows a little about" },
  { id: "ok", label: "I know the basics well", note: "knows the basics of" },
  { id: "strong", label: "I'm pretty advanced", note: "is fairly advanced in" },
];

/**
 * First launch: a short, friendly setup in the style of Duolingo. The bot asks
 * one question per screen, then a quick tour shows where everything is.
 */
export function Onboarding() {
  const companion = useStore((s) => s.data.settings.settings.companion);
  const mutate = useStore((s) => s.mutate);
  const [step, setStep] = useState<Step>("welcome");
  const [topic, setTopic] = useState("");
  const [why, setWhy] = useState<string | null>(null);
  const [level, setLevel] = useState<string | null>(null);
  const i = STEPS.indexOf(step);
  const next = () => setStep(STEPS[Math.min(STEPS.length - 1, i + 1)]);
  const back = () => setStep(STEPS[Math.max(0, i - 1)]);
  const subject = topic.trim() || "this";

  const finish = () => {
    const t = topic.trim();
    const w = WHY.find((x) => x.id === why);
    const l = LEVELS.find((x) => x.id === level);
    if (t && w) remember(`Is ${w.note}: ${t}`, "you");
    if (t && l) remember(`${l.note.replace(/^\w/, (c) => c.toUpperCase())} ${t}`, "you");
    try {
      if (t) sessionStorage.setItem("axiom.firstGoal", t);
      if (level) sessionStorage.setItem("axiom.firstLevel", level);
    } catch {
      /* ignore */
    }
    useStore.getState().setView("learn");
    mutate(["settings"], (d) => {
      d.settings.settings.onboarded = true;
      d.settings.settings.toured = false;
    });
  };

  const say: Record<Step, { line: ReactNode; mood: Mood }> = {
    welcome: { line: "", mood: "happy" },
    topic: { line: "What do you want to learn first?", mood: "wow" },
    why: { line: `Nice. Why are you learning ${subject}?`, mood: "happy" },
    level: { line: `How much do you already know about ${subject}?`, mood: "think" },
    daily: { line: "What's your daily goal?", mood: "wow" },
    look: { line: "Make me yours. You can change everything later.", mood: "happy" },
    tone: { line: `${companionLine(companion, "start")} How should I talk to you?`, mood: "talk" },
    model: { line: "Last step: connect a brain. Your own Grok account works great.", mood: "think" },
    ready: { line: "", mood: "happy" },
  };

  const canGo = step === "topic" ? true : step === "why" ? !!why : step === "level" ? !!level : true;

  return (
    <div className="flex h-full flex-col bg-black">
      <div className="drag flex h-[max(64px,var(--titlebar-h))] shrink-0 items-center gap-4 pl-5 pr-[max(20px,var(--titlebar-right))]">
        {i > 0 && step !== "ready" ? (
          <button onClick={back} className="no-drag rounded-xl p-2 text-mute hover:bg-hover hover:text-ink" aria-label="Back">
            <ArrowLeft size={22} />
          </button>
        ) : (
          <Logo size={26} />
        )}
        {i > 0 && step !== "ready" && <ProgressBar value={i / (STEPS.length - 2)} className="no-drag max-w-xl flex-1" height={14} />}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto flex min-h-full w-full max-w-2xl flex-col px-6 pb-10">
          {step === "welcome" && (
            <div className="flex flex-1 flex-col items-center justify-center text-center animate-rise">
              <Bot companion={companion} size={150} mood="happy" />
              <h1 className="mt-8 text-4xl font-extrabold tracking-tight sm:text-5xl">Hi, I'm {companion.name}!</h1>
              <p className="mt-4 max-w-md text-lg text-dim">I'll help you learn anything, a few minutes a day. I build your path, teach the way that works for you, and make it stick.</p>
              <Button variant="primary" size="xl" className="mt-10 w-full max-w-xs" onClick={next}>
                Get started
              </Button>
            </div>
          )}

          {step === "ready" && (
            <div className="flex flex-1 flex-col items-center justify-center text-center animate-rise">
              <Bot companion={companion} size={150} mood="happy" />
              <h1 className="mt-8 text-4xl font-extrabold tracking-tight">You're all set!</h1>
              <p className="mt-4 max-w-md text-lg text-dim">
                {topic.trim() ? `Next, I'll build your ${topic.trim()} path, one bite-sized lesson at a time.` : "Next, pick something to learn and I'll build your path."} First, a quick look around.
              </p>
              <Button variant="good" size="xl" className="mt-10 w-full max-w-xs" onClick={finish}>
                Let's go
              </Button>
            </div>
          )}

          {step !== "welcome" && step !== "ready" && (
            <div className="flex flex-1 flex-col pt-6 animate-rise" key={step}>
              <div className="flex items-center gap-4">
                <Bot companion={companion} size={84} mood={say[step].mood} />
                <SpeechBubble>{say[step].line}</SpeechBubble>
              </div>

              <div className="mt-8">
                {step === "topic" && (
                  <div className="space-y-5">
                    <input
                      autoFocus
                      className={cx(inputCls, "h-14 text-lg")}
                      placeholder="A class, an exam, a skill, anything"
                      value={topic}
                      maxLength={120}
                      onChange={(e) => setTopic(e.target.value)}
                      onKeyDown={(e) => e.key === "Enter" && next()}
                      aria-label="What do you want to learn?"
                    />
                    <div className="flex flex-wrap gap-2">
                      {TOPICS.map((t) => (
                        <button
                          key={t}
                          onClick={() => setTopic(t)}
                          className={cx("rounded-2xl border-2 px-3.5 py-2 text-sm font-bold transition-colors", topic === t ? "border-accent bg-accent/10 text-ink" : "border-line text-dim hover:bg-hover")}
                        >
                          {t}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {step === "why" && <Options value={why} onChange={setWhy} options={WHY} />}
                {step === "level" && <Options value={level} onChange={setLevel} options={LEVELS} />}
                {step === "daily" && <DailyStep />}
                {step === "look" && <LookStep />}
                {step === "tone" && <ToneStep />}
                {step === "model" && <ModelStep onDone={next} />}
              </div>

              {step !== "model" && (
                <div className="mt-auto space-y-3 pt-8">
                  <Button variant="good" size="xl" block onClick={next} disabled={!canGo}>
                    Continue
                  </Button>
                  {step === "topic" && !topic.trim() && <div className="text-center text-sm text-mute">Not sure yet? Continue, and pick later.</div>}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function Options({ value, onChange, options }: { value: string | null; onChange: (v: string) => void; options: { id: string; label: string }[] }) {
  return (
    <div className="overflow-hidden rounded-3xl border-2 border-line">
      {options.map((o) => (
        <button
          key={o.id}
          onClick={() => onChange(o.id)}
          className={cx("flex w-full items-center justify-between border-b border-line px-5 py-4 text-left font-bold last:border-0", value === o.id ? "bg-accent/15 text-ink" : "text-dim hover:bg-hover")}
        >
          {o.label}
          {value === o.id && <Check size={18} className="text-accent-2" />}
        </button>
      ))}
    </div>
  );
}

function DailyStep() {
  const xp = useStore((s) => s.data.settings.settings.dailyGoalXp);
  const mutate = useStore((s) => s.mutate);
  const options = [
    { xp: 10, label: "Casual", time: "5 min / day" },
    { xp: 20, label: "Regular", time: "10 min / day" },
    { xp: 30, label: "Serious", time: "15 min / day" },
    { xp: 50, label: "Intense", time: "20+ min / day" },
  ];
  return (
    <div className="overflow-hidden rounded-3xl border-2 border-line">
      {options.map((o) => (
        <button
          key={o.xp}
          onClick={() => mutate(["settings"], (d) => void (d.settings.settings.dailyGoalXp = o.xp))}
          className={cx("flex w-full items-center justify-between border-b border-line px-5 py-4 text-left last:border-0", xp === o.xp ? "bg-accent/15" : "hover:bg-hover")}
        >
          <span className="font-bold">{o.time}</span>
          <span className={cx("font-semibold", xp === o.xp ? "text-accent-2" : "text-mute")}>{o.label}</span>
        </button>
      ))}
    </div>
  );
}

/** Name, body shape and color. The full customizer lives on the My bot page. */
function LookStep() {
  const companion = useStore((s) => s.data.settings.settings.companion);
  const mutate = useStore((s) => s.mutate);
  const update = (patch: Partial<typeof companion>) => mutate(["settings"], (d) => void (d.settings.settings.companion = { ...d.settings.settings.companion, ...patch }));
  return (
    <div className="space-y-8">
      <div className="flex justify-center">
        <Bot companion={companion} size={150} mood="happy" interactive />
      </div>
      <label className="block">
        <div className="mb-1.5 text-sm font-semibold">Name</div>
        <input className={inputCls} value={companion.name} maxLength={24} onChange={(e) => update({ name: e.target.value })} onBlur={() => !companion.name.trim() && update({ name: "Nova" })} />
      </label>
      <div>
        <div className="mb-3 text-sm font-semibold">Shape</div>
        <div className="grid grid-cols-3 gap-y-4 sm:grid-cols-6">
          {SHAPES.map((s) => {
            const on = companion.shape === s.id;
            return (
              <button
                key={s.id}
                aria-pressed={on}
                onClick={() => update({ shape: s.id, look: { ...baseLook(s.id), screen: companion.look.screen, eyes: companion.look.eyes, trim: companion.look.trim } })}
                className="group flex flex-col items-center gap-1.5"
              >
                <span className={cx("transition-transform", on ? "scale-110" : "opacity-70 group-hover:opacity-100")}>
                  <Bot companion={{ color: companion.color, shape: s.id, look: baseLook(s.id) }} size={54} float={false} />
                </span>
                <span className={cx("text-xs font-bold", on ? "text-ink" : "text-mute")}>{s.label}</span>
              </button>
            );
          })}
        </div>
      </div>
      <div>
        <div className="mb-3 text-sm font-semibold">Color</div>
        <div className="flex flex-wrap gap-2.5">
          {COLORS.map((c) => (
            <button key={c} onClick={() => update({ color: c })} aria-label={c} aria-pressed={companion.color === c} className="grid h-10 w-10 place-items-center rounded-full transition-transform hover:scale-110" style={{ background: c }}>
              {companion.color === c && <Check size={17} strokeWidth={3} className={c === "#f5f5f5" || c === "#ffc800" ? "text-black" : "text-white"} />}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

function ToneStep() {
  const companion = useStore((s) => s.data.settings.settings.companion);
  const mutate = useStore((s) => s.mutate);
  return (
    <div className="grid grid-cols-2 gap-3">
      {TONES.filter((t) => t.id !== "custom").map((t) => {
        const on = companion.tone === t.id;
        return (
          <button
            key={t.id}
            onClick={() => mutate(["settings"], (d) => void (d.settings.settings.companion.tone = t.id))}
            className={cx("rounded-3xl border-2 px-4 py-4 text-left", on ? "border-accent bg-accent/10" : "border-line hover:bg-hover")}
          >
            <div className="flex items-center font-bold">
              {t.label}
              {on && <Check size={16} className="ml-auto text-accent-2" />}
            </div>
            <div className="mt-0.5 text-sm text-mute">{t.blurb}</div>
          </button>
        );
      })}
    </div>
  );
}

function ModelStep({ onDone }: { onDone: () => void }) {
  const mutate = useStore((s) => s.mutate);
  const [accounts, setAccounts] = useState<AccountInfo[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [key, setKey] = useState("");
  const [mode, setMode] = useState<"account" | "key">("account");

  useEffect(() => {
    getJson<{ accounts: AccountInfo[] }>("/api/accounts")
      .then((r) => setAccounts(r.accounts))
      .catch(() => setAccounts([]));
  }, []);
  const grok = accounts?.find((a) => a.id === "grok");
  const local = useLocalModels();
  const signedIn = accounts?.filter((a) => a.signedIn) ?? [];

  const use = (id: string) => {
    const preset = PROVIDER_PRESETS.find((p) => p.baseUrl === `account://${id}`)!;
    const a = accounts?.find((x) => x.id === id);
    const m = a?.defaultModel || (a?.models?.[0] ? (typeof a.models[0] === "string" ? a.models[0] : a.models[0].id) : preset.model);
    mutate(["settings"], (d) => void (d.settings.settings.provider = { ...preset, apiKey: "", model: m, fastModel: a?.fastModel && a.fastModel !== m ? a.fastModel : "" }));
    onDone();
  };

  const signInGrok = async () => {
    setBusy(true);
    try {
      await sendJson("/api/accounts", "POST", { action: "sign_in", account: "grok" });
      for (let i = 0; i < 40; i++) {
        await new Promise((r) => setTimeout(r, 3000));
        const r = await getJson<{ accounts: AccountInfo[] }>("/api/accounts?refresh=1");
        setAccounts(r.accounts);
        if (r.accounts.find((a) => a.id === "grok")?.signedIn) break;
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-3">
      {signedIn.map((a) => (
        <Button key={a.id} variant="primary" size="xl" block onClick={() => use(a.id)}>
          <Check size={18} /> Use {a.name ?? a.label ?? a.id}
          {a.who ? ` (${a.who})` : ""}
        </Button>
      ))}
      {(local.servers ?? [])
        .filter((sv) => sv.models.length)
        .map((sv) => (
          <Button
            key={sv.id}
            variant="soft"
            size="xl"
            block
            onClick={() => {
              mutate(["settings"], (d) => void (d.settings.settings.provider = localProvider(sv, sv.models[0])));
              onDone();
            }}
          >
            Use {sv.models[0]} on {sv.label} (offline)
          </Button>
        ))}
      {!accounts && (
        <div className="flex items-center justify-center gap-2 py-3 text-sm text-mute">
          <Loader2 size={16} className="animate-spin" /> Checking for AI accounts on this computer…
        </div>
      )}
      {!grok?.signedIn && mode === "account" && (
        <Button variant={signedIn.length ? "soft" : "primary"} size="xl" block onClick={() => void signInGrok()} disabled={busy || !accounts}>
          {busy ? <Loader2 className="animate-spin" size={18} /> : <LogIn size={18} />} {busy ? "Finish signing in, in your browser…" : "Sign in with Grok"}
        </Button>
      )}
      {mode === "key" ? (
        <div className="space-y-3 rounded-3xl border border-line bg-card p-5">
          <div className="font-bold">xAI API key</div>
          <input className={inputCls} type="password" placeholder="xai-…" value={key} onChange={(e) => setKey(e.target.value.trim())} autoComplete="off" />
          <Button
            variant="primary"
            block
            disabled={!key}
            onClick={() => {
              const p = PROVIDER_PRESETS.find((x) => x.id === "xai")!;
              mutate(["settings"], (d) => void (d.settings.settings.provider = { ...p, apiKey: key }));
              onDone();
            }}
          >
            Save and continue
          </Button>
          <div className="text-xs text-mute">Other providers (OpenAI, Claude, Gemini, local models) are in Settings → Model.</div>
        </div>
      ) : (
        <Button variant="ghost" block onClick={() => setMode("key")}>
          <KeyRound size={16} /> Use an API key instead
        </Button>
      )}
      <div className="pt-6 text-center">
        <button onClick={onDone} className="text-sm font-semibold text-mute hover:text-ink">
          Skip for now
        </button>
      </div>
    </div>
  );
}

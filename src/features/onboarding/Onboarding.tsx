import { useEffect, useState } from "react";
import { ArrowLeft, Check, LogIn, Loader2, KeyRound } from "lucide-react";
import type { AccountInfo } from "@shared/types";
import { COMPANIONS, TONES, companionFromPreset, companionLine } from "@shared/companions";
import { PROVIDER_PRESETS } from "@shared/defaults";
import { useStore } from "@/lib/store";
import { getJson, sendJson } from "@/lib/api";
import { Bot, SpeechBubble } from "@/components/Bot";
import { Button, ProgressBar, inputCls } from "@/components/ui";
import { Logo } from "@/components/Logo";
import { cx } from "@/lib/util";
import { localProvider, useLocalModels } from "@/features/settings/SettingsView";

type Step = "welcome" | "bot" | "tone" | "goal" | "model";
const STEPS: Step[] = ["welcome", "bot", "tone", "goal", "model"];

export function Onboarding() {
  const companion = useStore((s) => s.data.settings.settings.companion);
  const mutate = useStore((s) => s.mutate);
  const [step, setStep] = useState<Step>("welcome");
  const i = STEPS.indexOf(step);
  const next = () => setStep(STEPS[Math.min(STEPS.length - 1, i + 1)]);
  const back = () => setStep(STEPS[Math.max(0, i - 1)]);
  const finish = () =>
    mutate(["settings"], (d) => {
      d.settings.settings.onboarded = true;
    });

  return (
    <div className="flex h-full flex-col bg-black">
      <div className="drag flex h-[max(64px,var(--titlebar-h))] shrink-0 items-center gap-4 pl-5 pr-[max(20px,var(--titlebar-right))]">
        {i > 0 ? (
          <button onClick={back} className="no-drag rounded-xl p-2 text-mute hover:bg-hover hover:text-ink" aria-label="Back">
            <ArrowLeft size={22} />
          </button>
        ) : (
          <Logo size={26} />
        )}
        {i > 0 && <ProgressBar value={i / (STEPS.length - 1)} className="no-drag max-w-xl flex-1" height={14} />}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto flex min-h-full w-full max-w-2xl flex-col px-6 pb-10">
          {step === "welcome" && (
            <div className="flex flex-1 flex-col items-center justify-center text-center animate-rise">
              <Bot companion={companion} size={140} mood="happy" />
              <h1 className="mt-8 text-5xl font-extrabold tracking-tight">axiom</h1>
              <p className="mt-3 max-w-md text-lg text-dim">Learn anything, one bite-sized step at a time. Axiom builds your path, teaches the way that works for you, and makes it stick.</p>
              <Button variant="primary" size="xl" className="mt-10 w-full max-w-xs" onClick={next}>
                Get started
              </Button>
            </div>
          )}
          {step === "bot" && (
            <div className="flex flex-1 flex-col pt-6 animate-rise">
              <div className="flex items-center gap-4">
                <Bot companion={companion} size={80} mood="happy" />
                <SpeechBubble>Pick your learning buddy. You can change everything later.</SpeechBubble>
              </div>
              <div className="mt-8 grid grid-cols-2 gap-3 sm:grid-cols-3">
                {COMPANIONS.map((p) => {
                  const on = companion.persona === p.id;
                  return (
                    <button
                      key={p.id}
                      onClick={() => mutate(["settings"], (d) => void (d.settings.settings.companion = companionFromPreset(p.id, d.settings.settings.companion)))}
                      className={cx("flex flex-col items-center rounded-3xl border-2 px-3 py-5 text-center", on ? "border-accent bg-accent/10" : "border-line bg-card hover:bg-card-2")}
                    >
                      <Bot companion={p} size={70} float={false} mood={on ? "happy" : "idle"} />
                      <div className="mt-3 font-bold">{p.name}</div>
                      <div className="text-xs leading-snug text-mute">{p.tagline}</div>
                    </button>
                  );
                })}
              </div>
              <div className="mt-auto pt-8">
                <Button variant="good" size="xl" block onClick={next}>
                  Continue
                </Button>
              </div>
            </div>
          )}
          {step === "tone" && (
            <div className="flex flex-1 flex-col pt-6 animate-rise">
              <div className="flex items-center gap-4">
                <Bot companion={companion} size={80} mood="talk" />
                <SpeechBubble>{companionLine(companion, "start")} How should I talk to you?</SpeechBubble>
              </div>
              <div className="mt-8 grid grid-cols-2 gap-3">
                {TONES.filter((t) => t.id !== "custom").map((t) => {
                  const on = companion.tone === t.id;
                  return (
                    <button
                      key={t.id}
                      onClick={() => mutate(["settings"], (d) => void (d.settings.settings.companion.tone = t.id))}
                      className={cx("rounded-3xl border-2 px-4 py-4 text-left", on ? "border-accent bg-accent/10" : "border-line bg-card hover:bg-card-2")}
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
              <div className="mt-auto pt-8">
                <Button variant="good" size="xl" block onClick={next}>
                  Continue
                </Button>
              </div>
            </div>
          )}
          {step === "goal" && <GoalStep onNext={next} />}
          {step === "model" && <ModelStep onDone={finish} />}
        </div>
      </div>
    </div>
  );
}

function GoalStep({ onNext }: { onNext: () => void }) {
  const companion = useStore((s) => s.data.settings.settings.companion);
  const xp = useStore((s) => s.data.settings.settings.dailyGoalXp);
  const mutate = useStore((s) => s.mutate);
  const options = [
    { xp: 10, label: "Casual", time: "5 min / day" },
    { xp: 20, label: "Regular", time: "10 min / day" },
    { xp: 30, label: "Serious", time: "15 min / day" },
    { xp: 50, label: "Intense", time: "20+ min / day" },
  ];
  return (
    <div className="flex flex-1 flex-col pt-6 animate-rise">
      <div className="flex items-center gap-4">
        <Bot companion={companion} size={80} mood="wow" />
        <SpeechBubble>What's your daily goal?</SpeechBubble>
      </div>
      <div className="mt-8 overflow-hidden rounded-3xl border-2 border-line">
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
      <div className="mt-auto pt-8">
        <Button variant="good" size="xl" block onClick={onNext}>
          Continue
        </Button>
      </div>
    </div>
  );
}

function ModelStep({ onDone }: { onDone: () => void }) {
  const companion = useStore((s) => s.data.settings.settings.companion);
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
    <div className="flex flex-1 flex-col pt-6 animate-rise">
      <div className="flex items-center gap-4">
        <Bot companion={companion} size={80} mood="think" />
        <SpeechBubble>Last step: connect a brain. Your own Grok account works great.</SpeechBubble>
      </div>
      <div className="mt-8 space-y-3">
        {signedIn.map((a) => (
          <Button key={a.id} variant="primary" size="xl" block onClick={() => use(a.id)}>
            <Check size={18} /> Use {a.name ?? a.label ?? a.id}
            {a.who ? ` (${a.who})` : ""}
          </Button>
        ))}
        {(local.servers ?? []).filter((sv) => sv.models.length).map((sv) => (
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
              Save and start
            </Button>
            <div className="text-xs text-mute">Other providers (OpenAI, Claude, Gemini, local models) are in Settings → Model.</div>
          </div>
        ) : (
          <Button variant="ghost" block onClick={() => setMode("key")}>
            <KeyRound size={16} /> Use an API key instead
          </Button>
        )}
      </div>
      <div className="mt-auto pt-8 text-center">
        <button onClick={onDone} className="text-sm font-semibold text-mute hover:text-ink">
          Skip for now
        </button>
      </div>
    </div>
  );
}

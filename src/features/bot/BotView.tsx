import { useEffect, useRef, useState } from "react";
import { Check, RotateCcw, Sparkles, Wand2, Square, Brain, X, Plus } from "lucide-react";
import { forget, memories, remember } from "@/lib/memory";
import type { Companion, CompanionTraits } from "@shared/types";
import { COLORS, COMPANIONS, SHAPES, TONES, companionFromPreset, companionLine, toneById } from "@shared/companions";
import { useStore } from "@/lib/store";
import { ask, errorText, hasModel, learnerContext, prompt } from "@/lib/ai";
import { Bot, SpeechBubble, type Mood } from "@/components/Bot";
import { Button, Card, Field, Switch, inputCls } from "@/components/ui";
import { Markdown } from "@/components/Markdown";
import { cx } from "@/lib/util";

const TRAITS: { key: keyof CompanionTraits; label: string; low: string; high: string }[] = [
  { key: "humor", label: "Humor", low: "Serious", high: "Hilarious" },
  { key: "warmth", label: "Warmth", low: "Neutral", high: "Super warm" },
  { key: "brevity", label: "Length", low: "Thorough", high: "Brief" },
  { key: "challenge", label: "Challenge", low: "Gentle", high: "Demanding" },
  { key: "formality", label: "Formality", low: "Casual", high: "Formal" },
];

const MOODS: Mood[] = ["idle", "happy", "think", "wow", "idle", "talk"];

export function BotView() {
  const companion = useStore((s) => s.data.settings.settings.companion);
  const mutate = useStore((s) => s.mutate);
  const [mood, setMood] = useState<Mood>("happy");
  const [sample, setSample] = useState(() => companionLine(companion, "correct"));
  const [preview, setPreview] = useState<{ text: string; busy: boolean; error?: string } | null>(null);
  const ac = useRef<AbortController | null>(null);

  const update = (patch: Partial<Companion>) =>
    mutate(["settings"], (d) => {
      d.settings.settings.companion = { ...d.settings.settings.companion, ...patch };
    });

  useEffect(() => {
    let i = 0;
    const t = setInterval(() => setMood(MOODS[++i % MOODS.length]), 2200);
    return () => clearInterval(t);
  }, []);
  useEffect(() => {
    setSample(companionLine(companion, (["correct", "wrong", "streak", "start"] as const)[Math.floor(Math.random() * 4)]));
    setPreview(null);
  }, [companion.tone, companion.emoji, companion.persona]); // eslint-disable-line react-hooks/exhaustive-deps

  const runPreview = async () => {
    if (!hasModel()) {
      setPreview({ text: "", busy: false, error: "Connect a model in Settings to hear the real thing." });
      return;
    }
    ac.current?.abort();
    ac.current = new AbortController();
    setPreview({ text: "", busy: true });
    try {
      const { text } = await ask({
        system: `${prompt("tutor")}\n\n${learnerContext()}`,
        messages: [{ role: "user", content: "Introduce yourself in one short line, then explain in two or three sentences why any nonzero number to the power 0 equals 1. End with one quick check question in bold." }],
        signal: ac.current.signal,
        onDelta: (_t, full) => setPreview({ text: full, busy: true }),
      });
      setPreview({ text, busy: false });
    } catch (e) {
      setPreview({ text: "", busy: false, error: errorText(e) });
    }
  };

  const tone = toneById(companion.tone);
  const preset = COMPANIONS.find((c) => c.id === companion.persona);

  return (
    <div className="h-full overflow-y-auto glow-top">
      <div className="mx-auto grid w-full max-w-6xl gap-6 px-6 pb-16 pt-6 lg:grid-cols-[360px_1fr]">
        {/* Live preview */}
        <div className="lg:sticky lg:top-6 lg:self-start">
          <Card className="overflow-hidden">
            <div className="relative flex flex-col items-center px-6 pb-6 pt-10" style={{ background: `radial-gradient(260px 200px at 50% 35%, ${companion.color}33, transparent 70%)` }}>
              <Bot companion={companion} mood={preview?.busy ? "talk" : mood} size={150} />
              <div className="mt-5 text-3xl font-extrabold tracking-tight">{companion.name}</div>
              <div className="mt-1 text-sm text-dim">
                {tone.label} vibe{preset ? ` · ${preset.tagline}` : ""}
              </div>
              <SpeechBubble side="bottom" className="mt-5 w-full text-center">
                {sample}
              </SpeechBubble>
            </div>
            <div className="border-t border-line-soft p-5">
              {preview && (
                <div className="mb-4 max-h-80 overflow-y-auto rounded-2xl border border-line bg-black/40 p-4 text-[15px]">
                  {preview.error ? <div className="text-bad">{preview.error}</div> : preview.text ? <Markdown text={preview.text} /> : <span className="text-mute">Thinking…</span>}
                </div>
              )}
              <div className="flex gap-2">
                <Button variant="accent" block onClick={() => void runPreview()} disabled={preview?.busy}>
                  <Wand2 size={16} /> {preview ? "Preview again" : "Hear it explain something"}
                </Button>
                {preview?.busy && (
                  <Button variant="soft" onClick={() => ac.current?.abort()} aria-label="Stop">
                    <Square size={14} />
                  </Button>
                )}
              </div>
              <div className="mt-3 text-center text-xs text-mute">Your bot's voice is used in lessons, chat and feedback. Teaching accuracy never changes.</div>
            </div>
          </Card>
        </div>

        {/* Editor */}
        <div className="min-w-0 space-y-8">
          <section>
            <h2 className="mb-3 text-lg font-bold">Pick a companion</h2>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              {COMPANIONS.map((p) => {
                const on = companion.persona === p.id;
                return (
                  <button
                    key={p.id}
                    onClick={() => update(companionFromPreset(p.id, companion))}
                    className={cx("relative flex flex-col items-center rounded-3xl border-2 px-3 pb-4 pt-5 text-center transition-colors", on ? "border-accent bg-accent/10" : "border-line bg-card hover:bg-card-2")}
                  >
                    {on && <Check size={16} className="absolute right-3 top-3 text-accent-2" />}
                    <Bot companion={p} size={64} float={false} mood={on ? "happy" : "idle"} />
                    <div className="mt-3 font-bold">{p.name}</div>
                    <div className="text-xs leading-snug text-mute">{p.tagline}</div>
                  </button>
                );
              })}
            </div>
          </section>

          <section className="grid gap-5 sm:grid-cols-2">
            <Field label="Name">
              <input className={inputCls} value={companion.name} maxLength={24} onChange={(e) => update({ name: e.target.value || "Bot", persona: "custom" })} />
            </Field>
            <Field label="Catchphrase" hint="Optional. Used now and then.">
              <input className={inputCls} value={companion.catchphrase} maxLength={80} placeholder="e.g. To the moon!" onChange={(e) => update({ catchphrase: e.target.value })} />
            </Field>
            <Field label="Color">
              <div className="flex flex-wrap gap-1.5">
                {COLORS.map((c) => (
                  <button
                    key={c}
                    onClick={() => update({ color: c, persona: "custom" })}
                    aria-label={`Color ${c}`}
                    className={cx("h-8 w-8 rounded-full border-2 transition-transform hover:scale-110", companion.color === c ? "border-white" : "border-transparent")}
                    style={{ background: c }}
                  />
                ))}
              </div>
            </Field>
            <Field label="Shape">
              <div className="flex flex-wrap gap-2">
                {SHAPES.map((s) => (
                  <button
                    key={s.id}
                    onClick={() => update({ shape: s.id, persona: "custom" })}
                    className={cx("rounded-2xl border-2 p-1.5", companion.shape === s.id ? "border-accent bg-accent/10" : "border-line hover:bg-hover")}
                    title={s.label}
                    aria-label={s.label}
                  >
                    <Bot companion={{ color: companion.color, shape: s.id }} size={34} float={false} />
                  </button>
                ))}
              </div>
            </Field>
          </section>

          <section>
            <h2 className="mb-1 text-lg font-bold">Choose a vibe</h2>
            <p className="mb-3 text-sm text-dim">How {companion.name} talks to you. Pick one, or write your own.</p>
            <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
              {TONES.map((t) => {
                const on = companion.tone === t.id;
                return (
                  <button
                    key={t.id}
                    onClick={() => update({ tone: t.id })}
                    className={cx("rounded-3xl border-2 px-4 py-3.5 text-left transition-colors", on ? "border-accent bg-accent/10" : "border-line bg-card hover:bg-card-2")}
                  >
                    <div className="flex items-center gap-2 font-bold">
                      {t.id === "custom" ? <Sparkles size={15} className="text-accent-2" /> : null}
                      {t.label}
                      {on && <Check size={15} className="ml-auto text-accent-2" />}
                    </div>
                    <div className="mt-0.5 text-[13px] leading-snug text-mute">{t.blurb}</div>
                  </button>
                );
              })}
            </div>
            <div className="mt-4">
              <Field
                label={companion.tone === "custom" ? "Your custom tone" : "Extra instructions (optional)"}
                hint={companion.tone === "custom" ? "Describe exactly how it should talk. Example: a laid-back surfer who explains physics with waves and never uses jargon without defining it." : "Added on top of the vibe. Example: use soccer examples, I play striker."}
              >
                <textarea
                  className={cx(inputCls, "min-h-[100px] resize-y")}
                  value={companion.customTone}
                  maxLength={2000}
                  placeholder={companion.tone === "custom" ? "Talk like…" : "Anything else?"}
                  onChange={(e) => update({ customTone: e.target.value })}
                />
              </Field>
            </div>
          </section>

          <MemorySection name={companion.name} />

          <section>
            <h2 className="mb-3 text-lg font-bold">Fine-tune</h2>
            <Card className="space-y-5 p-5">
              {TRAITS.map((t) => (
                <div key={t.key}>
                  <div className="mb-1.5 flex items-center justify-between text-sm">
                    <span className="font-semibold">{t.label}</span>
                    <span className="text-mute">
                      {t.low} ↔ {t.high}
                    </span>
                  </div>
                  <input type="range" min={0} max={100} step={1} className="w-full" value={companion.traits[t.key]} onChange={(e) => update({ traits: { ...companion.traits, [t.key]: Number(e.target.value) } })} aria-label={t.label} />
                </div>
              ))}
              <div className="flex items-center justify-between border-t border-line-soft pt-4">
                <div>
                  <div className="font-semibold">Emoji</div>
                  <div className="text-sm text-mute">Let {companion.name} use emoji.</div>
                </div>
                <Switch checked={companion.emoji} onChange={(v) => update({ emoji: v })} label="Emoji" />
              </div>
            </Card>
            {preset && (
              <Button variant="ghost" className="mt-3" onClick={() => update(companionFromPreset(preset.id))}>
                <RotateCcw size={15} /> Reset {preset.name} to default
              </Button>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}

function MemorySection({ name }: { name: string }) {
  const learner = useStore((s) => s.data.model.learner);
  const list = memories(learner);
  const [text, setText] = useState("");
  const add = () => {
    if (!text.trim()) return;
    remember(text, "you");
    setText("");
  };
  return (
    <section>
      <h2 className="mb-1 flex items-center gap-2 text-lg font-bold">
        <Brain size={18} className="text-accent-2" /> What {name} remembers about you
      </h2>
      <p className="mb-3 text-sm text-dim">{name} picks these up as you chat and uses them to make lessons about things you care about. Delete anything, anytime.</p>
      <Card className="p-3">
        {list.length ? (
          <ul className="divide-y divide-line-soft">
            {list
              .slice()
              .reverse()
              .map((m) => (
                <li key={m.id} className="group flex items-start gap-3 px-2 py-2.5">
                  <span className="min-w-0 flex-1 break-words text-[15px]">{m.text}</span>
                  <button onClick={() => forget(m.id)} className="shrink-0 rounded-lg p-1 text-mute hover:bg-hover hover:text-bad" aria-label={`Forget: ${m.text}`} title="Forget this">
                    <X size={15} />
                  </button>
                </li>
              ))}
          </ul>
        ) : (
          <div className="px-2 py-3 text-sm text-mute">Nothing yet. Tell {name} about yourself in chat, or add something here.</div>
        )}
        <div className="mt-2 flex gap-2 border-t border-line-soft px-1 pt-3">
          <input
            className={cx(inputCls, "h-10 py-0 text-sm")}
            placeholder="e.g. I'm in 11th grade and I love rockets"
            value={text}
            maxLength={200}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && add()}
            aria-label="Add something to remember"
          />
          <Button size="sm" className="h-10" onClick={add} disabled={!text.trim()}>
            <Plus size={15} /> Add
          </Button>
        </div>
      </Card>
    </section>
  );
}

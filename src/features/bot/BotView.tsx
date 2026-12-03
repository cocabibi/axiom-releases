import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { Check, Plus, RotateCcw, Wand2, Square, X, Volume2, AudioLines } from "lucide-react";
import { forget, memories, remember } from "@/lib/memory";
import type { Companion, CompanionLook, CompanionTraits, ItemFit, ItemSlot } from "@shared/types";
import {
  EXTRA_ITEMS,
  FACE_ITEMS,
  FIT_LIMITS,
  HEAD_ITEMS,
  PART_COLORS,
  SCALE_MAX,
  SCALE_MIN,
  SHAPES,
  TONES,
  VOICES,
  accessoryColor,
  baseLook,
  companionLine,
  companionPreset,
  defaultFit,
  isDefaultFit,
  presetLook,
  toneById,
  type Accessory,
} from "@shared/companions";
import { useStore } from "@/lib/store";
import { getJson } from "@/lib/api";
import { ask, errorText, hasModel, learnerContext, prompt } from "@/lib/ai";
import { checkVoice, say, speaker, stopVoice, systemVoices, useVoice } from "@/lib/voice";
import { Bot, type Mood } from "@/components/Bot";
import { Switch } from "@/components/ui";
import { Markdown } from "@/components/Markdown";
import { cx } from "@/lib/util";

const TRAITS: { key: keyof CompanionTraits; label: string; low: string; high: string }[] = [
  { key: "humor", label: "Humor", low: "Serious", high: "Hilarious" },
  { key: "warmth", label: "Warmth", low: "Neutral", high: "Super warm" },
  { key: "brevity", label: "Length", low: "Thorough", high: "Brief" },
  { key: "challenge", label: "Challenge", low: "Gentle", high: "Demanding" },
  { key: "formality", label: "Formality", low: "Casual", high: "Formal" },
];

const MOODS: Mood[] = ["idle", "happy", "idle", "think", "wow", "idle", "talk"];

type Tab = "body" | "colors" | "wear" | "voice" | "personality";
const TABS: { id: Tab; label: string }[] = [
  { id: "body", label: "Body" },
  { id: "colors", label: "Colors" },
  { id: "wear", label: "Wear" },
  { id: "voice", label: "Voice" },
  { id: "personality", label: "Personality" },
];

type Update = (patch: Partial<Companion>) => void;

export function BotView() {
  const companion = useStore((s) => s.data.settings.settings.companion);
  const mutate = useStore((s) => s.mutate);
  const [tab, setTab] = useState<Tab>(() => (sessionStorage.getItem("axiom.botTab") as Tab) || "body");
  const update: Update = (patch) =>
    mutate(["settings"], (d) => {
      d.settings.settings.companion = { ...d.settings.settings.companion, ...patch };
    });
  const pick = (t: Tab) => {
    setTab(t);
    try {
      sessionStorage.setItem("axiom.botTab", t);
    } catch {
      /* ignore */
    }
  };

  return (
    <div className="flex h-full min-h-0 flex-col max-lg:overflow-y-auto lg:flex-row">
      <Stage companion={companion} />
      <div className="min-w-0 flex-1 lg:min-h-0 lg:overflow-y-auto">
        <div className="mx-auto w-full max-w-2xl px-6 pb-20 pt-4 lg:pt-10">
          <nav className="mb-8 flex flex-wrap gap-x-6 gap-y-2" role="tablist" aria-label="Customize">
            {TABS.map((t) => (
              <button
                key={t.id}
                role="tab"
                aria-selected={tab === t.id}
                onClick={() => pick(t.id)}
                className={cx("relative pb-1.5 text-[15px] font-bold transition-colors", tab === t.id ? "text-ink" : "text-mute hover:text-dim")}
              >
                {t.label}
                <span className={cx("absolute inset-x-0 -bottom-0.5 h-0.5 rounded-full transition-opacity", tab === t.id ? "bg-accent opacity-100" : "opacity-0")} />
              </button>
            ))}
          </nav>
          {tab === "body" && <BodyTab companion={companion} update={update} />}
          {tab === "colors" && <ColorsTab companion={companion} update={update} />}
          {tab === "wear" && <WearTab companion={companion} update={update} />}
          {tab === "voice" && <VoiceTab companion={companion} update={update} />}
          {tab === "personality" && <PersonalityTab companion={companion} update={update} />}
        </div>
      </div>
    </div>
  );
}

/** The bot itself, on the page background, left of centre. */
function Stage({ companion }: { companion: Companion }) {
  const [mood, setMood] = useState<Mood>("happy");
  const [sample, setSample] = useState(() => companionLine(companion, "correct"));
  const [preview, setPreview] = useState<{ text: string; busy: boolean; error?: string } | null>(null);
  const speaking = useVoice((s) => s.speaking);
  const ac = useRef<AbortController | null>(null);
  const tone = toneById(companion.tone);

  useEffect(() => {
    let i = 0;
    const t = setInterval(() => setMood(MOODS[++i % MOODS.length]), 2400);
    return () => clearInterval(t);
  }, []);
  useEffect(() => {
    setSample(companionLine(companion, (["correct", "wrong", "streak", "start"] as const)[Math.floor(Math.random() * 4)]));
    setPreview(null);
  }, [companion.tone, companion.emoji]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => ac.current?.abort(), []);

  const runPreview = async () => {
    if (!hasModel()) {
      setPreview({ text: "", busy: false, error: "Connect a model in Settings to hear the real thing." });
      return;
    }
    ac.current?.abort();
    ac.current = new AbortController();
    setPreview({ text: "", busy: true });
    const voiceOn = useStore.getState().data.settings.settings.voice?.engine !== "off";
    const talk = voiceOn ? speaker() : null;
    let said = 0;
    try {
      const { text } = await ask({
        system: `${prompt("tutor")}\n\n${learnerContext()}`,
        messages: [{ role: "user", content: "Introduce yourself in one short line, then explain in two or three sentences why any nonzero number to the power 0 equals 1. End with one quick check question in bold." }],
        signal: ac.current.signal,
        onDelta: (_t, full) => {
          setPreview({ text: full, busy: true });
          talk?.push(full.slice(said));
          said = full.length;
        },
      });
      talk?.push(text.slice(said));
      talk?.end();
      setPreview({ text, busy: false });
    } catch (e) {
      talk?.stop();
      setPreview({ text: "", busy: false, error: errorText(e) });
    }
  };

  const stop = () => {
    ac.current?.abort();
    stopVoice();
  };

  return (
    <div className="flex shrink-0 flex-col items-center justify-center px-6 pb-4 pt-8 lg:min-h-0 lg:w-[44%] lg:pb-10 lg:pl-10 lg:pt-0">
      <Bot companion={companion} mood={preview?.busy || speaking ? "talk" : mood} size={220} interactive />
      <div className="mt-6 text-xs text-mute">Drag to spin</div>
      <div className="mt-2 max-w-full truncate text-4xl font-extrabold tracking-tight">{companion.name}</div>
      <div className="mt-1 text-sm text-dim">{tone.label} vibe</div>
      <div className="mt-5 w-full max-w-sm text-center">
        {preview ? (
          <div className="max-h-56 overflow-y-auto text-left text-[15px] text-dim">
            {preview.error ? <div className="text-center text-bad">{preview.error}</div> : preview.text ? <Markdown text={preview.text} /> : <div className="text-center text-mute">Thinking…</div>}
          </div>
        ) : (
          <div className="text-[15px] text-dim">“{sample}”</div>
        )}
      </div>
      <div className="mt-5 flex items-center gap-4">
        <button onClick={() => void runPreview()} disabled={preview?.busy} className="flex items-center gap-2 text-sm font-bold text-accent-2 transition-colors hover:text-ink disabled:opacity-50">
          <Wand2 size={16} /> {preview ? "Ask again" : "Hear it explain something"}
        </button>
        {(preview?.busy || speaking) && (
          <button onClick={stop} className="flex items-center gap-1.5 text-sm font-semibold text-mute hover:text-ink" aria-label="Stop">
            <Square size={13} /> Stop
          </button>
        )}
      </div>
    </div>
  );
}

// ---------------- shared bits ----------------

function Heading({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="mb-3 flex items-center justify-between gap-3">
      <h3 className="text-xs font-bold uppercase tracking-[0.14em] text-mute">{children}</h3>
      {action}
    </div>
  );
}

function TextButton({ children, onClick }: { children: ReactNode; onClick: () => void }) {
  return (
    <button onClick={onClick} className="flex items-center gap-1.5 text-xs font-bold text-accent-2 hover:text-ink">
      {children}
    </button>
  );
}

/** Plain text tabs used inside a section (which part, which slot). */
function Choice<T extends string>({ value, options, onChange, label }: { value: T; options: { id: T; label: string }[]; onChange: (v: T) => void; label: string }) {
  return (
    <div className="flex flex-wrap gap-x-5 gap-y-1" role="tablist" aria-label={label}>
      {options.map((o) => (
        <button
          key={o.id}
          role="tab"
          aria-selected={value === o.id}
          onClick={() => onChange(o.id)}
          className={cx("text-sm font-bold transition-colors", value === o.id ? "text-accent-2" : "text-mute hover:text-dim")}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

function Slider({
  label,
  value,
  min,
  max,
  step = 0.01,
  onChange,
  format,
  center,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  onChange: (v: number) => void;
  format: (v: number) => string;
  /** Fill the track from this value instead of the left end (for moves and turns). */
  center?: number;
}) {
  const p = (v: number) => ((v - min) / (max - min)) * 100;
  const from = center == null ? 0 : Math.min(p(center), p(value));
  const to = center == null ? p(value) : Math.max(p(center), p(value));
  return (
    <div>
      <div className="flex items-center justify-between text-sm">
        <span className="font-semibold text-dim">{label}</span>
        <span className="tabular-nums text-mute">{format(value)}</span>
      </div>
      <input
        type="range"
        className="slim w-full"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        onDoubleClick={() => center != null && onChange(center)}
        aria-label={label}
        style={{ "--a": `${from}%`, "--b": `${to}%` } as CSSProperties}
      />
    </div>
  );
}

function Swatches({ value, onChange, label, auto }: { value: string; onChange: (c: string) => void; label: string; auto?: () => void }) {
  const custom = !!value && !PART_COLORS.includes(value);
  return (
    <div className="flex flex-wrap items-center gap-2.5" role="radiogroup" aria-label={label}>
      {auto && (
        <button role="radio" aria-checked={!value} onClick={auto} className={cx("h-9 px-1 text-sm font-bold transition-colors", !value ? "text-ink" : "text-mute hover:text-dim")} title="A deeper shade of the body">
          Auto
        </button>
      )}
      {PART_COLORS.map((c) => (
        <button
          key={c}
          role="radio"
          aria-checked={value === c}
          aria-label={c}
          onClick={() => onChange(c)}
          className="relative grid h-9 w-9 place-items-center rounded-full transition-transform hover:scale-110"
          style={{ background: c }}
        >
          {value === c && <Check size={16} strokeWidth={3} className={isLight(c) ? "text-black" : "text-white"} />}
        </button>
      ))}
      <label className="relative grid h-9 w-9 cursor-pointer place-items-center rounded-full transition-transform hover:scale-110" style={{ background: custom ? value : "conic-gradient(#ff4b6e, #ffc800, #58cc02, #1d9bf0, #7c5cff, #ff4b6e)" }} title="Any color">
        {custom ? <Check size={16} strokeWidth={3} className={isLight(value) ? "text-black" : "text-white"} /> : <Plus size={15} className="text-white drop-shadow" />}
        <input type="color" value={value || "#ffffff"} onChange={(e) => onChange(e.target.value)} className="absolute inset-0 h-full w-full cursor-pointer opacity-0" aria-label={`${label}: pick any color`} />
      </label>
    </div>
  );
}

function isLight(hex: string) {
  const n = parseInt(hex.slice(1), 16);
  return 0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255) > 170;
}

/**
 * An accessory in the color of whatever it sits on disappears. Fall back to a
 * color that stands out from the body, the screen, and the dark page.
 */
function contrastWith(color: string, against: string[]) {
  if (!against.some((a) => a.toLowerCase() === color.toLowerCase())) return color;
  for (const c of ["#f5f5f5", "#7c5cff", "#ffc800", "#ff4b6e"]) if (!against.some((a) => a.toLowerCase() === c)) return c;
  return color;
}

// ---------------- Body ----------------

const AXES: { key: "sx" | "sy" | "sz"; label: string }[] = [
  { key: "sx", label: "Width" },
  { key: "sy", label: "Height" },
  { key: "sz", label: "Depth" },
];

function BodyTab({ companion, update }: { companion: Companion; update: Update }) {
  const look = companion.look;
  const setLook = (patch: Partial<CompanionLook>) => update({ look: { ...look, ...patch } });
  const preset = companionPreset(companion.persona);
  const stretched = look.sx !== 1 || look.sy !== 1 || look.sz !== 1;
  return (
    <div className="space-y-10">
      <section>
        <Heading>Shape</Heading>
        <div className="grid grid-cols-3 gap-y-4 sm:grid-cols-6">
          {SHAPES.map((s) => {
            const on = companion.shape === s.id;
            return (
              <button key={s.id} onClick={() => update({ shape: s.id })} aria-pressed={on} className="group flex flex-col items-center gap-2">
                <span className={cx("transition-transform", on ? "scale-110" : "opacity-70 group-hover:scale-105 group-hover:opacity-100")}>
                  <Bot companion={{ color: companion.color, shape: s.id, look: { ...look, head: "none", face: "none", extra: "none" } }} size={58} float={false} />
                </span>
                <span className={cx("text-xs font-bold", on ? "text-ink" : "text-mute")}>{s.label}</span>
                <span className={cx("h-1 w-1 rounded-full", on ? "bg-accent" : "bg-transparent")} />
              </button>
            );
          })}
        </div>
      </section>
      <section>
        <Heading action={stretched && <TextButton onClick={() => setLook({ sx: 1, sy: 1, sz: 1 })}>Reset</TextButton>}>Proportions</Heading>
        <div className="space-y-4">
          {AXES.map((a) => (
            <Slider key={a.key} label={a.label} value={look[a.key]} min={SCALE_MIN} max={SCALE_MAX} step={0.01} center={1} onChange={(v) => setLook({ [a.key]: v })} format={(v) => `${Math.round(v * 100)}%`} />
          ))}
        </div>
      </section>
      <section>
        <button
          onClick={() => {
            const base = preset && preset.shape === companion.shape ? presetLook(preset) : baseLook(companion.shape);
            update({ look: base, ...(preset ? { color: preset.color } : {}) });
          }}
          className="flex items-center gap-2 text-sm font-semibold text-mute hover:text-ink"
        >
          <RotateCcw size={14} /> Reset the whole look
        </button>
      </section>
    </div>
  );
}

// ---------------- Colors ----------------

type Part = "body" | "trim" | "screen" | "eyes";
const PARTS: { id: Part; label: string }[] = [
  { id: "body", label: "Body" },
  { id: "trim", label: "Trim" },
  { id: "screen", label: "Screen" },
  { id: "eyes", label: "Eyes" },
];

function ColorsTab({ companion, update }: { companion: Companion; update: Update }) {
  const [part, setPart] = useState<Part>("body");
  const look = companion.look;
  const value = part === "body" ? companion.color : look[part];
  const set = (c: string) => (part === "body" ? update({ color: c }) : update({ look: { ...look, [part]: c } }));
  return (
    <section className="space-y-6">
      <Choice value={part} options={PARTS} onChange={setPart} label="Part to color" />
      <Swatches value={value} onChange={set} label={`${PARTS.find((p) => p.id === part)!.label} color`} auto={part === "trim" ? () => update({ look: { ...look, trim: "" } }) : undefined} />
      <p className="text-sm text-mute">
        {part === "trim" ? "The antenna stalk and the ring around Ring bots." : part === "screen" ? "The face panel behind the eyes." : part === "eyes" ? "Eyes and mouth." : "The main body."}
      </p>
    </section>
  );
}

// ---------------- Wear ----------------

const SLOTS: { id: ItemSlot; label: string; items: Accessory[] }[] = [
  { id: "head", label: "Head", items: HEAD_ITEMS },
  { id: "face", label: "Face", items: FACE_ITEMS },
  { id: "extra", label: "Chest", items: EXTRA_ITEMS },
];

const deg = (r: number) => `${Math.round((r * 180) / Math.PI)}°`;

function WearTab({ companion, update }: { companion: Companion; update: Update }) {
  const [slot, setSlot] = useState<ItemSlot>("head");
  const [stretch, setStretch] = useState(false);
  const look = companion.look;
  const active = SLOTS.find((s) => s.id === slot)!;
  const item = look[slot];
  const color = look[`${slot}Color` as const];
  const fit = look.fit[slot];
  const setLook = (patch: Partial<CompanionLook>) => update({ look: { ...look, ...patch } });
  const setFit = (patch: Partial<ItemFit>) => setLook({ fit: { ...look.fit, [slot]: { ...fit, ...patch } } });
  const choose = (id: string) => {
    const against = slot === "face" ? [companion.color, look.screen] : [companion.color];
    setLook({ [slot]: id, [`${slot}Color`]: contrastWith(accessoryColor(active.items, id), against), fit: { ...look.fit, [slot]: defaultFit() } });
  };
  const L = FIT_LIMITS;
  const cm = (v: number) => `${v > 0 ? "+" : ""}${Math.round(v * 100)}`;

  return (
    <div className="space-y-10">
      <section className="space-y-6">
        <Choice value={slot} options={SLOTS} onChange={setSlot} label="Where it goes" />
        <div className="grid grid-cols-3 gap-y-5 sm:grid-cols-4">
          {active.items.map((a) => {
            const on = item === a.id;
            const c = on ? color : contrastWith(a.color, slot === "face" ? [companion.color, look.screen] : [companion.color]);
            return (
              <button key={a.id} onClick={() => choose(a.id)} aria-pressed={on} className="group flex flex-col items-center gap-1.5">
                <span className={cx("transition-transform", on ? "scale-110" : "opacity-75 group-hover:scale-105 group-hover:opacity-100")}>
                  <Bot
                    companion={{ color: companion.color, shape: companion.shape, look: { ...look, [slot]: a.id, [`${slot}Color`]: c, fit: { ...look.fit, [slot]: on ? fit : defaultFit() } } }}
                    size={64}
                    float={false}
                  />
                </span>
                <span className={cx("text-xs font-bold", on ? "text-ink" : "text-mute")}>{a.label}</span>
                <span className={cx("h-1 w-1 rounded-full", on ? "bg-accent" : "bg-transparent")} />
              </button>
            );
          })}
        </div>
      </section>
      {item !== "none" && (
        <>
          <section>
            <Heading>Color</Heading>
            <Swatches value={color} onChange={(c) => setLook({ [`${slot}Color`]: c })} label={`${active.items.find((a) => a.id === item)?.label ?? "Accessory"} color`} />
          </section>
          <section>
            <Heading action={!isDefaultFit(fit) && <TextButton onClick={() => setFit(defaultFit())}>Reset</TextButton>}>Position</Heading>
            <div className="space-y-4">
              <Slider label="Left / right (X)" value={fit.x} min={-L.move} max={L.move} center={0} onChange={(x) => setFit({ x })} format={cm} />
              <Slider label="Up / down (Y)" value={fit.y} min={-L.move} max={L.move} center={0} onChange={(y) => setFit({ y })} format={cm} />
              <Slider label="Back / forward (Z)" value={fit.z} min={-L.move} max={L.move} center={0} onChange={(z) => setFit({ z })} format={cm} />
            </div>
          </section>
          <section>
            <Heading action={<TextButton onClick={() => (stretch ? (setStretch(false), setFit({ sx: 1, sy: 1, sz: 1 })) : setStretch(true))}>{stretch ? "Keep proportions" : "Stretch per axis"}</TextButton>}>Size</Heading>
            <div className="space-y-4">
              <Slider label="Size" value={fit.s} min={L.size[0]} max={L.size[1]} center={1} onChange={(s) => setFit({ s })} format={(v) => `${Math.round(v * 100)}%`} />
              {(stretch || fit.sx !== 1 || fit.sy !== 1 || fit.sz !== 1) && (
                <>
                  <Slider label="Width (X)" value={fit.sx} min={L.stretch[0]} max={L.stretch[1]} center={1} onChange={(sx) => setFit({ sx })} format={(v) => `${Math.round(v * 100)}%`} />
                  <Slider label="Height (Y)" value={fit.sy} min={L.stretch[0]} max={L.stretch[1]} center={1} onChange={(sy) => setFit({ sy })} format={(v) => `${Math.round(v * 100)}%`} />
                  <Slider label="Depth (Z)" value={fit.sz} min={L.stretch[0]} max={L.stretch[1]} center={1} onChange={(sz) => setFit({ sz })} format={(v) => `${Math.round(v * 100)}%`} />
                </>
              )}
            </div>
          </section>
          <section>
            <Heading>Rotation</Heading>
            <div className="space-y-4">
              <Slider label="Tilt forward / back (X)" value={fit.rx} min={-L.tilt} max={L.tilt} center={0} onChange={(rx) => setFit({ rx })} format={deg} />
              <Slider label="Turn (Y)" value={fit.ry} min={-L.turn} max={L.turn} center={0} onChange={(ry) => setFit({ ry })} format={deg} />
              <Slider label="Tilt sideways (Z)" value={fit.rz} min={-L.tilt} max={L.tilt} center={0} onChange={(rz) => setFit({ rz })} format={deg} />
            </div>
            <p className="mt-3 text-xs text-mute">Double-click a slider to put it back. Drag the bot to see it from every side.</p>
          </section>
        </>
      )}
    </div>
  );
}

// ---------------- Voice ----------------

function VoiceTab({ companion, update }: { companion: Companion; update: Update }) {
  const voice = useStore((s) => s.data.settings.settings.voice);
  const speechRate = useStore((s) => Number(s.data.settings.settings.speechRate) || 1);
  const mutate = useStore((s) => s.mutate);
  const setView = useStore((s) => s.setView);
  const available = useVoice((s) => s.available);
  const via = useVoice((s) => s.via);
  const error = useVoice((s) => s.error);
  const speaking = useVoice((s) => s.speaking);
  const [live, setLive] = useState<{ id: string; name: string }[] | null>(null);
  const [all, setAll] = useState(false);
  const setVoice = (patch: Partial<typeof voice>) => mutate(["settings"], (d) => void (d.settings.settings.voice = { ...d.settings.settings.voice, ...patch }));

  useEffect(() => {
    void checkVoice(true).then((ok) => {
      if (ok)
        getJson<{ voices: { id: string; name: string }[] }>("/api/voice/voices")
          .then((r) => setLive(r.voices))
          .catch(() => setLive([]));
    });
    return () => stopVoice();
  }, []);

  const named = new Set(VOICES.map((v) => v.id));
  const extra = (live ?? []).filter((v) => !named.has(v.id));
  const list = [...VOICES.map((v) => ({ id: v.id, label: v.label, blurb: v.blurb })), ...(all ? extra.map((v) => ({ id: v.id, label: v.name.replace(/^\w/, (c) => c.toUpperCase()), blurb: "" })) : [])];
  const sample = (id: string) => {
    useVoice.setState({ error: null });
    update({ voice: id });
    const s = speaker(id);
    s.say(`Hi, I'm ${companion.name}. ${companionLine(companion, "start")} Ask me anything and I'll walk you through it.`);
  };
  const usingGrok = voice.engine === "grok";

  return (
    <div className="space-y-10">
      <section className="space-y-4">
        <Choice
          value={voice.engine}
          onChange={(engine) => setVoice({ engine })}
          label="Voice"
          options={[
            { id: "grok", label: "Grok voice" },
            { id: "system", label: "Computer voice" },
            { id: "off", label: "Off" },
          ]}
        />
        <p className="text-sm text-mute">
          {usingGrok
            ? available === null
              ? "Checking for Grok…"
              : available
                ? `Natural, expressive voices from xAI, using your ${via === "key" ? "xAI API key" : "Grok sign-in"}.${via === "key" ? " Speech costs about 1.5 cents a minute on an API key." : ""}`
                : "Grok's voices need a Grok sign-in or an xAI API key. Until then, the computer's voice is used."
            : voice.engine === "system"
              ? "The voices built into your computer. Free and offline."
              : `${companion.name} stays quiet.`}
        </p>
        {usingGrok && available === false && (
          <button onClick={() => setView("settings")} className="text-sm font-bold text-accent-2 hover:text-ink">
            Sign in with Grok in Settings →
          </button>
        )}
        {error && <p className="text-sm text-bad">{error}</p>}
      </section>

      {usingGrok && available && (
        <section>
          <Heading action={extra.length > 0 && <TextButton onClick={() => setAll(!all)}>{all ? "Fewer voices" : `All ${VOICES.length + extra.length} voices`}</TextButton>}>Pick a voice</Heading>
          <div className="grid gap-x-6 gap-y-1 sm:grid-cols-2">
            {list.map((v) => {
              const on = companion.voice === v.id;
              return (
                <button key={v.id} onClick={() => sample(v.id)} className="group flex items-center gap-3 py-2 text-left" aria-pressed={on}>
                  <span className={cx("grid h-8 w-8 shrink-0 place-items-center rounded-full transition-colors", on ? "bg-accent text-white" : "text-mute group-hover:text-ink")}>
                    {on && speaking ? <AudioLines size={16} /> : <Volume2 size={16} />}
                  </span>
                  <span className="min-w-0">
                    <span className={cx("block font-bold", on ? "text-ink" : "text-dim")}>{v.label}</span>
                    {v.blurb && <span className="block text-xs text-mute">{v.blurb}</span>}
                  </span>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {(voice.engine === "system" || (usingGrok && available === false)) && <SystemVoices value={voice.systemVoice ?? ""} onChange={(systemVoice) => setVoice({ systemVoice })} name={companion.name} />}

      {voice.engine !== "off" && (
        <section className="space-y-6">
          <Slider
            label="Speed"
            value={speechRate}
            min={0.7}
            max={1.5}
            step={0.05}
            center={1}
            format={(v) => `${v.toFixed(2)}×`}
            onChange={(v) => {
              try {
                localStorage.setItem("axiom.speechRate", String(v));
              } catch {
                /* ignore */
              }
              mutate(["settings"], (d) => void (d.settings.settings.speechRate = v));
            }}
          />
          <Toggle label="Read chat replies out loud" desc="As each reply comes in." checked={voice.replies} onChange={(replies) => setVoice({ replies })} />
          <Toggle label="Talk during lessons" desc={`${companion.name} says its reactions out loud.`} checked={voice.lessons} onChange={(lessons) => setVoice({ lessons })} />
          <div className="flex items-center gap-5 pt-2">
            <button onClick={() => say(`${companionLine(companion, "correct")} ${companionLine(companion, "streak")}`)} className="flex items-center gap-2 text-sm font-bold text-accent-2 hover:text-ink">
              <Volume2 size={16} /> Test the voice
            </button>
            <button onClick={() => setView("chat")} className="flex items-center gap-2 text-sm font-bold text-accent-2 hover:text-ink">
              <AudioLines size={16} /> Talk out loud in Chat
            </button>
          </div>
        </section>
      )}
    </div>
  );
}

/** Choose which of the computer's own voices the bot uses. */
function SystemVoices({ value, onChange, name }: { value: string; onChange: (v: string) => void; name: string }) {
  const [list, setList] = useState<SpeechSynthesisVoice[] | null>(null);
  const [all, setAll] = useState(false);
  useEffect(() => {
    void systemVoices().then(setList);
  }, []);
  if (!list) return null;
  if (!list.length)
    return (
      <section>
        <Heading>Computer voice</Heading>
        <p className="text-sm text-mute">This computer didn't list any voices. On Windows, add one in Settings → Time & language → Speech; on Linux, install speech-dispatcher.</p>
      </section>
    );
  const lang = (navigator.language || "en").slice(0, 2);
  const mine = list.filter((v) => v.lang.startsWith(lang));
  const shown = all || !mine.length ? list : mine;
  const choose = (v: string) => {
    onChange(v);
    // Let the setting land, then say hello in the new voice.
    setTimeout(() => say(`Hi, I'm ${name}. This is how I sound.`), 50);
  };
  return (
    <section>
      <Heading action={mine.length > 0 && mine.length < list.length && <TextButton onClick={() => setAll(!all)}>{all ? "My language" : `All ${list.length} voices`}</TextButton>}>Computer voice</Heading>
      <div className="grid gap-x-6 gap-y-1 sm:grid-cols-2">
        {[{ name: "", label: "Automatic", note: "The most natural voice available" }, ...shown.map((v) => ({ name: v.name, label: v.name.replace(/^Microsoft\s+/, "").replace(/\s+-\s+.*$/, ""), note: v.lang }))].map((v) => {
          const on = value === v.name;
          return (
            <button key={v.name || "auto"} onClick={() => choose(v.name)} className="group flex items-center gap-3 py-2 text-left" aria-pressed={on}>
              <span className={cx("h-2.5 w-2.5 shrink-0 rounded-full transition-colors", on ? "bg-accent" : "bg-white/10 group-hover:bg-white/25")} />
              <span className="min-w-0">
                <span className={cx("block truncate font-bold", on ? "text-ink" : "text-dim")}>{v.label}</span>
                <span className="block text-xs text-mute">{v.note}</span>
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}

function Toggle({ label, desc, checked, onChange }: { label: string; desc?: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <div className="flex items-center gap-4">
      <div className="min-w-0 flex-1">
        <div className="font-semibold">{label}</div>
        {desc && <div className="text-sm text-mute">{desc}</div>}
      </div>
      <Switch checked={checked} onChange={onChange} label={label} />
    </div>
  );
}

// ---------------- Personality ----------------

const fieldCls = "w-full rounded-xl bg-white/[0.04] px-3.5 py-2.5 text-[15px] text-ink placeholder:text-mute outline-none transition-colors focus:bg-white/[0.07]";

function PersonalityTab({ companion, update }: { companion: Companion; update: Update }) {
  const preset = companionPreset(companion.persona);
  return (
    <div className="space-y-10">
      <section className="grid gap-5 sm:grid-cols-2">
        <label className="block">
          <div className="mb-1.5 text-xs font-bold uppercase tracking-[0.14em] text-mute">Name</div>
          <input className={fieldCls} value={companion.name} maxLength={24} onChange={(e) => update({ name: e.target.value })} onBlur={() => !companion.name.trim() && update({ name: preset?.name ?? "Bot" })} />
        </label>
        <label className="block">
          <div className="mb-1.5 text-xs font-bold uppercase tracking-[0.14em] text-mute">Catchphrase</div>
          <input className={fieldCls} value={companion.catchphrase} maxLength={80} placeholder="Optional, e.g. To the moon!" onChange={(e) => update({ catchphrase: e.target.value })} />
        </label>
      </section>

      <section>
        <Heading>Vibe</Heading>
        <p className="-mt-1 mb-4 text-sm text-mute">How {companion.name} talks to you. Teaching accuracy never changes.</p>
        <div className="grid gap-x-6 gap-y-1 sm:grid-cols-2">
          {TONES.map((t) => {
            const on = companion.tone === t.id;
            return (
              <button key={t.id} onClick={() => update({ tone: t.id })} className="group flex items-start gap-3 py-2 text-left" aria-pressed={on}>
                <span className={cx("mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full transition-colors", on ? "bg-accent" : "bg-white/10 group-hover:bg-white/25")} />
                <span className="min-w-0">
                  <span className={cx("block font-bold", on ? "text-ink" : "text-dim")}>{t.label}</span>
                  <span className="block text-[13px] leading-snug text-mute">{t.blurb}</span>
                </span>
              </button>
            );
          })}
        </div>
        <textarea
          className={cx(fieldCls, "mt-5 min-h-[96px] resize-y")}
          value={companion.customTone}
          maxLength={2000}
          placeholder={companion.tone === "custom" ? "Describe exactly how it should talk. Example: a laid-back surfer who explains physics with waves." : "Extra instructions (optional). Example: use soccer examples, I play striker."}
          onChange={(e) => update({ customTone: e.target.value })}
          aria-label={companion.tone === "custom" ? "Your custom tone" : "Extra instructions"}
        />
      </section>

      <section>
        <Heading>Fine-tune</Heading>
        <div className="space-y-4">
          {TRAITS.map((t) => (
            <Slider
              key={t.key}
              label={t.label}
              value={companion.traits[t.key]}
              min={0}
              max={100}
              step={1}
              onChange={(v) => update({ traits: { ...companion.traits, [t.key]: v } })}
              format={(v) => (v < 34 ? t.low : v < 67 ? "Balanced" : t.high)}
            />
          ))}
          <div className="pt-2">
            <Toggle label="Emoji" desc={`Let ${companion.name} use emoji.`} checked={companion.emoji} onChange={(v) => update({ emoji: v })} />
          </div>
        </div>
      </section>

      <MemorySection name={companion.name} />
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
      <Heading>What {name} remembers</Heading>
      <p className="-mt-1 mb-3 text-sm text-mute">Picked up as you chat, and used to make lessons about things you care about. Delete anything, anytime.</p>
      {list.length ? (
        <ul>
          {list
            .slice()
            .reverse()
            .map((m) => (
              <li key={m.id} className="group flex items-start gap-3 py-2">
                <span className="min-w-0 flex-1 break-words text-[15px] text-dim">{m.text}</span>
                <button onClick={() => forget(m.id)} className="shrink-0 p-1 text-mute opacity-60 hover:text-bad group-hover:opacity-100" aria-label={`Forget: ${m.text}`} title="Forget this">
                  <X size={15} />
                </button>
              </li>
            ))}
        </ul>
      ) : (
        <div className="py-2 text-sm text-mute">Nothing yet. Tell {name} about yourself in chat, or add something here.</div>
      )}
      <div className="mt-3 flex gap-2">
        <input
          className={cx(fieldCls, "h-10 py-0 text-sm")}
          placeholder="e.g. I'm in 11th grade and I love rockets"
          value={text}
          maxLength={200}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && add()}
          aria-label="Add something to remember"
        />
        <button onClick={add} disabled={!text.trim()} className="flex shrink-0 items-center gap-1.5 px-2 text-sm font-bold text-accent-2 hover:text-ink disabled:opacity-40">
          <Plus size={15} /> Add
        </button>
      </div>
    </section>
  );
}

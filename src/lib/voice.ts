// Your bot's voice. Grok's voices when an xAI key or Grok sign-in is available,
// the computer's own voices otherwise. Text is spoken a sentence at a time, so
// long replies start talking right away.
import { create } from "zustand";
import { getJson } from "./api";
import { useStore } from "./store";
import { plainText } from "./util";

interface VoiceState {
  /** Audio is playing right now. */
  speaking: boolean;
  /** Grok's voices can be used (null until checked). */
  available: boolean | null;
  via: "key" | "account" | null;
  error: string | null;
}

export const useVoice = create<VoiceState>(() => ({ speaking: false, available: null, via: null, error: null }));

export async function checkVoice(refresh = false) {
  try {
    const r = await getJson<{ available: boolean; via: VoiceState["via"] }>(`/api/voice/status${refresh ? "?refresh=1" : ""}`);
    useVoice.setState({ available: r.available, via: r.via });
    return r.available;
  } catch {
    useVoice.setState({ available: false, via: null });
    return false;
  }
}

/** Strip markdown and LaTeX into something a voice can read. */
export function speakable(md: string): string {
  return plainText(
    md
      .replace(/```[\s\S]*?```/g, " (see the diagram) ")
      .replace(/^>\s*/gm, "")
      .replace(/^#+\s*/gm, "")
      .replace(/^\s*[-*]\s+/gm, "")
      .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
      .replace(/\\frac\{([^{}]*)\}\{([^{}]*)\}/g, "$1 over $2")
      .replace(/\\sqrt\{([^{}]*)\}/g, "the square root of $1")
      .replace(/\\times|\\cdot/g, " times ")
      .replace(/\\le(q)?\b/g, " is at most ")
      .replace(/\\ge(q)?\b/g, " is at least ")
      .replace(/\^\{?2\}?/g, " squared")
      .replace(/\^\{?3\}?/g, " cubed")
      .replace(/\^/g, " to the power ")
      .replace(/\$/g, ""),
  ).replace(/\s+/g, " ");
}

const rate = () => {
  const s = useStore.getState().data.settings.settings;
  const v = Number(s.speechRate ?? (typeof localStorage !== "undefined" ? localStorage.getItem("axiom.speechRate") : 1) ?? 1);
  return Number.isFinite(v) && v > 0 ? v : 1;
};

export const canUseSystemVoice = () => typeof window !== "undefined" && "speechSynthesis" in window;

function engine(): "grok" | "system" | "off" {
  const e = useStore.getState().data.settings.settings.voice?.engine ?? "grok";
  if (e === "grok" && useVoice.getState().available === false) return canUseSystemVoice() ? "system" : "off";
  return e;
}

async function fetchSpeech(text: string, voice: string, signal: AbortSignal): Promise<string> {
  const res = await fetch("/api/voice/speak", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ text, voice, speed: Math.max(0.7, Math.min(1.5, rate())) }),
    signal,
  });
  if (!res.ok) {
    let msg = `Voice error ${res.status}`;
    try {
      msg = ((await res.json()) as { error?: string }).error || msg;
    } catch {
      /* not JSON */
    }
    throw new Error(msg);
  }
  return URL.createObjectURL(await res.blob());
}

function systemSay(text: string, signal: AbortSignal) {
  return new Promise<void>((resolve) => {
    if (!canUseSystemVoice() || signal.aborted) return resolve();
    const u = new SpeechSynthesisUtterance(text);
    u.rate = rate();
    u.onend = () => resolve();
    u.onerror = () => resolve();
    signal.addEventListener("abort", () => {
      window.speechSynthesis.cancel();
      resolve();
    });
    window.speechSynthesis.speak(u);
  });
}

interface Item {
  text: string;
  audio?: Promise<string | null>;
}

/** Speaks text as it arrives: push() pieces, end() when the text is complete. */
export class Speaker {
  private items: Item[] = [];
  private buffer = "";
  private playing = false;
  private ended = false;
  private ac = new AbortController();
  private el: HTMLAudioElement | null = null;
  private mode: "grok" | "system" | "off";
  onDone?: () => void;

  constructor(private voice = useStore.getState().data.settings.settings.companion.voice || "eve") {
    this.mode = engine();
  }

  get stopped() {
    return this.ac.signal.aborted;
  }

  private pending = "";
  private sent = 0;

  push(delta: string) {
    if (this.stopped || this.mode === "off") return;
    this.buffer += delta;
    // Hand over whole sentences. The first one goes out right away so the voice
    // starts quickly; after that short sentences are grouped so it flows.
    const re = /[\s\S]*?(?:[.!?…]+["')\]]*\s+|\n{2,})/y;
    let used = 0;
    let m: RegExpExecArray | null;
    while ((m = re.exec(this.buffer)) && m[0]) {
      used = re.lastIndex;
      this.pending += m[0];
      if (this.pending.trim().length >= (this.sent ? 90 : 12) || /\n{2,}$/.test(m[0])) {
        this.add(this.pending);
        this.pending = "";
      }
    }
    this.buffer = this.buffer.slice(used);
  }

  end() {
    const rest = this.pending + this.buffer;
    if (rest.trim()) this.add(rest);
    this.pending = "";
    this.buffer = "";
    this.ended = true;
    void this.pump();
  }

  say(text: string) {
    this.push(text);
    this.end();
    return this;
  }

  stop() {
    this.ac.abort();
    this.items = [];
    if (this.el) {
      this.el.pause();
      this.el = null;
    }
    if (current === this) {
      current = null;
      useVoice.setState({ speaking: false });
    }
  }

  private add(raw: string) {
    const text = speakable(raw).trim();
    if (!text || this.mode === "off") return;
    this.sent++;
    this.items.push({ text });
    this.prefetch();
    void this.pump();
  }

  /** Keep the next two sentences loading while one plays. */
  private prefetch() {
    if (this.mode !== "grok") return;
    for (const it of this.items.slice(0, 2)) {
      it.audio ??= fetchSpeech(it.text, this.voice, this.ac.signal).catch((e) => {
        if (!this.stopped) {
          useVoice.setState({ error: e instanceof Error ? e.message : String(e) });
          // Fall back to the computer's voice for the rest of this reply.
          this.mode = canUseSystemVoice() ? "system" : "off";
        }
        return null;
      });
    }
  }

  private async pump() {
    if (this.playing || this.stopped) return;
    const item = this.items.shift();
    if (!item) {
      if (this.ended) {
        if (current === this) {
          current = null;
          useVoice.setState({ speaking: false });
        }
        this.onDone?.();
      }
      return;
    }
    this.playing = true;
    useVoice.setState({ speaking: true });
    try {
      const url = this.mode === "grok" ? await (item.audio ?? fetchSpeech(item.text, this.voice, this.ac.signal).catch(() => null)) : null;
      this.prefetch();
      if (this.stopped) return;
      if (url) {
        await new Promise<void>((resolve) => {
          const el = new Audio(url);
          this.el = el;
          el.onended = el.onerror = () => resolve();
          this.ac.signal.addEventListener("abort", () => resolve());
          el.play().catch(() => resolve());
        });
        URL.revokeObjectURL(url);
        this.el = null;
      } else if (this.mode !== "off") await systemSay(item.text, this.ac.signal);
    } finally {
      this.playing = false;
      void this.pump();
    }
  }
}

let current: Speaker | null = null;

/** Starts a new speaker, stopping whatever was talking. */
export function speaker(voice?: string) {
  current?.stop();
  if (canUseSystemVoice()) window.speechSynthesis.cancel();
  current = new Speaker(voice);
  return current;
}

/** Says something once. Returns the speaker so it can be stopped. */
export function say(text: string, onDone?: () => void) {
  const s = speaker();
  s.onDone = onDone;
  return s.say(text);
}

export function stopVoice() {
  current?.stop();
  current = null;
  if (canUseSystemVoice()) window.speechSynthesis.cancel();
  useVoice.setState({ speaking: false });
}

export const voiceOn = () => engine() !== "off";

// ---------------- listening ----------------

/**
 * Records one thing the learner says: starts when they speak, stops after a
 * short silence (or when `stop()` is called), and returns the transcript.
 */
export function listenOnce(opts: { onLevel?: (v: number) => void; onSpeech?: () => void; maxMs?: number } = {}) {
  let stopRec: () => void = () => {};
  let cancelled = false;
  const done = (async () => {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
    const ctx = new AudioContext();
    const src = ctx.createMediaStreamSource(stream);
    const an = ctx.createAnalyser();
    an.fftSize = 1024;
    src.connect(an);
    const mime = ["audio/webm;codecs=opus", "audio/webm", "audio/ogg;codecs=opus", "audio/mp4"].find((t) => MediaRecorder.isTypeSupported(t)) ?? "";
    const rec = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
    const chunks: Blob[] = [];
    rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    const stopped = new Promise<void>((r) => (rec.onstop = () => r()));
    rec.start(250);
    const buf = new Float32Array(an.fftSize);
    const started = performance.now();
    let heard = 0;
    let quietSince = 0;
    let floor = 0.01;
    await new Promise<void>((resolve) => {
      stopRec = resolve;
      const tick = () => {
        if (rec.state !== "recording") return resolve();
        an.getFloatTimeDomainData(buf);
        let sum = 0;
        for (const v of buf) sum += v * v;
        const rms = Math.sqrt(sum / buf.length);
        const t = performance.now() - started;
        if (t < 400) floor = Math.max(floor, rms * 1.4); // learn the room's noise
        opts.onLevel?.(Math.min(1, rms * 8));
        const loud = rms > Math.max(0.02, floor * 1.8);
        if (loud) {
          if (!heard) opts.onSpeech?.();
          heard = heard || t;
          quietSince = 0;
        } else if (heard && !quietSince) quietSince = t;
        if ((heard && quietSince && t - quietSince > 1100) || t > (opts.maxMs ?? 30000) || (!heard && t > 12000)) return resolve();
        requestAnimationFrame(tick);
      };
      tick();
    });
    if (rec.state === "recording") rec.stop();
    await stopped;
    for (const tr of stream.getTracks()) tr.stop();
    void ctx.close();
    if (cancelled || !heard) return "";
    const blob = new Blob(chunks, { type: rec.mimeType || "audio/webm" });
    const res = await fetch("/api/voice/listen", { method: "POST", headers: { "content-type": blob.type }, body: blob });
    const j = (await res.json().catch(() => ({}))) as { text?: string; error?: string };
    if (!res.ok) throw new Error(j.error || `Listening failed (${res.status})`);
    return j.text ?? "";
  })();
  return {
    done,
    /** Stop now and transcribe what was said. */
    finish: () => stopRec(),
    /** Stop now and throw the recording away. */
    cancel: () => {
      cancelled = true;
      stopRec();
    },
  };
}

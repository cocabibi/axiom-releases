// Grok's voices: text to speech and speech to text through xAI, using an xAI
// API key from Settings or the signed-in Grok account. Calls go through the
// school relay like every other model call.
import { bridge } from "./bridge";
import { openSettings, readJson } from "./store";

interface Auth {
  token: string;
  api: string;
  via: "key" | "account";
}

// Overridable for local testing against a fake server.
const XAI_API = (process.env.AXIOM_XAI_API_URL || "https://api.x.ai/v1").replace(/\/+$/, "");

function xaiKey(): string | null {
  const file = openSettings(readJson<Record<string, unknown>>("settings.json", {})) as { settings?: { provider?: unknown; savedProviders?: unknown[] } };
  const s = file?.settings ?? {};
  const all = [s.provider, ...(Array.isArray(s.savedProviders) ? s.savedProviders : [])] as Array<{ baseUrl?: string; apiKey?: string } | undefined>;
  for (const p of all) {
    if (!p?.apiKey || !p.baseUrl) continue;
    try {
      if (new URL(p.baseUrl).hostname === "api.x.ai") return p.apiKey;
    } catch {
      /* not a URL */
    }
  }
  return null;
}

async function auth(): Promise<Auth | null> {
  const key = xaiKey() || process.env.AXIOM_XAI_API_KEY || null;
  if (key) return { token: key, api: XAI_API, via: "key" };
  try {
    const r = await bridge.call("grok_token", {}, { timeoutMs: 20000 });
    const j = JSON.parse(r.text) as { token?: string; api?: string };
    if (j.token) return { token: j.token, api: (j.api || XAI_API).replace(/\/+$/, ""), via: "account" };
  } catch {
    /* not signed in */
  }
  return null;
}

export class VoiceError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

function explain(status: number, body: string) {
  let detail = body;
  try {
    const j = JSON.parse(body);
    detail = j.error?.message ?? j.error ?? j.message ?? body;
    if (typeof detail !== "string") detail = JSON.stringify(detail);
  } catch {
    /* plain text */
  }
  detail = String(detail).slice(0, 200);
  if (status === 401 || status === 403) return `xAI didn't accept the voice request (${status}). Check your xAI key or Grok sign-in. ${detail}`;
  if (status === 429) return "Grok's voice is busy or out of credits right now. Try again in a moment.";
  return `Grok's voice returned ${status}: ${detail}`;
}

async function call(path: string, init: RequestInit, a: Auth) {
  let res: Response;
  try {
    res = await fetch(`${a.api}${path}`, { ...init, headers: { ...(init.headers ?? {}), authorization: `Bearer ${a.token}` }, signal: AbortSignal.timeout(60000) });
  } catch (e) {
    throw new VoiceError(502, `Can't reach xAI for the voice (${e instanceof Error ? e.message : String(e)}). On a school network, set a relay in Settings → Model.`);
  }
  if (!res.ok) throw new VoiceError(res.status, explain(res.status, await res.text().catch(() => "")));
  return res;
}

let statusCache: { at: number; value: { available: boolean; via: Auth["via"] | null } } | null = null;

export async function status(refresh = false) {
  if (!refresh && statusCache && Date.now() - statusCache.at < 60000) return statusCache.value;
  const a = await auth();
  const value = { available: !!a, via: a?.via ?? null };
  statusCache = { at: Date.now(), value };
  return value;
}

let voiceCache: { at: number; list: Array<{ id: string; name: string }> } | null = null;

export async function voices() {
  if (voiceCache && Date.now() - voiceCache.at < 3600000) return voiceCache.list;
  const a = await auth();
  if (!a) return [];
  const res = await call("/tts/voices", { method: "GET" }, a);
  const j = (await res.json()) as { voices?: Array<{ voice_id?: string; name?: string }> };
  const list = (j.voices ?? []).filter((v) => typeof v.voice_id === "string").map((v) => ({ id: String(v.voice_id).toLowerCase(), name: String(v.name || v.voice_id) }));
  voiceCache = { at: Date.now(), list };
  return list;
}

const VOICE_ID = /^[a-z0-9_-]{1,40}$/i;

/** Speaks `text` and returns the audio (MP3). */
export async function speak(body: { text?: unknown; voice?: unknown; speed?: unknown }) {
  const text = typeof body.text === "string" ? body.text.trim().slice(0, 4000) : "";
  if (!text) throw new VoiceError(400, "Nothing to say.");
  const voice = typeof body.voice === "string" && VOICE_ID.test(body.voice) ? body.voice : "eve";
  const speed = typeof body.speed === "number" && Number.isFinite(body.speed) ? Math.max(0.7, Math.min(1.5, body.speed)) : 1;
  const a = await auth();
  if (!a) throw new VoiceError(401, "Grok's voice needs a Grok sign-in or an xAI key. Add one in Settings → Model.");
  const res = await call(
    "/tts",
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ text, voice_id: voice, language: "auto", speed, output_format: { codec: "mp3", sample_rate: 24000, bit_rate: 64000 } }),
    },
    a,
  );
  return { audio: Buffer.from(await res.arrayBuffer()), type: res.headers.get("content-type") || "audio/mpeg" };
}

/** Turns a short recording into text. */
export async function listen(audio: Buffer, mime: string) {
  if (audio.length < 800) return { text: "" };
  const a = await auth();
  if (!a) throw new VoiceError(401, "Listening needs a Grok sign-in or an xAI key. Add one in Settings → Model.");
  const form = new FormData();
  const ext = /ogg/.test(mime) ? "ogg" : /mp4|m4a/.test(mime) ? "m4a" : /wav/.test(mime) ? "wav" : "webm";
  // The file has to be the last field.
  form.append("file", new Blob([new Uint8Array(audio)], { type: mime || "audio/webm" }), `speech.${ext}`);
  const res = await call("/stt", { method: "POST", body: form }, a);
  const j = (await res.json()) as { text?: string };
  return { text: typeof j.text === "string" ? j.text.trim() : "" };
}

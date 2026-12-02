import type { ChatRequest, Provider, StreamEvent, WireMessage } from "../shared/types";
import { accountOf } from "../shared/defaults";
import { bridge, BridgeError } from "./bridge";

type Emit = (e: StreamEvent) => void;

function headersFor(p: Provider): Record<string, string> {
  const h: Record<string, string> = { "content-type": "application/json" };
  if (p.apiKey) h.authorization = `Bearer ${p.apiKey}`;
  try {
    const host = new URL(p.baseUrl).hostname;
    if (host === "api.anthropic.com" && p.apiKey) {
      h["x-api-key"] = p.apiKey;
      h["anthropic-version"] = "2023-06-01";
    }
    if (host === "openrouter.ai") {
      h["http-referer"] = "https://github.com/cocabibi/axiom-releases";
      h["x-title"] = "Axiom";
    }
  } catch {
    /* bad URL is reported by fetch */
  }
  return h;
}

function toOpenAI(m: WireMessage) {
  if (m.role !== "user" || !m.images?.length) return { role: m.role, content: m.content };
  return {
    role: m.role,
    content: [
      { type: "text", text: m.content || "(see image)" },
      ...m.images.map((img) => ({ type: "image_url", image_url: { url: `data:${img.mime};base64,${img.data}` } })),
    ],
  };
}

function friendly(status: number, body: string, p: Provider): string {
  let detail = body;
  try {
    const j = JSON.parse(body);
    detail = j.error?.message ?? j.message ?? j.error ?? body;
    if (typeof detail !== "string") detail = JSON.stringify(detail);
  } catch {
    /* not JSON */
  }
  detail = String(detail).slice(0, 300);
  if (status === 401 || status === 403) return `${p.label || "The provider"} rejected the API key. Check it in Settings → Model. (${detail})`;
  if (status === 404) return `Model "${p.model}" was not found at ${p.label || p.baseUrl}. Pick another model in Settings → Model. (${detail})`;
  if (status === 429) return `${p.label || "The provider"} is rate limiting or out of credits. Wait a moment or switch models. (${detail})`;
  if (status >= 500) return `${p.label || "The provider"} had a server error (${status}). Try again in a moment.`;
  return `${p.label || "The provider"} returned ${status}: ${detail}`;
}

async function streamOpenAI(req: ChatRequest, emit: Emit, signal: AbortSignal) {
  const p = req.provider;
  const base = p.baseUrl.replace(/\/+$/, "");
  const body: Record<string, unknown> = {
    model: req.model || p.model,
    messages: req.messages.map(toOpenAI),
    stream: true,
  };
  const temperature = req.temperature ?? p.temperature;
  if (typeof temperature === "number") body.temperature = temperature;
  if (p.reasoningEffort) body.reasoning_effort = p.reasoningEffort;
  if (req.maxTokens) body.max_tokens = req.maxTokens;
  if (req.json && p.jsonMode !== false) body.response_format = { type: "json_object" };

  let res: Response;
  let attempt = 0;
  for (;;) {
    try {
      res = await fetch(`${base}/chat/completions`, { method: "POST", headers: headersFor(p), body: JSON.stringify(body), signal });
    } catch (e) {
      if (signal.aborted) throw e;
      const msg = e instanceof Error ? e.message : String(e);
      throw new Error(`Can't reach ${p.label || base}. Check your connection${/x\.ai|openai|anthropic|google/.test(base) ? ", or set a school relay in Settings → Model if this network blocks it" : ""}. (${msg})`);
    }
    if (res.ok) break;
    const text = await res.text().catch(() => "");
    // Some providers reject response_format or temperature. Retry once without them.
    if (res.status === 400 && attempt === 0 && /response_format|json_object|temperature/i.test(text)) {
      delete body.response_format;
      if (/temperature/i.test(text)) delete body.temperature;
      attempt++;
      continue;
    }
    throw new Error(friendly(res.status, text, p));
  }
  if (!res.body) throw new Error("The provider sent an empty response.");

  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = "";
  let gotText = false;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let nl: number;
    while ((nl = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, nl).trim();
      buf = buf.slice(nl + 1);
      if (!line.startsWith("data:")) continue;
      const data = line.slice(5).trim();
      if (!data || data === "[DONE]") continue;
      let j: any;
      try {
        j = JSON.parse(data);
      } catch {
        continue;
      }
      if (j.error) throw new Error(j.error.message ?? JSON.stringify(j.error));
      if (j.usage) emit({ t: "usage", usage: j.usage });
      const delta = j.choices?.[0]?.delta ?? {};
      const think = delta.reasoning_content ?? delta.reasoning;
      if (typeof think === "string" && think) emit({ t: "reasoning", text: think });
      if (typeof delta.content === "string" && delta.content) {
        gotText = true;
        emit({ t: "delta", text: delta.content });
      }
    }
  }
  if (!gotText) emit({ t: "notice", text: "The model returned no text." });
}

async function streamAccount(account: string, req: ChatRequest, emit: Emit, signal: AbortSignal) {
  let sent = "";
  const r = await bridge.call(
    "chat",
    {
      account,
      model: req.model || req.provider.model || undefined,
      effort: req.provider.reasoningEffort || undefined,
      messages: req.messages.map((m) => ({ role: m.role, content: m.content, ...(m.images?.length ? { images: m.images } : {}) })),
      json: !!req.json,
    },
    {
      signal,
      onText: (t) => {
        sent += t;
        emit({ t: "delta", text: t });
      },
      onThink: (t) => emit({ t: "reasoning", text: t }),
    },
  );
  // Whatever did not arrive as progress arrives now.
  if (r.text.length > sent.length && r.text.startsWith(sent)) emit({ t: "delta", text: r.text.slice(sent.length) });
  else if (!sent && r.text) emit({ t: "delta", text: r.text });
  const usage = r.meta?.usage;
  if (usage) emit({ t: "usage", usage });
}

export async function runChat(req: ChatRequest, emit: Emit, signal: AbortSignal) {
  const account = accountOf(req.provider?.baseUrl);
  try {
    if (account) await streamAccount(account, req, emit, signal);
    else await streamOpenAI(req, emit, signal);
    emit({ t: "done" });
  } catch (e) {
    if (signal.aborted) return emit({ t: "done", aborted: true });
    if (e instanceof BridgeError) {
      const status = e.code === "not_signed_in" ? 401 : e.code === "limit" ? 429 : 500;
      return emit({ t: "error", message: e.message, code: e.code, status });
    }
    emit({ t: "error", message: e instanceof Error ? e.message : String(e) });
  }
}

export async function listModels(p: Provider): Promise<{ models: { id: string; label?: string }[]; error?: string }> {
  const account = accountOf(p.baseUrl);
  if (account) {
    try {
      const accounts = (await bridge.accounts(false)) as Array<{ id: string; models?: Array<string | { id: string; label?: string }> }>;
      const a = accounts.find((x) => x.id === account);
      const models = (a?.models ?? []).map((m) => (typeof m === "string" ? { id: m } : { id: m.id, label: m.label }));
      return { models };
    } catch (e) {
      return { models: [], error: e instanceof Error ? e.message : String(e) };
    }
  }
  try {
    const res = await fetch(`${p.baseUrl.replace(/\/+$/, "")}/models`, { headers: headersFor(p), signal: AbortSignal.timeout(15000) });
    const text = await res.text();
    if (!res.ok) return { models: [], error: friendly(res.status, text, p) };
    const j = JSON.parse(text);
    const list: any[] = Array.isArray(j.data) ? j.data : Array.isArray(j.models) ? j.models : Array.isArray(j) ? j : [];
    const models = list
      .map((m) => (typeof m === "string" ? { id: m } : { id: String(m.id ?? m.name ?? "").replace(/^models\//, ""), label: m.display_name ?? m.displayName }))
      .filter((m) => m.id)
      .sort((a, b) => a.id.localeCompare(b.id));
    return { models };
  } catch (e) {
    return { models: [], error: e instanceof Error ? e.message : String(e) };
  }
}

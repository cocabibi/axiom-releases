import type { ChatRequest, Provider, WireMessage } from "@shared/types";
import { DEFAULT_PROMPTS, type PromptKey } from "@shared/prompts";
import { personaPrompt } from "@shared/companions";
import { parseJsonLoose } from "@shared/json";
import { streamChat, ApiError } from "./api";
import { useStore } from "./store";
import { ARM_GROUPS, insights } from "./learning";
import { memoryPrompt } from "./memory";

export function prompt(key: PromptKey): string {
  const custom = useStore.getState().data.settings.settings.prompts?.[key];
  return custom && custom.trim() ? custom : DEFAULT_PROMPTS[key];
}

export function provider(): Provider {
  return useStore.getState().data.settings.settings.provider;
}

export function hasModel(): boolean {
  const p = provider();
  if (!p?.baseUrl) return false;
  if (p.baseUrl.startsWith("account://")) return true;
  return !!p.model;
}

/** Persona + what Teach Me has measured about how this learner learns. */
export function learnerContext(opts: { remember?: boolean } = {}): string {
  const { data } = useStore.getState();
  const s = data.settings.settings;
  const parts = [personaPrompt(s.companion)];
  const myStyle = data.model.learner.myStyle as { on?: boolean; text?: string } | undefined;
  if (myStyle?.on !== false && myStyle?.text?.trim()) parts.push(`THE LEARNER'S OWN TEACHING STYLE (they wrote this; follow it): ${myStyle.text.trim()}`);
  const top = insights(data.model.learner).filter((i) => i.group === "modality").slice(0, 2);
  if (top.length) {
    const lines = top.map((i) => `${i.label} works for them (${Math.round(i.rate * 100)}% success over ${Math.round(i.n)} lessons).`);
    parts.push(`MEASURED: ${lines.join(" ")}`);
  }
  const mem = memoryPrompt(data.model.learner, !!opts.remember);
  if (mem) parts.push(mem);
  return parts.join("\n\n");
}

export interface AskOptions {
  system: string;
  messages: WireMessage[];
  json?: boolean;
  fast?: boolean;
  maxTokens?: number;
  temperature?: number;
  signal?: AbortSignal;
  onDelta?: (t: string, full: string) => void;
  onReasoning?: (t: string) => void;
}

export async function ask(opts: AskOptions) {
  const p = provider();
  if (!p?.baseUrl) throw new ApiError(400, "No model is set up yet. Open Settings → Model.");
  const req: ChatRequest = {
    provider: p,
    model: opts.fast && p.fastModel ? p.fastModel : p.model || undefined,
    messages: [{ role: "system", content: opts.system }, ...opts.messages],
    json: opts.json,
    maxTokens: opts.maxTokens,
    temperature: opts.temperature,
  };
  return streamChat(req, { onDelta: opts.onDelta, onReasoning: opts.onReasoning }, opts.signal);
}

/**
 * Ask for JSON and parse it, retrying once with a nudge when the model
 * returns something unusable.
 */
export async function askJson<T>(opts: AskOptions & { validate?: (v: unknown) => v is T; retries?: number }): Promise<T> {
  const retries = opts.retries ?? 1;
  let messages = opts.messages;
  let lastText = "";
  for (let attempt = 0; attempt <= retries; attempt++) {
    const { text, aborted } = await ask({ ...opts, messages, json: true });
    if (aborted) throw new DOMException("Aborted", "AbortError");
    lastText = text;
    const v = parseJsonLoose<T>(text);
    if (v && (!opts.validate || opts.validate(v))) return v;
    messages = [
      ...opts.messages,
      { role: "assistant", content: text.slice(0, 4000) },
      { role: "user", content: "That was not valid JSON in the required shape. Return ONLY the JSON object, complete, with no prose." },
    ];
  }
  throw new ApiError(502, `The model's answer couldn't be read${lastText ? "" : " (it was empty)"}. Try again, or pick a different model in Settings.`);
}

export function errorText(e: unknown): string {
  if (e instanceof DOMException && e.name === "AbortError") return "Stopped.";
  if (e instanceof ApiError) {
    if (e.code === "not_signed_in") return `${e.message} Open Settings → Model to sign in.`;
    return e.message;
  }
  return e instanceof Error ? e.message : String(e);
}

export const isAbort = (e: unknown) => e instanceof DOMException && e.name === "AbortError";

export function styleInstructions(style: { modality: string; length: string; challenge: string }) {
  const g = ARM_GROUPS as unknown as Record<string, Record<string, { prompt: string }>>;
  return [g.modality[style.modality]?.prompt, g.length[style.length]?.prompt, g.challenge[style.challenge]?.prompt].filter(Boolean).join(" ");
}

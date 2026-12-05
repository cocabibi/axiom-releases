import type { ChatRequest, StreamEvent } from "@shared/types";

const H = { "x-axiom": "1" };

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
    public code?: string,
  ) {
    super(message);
  }
}

async function check(res: Response) {
  if (res.ok) return res;
  let msg = `${res.status} ${res.statusText}`;
  try {
    const j = await res.json();
    msg = j.error ?? msg;
  } catch {
    /* not JSON */
  }
  throw new ApiError(res.status, msg);
}

export async function getJson<T>(url: string): Promise<T> {
  const res = await check(await fetch(url, { headers: H, cache: "no-store" }));
  return res.json() as Promise<T>;
}

export async function sendJson<T>(url: string, method: string, body: unknown, opts: { keepalive?: boolean } = {}): Promise<T> {
  const res = await check(
    await fetch(url, {
      method,
      headers: { ...H, "content-type": "application/json" },
      body: JSON.stringify(body),
      keepalive: opts.keepalive,
    }),
  );
  return res.json() as Promise<T>;
}

export async function uploadFile(file: Blob, mime: string): Promise<{ id: string; mime: string; size: number }> {
  const res = await check(await fetch("/api/files", { method: "POST", headers: { ...H, "content-type": mime }, body: file }));
  return res.json();
}

export const fileUrl = (id: string) => `/api/files/${encodeURIComponent(id)}`;

/**
 * Stream a chat completion from the local server (NDJSON events).
 * Resolves with the full text; throws ApiError on a model error.
 */
export async function streamChat(
  req: ChatRequest,
  handlers: { onDelta?: (t: string, full: string) => void; onReasoning?: (t: string) => void; onNotice?: (t: string) => void },
  signal?: AbortSignal,
): Promise<{ text: string; reasoning: string; aborted: boolean }> {
  let res: Response;
  try {
    res = await fetch("/api/chat", { method: "POST", headers: { ...H, "content-type": "application/json" }, body: JSON.stringify(req), signal });
  } catch (e) {
    if (signal?.aborted) return { text: "", reasoning: "", aborted: true };
    throw new ApiError(0, "Teach Me's local server isn't responding. Restart Teach Me.");
  }
  await check(res);
  if (!res.body) throw new ApiError(500, "Empty response");
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = "";
  let text = "";
  let reasoning = "";
  let aborted = false;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      let nl: number;
      while ((nl = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, nl);
        buf = buf.slice(nl + 1);
        if (!line.trim()) continue;
        let ev: StreamEvent;
        try {
          ev = JSON.parse(line);
        } catch {
          continue;
        }
        if (ev.t === "delta") {
          text += ev.text;
          handlers.onDelta?.(ev.text, text);
        } else if (ev.t === "reasoning") {
          reasoning += ev.text;
          handlers.onReasoning?.(ev.text);
        } else if (ev.t === "notice") handlers.onNotice?.(ev.text);
        else if (ev.t === "error") throw new ApiError(ev.status ?? 500, ev.message, ev.code);
        else if (ev.t === "done") aborted = !!ev.aborted;
      }
    }
  } catch (e) {
    if (signal?.aborted) return { text, reasoning, aborted: true };
    throw e;
  }
  return { text, reasoning, aborted: aborted || !!signal?.aborted };
}

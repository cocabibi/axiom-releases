// How Axiom reaches the internet: directly, through the computer's proxy, or
// through a proxy address the learner enters (VPN apps that run as a proxy show
// one, like http://127.0.0.1:8080). A VPN that covers the whole computer needs
// nothing here: every connection already goes through it.
//
// In the desktop app, the browser engine's network stack makes the calls when a
// proxy is in use, so system proxies, PAC files and proxy sign-ins all work. The
// accounts bridge and the Claude, ChatGPT and Gemini tools it runs get the same
// proxy through the standard HTTPS_PROXY variables.
import { readJson, writeJson } from "./store";
import { bridge } from "./bridge";

export type ProxyMode = "auto" | "custom" | "off";
export interface ProxyConfig {
  mode: ProxyMode;
  url: string;
}

/** Provided by the desktop shell. */
export interface NetworkHost {
  fetch: typeof fetch;
  setProxy(cfg: { mode?: "direct" | "system" | "fixed_servers"; proxyRules?: string; proxyBypassRules?: string }): Promise<void>;
  resolveProxy(url: string): Promise<string>;
}

const nodeFetch = globalThis.fetch.bind(globalThis);
let host: NetworkHost | null = null;
let route: { through: string | null; via: "system" | "custom" | null } = { through: null, via: null };

const LOCAL = /^https?:\/\/(localhost|127\.\d+\.\d+\.\d+|\[::1\])(:\d+)?\//i;

/**
 * The fetch every model, voice and sync call uses. It is installed before
 * anything else wraps fetch (the school relay wraps this one).
 */
export const routedFetch: typeof fetch = (input, init) => {
  const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  if (host && route.through && !LOCAL.test(url)) return host.fetch(input, init);
  return nodeFetch(input, init);
};

export function readProxy(): ProxyConfig {
  const raw = readJson<Partial<ProxyConfig>>("proxy.json", {});
  const mode: ProxyMode = raw.mode === "custom" || raw.mode === "off" ? raw.mode : "auto";
  return { mode, url: typeof raw.url === "string" ? raw.url : "" };
}

/** Accepts host:port too, and fills in http://. */
export function cleanProxyUrl(raw: string): string | null {
  const s = raw.trim();
  if (!s) return null;
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(s) ? s : `http://${s}`;
  try {
    const u = new URL(withScheme);
    if (!["http:", "https:", "socks5:", "socks4:", "socks:"].includes(u.protocol) || !u.hostname || !u.port) return null;
    return `${u.protocol}//${u.username ? `${u.username}${u.password ? `:${u.password}` : ""}@` : ""}${u.hostname}:${u.port}`;
  } catch {
    return null;
  }
}

/** Chromium's answer ("PROXY host:port; DIRECT") to a proxy URL, or null for direct. */
function fromResolved(answer: string): string | null {
  const first = answer.split(";")[0].trim();
  const m = /^(PROXY|HTTPS|SOCKS5?|SOCKS4)\s+(\S+)$/i.exec(first);
  if (!m) return null;
  const kind = m[1].toUpperCase();
  const scheme = kind === "HTTPS" ? "https" : kind.startsWith("SOCKS") ? (kind === "SOCKS4" ? "socks4" : "socks5") : "http";
  return `${scheme}://${m[2]}`;
}

/** Point the child processes (bridge, account tools) at the proxy, or at nothing. */
function setChildEnv(url: string | null) {
  const keys = ["HTTPS_PROXY", "HTTP_PROXY", "https_proxy", "http_proxy", "ALL_PROXY", "all_proxy"];
  for (const k of keys) delete process.env[k];
  if (url) {
    // Most tools only speak to HTTP proxies; SOCKS goes in ALL_PROXY for those that can.
    if (/^https?:/.test(url)) {
      process.env.HTTPS_PROXY = process.env.HTTP_PROXY = process.env.https_proxy = process.env.http_proxy = url;
    }
    process.env.ALL_PROXY = process.env.all_proxy = url;
    process.env.NO_PROXY = process.env.no_proxy = "localhost,127.0.0.1,::1";
    // Node's own fetch follows these variables only when asked to.
    process.env.NODE_USE_ENV_PROXY = "1";
  } else {
    delete process.env.NODE_USE_ENV_PROXY;
  }
}

/** Apply the saved setting. Restarts the accounts bridge so it picks up the change. */
export async function applyProxy(cfg = readProxy()) {
  let through: string | null = null;
  let via: typeof route.via = null;
  if (cfg.mode === "custom") {
    through = cleanProxyUrl(cfg.url);
    via = through ? "custom" : null;
  }
  if (host) {
    try {
      if (through) await host.setProxy({ mode: "fixed_servers", proxyRules: through, proxyBypassRules: "<local>;localhost;127.0.0.1;[::1]" });
      else if (cfg.mode === "auto") {
        await host.setProxy({ mode: "system" });
        through = fromResolved(await host.resolveProxy("https://api.x.ai/"));
        via = through ? "system" : null;
      } else await host.setProxy({ mode: "direct" });
    } catch (e) {
      console.error("[network] proxy setup failed", e);
    }
  }
  const changed = through !== route.through;
  route = { through, via };
  setChildEnv(through);
  if (changed) await bridge.close();
  return status();
}

export function status() {
  const cfg = readProxy();
  return { ...cfg, through: route.through, via: route.via, desktop: !!host };
}

export async function saveProxy(body: { mode?: unknown; url?: unknown }) {
  const prev = readProxy();
  const mode: ProxyMode = body.mode === "custom" || body.mode === "off" || body.mode === "auto" ? body.mode : prev.mode;
  const rawUrl = typeof body.url === "string" ? body.url : prev.url;
  if (mode === "custom" && !cleanProxyUrl(rawUrl)) throw new Error("That proxy address doesn't look right. Use the address your VPN app shows, like 127.0.0.1:8080 or http://127.0.0.1:8080.");
  writeJson("proxy.json", { mode, url: mode === "custom" ? cleanProxyUrl(rawUrl) : rawUrl });
  return applyProxy();
}

/** Called once by the desktop shell. Follows proxy changes (a VPN turned on or off) while running. */
export async function setNetworkHost(h: NetworkHost) {
  host = h;
  await applyProxy();
  setInterval(() => {
    if (readProxy().mode === "auto") void applyProxy();
  }, 60000).unref?.();
}

const SERVICES = [
  { id: "grok", label: "Grok (xAI)", url: "https://api.x.ai/v1/models" },
  { id: "chatgpt", label: "ChatGPT (OpenAI)", url: "https://api.openai.com/v1/models" },
  { id: "claude", label: "Claude (Anthropic)", url: "https://api.anthropic.com/v1/models" },
  { id: "gemini", label: "Gemini (Google)", url: "https://generativelanguage.googleapis.com/v1beta/models" },
];

/**
 * Can each AI service be reached from here? Any answer from the service itself
 * counts (it will say "no key", which is fine); a block page, a timeout or a
 * refused connection does not.
 */
export async function checkServices() {
  return Promise.all(
    SERVICES.map(async (s) => {
      const start = Date.now();
      try {
        const res = await fetch(s.url, { method: "GET", signal: AbortSignal.timeout(9000), redirect: "manual" });
        const type = res.headers.get("content-type") || "";
        // A filter answers with its own HTML page or a redirect; the services answer with JSON.
        const ok = type.includes("json");
        const text = ok ? "" : (await res.text().catch(() => "")).slice(0, 2000);
        const blocked = !ok && /block|filter|restricted|not allowed|denied|administrator|securly|goguardian|lightspeed|fortiguard|content keeper|smoothwall/i.test(text);
        return { ...s, ok, ms: Date.now() - start, note: ok ? "" : blocked ? "Blocked by this network" : `Unexpected answer (${res.status})` };
      } catch (e) {
        const msg = e instanceof Error ? (e.name === "TimeoutError" ? "No answer (timed out)" : e.message) : String(e);
        return { ...s, ok: false, ms: Date.now() - start, note: msg.slice(0, 160) };
      }
    }),
  );
}

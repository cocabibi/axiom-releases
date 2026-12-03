// Axiom's local server: serves the app and a small JSON API on 127.0.0.1.
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { createRequire } from "node:module";
import type { ChatRequest, StreamEvent } from "../shared/types";
import { dataDir, ensureDir, readJson, readState, sealSettings, STATE_FILES, writeJson } from "./store";
export { setSecretCodec } from "./store";
import { resourcesDir, staticDir } from "./paths";
import { runChat, listModels } from "./llm";
import { bridge } from "./bridge";
import * as sync from "./sync";
import * as voice from "./voice";
import * as network from "./network";
export { setNetworkHost } from "./network";

const VERSION = process.env.AXIOM_VERSION || "2.0.0";
const req = createRequire(__filename);

// Every call goes through the proxy or VPN setting first, then the school relay.
globalThis.fetch = network.routedFetch;

// Route model calls through the school relay when one is set (no-op otherwise).
try {
  req(path.join(resourcesDir(), "server", "axiom-school-relay.cjs"));
} catch {
  /* relay shim is optional */
}

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
  ".ttf": "font/ttf",
  ".wasm": "application/wasm",
  ".pdf": "application/pdf",
  ".txt": "text/plain; charset=utf-8",
  ".md": "text/plain; charset=utf-8",
  ".map": "application/json",
  ".webmanifest": "application/manifest+json",
  ".8xp": "application/octet-stream",
};

const EXT_FOR_MIME: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
  "image/gif": "gif",
  "application/pdf": "pdf",
  "text/plain": "txt",
};

class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

function send(res: http.ServerResponse, status: number, body: unknown, headers: Record<string, string> = {}) {
  const text = typeof body === "string" ? body : JSON.stringify(body);
  res.writeHead(status, {
    "content-type": typeof body === "string" ? "text/plain; charset=utf-8" : "application/json; charset=utf-8",
    "cache-control": "no-store",
    ...headers,
  });
  res.end(text);
}

async function readBody(req: http.IncomingMessage, limit = 60 * 1024 * 1024): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > limit) throw new HttpError(413, "Too large");
    chunks.push(chunk as Buffer);
  }
  return Buffer.concat(chunks);
}

async function readJsonBody<T>(req: http.IncomingMessage): Promise<T> {
  const buf = await readBody(req);
  try {
    return JSON.parse(buf.toString("utf8") || "{}") as T;
  } catch {
    throw new HttpError(400, "Bad JSON");
  }
}

const LOCAL_HOSTS = new Set(["127.0.0.1", "localhost", "[::1]"]);

/**
 * Only Axiom's own pages may call the API: not other websites (DNS rebinding,
 * cross-site requests) and not other apps' pages on other localhost ports.
 */
function allowed(req: http.IncomingMessage): boolean {
  const hostHeader = req.headers.host || "";
  const host = hostHeader.replace(/:\d+$/, "");
  if (!LOCAL_HOSTS.has(host)) return false;
  const site = req.headers["sec-fetch-site"];
  if (site === "cross-site" || site === "same-site") return false;
  const origin = req.headers.origin;
  if (origin && origin !== `http://${hostHeader}`) return false;
  return true;
}

// ---------- state ----------

let writeChain = Promise.resolve();
function queueWrite(fn: () => void) {
  writeChain = writeChain.then(fn, fn).catch((e) => console.error("[state] write failed", e));
  return writeChain;
}

// ---------- files (attachments) ----------

const imagesDir = () => path.join(dataDir(), "images");
const FILE_ID = /^[a-f0-9]{24}\.(png|jpg|webp|gif|pdf|txt|docx|doc)$/;

async function saveFile(req: http.IncomingMessage) {
  const mime = String(req.headers["content-type"] || "application/octet-stream").split(";")[0].trim();
  const ext = EXT_FOR_MIME[mime] || (mime.startsWith("text/") ? "txt" : "");
  if (!ext) throw new HttpError(415, `Can't attach ${mime}`);
  const buf = await readBody(req, 30 * 1024 * 1024);
  const id = `${crypto.createHash("sha256").update(buf).digest("hex").slice(0, 24)}.${ext}`;
  ensureDir(imagesDir());
  const file = path.join(imagesDir(), id);
  if (!fs.existsSync(file)) fs.writeFileSync(file, buf);
  return { id, mime, size: buf.length };
}

// ---------- photos (Wikimedia Commons, no key) ----------

const photoCache = new Map<string, unknown>();
async function searchPhoto(q: string) {
  const key = q.toLowerCase().trim();
  if (photoCache.has(key)) return photoCache.get(key);
  const url =
    "https://commons.wikimedia.org/w/api.php?" +
    new URLSearchParams({
      action: "query",
      format: "json",
      origin: "*",
      generator: "search",
      gsrsearch: `${q} filetype:bitmap`,
      gsrnamespace: "6",
      gsrlimit: "6",
      prop: "imageinfo",
      iiprop: "url|extmetadata|mime",
      iiurlwidth: "960",
    });
  const res = await fetch(url, { headers: { "user-agent": "Axiom/2 (learning app)" }, signal: AbortSignal.timeout(12000) });
  if (!res.ok) throw new HttpError(502, `Photo search failed (${res.status})`);
  const j: any = await res.json();
  const pages: any[] = Object.values(j?.query?.pages ?? {}).sort((a: any, b: any) => (a.index ?? 0) - (b.index ?? 0));
  const results = pages
    .map((p) => {
      const ii = p.imageinfo?.[0];
      if (!ii || !/^image\/(jpeg|png|webp)/.test(ii.mime ?? "")) return null;
      const meta = ii.extmetadata ?? {};
      const strip = (s?: string) => (s ? s.replace(/<[^>]+>/g, "").trim() : "");
      return {
        url: ii.thumburl || ii.url,
        page: ii.descriptionurl,
        title: String(p.title || "").replace(/^File:/, "").replace(/\.[a-z]+$/i, ""),
        credit: strip(meta.Artist?.value) || "Wikimedia Commons",
        license: strip(meta.LicenseShortName?.value),
      };
    })
    .filter(Boolean);
  const out = { results };
  photoCache.set(key, out);
  return out;
}

// ---------- local models (Ollama, LM Studio, llama.cpp, ...) ----------

const LOCAL_SERVERS = [
  { id: "ollama", label: "Ollama", base: "http://127.0.0.1:11434" },
  { id: "lmstudio", label: "LM Studio", base: "http://127.0.0.1:1234" },
  { id: "llamacpp", label: "llama.cpp / LocalAI", base: "http://127.0.0.1:8080" },
  { id: "jan", label: "Jan", base: "http://127.0.0.1:1337" },
  { id: "vllm", label: "vLLM", base: "http://127.0.0.1:8000" },
  { id: "kobold", label: "KoboldCpp", base: "http://127.0.0.1:5001" },
];

async function detectLocalModels() {
  const probe = async (s: (typeof LOCAL_SERVERS)[number]) => {
    try {
      const res = await fetch(`${s.base}/v1/models`, { signal: AbortSignal.timeout(900) });
      if (!res.ok) return null;
      const j: any = await res.json();
      const models: string[] = (Array.isArray(j.data) ? j.data : Array.isArray(j.models) ? j.models : []).map((m: any) => String(m.id ?? m.name ?? "")).filter(Boolean);
      // Skip embedding-only models; they can't chat.
      const chat = models.filter((m) => !/embed|bge-|e5-|nomic-embed|rerank/i.test(m));
      return { id: s.id, label: s.label, baseUrl: `${s.base}/v1`, models: chat.length ? chat : models };
    } catch {
      return null;
    }
  };
  return (await Promise.all(LOCAL_SERVERS.map(probe))).filter(Boolean);
}

// ---------- TI-84 ROM + save states ----------

function romPath() {
  const local = path.join(dataDir(), "calculator", "ti84.rom");
  if (fs.existsSync(local)) return local;
  // 1.x kept the ROM in the sync folder when sync was on.
  const cfg = readJson<{ enabled?: boolean; folder?: string }>("sync.json", {});
  if (cfg.enabled && cfg.folder) {
    const synced = path.join(cfg.folder, "ti84.rom");
    if (fs.existsSync(synced)) return synced;
  }
  return local;
}
function statePath(key: string) {
  const safe = key.replace(/[^a-zA-Z0-9_.-]+/g, "_").slice(0, 120);
  return path.join(dataDir(), "calculator", "states", `${safe}.bin`);
}

// ---------- static ----------

// Scripts only from Axiom itself; no inline scripts, no eval. Photos may come from
// Wikimedia, simulations from PhET; model calls go through this server.
const CSP = [
  "default-src 'self'",
  "script-src 'self' 'wasm-unsafe-eval'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https://upload.wikimedia.org",
  "font-src 'self' data:",
  "connect-src 'self'",
  "worker-src 'self' blob:",
  "frame-src 'self' https://phet.colorado.edu",
  "media-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'self'",
].join("; ");

function serveStatic(req: http.IncomingMessage, res: http.ServerResponse, pathname: string) {
  const root = staticDir();
  let rel = decodeURIComponent(pathname);
  if (rel.endsWith("/")) rel += "index.html";
  const file = path.normalize(path.join(root, rel));
  if (!file.startsWith(path.normalize(root))) return send(res, 403, "Forbidden");
  let target = file;
  let isFile = false;
  try {
    isFile = fs.statSync(file).isFile();
  } catch {
    isFile = false;
  }
  if (!isFile) {
    // SPA fallback for app routes; real 404 for missing assets.
    if (path.extname(rel) && !rel.endsWith(".html")) return send(res, 404, "Not found");
    target = path.join(root, "index.html");
  }
  const ext = path.extname(target).toLowerCase();
  const immutable = /[\\/]assets[\\/]/.test(target) && ext !== ".html";
  res.writeHead(200, {
    "content-type": MIME[ext] || "application/octet-stream",
    "cache-control": immutable ? "public, max-age=31536000, immutable" : "no-cache",
    "x-content-type-options": "nosniff",
    "referrer-policy": "no-referrer",
    ...(ext === ".html" ? { "content-security-policy": CSP, "x-frame-options": "SAMEORIGIN" } : {}),
  });
  if (req.method === "HEAD") return res.end();
  fs.createReadStream(target).pipe(res);
}

// ---------- router ----------

async function handleApi(req: http.IncomingMessage, res: http.ServerResponse, url: URL) {
  const p = url.pathname;
  const m = req.method || "GET";

  if (p === "/api/health") return send(res, 200, { app: "axiom", version: VERSION, dataDir: dataDir() });

  if (!allowed(req)) return send(res, 403, "Forbidden");

  if (p === "/api/state" && m === "GET") {
    return send(res, 200, readState());
  }
  if (p === "/api/state" && m === "PUT") {
    const body = await readJsonBody<{ model?: unknown; sessions?: unknown; settings?: unknown }>(req);
    await queueWrite(() => {
      if (body.model) writeJson(STATE_FILES.model, body.model);
      if (body.sessions) writeJson(STATE_FILES.sessions, body.sessions);
      if (body.settings) writeJson(STATE_FILES.settings, sealSettings(body.settings));
    });
    return send(res, 200, { ok: true, savedAt: Date.now() });
  }

  if (p === "/api/chat" && m === "POST") {
    const body = await readJsonBody<ChatRequest>(req);
    if (!body.provider?.baseUrl) return send(res, 400, { error: "No model configured. Open Settings → Model." });
    const ac = new AbortController();
    res.on("close", () => {
      if (!res.writableFinished) ac.abort();
    });
    res.writeHead(200, { "content-type": "application/x-ndjson; charset=utf-8", "cache-control": "no-cache, no-transform", "x-accel-buffering": "no" });
    const emit = (e: StreamEvent) => {
      if (!res.writableEnded) res.write(JSON.stringify(e) + "\n");
    };
    await runChat(body, emit, ac.signal);
    return res.end();
  }

  if (p === "/api/models" && m === "POST") {
    const body = await readJsonBody<{ provider: ChatRequest["provider"] }>(req);
    return send(res, 200, await listModels(body.provider));
  }

  if (p === "/api/local-models" && m === "GET") return send(res, 200, { servers: await detectLocalModels() });

  if (p === "/api/accounts" && m === "GET") {
    try {
      return send(res, 200, { accounts: await bridge.accounts(url.searchParams.get("refresh") === "1") });
    } catch (e) {
      return send(res, 200, { accounts: [], error: e instanceof Error ? e.message : String(e) });
    }
  }
  if (p === "/api/accounts" && m === "POST") {
    const body = await readJsonBody<{ action: string; account: string }>(req);
    if (!["sign_in", "sign_out"].includes(body.action)) return send(res, 400, { error: "Unknown action" });
    try {
      const r = await bridge.call(body.action, { account: body.account }, { timeoutMs: 120000 });
      return send(res, 200, JSON.parse(r.text || "{}"));
    } catch (e) {
      return send(res, 200, { error: e instanceof Error ? e.message : String(e) });
    }
  }

  if (p === "/api/voice/status" && m === "GET") return send(res, 200, await voice.status(url.searchParams.get("refresh") === "1"));
  if (p === "/api/voice/voices" && m === "GET") {
    try {
      return send(res, 200, { voices: await voice.voices() });
    } catch (e) {
      return send(res, 200, { voices: [], error: e instanceof Error ? e.message : String(e) });
    }
  }
  if (p === "/api/voice/speak" && m === "POST") {
    try {
      const { audio, type } = await voice.speak(await readJsonBody(req));
      res.writeHead(200, { "content-type": type.startsWith("audio/") ? type : "audio/mpeg", "content-length": String(audio.length), "cache-control": "no-store" });
      return res.end(audio);
    } catch (e) {
      return send(res, e instanceof voice.VoiceError ? e.status : 500, { error: e instanceof Error ? e.message : String(e) });
    }
  }
  if (p === "/api/voice/listen" && m === "POST") {
    try {
      const audio = await readBody(req, 25 * 1024 * 1024);
      return send(res, 200, await voice.listen(audio, String(req.headers["content-type"] || "audio/webm")));
    } catch (e) {
      return send(res, e instanceof voice.VoiceError ? e.status : 500, { error: e instanceof Error ? e.message : String(e) });
    }
  }

  if (p === "/api/files" && m === "POST") return send(res, 200, await saveFile(req));
  if (p.startsWith("/api/files/") && (m === "GET" || m === "HEAD")) {
    const id = decodeURIComponent(p.slice("/api/files/".length));
    if (!FILE_ID.test(id)) return send(res, 404, "Not found");
    const file = path.join(imagesDir(), id);
    if (!fs.existsSync(file)) return send(res, 404, "Not found");
    res.writeHead(200, { "content-type": MIME[path.extname(id)] || "application/octet-stream", "cache-control": "private, max-age=31536000, immutable" });
    if (m === "HEAD") return res.end();
    return fs.createReadStream(file).pipe(res);
  }

  if (p === "/api/media" && m === "GET") {
    const q = (url.searchParams.get("q") || "").slice(0, 200);
    if (!q.trim()) return send(res, 400, { error: "Missing q" });
    return send(res, 200, await searchPhoto(q));
  }

  if (p === "/api/proxy" && m === "GET") return send(res, 200, await network.applyProxy());
  if (p === "/api/proxy" && m === "PUT") {
    try {
      return send(res, 200, await network.saveProxy(await readJsonBody(req)));
    } catch (e) {
      return send(res, 400, { error: e instanceof Error ? e.message : String(e) });
    }
  }
  if (p === "/api/proxy/check" && m === "GET") return send(res, 200, { services: await network.checkServices(), ...network.status() });

  if (p === "/api/relay" && m === "GET") return send(res, 200, readJson("relay.json", { url: "" }));
  if (p === "/api/relay" && m === "PUT") {
    const body = await readJsonBody<{ url?: string }>(req);
    const raw = String(body.url || "").trim();
    if (raw) {
      let u: URL;
      try {
        u = new URL(raw);
      } catch {
        return send(res, 400, { error: "That isn't a web address." });
      }
      if (u.protocol !== "https:") return send(res, 400, { error: "The relay has to start with https://" });
      if (u.username || u.password) return send(res, 400, { error: "Leave the user name and password out of the address." });
    }
    writeJson("relay.json", { url: raw });
    return send(res, 200, { url: raw });
  }

  if (p === "/api/sync" && m === "GET") return send(res, 200, await sync.pull());
  if (p === "/api/sync" && m === "POST") {
    const body = await readJsonBody<{ data: Record<string, unknown> }>(req);
    if (!body.data || typeof body.data !== "object") return send(res, 400, { error: "missing data" });
    return send(res, 200, await sync.push(body.data));
  }
  if (p === "/api/sync" && m === "PATCH") return send(res, 200, sync.configure(await readJsonBody(req)));

  if (p === "/api/sync/rom") {
    const key = url.searchParams.get("state");
    const file = key ? statePath(key) : romPath();
    if (m === "GET") {
      if (!fs.existsSync(file)) return send(res, 404, "No ROM");
      res.writeHead(200, { "content-type": "application/octet-stream", "cache-control": "no-store" });
      return fs.createReadStream(file).pipe(res);
    }
    if (m === "PUT") {
      const buf = await readBody(req, 16 * 1024 * 1024);
      if (!key && buf.length < 1024 * 1024) return send(res, 400, { error: "That is not a full ROM." });
      ensureDir(path.dirname(file));
      fs.writeFileSync(file, buf);
      return send(res, 200, { ok: true });
    }
  }

  if (p === "/api/inbox" && m === "GET") {
    const file = path.join(dataDir(), "inbox.jsonl");
    let events: unknown[] = [];
    try {
      events = fs
        .readFileSync(file, "utf8")
        .split("\n")
        .filter(Boolean)
        .map((l) => {
          try {
            return JSON.parse(l);
          } catch {
            return null;
          }
        })
        .filter(Boolean)
        .slice(-200);
    } catch {
      /* no inbox */
    }
    return send(res, 200, { events });
  }

  return send(res, 404, { error: "Not found" });
}

export interface StartOptions {
  port?: number;
  host?: string;
}

export function createServer() {
  return http.createServer(async (req, res) => {
    const url = new URL(req.url || "/", "http://127.0.0.1");
    try {
      if (url.pathname.startsWith("/api/")) await handleApi(req, res, url);
      else if (req.method === "GET" || req.method === "HEAD") serveStatic(req, res, url.pathname);
      else send(res, 405, "Method not allowed");
    } catch (e) {
      const status = e instanceof HttpError ? e.status : 500;
      if (!res.headersSent) send(res, status, { error: e instanceof Error ? e.message : String(e) });
      else res.end();
      if (status >= 500) console.error("[server]", e);
    }
  });
}

export function start(opts: StartOptions = {}): Promise<{ port: number; server: http.Server }> {
  const server = createServer();
  const port = opts.port ?? Number(process.env.PORT || 4319);
  const host = opts.host ?? "127.0.0.1";
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, host, () => {
      const addr = server.address();
      resolve({ port: typeof addr === "object" && addr ? addr.port : port, server });
    });
  });
}

export async function shutdown() {
  await bridge.close();
}

// Run directly: node dist-server/server.cjs
if (require.main === module) {
  start()
    .then(({ port }) => console.log(`Axiom server on http://127.0.0.1:${port} (data: ${dataDir()})`))
    .catch((e) => {
      console.error(e);
      process.exit(1);
    });
}

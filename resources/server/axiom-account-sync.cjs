"use strict";

const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const crypto = require("node:crypto");

const PREFIX = "axiom-sync-";
const FILE_RE = /[a-f0-9]{24}\.(?:png|jpg|webp|gif|pdf|docx|doc|txt)/g;
const MAX_BLOB = 4 * 1024 * 1024;
const MAX_BLOBS = 24 * 1024 * 1024;

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return null;
  }
}

function jwtPayload(token) {
  try {
    const part = String(token || "").split(".")[1];
    if (!part) return null;
    const pad = part.replace(/-/g, "+").replace(/_/g, "/");
    const json = Buffer.from(pad, "base64").toString("utf8");
    const value = JSON.parse(json);
    return value && typeof value === "object" ? value : null;
  } catch {
    return null;
  }
}

function whoFromJwt(payload) {
  if (!payload) return null;
  const email = payload.email || payload.preferred_username || payload.upn;
  return typeof email === "string" && email.includes("@") ? email : null;
}

function fingerprint(secret) {
  return crypto.createHash("sha256").update(String(secret)).digest("hex").slice(0, 12);
}

function publicData(data) {
  if (!data || typeof data !== "object") return data;
  const copy = { ...data };
  delete copy.settings;
  return copy;
}

function cloudRoots() {
  const home = os.homedir();
  return [
    process.env.OneDriveCommercial,
    process.env.OneDriveConsumer,
    process.env.OneDrive,
    path.join(home, "OneDrive"),
    path.join(home, "Dropbox"),
    path.join(home, "Google Drive", "My Drive"),
    path.join(home, "Google Drive"),
    path.join(home, "iCloudDrive"),
    path.join(home, "Library", "Mobile Documents", "com~apple~CloudDocs"),
  ].filter(Boolean);
}

function cloudRoot() {
  for (const dir of cloudRoots()) {
    try {
      if (fs.existsSync(dir)) return dir;
    } catch {
      /* ignore */
    }
  }
  return null;
}

function accountCloudFolders(accounts) {
  const root = cloudRoot();
  if (!root) return [];
  const dirs = [];
  const seen = new Set();
  for (const account of accounts) {
    if (!account?.mcp && !account?.files) continue;
    const key = String(account.id).replace(/[^a-z0-9:_-]+/gi, "").slice(0, 80);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    dirs.push(path.join(root, "Axiom Sync", key));
  }
  return dirs;
}

function accountCloudFolder(accounts) {
  return accountCloudFolders(accounts)[0] || null;
}

async function refreshGrok(dataDir) {
  const file = path.join(dataDir, "accounts", "grok.json");
  const saved = readJson(file);
  if (!saved?.access_token) return null;
  if ((saved.expires_at ?? 0) - Date.now() > 120000) return saved;
  if (!saved.refresh_token) return saved;
  const body = new URLSearchParams({
    grant_type: "refresh_token",
    refresh_token: saved.refresh_token,
    client_id: "b1a00492-073a-47ea-816f-4c329264a828",
  });
  const res = await fetch("https://auth.x.ai/oauth2/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" },
    body,
    signal: AbortSignal.timeout(20000),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || !json.access_token) return saved;
  const next = {
    ...saved,
    access_token: json.access_token,
    refresh_token: json.refresh_token || saved.refresh_token,
    expires_at: Date.now() + (json.expires_in || 21600) * 1000,
  };
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(next), { mode: 0o600 });
  return next;
}

function providerAccount(provider) {
  if (!provider?.apiKey || !provider.baseUrl || String(provider.baseUrl).startsWith("account://")) return null;
  let host = "";
  try {
    host = new URL(provider.baseUrl).hostname;
  } catch {
    return null;
  }
  const id = provider.id || "";
  const who = null;
  if (host.endsWith("x.ai") || id === "xai") {
    return xaiAccount(`xai-key:${fingerprint(provider.apiKey)}`, provider.label || "Grok", provider.apiKey, who);
  }
  if (host.endsWith("openai.com") || id === "openai") {
    return openaiAccount(`openai-key:${fingerprint(provider.apiKey)}`, provider.label || "ChatGPT", provider.apiKey, who);
  }
  if (host.endsWith("anthropic.com") || id === "anthropic") {
    return anthropicAccount(`claude-key:${fingerprint(provider.apiKey)}`, provider.label || "Claude", provider.apiKey, who);
  }
  if (host.includes("googleapis.com") || id === "gemini") {
    return geminiAccount(`gemini-key:${fingerprint(provider.apiKey)}`, provider.label || "Gemini", provider.apiKey, who);
  }
  return null;
}

function xaiAccount(id, label, token, who, mcp = false) {
  return { id, label, who, token, transport: "xai", files: true, mcp };
}

function openaiAccount(id, label, token, who) {
  // ChatGPT MCP sign-in is a Codex session, not a platform API key. The files API does not
  // accept it. The account id still lines up a shared drive folder on both computers.
  const mcp = String(id).startsWith("chatgpt:");
  return { id, label, who, token, transport: mcp ? null : "openai", files: !mcp, mcp };
}

function anthropicAccount(id, label, token, who) {
  return { id, label, who, token, transport: "anthropic", files: true };
}

function geminiAccount(id, label, token, who) {
  return { id, label, who, token, transport: "gemini", files: true };
}

function loadClaude() {
  const home = os.homedir();
  const cfg = readJson(path.join(home, ".claude.json")) || {};
  const oauth = cfg.oauthAccount || {};
  const creds = readJson(path.join(home, ".claude", ".credentials.json"));
  const token = creds?.claudeAiOauth?.accessToken || "";
  const id = oauth.accountUuid || oauth.emailAddress || oauth.uuid;
  if (!id && !token) return null;
  return {
    id: `claude:${id || fingerprint(token)}`,
    label: "Claude",
    who: typeof oauth.emailAddress === "string" ? oauth.emailAddress : null,
    token,
    transport: token ? "anthropic-oauth" : null,
    files: !!token,
    optionalFiles: true,
    mcp: true,
  };
}

function loadGemini() {
  const creds = readJson(path.join(os.homedir(), ".gemini", "oauth_creds.json"));
  if (!creds) return null;
  const payload = jwtPayload(creds.id_token || creds.access_token);
  const email = whoFromJwt(payload);
  const sub = payload?.sub || email;
  if (!sub && !creds.access_token) return null;
  return {
    id: `gemini:${sub || fingerprint(creds.access_token)}`,
    label: "Gemini",
    who: email,
    token: creds.access_token || "",
    transport: creds.access_token ? "gemini-bearer" : null,
    files: !!creds.access_token,
    optionalFiles: true,
    mcp: true,
  };
}

async function loadAccounts(dataDir) {
  const accounts = [];
  const settings = readJson(path.join(dataDir, "settings.json")) || {};
  const fromProvider = providerAccount(settings.settings?.provider);
  if (fromProvider) accounts.push(fromProvider);

  const grok = await refreshGrok(dataDir);
  if (grok?.access_token) {
    const payload = jwtPayload(grok.access_token);
    const sub = payload?.sub || payload?.email || fingerprint(grok.access_token);
    accounts.push(xaiAccount(`grok:${sub}`, "Grok", grok.access_token, whoFromJwt(payload), true));
  }

  const claude = loadClaude();
  if (claude) accounts.push(claude);
  const gemini = loadGemini();
  if (gemini) accounts.push(gemini);

  const codexFile = path.join(process.env.CODEX_HOME || path.join(os.homedir(), ".codex"), "auth.json");
  const codex = readJson(codexFile);
  const access = codex?.tokens?.access_token || codex?.access_token;
  const idToken = codex?.tokens?.id_token || codex?.id_token;
  if (access) {
    const payload = jwtPayload(idToken || access);
    const authClaim = payload?.["https://api.openai.com/auth"];
    const sub = codex?.tokens?.account_id || authClaim?.chatgpt_account_id || payload?.sub || payload?.email;
    if (sub) accounts.push(openaiAccount(`chatgpt:${sub}`, "ChatGPT", access, whoFromJwt(payload)));
  }

  const seen = new Set();
  return accounts.filter((account) => (seen.has(account.id) ? false : (seen.add(account.id), true)));
}

function snapshotName(deviceId) {
  return `${PREFIX}${String(deviceId).replace(/[^a-z0-9-]+/gi, "")}.json`;
}

function referencedIds(data) {
  const ids = new Set();
  const text = JSON.stringify(data ?? null);
  for (const match of text.matchAll(FILE_RE)) ids.add(match[0]);
  return [...ids];
}

function attachBlobs(envelope, imagesDir) {
  const blobs = {};
  let used = 0;
  if (!imagesDir) return envelope;
  for (const id of referencedIds(envelope.data)) {
    const file = path.join(imagesDir, id);
    let buf;
    try {
      const stat = fs.statSync(file);
      if (!stat.isFile() || stat.size > MAX_BLOB || used + stat.size > MAX_BLOBS) continue;
      buf = fs.readFileSync(file);
    } catch {
      continue;
    }
    blobs[id] = buf.toString("base64");
    used += buf.length;
  }
  return Object.keys(blobs).length ? { ...envelope, blobs } : envelope;
}

function writeBlobs(envelope, imagesDir) {
  if (!imagesDir || !envelope?.blobs) return;
  fs.mkdirSync(imagesDir, { recursive: true });
  for (const [id, b64] of Object.entries(envelope.blobs)) {
    if (!/^[a-f0-9]{24}\.(png|jpg|webp|gif|pdf|docx|doc|txt)$/.test(id)) continue;
    const dest = path.join(imagesDir, id);
    if (fs.existsSync(dest)) continue;
    try {
      fs.writeFileSync(dest, Buffer.from(b64, "base64"));
    } catch {
      /* ignore a bad attachment */
    }
  }
}

function parseSnapshot(buf) {
  const text = Buffer.isBuffer(buf) ? buf.toString("utf8") : String(buf || "");
  const value = JSON.parse(text);
  if (!value || typeof value !== "object" || !value.deviceId || !value.data) return null;
  value.data = publicData(value.data);
  delete value.blobs;
  return value;
}

async function xaiRequest(token, url, options = {}) {
  const res = await fetch(url, {
    ...options,
    headers: { authorization: `Bearer ${token}`, ...(options.headers || {}) },
    signal: options.signal || AbortSignal.timeout(30000),
  });
  return res;
}

async function listXai(token) {
  const files = [];
  let page = "";
  for (let i = 0; i < 6; i++) {
    const url = `https://api.x.ai/v1/files?limit=100${page ? `&pagination_token=${encodeURIComponent(page)}` : ""}`;
    const res = await xaiRequest(token, url);
    if (!res.ok) throw new Error(`Grok files ${res.status}`);
    const json = await res.json();
    for (const file of json.data || []) files.push(file);
    page = json.pagination_token || "";
    if (!page || (json.data || []).length < 100) break;
  }
  return files.filter((file) => String(file.filename || "").startsWith(PREFIX));
}

async function downloadXai(token, id) {
  const res = await xaiRequest(token, `https://api.x.ai/v1/files/${id}/content`);
  if (!res.ok) throw new Error(`Grok download ${res.status}`);
  return Buffer.from(await res.arrayBuffer());
}

async function uploadXai(token, filename, buf) {
  const form = new FormData();
  form.append("purpose", "assistants");
  form.append("file", new Blob([buf], { type: "application/json" }), filename);
  const res = await xaiRequest(token, "https://api.x.ai/v1/files", { method: "POST", body: form });
  if (!res.ok) throw new Error(`Grok upload ${res.status}: ${(await res.text()).slice(0, 180)}`);
  return res.json();
}

async function deleteXai(token, id) {
  await xaiRequest(token, `https://api.x.ai/v1/files/${id}`, { method: "DELETE" }).catch(() => {});
}

async function listOpenAI(token) {
  const res = await fetch("https://api.openai.com/v1/files", {
    headers: { authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(30000),
  });
  if (res.status === 401 || res.status === 403) {
    const err = new Error("chatgpt-nosync");
    err.code = "chatgpt-nosync";
    throw err;
  }
  if (!res.ok) throw new Error(`ChatGPT files ${res.status}`);
  const json = await res.json();
  return (json.data || []).filter((file) => String(file.filename || "").startsWith(PREFIX));
}

async function downloadOpenAI(token, id) {
  const res = await fetch(`https://api.openai.com/v1/files/${id}/content`, {
    headers: { authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(30000),
  });
  if (!res.ok) throw new Error(`ChatGPT download ${res.status}`);
  return Buffer.from(await res.arrayBuffer());
}

async function uploadOpenAI(token, filename, buf) {
  const form = new FormData();
  form.append("purpose", "batch");
  form.append("file", new Blob([buf], { type: "application/json" }), filename);
  const res = await fetch("https://api.openai.com/v1/files", {
    method: "POST",
    headers: { authorization: `Bearer ${token}` },
    body: form,
    signal: AbortSignal.timeout(30000),
  });
  if (res.status === 401 || res.status === 403) {
    const err = new Error("chatgpt-nosync");
    err.code = "chatgpt-nosync";
    throw err;
  }
  if (!res.ok) throw new Error(`ChatGPT upload ${res.status}: ${(await res.text()).slice(0, 180)}`);
  return res.json();
}

async function deleteOpenAI(token, id) {
  await fetch(`https://api.openai.com/v1/files/${id}`, {
    method: "DELETE",
    headers: { authorization: `Bearer ${token}` },
  }).catch(() => {});
}

async function listAnthropic(token) {
  const res = await fetch("https://api.anthropic.com/v1/files", {
    headers: {
      "x-api-key": token,
      "anthropic-version": "2023-06-01",
      "anthropic-beta": "files-api-2025-04-14",
    },
    signal: AbortSignal.timeout(30000),
  });
  if (!res.ok) throw new Error(`Claude files ${res.status}`);
  const json = await res.json();
  return (json.data || []).filter((file) => String(file.filename || "").startsWith(PREFIX));
}

async function downloadAnthropic(token, id) {
  const res = await fetch(`https://api.anthropic.com/v1/files/${id}/content`, {
    headers: {
      "x-api-key": token,
      "anthropic-version": "2023-06-01",
      "anthropic-beta": "files-api-2025-04-14",
    },
    signal: AbortSignal.timeout(30000),
  });
  if (!res.ok) throw new Error(`Claude download ${res.status}`);
  return Buffer.from(await res.arrayBuffer());
}

async function uploadAnthropic(token, filename, buf) {
  const form = new FormData();
  form.append("file", new Blob([buf], { type: "application/json" }), filename);
  const res = await fetch("https://api.anthropic.com/v1/files", {
    method: "POST",
    headers: {
      "x-api-key": token,
      "anthropic-version": "2023-06-01",
      "anthropic-beta": "files-api-2025-04-14",
    },
    body: form,
    signal: AbortSignal.timeout(30000),
  });
  if (!res.ok) throw new Error(`Claude upload ${res.status}: ${(await res.text()).slice(0, 180)}`);
  return res.json();
}

async function deleteAnthropic(token, id) {
  await fetch(`https://api.anthropic.com/v1/files/${id}`, {
    method: "DELETE",
    headers: {
      "x-api-key": token,
      "anthropic-version": "2023-06-01",
      "anthropic-beta": "files-api-2025-04-14",
    },
  }).catch(() => {});
}

function anthropicOauthHeaders(token) {
  return {
    authorization: `Bearer ${token}`,
    "anthropic-version": "2023-06-01",
    "anthropic-beta": "files-api-2025-04-14,oauth-2025-04-20",
  };
}

async function listAnthropicOauth(token) {
  const res = await fetch("https://api.anthropic.com/v1/files", {
    headers: anthropicOauthHeaders(token),
    signal: AbortSignal.timeout(30000),
  });
  if (res.status === 401 || res.status === 403) {
    const err = new Error("claude-nosync");
    err.code = "optional-skip";
    throw err;
  }
  if (!res.ok) throw new Error(`Claude files ${res.status}`);
  const json = await res.json();
  return (json.data || []).filter((file) => String(file.filename || "").startsWith(PREFIX));
}

async function downloadAnthropicOauth(token, id) {
  const res = await fetch(`https://api.anthropic.com/v1/files/${id}/content`, {
    headers: anthropicOauthHeaders(token),
    signal: AbortSignal.timeout(30000),
  });
  if (!res.ok) throw new Error(`Claude download ${res.status}`);
  return Buffer.from(await res.arrayBuffer());
}

async function uploadAnthropicOauth(token, filename, buf) {
  const form = new FormData();
  form.append("file", new Blob([buf], { type: "application/json" }), filename);
  const res = await fetch("https://api.anthropic.com/v1/files", {
    method: "POST",
    headers: anthropicOauthHeaders(token),
    body: form,
    signal: AbortSignal.timeout(30000),
  });
  if (res.status === 401 || res.status === 403) {
    const err = new Error("claude-nosync");
    err.code = "optional-skip";
    throw err;
  }
  if (!res.ok) throw new Error(`Claude upload ${res.status}: ${(await res.text()).slice(0, 180)}`);
  return res.json();
}

async function listGeminiBearer(token) {
  const res = await fetch("https://generativelanguage.googleapis.com/v1beta/files?pageSize=100", {
    headers: { authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(30000),
  });
  if (res.status === 401 || res.status === 403) {
    const err = new Error("gemini-nosync");
    err.code = "optional-skip";
    throw err;
  }
  if (!res.ok) throw new Error(`Gemini files ${res.status}`);
  const json = await res.json();
  return (json.files || []).filter((file) => String(file.displayName || "").startsWith(PREFIX));
}

async function downloadGeminiBearer(token, file) {
  const name = String(file.name || "");
  const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/${name}?alt=media`, {
    headers: { authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(30000),
  });
  if (!res.ok) throw new Error(`Gemini download ${res.status}`);
  return Buffer.from(await res.arrayBuffer());
}

async function uploadGeminiBearer(token, filename, buf) {
  const form = new FormData();
  form.append("metadata", new Blob([JSON.stringify({ file: { displayName: filename } })], { type: "application/json" }));
  form.append("file", new Blob([buf], { type: "application/json" }), filename);
  const res = await fetch("https://generativelanguage.googleapis.com/upload/v1beta/files", {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, "X-Goog-Upload-Protocol": "multipart" },
    body: form,
    signal: AbortSignal.timeout(30000),
  });
  if (res.status === 401 || res.status === 403) {
    const err = new Error("gemini-nosync");
    err.code = "optional-skip";
    throw err;
  }
  if (!res.ok) throw new Error(`Gemini upload ${res.status}: ${(await res.text()).slice(0, 180)}`);
  return res.json();
}

async function listGemini(token) {
  const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/files?key=${encodeURIComponent(token)}&pageSize=100`, {
    signal: AbortSignal.timeout(30000),
  });
  if (!res.ok) throw new Error(`Gemini files ${res.status}`);
  const json = await res.json();
  return (json.files || []).filter((file) => String(file.displayName || "").startsWith(PREFIX));
}

async function downloadGemini(token, file) {
  const name = String(file.name || "");
  const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/${name}?alt=media&key=${encodeURIComponent(token)}`, {
    signal: AbortSignal.timeout(30000),
  });
  if (!res.ok) throw new Error(`Gemini download ${res.status}`);
  return Buffer.from(await res.arrayBuffer());
}

async function uploadGemini(token, filename, buf) {
  const form = new FormData();
  form.append("metadata", new Blob([JSON.stringify({ file: { displayName: filename } })], { type: "application/json" }));
  form.append("file", new Blob([buf], { type: "application/json" }), filename);
  const res = await fetch(`https://generativelanguage.googleapis.com/upload/v1beta/files?key=${encodeURIComponent(token)}`, {
    method: "POST",
    headers: { "X-Goog-Upload-Protocol": "multipart" },
    body: form,
    signal: AbortSignal.timeout(30000),
  });
  if (!res.ok) throw new Error(`Gemini upload ${res.status}: ${(await res.text()).slice(0, 180)}`);
  return res.json();
}

async function deleteGemini(token, file) {
  const name = String(file.name || "");
  if (!name) return;
  await fetch(`https://generativelanguage.googleapis.com/v1beta/${name}?key=${encodeURIComponent(token)}`, {
    method: "DELETE",
  }).catch(() => {});
}

async function deleteGeminiBearer(token, file) {
  const name = String(file.name || file || "");
  if (!name || name === "[object Object]") return;
  await fetch(`https://generativelanguage.googleapis.com/v1beta/${name}`, {
    method: "DELETE",
    headers: { authorization: `Bearer ${token}` },
  }).catch(() => {});
}

async function deleteAnthropicOauth(token, id) {
  await fetch(`https://api.anthropic.com/v1/files/${id}`, {
    method: "DELETE",
    headers: anthropicOauthHeaders(token),
  }).catch(() => {});
}

const transports = {
  xai: { list: listXai, download: downloadXai, upload: uploadXai, remove: deleteXai, idOf: (file) => file.id, nameOf: (file) => file.filename },
  openai: { list: listOpenAI, download: downloadOpenAI, upload: uploadOpenAI, remove: deleteOpenAI, idOf: (file) => file.id, nameOf: (file) => file.filename },
  anthropic: { list: listAnthropic, download: downloadAnthropic, upload: uploadAnthropic, remove: deleteAnthropic, idOf: (file) => file.id, nameOf: (file) => file.filename },
  gemini: { list: listGemini, download: (token, file) => downloadGemini(token, file), upload: uploadGemini, remove: (token, file) => deleteGemini(token, file), idOf: (file) => file.name, nameOf: (file) => file.displayName },
  "anthropic-oauth": { list: listAnthropicOauth, download: downloadAnthropicOauth, upload: uploadAnthropicOauth, remove: deleteAnthropicOauth, idOf: (file) => file.id, nameOf: (file) => file.filename },
  "gemini-bearer": { list: listGeminiBearer, download: (token, file) => downloadGeminiBearer(token, file), upload: uploadGeminiBearer, remove: (token, file) => deleteGeminiBearer(token, file), idOf: (file) => file.name, nameOf: (file) => file.displayName },
};

async function pullAccounts(accounts, { deviceId, imagesDir } = {}) {
  const remotes = [];
  const seen = new Set();
  const notes = [];
  let synced = 0;
  for (const account of accounts) {
    const transport = transports[account.transport];
    if (!account.files || !transport) continue;
    let files;
    try {
      files = await transport.list(account.token);
      synced += 1;
    } catch (error) {
      if (error?.code === "optional-skip" || error?.code === "chatgpt-nosync") continue;
      notes.push(`${account.label} sync: ${error instanceof Error ? error.message : String(error)}`);
      continue;
    }
    for (const file of files) {
      const name = transport.nameOf(file) || "";
      if (name === snapshotName(deviceId)) continue;
      try {
        const buf = await transport.download(account.token, transport.idOf(file) || file);
        const snap = parseSnapshot(buf);
        if (!snap || snap.deviceId === deviceId || seen.has(snap.deviceId)) continue;
        writeBlobs(JSON.parse(buf.toString("utf8")), imagesDir);
        seen.add(snap.deviceId);
        remotes.push(snap);
      } catch {
        /* one bad file should not block the rest */
      }
    }
  }
  return { remotes, note: notes.filter((note, i) => notes.indexOf(note) === i).join(" "), synced };
}

async function pushAccounts(accounts, envelope) {
  const clean = publicData(envelope.data);
  const body = Buffer.from(JSON.stringify({ ...envelope, data: clean }), "utf8");
  const filename = snapshotName(envelope.deviceId);
  const notes = [];
  let synced = 0;
  for (const account of accounts) {
    const transport = transports[account.transport];
    if (!account.files || !transport) continue;
    try {
      const files = await transport.list(account.token);
      const created = await transport.upload(account.token, filename, body);
      synced += 1;
      for (const file of files) {
        if (transport.nameOf(file) === filename) {
          const id = transport.idOf(file);
          const createdId = created?.id || created?.file?.name || created?.name;
          if (id && id !== createdId) await transport.remove(account.token, String(account.transport).startsWith("gemini") ? file : id);
        }
      }
    } catch (error) {
      if (error?.code === "optional-skip" || error?.code === "chatgpt-nosync") continue;
      notes.push(`${account.label} sync: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  return { note: notes.filter((note, i) => notes.indexOf(note) === i).join(" "), synced };
}

function readFolderRemotes(folder, deviceId) {
  const remotes = [];
  if (!folder) return remotes;
  let names = [];
  try {
    names = fs.readdirSync(folder);
  } catch {
    return remotes;
  }
  for (const name of names) {
    if (!/^axiom-.+\.json$/.test(name)) continue;
    if (name === `axiom-${deviceId}.json`) continue;
    try {
      const snap = parseSnapshot(fs.readFileSync(path.join(folder, name)));
      if (snap) remotes.push(snap);
    } catch {
      /* ignore */
    }
  }
  return remotes;
}

function writeFolderSnapshot(folder, deviceId, device, data) {
  fs.mkdirSync(folder, { recursive: true });
  const file = path.join(folder, `axiom-${deviceId}.json`);
  const body = JSON.stringify({ deviceId, device, savedAt: Date.now(), data: publicData(data) });
  fs.writeFileSync(`${file}.tmp`, body, "utf8");
  fs.renameSync(`${file}.tmp`, file);
}

module.exports = {
  PREFIX,
  jwtPayload,
  fingerprint,
  publicData,
  cloudRoot,
  accountCloudFolder,
  accountCloudFolders,
  loadAccounts,
  attachBlobs,
  writeBlobs,
  parseSnapshot,
  pullAccounts,
  pushAccounts,
  readFolderRemotes,
  writeFolderSnapshot,
  snapshotName,
};

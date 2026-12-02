// Device-to-device sync. Compatible with Axiom 1.x snapshots: a folder in
// OneDrive/Dropbox/Google Drive, plus the signed-in accounts' file stores.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { createRequire } from "node:module";
import { dataDir, openSecret, readJson, writeJson } from "./store";
import { resourcesDir } from "./paths";

const req = createRequire(__filename);

interface SyncConfig {
  enabled: boolean;
  accountOptOut?: boolean;
  folderSet?: boolean;
  folder: string;
  deviceId: string;
  device: string;
  lastSync?: number;
  via?: string;
  note?: string;
  error?: string;
  accounts?: Array<{ id: string; label: string; who: string | null }>;
}

const imagesDir = () => path.join(dataDir(), "images");

function defaultFolder() {
  const od = process.env.OneDrive || process.env.OneDriveConsumer || path.join(os.homedir(), "OneDrive");
  return fs.existsSync(od) ? path.join(od, "Axiom Sync") : path.join(os.homedir(), "Axiom Sync");
}

export function syncConfig(): SyncConfig {
  const raw = readJson<Partial<SyncConfig>>("sync.json", {});
  const cfg: SyncConfig = {
    enabled: !!raw.enabled,
    accountOptOut: !!raw.accountOptOut,
    folderSet: !!raw.folderSet,
    folder: raw.folder || defaultFolder(),
    deviceId: raw.deviceId || crypto.randomUUID(),
    device: raw.device || os.hostname(),
    lastSync: raw.lastSync,
    via: raw.via,
  };
  if (!raw.deviceId) writeJson("sync.json", cfg);
  return cfg;
}

function saveConfig(cfg: SyncConfig) {
  const { note, error, accounts, ...keep } = cfg;
  void note;
  void error;
  void accounts;
  writeJson("sync.json", keep);
}

function syncLib(): any {
  return req(path.join(resourcesDir(), "server", "axiom-account-sync.cjs"));
}

function copyNewFiles(from: string, to: string) {
  if (!fs.existsSync(from)) return;
  fs.mkdirSync(to, { recursive: true });
  const have = new Set(fs.readdirSync(to));
  for (const f of fs.readdirSync(from)) if (!have.has(f) && /^[a-f0-9]+\.[a-z0-9]+$/i.test(f)) fs.copyFileSync(path.join(from, f), path.join(to, f));
}

function readFolder(folder: string, deviceId: string) {
  const out: any[] = [];
  let names: string[] = [];
  try {
    names = fs.readdirSync(folder);
  } catch {
    return out;
  }
  for (const n of names) {
    if (!/^axiom-.+\.json$/.test(n) || n === `axiom-${deviceId}.json`) continue;
    try {
      const snap = JSON.parse(fs.readFileSync(path.join(folder, n), "utf8"));
      if (snap?.deviceId && snap?.data) out.push(snap);
    } catch {
      /* skip a damaged snapshot */
    }
  }
  return out;
}

async function accountContext(cfg: SyncConfig) {
  const lib = syncLib();
  let accounts: any[] = [];
  try {
    accounts = await lib.loadAccounts(dataDir());
    // API keys are encrypted at rest; hand the sync helpers the usable key.
    accounts = accounts.map((a) => (typeof a.token === "string" ? { ...a, token: openSecret(a.token) } : a)).filter((a) => a.token !== "");
  } catch {
    /* no accounts */
  }
  const cloud: string[] = !cfg.folderSet ? lib.accountCloudFolders(accounts) : [];
  const fileOk = accounts.some((a) => a.files && !a.optionalFiles);
  if (!cfg.accountOptOut && (fileOk || cloud.length || accounts.some((a) => a.mcp))) {
    cfg.enabled = true;
    cfg.via = "account";
  }
  cfg.accounts = accounts.map((a) => ({ id: a.id, label: a.label, who: a.who || null }));
  return { lib, accounts, cloud };
}

export async function pull() {
  if (process.env.AXIOM_NO_SYNC) return { config: { enabled: false, disabled: "AXIOM_NO_SYNC" }, remotes: [] };
  const cfg = syncConfig();
  const { lib, accounts, cloud } = await accountContext(cfg);
  if (!cfg.enabled) return { config: cfg, remotes: [] };
  let remotes: any[] = [];
  try {
    fs.mkdirSync(cfg.folder, { recursive: true });
    remotes = readFolder(cfg.folder, cfg.deviceId);
    copyNewFiles(path.join(cfg.folder, "images"), imagesDir());
  } catch (e) {
    cfg.error = e instanceof Error ? e.message : String(e);
  }
  for (const folder of cloud) {
    if (folder === cfg.folder) continue;
    try {
      remotes = remotes.concat(readFolder(folder, cfg.deviceId));
      copyNewFiles(path.join(folder, "images"), imagesDir());
    } catch {
      /* ignore */
    }
  }
  try {
    const r = await lib.pullAccounts(accounts, { deviceId: cfg.deviceId, imagesDir: imagesDir() });
    for (const s of r.remotes) if (!remotes.some((x) => x.deviceId === s.deviceId)) remotes.push(s);
    if (r.note) cfg.note = r.note;
  } catch (e) {
    cfg.note = e instanceof Error ? e.message : String(e);
  }
  saveConfig(cfg);
  // Keep only the newest snapshot per device.
  const newest = new Map<string, any>();
  for (const s of remotes) {
    const prev = newest.get(s.deviceId);
    if (!prev || (s.savedAt ?? 0) > (prev.savedAt ?? 0)) newest.set(s.deviceId, s);
  }
  return { config: { ...cfg, devices: newest.size + 1 }, remotes: [...newest.values()] };
}

export async function push(data: Record<string, unknown>) {
  if (process.env.AXIOM_NO_SYNC) return { ok: false, note: "Sync disabled for this run." };
  const cfg = syncConfig();
  const { lib, accounts, cloud } = await accountContext(cfg);
  if (!cfg.enabled) return { ok: false, note: "Sync is off" };
  const { settings: _drop, ...clean } = data;
  void _drop;
  const envelope = { deviceId: cfg.deviceId, device: cfg.device, savedAt: Date.now(), data: clean };
  try {
    fs.mkdirSync(cfg.folder, { recursive: true });
    const file = path.join(cfg.folder, `axiom-${cfg.deviceId}.json`);
    fs.writeFileSync(`${file}.tmp`, JSON.stringify(envelope), "utf8");
    fs.renameSync(`${file}.tmp`, file);
    copyNewFiles(imagesDir(), path.join(cfg.folder, "images"));
  } catch (e) {
    cfg.error = e instanceof Error ? e.message : String(e);
  }
  for (const folder of cloud) {
    if (folder === cfg.folder) continue;
    try {
      lib.writeFolderSnapshot(folder, cfg.deviceId, cfg.device, clean);
      copyNewFiles(imagesDir(), path.join(folder, "images"));
    } catch {
      /* ignore */
    }
  }
  try {
    const r = await lib.pushAccounts(accounts, lib.attachBlobs(envelope, imagesDir()));
    if (r.note) cfg.note = r.note;
  } catch (e) {
    cfg.note = e instanceof Error ? e.message : String(e);
  }
  cfg.lastSync = Date.now();
  saveConfig(cfg);
  return { ok: true, note: cfg.note || cfg.error || "" };
}

export function configure(body: { folder?: string; enabled?: boolean }) {
  const cfg = syncConfig();
  if (typeof body.folder === "string") {
    const f = body.folder.trim();
    if (!f || !path.isAbsolute(f)) return { config: { ...cfg, error: "Pick a full folder path, like C:\\Users\\you\\OneDrive\\Axiom Sync." } };
    cfg.folder = f;
    cfg.folderSet = true;
  }
  if (typeof body.enabled === "boolean") {
    cfg.enabled = body.enabled;
    cfg.accountOptOut = !body.enabled;
  }
  try {
    if (cfg.enabled) fs.mkdirSync(cfg.folder, { recursive: true });
  } catch (e) {
    return { config: { ...cfg, enabled: false, error: `Can't use that folder: ${e instanceof Error ? e.message : String(e)}` } };
  }
  saveConfig(cfg);
  return { config: cfg };
}

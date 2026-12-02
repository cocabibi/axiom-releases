import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";

export const dataDir = () => process.env.AXIOM_DATA_DIR || path.join(os.homedir(), ".axiom");

export function ensureDir(dir: string) {
  fs.mkdirSync(dir, { recursive: true });
}

/** Read JSON from the data dir. Falls back to the .bak copy if the main file is damaged. */
export function readJson<T>(name: string, fallback: T): T {
  const file = path.join(dataDir(), name);
  for (const f of [file, `${file}.bak`]) {
    try {
      const text = fs.readFileSync(f, "utf8");
      if (text.trim()) return JSON.parse(text) as T;
    } catch {
      /* try the next copy */
    }
  }
  return fallback;
}

/**
 * Write JSON atomically: write a temp file, keep the previous good copy as .bak,
 * then rename into place. A crash mid-write never leaves a half file.
 */
export function writeJson(name: string, value: unknown) {
  const dir = dataDir();
  ensureDir(dir);
  const file = path.join(dir, name);
  const tmp = `${file}.${process.pid}.${crypto.randomBytes(4).toString("hex")}.tmp`;
  const body = JSON.stringify(value);
  fs.writeFileSync(tmp, body, "utf8");
  try {
    if (fs.existsSync(file)) {
      const prev = fs.statSync(file);
      if (prev.size > 2) fs.copyFileSync(file, `${file}.bak`);
    }
  } catch {
    /* a missing backup is not fatal */
  }
  try {
    fs.renameSync(tmp, file);
  } catch {
    // Windows can refuse a rename onto a file another process has open. Fall back to a copy.
    fs.copyFileSync(tmp, file);
    fs.rmSync(tmp, { force: true });
  }
}

export const STATE_FILES = { model: "model.json", sessions: "sessions.json", settings: "settings.json" } as const;

export function readState() {
  return {
    model: readJson<unknown>(STATE_FILES.model, null),
    sessions: readJson<unknown>(STATE_FILES.sessions, null),
    settings: readJson<unknown>(STATE_FILES.settings, null),
  };
}

export function deviceId(): string {
  const file = path.join(dataDir(), "device.json");
  try {
    const v = JSON.parse(fs.readFileSync(file, "utf8"));
    if (typeof v.id === "string" && v.id) return v.id;
  } catch {
    /* create below */
  }
  const id = crypto.randomBytes(8).toString("hex");
  ensureDir(dataDir());
  fs.writeFileSync(file, JSON.stringify({ id, name: os.hostname() }), "utf8");
  return id;
}

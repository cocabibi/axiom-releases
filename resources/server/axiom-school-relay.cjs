"use strict";
// Rewrites model and sign-in calls to a relay the user controls.
// The school sees the relay's name. The call stays HTTPS.
// Empty relay file means the original host, same as before.

const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const ALLOW = new Set([
  "api.x.ai",
  "auth.x.ai",
  "api.openai.com",
  "api.anthropic.com",
  "generativelanguage.googleapis.com",
  "openrouter.ai",
  "api.groq.com",
  "api.deepseek.com",
  "api.mistral.ai",
]);

function relayFile() {
  const dir = process.env.AXIOM_DATA_DIR || path.join(os.homedir(), ".axiom");
  return path.join(dir, "relay.json");
}

function readRelay() {
  try {
    const parsed = JSON.parse(fs.readFileSync(relayFile(), "utf8"));
    const url = typeof parsed.url === "string" ? parsed.url.trim() : "";
    if (!url) return "";
    const u = new URL(url);
    if (u.protocol !== "https:" || !u.hostname || u.username || u.password) return "";
    return url.replace(/\/+$/, "");
  } catch {
    return "";
  }
}

function rewriteUrl(raw) {
  const text = String(raw);
  let u;
  try {
    u = new URL(text);
  } catch {
    return text;
  }
  if (u.protocol !== "https:" || !ALLOW.has(u.hostname)) return u.toString();
  const base = readRelay();
  if (!base) return u.toString();
  let relay;
  try {
    relay = new URL(base);
  } catch {
    return u.toString();
  }
  if (relay.protocol !== "https:" || !relay.hostname || relay.hostname === u.hostname) return u.toString();
  const prefix = relay.pathname.replace(/\/+$/, "");
  relay.pathname = prefix + "/h/" + u.hostname + (u.pathname || "/");
  relay.search = u.search;
  relay.hash = "";
  return relay.toString();
}

function rewriteInput(input) {
  if (typeof input === "string") return rewriteUrl(input);
  if (input instanceof URL) return rewriteUrl(input.toString());
  if (input && typeof input.url === "string") {
    const next = rewriteUrl(input.url);
    if (next === input.url) return input;
    try {
      return new Request(next, input);
    } catch {
      return input;
    }
  }
  return input;
}

function install() {
  const current = globalThis.fetch;
  if (typeof current !== "function" || current.__axiomRelay) return;
  function wrapped(input, init) {
    return current.call(this, rewriteInput(input), init);
  }
  wrapped.__axiomRelay = true;
  globalThis.fetch = wrapped;
}

install();
const watch = setInterval(() => {
  try {
    install();
  } catch {
  }
}, 1000);
if (typeof watch.unref === "function") watch.unref();
const stop = setTimeout(() => clearInterval(watch), 20000);
if (typeof stop.unref === "function") stop.unref();

module.exports = { ALLOW, readRelay, rewriteUrl, install };

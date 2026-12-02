// Writes public/THIRD_PARTY_NOTICES.txt: the license of every open-source
// package that ships inside Axiom (the packages bundled into the app, its local
// server and the accounts bridge, plus everything they depend on).
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SHIPPED = [
  "@fontsource-variable/geist",
  "@fontsource-variable/geist-mono",
  "@modelcontextprotocol/sdk",
  "canvas-confetti",
  "electron-updater",
  "immer",
  "katex",
  "lucide-react",
  "mermaid",
  "motion",
  "pdfjs-dist",
  "react",
  "react-dom",
  "react-markdown",
  "rehype-katex",
  "remark-breaks",
  "remark-gfm",
  "remark-math",
  "three",
  "ts-fsrs",
  "zustand",
];

function findPkg(name, from) {
  let dir = from;
  for (;;) {
    const p = path.join(dir, "node_modules", name, "package.json");
    if (fs.existsSync(p)) return p;
    const up = path.dirname(dir);
    if (up === dir) return null;
    dir = up;
  }
}

const seen = new Map();
function visit(name, from) {
  const pj = findPkg(name, from);
  if (!pj) return;
  const dir = path.dirname(pj);
  const pkg = JSON.parse(fs.readFileSync(pj, "utf8"));
  const key = `${pkg.name}@${pkg.version}`;
  if (seen.has(key)) return;
  const file = fs.readdirSync(dir).find((f) => /^(licen[sc]e|copying)(\.|$)/i.test(f));
  const license = typeof pkg.license === "string" ? pkg.license : pkg.license?.type ?? (Array.isArray(pkg.licenses) ? pkg.licenses.map((l) => l.type).join(" OR ") : "see package");
  seen.set(key, { name: pkg.name, version: pkg.version, license, text: file ? fs.readFileSync(path.join(dir, file), "utf8").trim() : "", home: pkg.homepage || (typeof pkg.repository === "string" ? pkg.repository : pkg.repository?.url) || "" });
  for (const dep of Object.keys(pkg.dependencies ?? {})) visit(dep, dir);
}
for (const name of SHIPPED) visit(name, root);

const list = [...seen.values()].sort((a, b) => a.name.localeCompare(b.name));
const out = [
  "Axiom includes the following open-source software. Thank you to everyone who made it.",
  "",
  "Electron and Chromium licenses ship next to the app (LICENSE.electron.txt and LICENSES.chromium.html).",
  "The TI-84 Plus CE emulator and CEmu's ROM dumper are listed in ti84/SOURCE.txt, with their licenses beside it.",
  "",
  ...list.flatMap((p) => ["=".repeat(72), `${p.name} ${p.version}  (${p.license})`, p.home ? p.home.replace(/^git\+/, "") : "", "", p.text || `Licensed under ${p.license}.`, ""]),
].join("\n");
fs.writeFileSync(path.join(root, "public", "THIRD_PARTY_NOTICES.txt"), out);
const licenses = {};
for (const p of list) licenses[p.license] = (licenses[p.license] ?? 0) + 1;
console.log(`notices: ${list.length} packages`, licenses);

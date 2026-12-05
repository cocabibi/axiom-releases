// Draws the Teach Me mark (a yellow star bot on a black rounded tile) as
// SVG, then renders PNGs and a multi-size .ico for the desktop builds.
// Usage: node scripts/make-icons.mjs   (renders with Electron, which is installed)
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";

const root = path.resolve(import.meta.dirname, "..");

/** Triangles of a Sierpinski triangle, depth 2, inside a 100x100 box. */
export function fractal(x, y, s, depth, gap = 0) {
  if (depth === 0) {
    const h = (s * Math.sqrt(3)) / 2;
    const g = gap;
    return [[[x + g, y + h - g * 0.58], [x + s / 2, y + g * 1.15], [x + s - g, y + h - g * 0.58]]];
  }
  const half = s / 2;
  const h = (half * Math.sqrt(3)) / 2;
  return [...fractal(x + half / 2, y, half, depth - 1, gap), ...fractal(x, y + h, half, depth - 1, gap), ...fractal(x + half, y + h, half, depth - 1, gap)];
}

const r = (n) => Math.round(n * 100) / 100;
const path9 = (tris) => tris.map((t) => `M${t.map(([a, b]) => `${r(a)} ${r(b)}`).join(" L")} Z`).join(" ");

// The mark: a four-point star bot with an antenna, the same bot as in the app.
export const BOT = "<path d=\"M50 20 L61.31 44.69 L86 56 L61.31 67.31 L50 92 L38.69 67.31 L14 56 L38.69 44.69 Z\" fill=\"#ffc800\" stroke=\"#ffc800\" stroke-width=\"5\" stroke-linejoin=\"round\"/><line x1=\"50\" y1=\"18\" x2=\"50\" y2=\"9\" stroke=\"#d19c00\" stroke-width=\"3\" stroke-linecap=\"round\"/><circle cx=\"50\" cy=\"7.2\" r=\"4.3\" fill=\"#ffffff\"/><rect x=\"35.5\" y=\"47.5\" width=\"29\" height=\"17\" rx=\"7\" fill=\"#0b0d12\"/><rect x=\"41.3\" y=\"50.4\" width=\"4.6\" height=\"7.6\" rx=\"2.3\" fill=\"#ffffff\"/><rect x=\"54.1\" y=\"50.4\" width=\"4.6\" height=\"7.6\" rx=\"2.3\" fill=\"#ffffff\"/><path d=\"M46.6 60.4 Q50 63.2 53.4 60.4\" fill=\"none\" stroke=\"#ffffff\" stroke-width=\"1.9\" stroke-linecap=\"round\"/>";

// The tile: black rounded square with a faint glow, the bot centered.
const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#1b1b1f"/><stop offset="1" stop-color="#000"/></linearGradient>
    <radialGradient id="glow" cx="50%" cy="56%" r="45%"><stop offset="0" stop-color="#ffc800" stop-opacity="0.22"/><stop offset="1" stop-color="#ffc800" stop-opacity="0"/></radialGradient>
  </defs>
  <rect x="2" y="2" width="96" height="96" rx="22" fill="url(#bg)"/>
  <rect x="2" y="2" width="96" height="96" rx="22" fill="url(#glow)"/>
  <rect x="2.5" y="2.5" width="95" height="95" rx="21.5" fill="none" stroke="#ffffff" stroke-opacity="0.08"/>
  <g transform="translate(50 51) scale(0.84) translate(-50 -50)">${BOT}</g>
</svg>`;

// The bare bot for the web favicon and in-app logo.
const bare = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">${BOT}</svg>`;

fs.writeFileSync(path.join(root, "resources/icons/icon.svg"), svg);
fs.writeFileSync(path.join(root, "public/icon.svg"), svg);
fs.writeFileSync(path.join(root, "public/logo.svg"), bare);

// Render PNGs with Electron's offscreen rendering.
const sizes = [16, 24, 32, 48, 64, 128, 256, 512, 1024];
const runner = path.join(root, "scripts", ".render-icons.cjs");
fs.writeFileSync(
  runner,
  `const { app, BrowserWindow } = require("electron");
const fs = require("fs");
app.disableHardwareAcceleration();
app.whenReady().then(async () => {
  const svg = fs.readFileSync(${JSON.stringify(path.join(root, "resources/icons/icon.svg"))}, "utf8");
  const big = 1024;
  const html = ${JSON.stringify(path.join(root, "scripts", ".icon.html"))};
  fs.writeFileSync(html, '<html><body style="margin:0;background:transparent;overflow:hidden">' + svg.replace("<svg ", '<svg width="' + big + '" height="' + big + '" ') + "</body></html>");
  const w = new BrowserWindow({ width: big, height: big, show: false, frame: false, transparent: true, useContentSize: true, webPreferences: { offscreen: true } });
  await w.loadFile(html);
  await new Promise((r) => setTimeout(r, 300));
  const img = await w.webContents.capturePage({ x: 0, y: 0, width: big, height: big });
  for (const size of ${JSON.stringify(sizes)}) {
    fs.writeFileSync(${JSON.stringify(path.join(root, "resources/icons"))} + "/icon-" + size + ".png", (size === big ? img : img.resize({ width: size, height: size, quality: "best" })).toPNG());
  }
  fs.rmSync(html, { force: true });
  w.destroy();
  app.quit();
});`,
);
const electron = path.join(root, "node_modules/electron/dist", process.platform === "win32" ? "electron.exe" : "electron");
const res = spawnSync(electron, [runner], { stdio: "inherit" });
fs.rmSync(runner, { force: true });
if (res.status !== 0) process.exit(res.status ?? 1);

// Pack a Windows .ico (PNG-compressed entries, sizes 16 to 256).
const icoSizes = [16, 24, 32, 48, 64, 128, 256];
const pngs = icoSizes.map((s) => fs.readFileSync(path.join(root, `resources/icons/icon-${s}.png`)));
const header = Buffer.alloc(6 + 16 * pngs.length);
header.writeUInt16LE(0, 0);
header.writeUInt16LE(1, 2);
header.writeUInt16LE(pngs.length, 4);
let offset = header.length;
pngs.forEach((png, i) => {
  const s = icoSizes[i];
  const e = 6 + i * 16;
  header.writeUInt8(s >= 256 ? 0 : s, e);
  header.writeUInt8(s >= 256 ? 0 : s, e + 1);
  header.writeUInt8(0, e + 2);
  header.writeUInt8(0, e + 3);
  header.writeUInt16LE(1, e + 4);
  header.writeUInt16LE(32, e + 6);
  header.writeUInt32LE(png.length, e + 8);
  header.writeUInt32LE(offset, e + 12);
  offset += png.length;
});
fs.writeFileSync(path.join(root, "resources/icons/icon.ico"), Buffer.concat([header, ...pngs]));
fs.copyFileSync(path.join(root, "resources/icons/icon-1024.png"), path.join(root, "resources/icons/icon.png"));
fs.copyFileSync(path.join(root, "resources/icons/icon-64.png"), path.join(root, "resources/icons/tray.png"));
fs.copyFileSync(path.join(root, "resources/icons/icon-512.png"), path.join(root, "public/icon-512.png"));
for (const s of sizes) if (![512, 256].includes(s)) fs.rmSync(path.join(root, `resources/icons/icon-${s}.png`), { force: true });
console.log("icons written: resources/icons/icon.{ico,png,svg}, public/icon.svg, public/logo.svg");

import fs from "node:fs";
import path from "node:path";

// Where bundled resources (bridge, relay, sync helpers) live.
// Electron passes AXIOM_RESOURCES; in development it is ./resources.
export function resourcesDir(): string {
  if (process.env.AXIOM_RESOURCES) return process.env.AXIOM_RESOURCES;
  const candidates = [path.join(process.cwd(), "resources"), path.join(__dirname, "..", "resources")];
  for (const c of candidates) if (fs.existsSync(path.join(c, "mcp"))) return c;
  return candidates[0];
}

// The built web app (index.html + assets).
export function staticDir(): string {
  if (process.env.AXIOM_STATIC) return process.env.AXIOM_STATIC;
  const candidates = [path.join(__dirname, "..", "dist"), path.join(process.cwd(), "dist")];
  for (const c of candidates) if (fs.existsSync(path.join(c, "index.html"))) return c;
  return candidates[0];
}

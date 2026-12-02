// Development: rebuilds and restarts the local API server on change, and runs Vite.
// Data goes to AXIOM_DATA_DIR (default: ./.dev-data) so your real ~/.axiom is untouched.
import { context } from "esbuild";
import { spawn } from "node:child_process";
import path from "node:path";

const dataDir = process.env.AXIOM_DATA_DIR || path.resolve(".dev-data");
const port = process.env.AXIOM_API_PORT || "4320";
let server = null;
const restart = () => {
  server?.kill();
  server = spawn(process.execPath, ["dist-server/server.cjs"], {
    stdio: "inherit",
    env: { ...process.env, PORT: port, AXIOM_DATA_DIR: dataDir, AXIOM_NO_SYNC: process.env.AXIOM_NO_SYNC ?? "1" },
  });
};
const ctx = await context({
  entryPoints: ["server/main.ts"],
  outfile: "dist-server/server.cjs",
  bundle: true,
  platform: "node",
  format: "cjs",
  target: "node22",
  sourcemap: true,
  external: ["electron"],
  plugins: [{ name: "restart", setup: (b) => b.onEnd((r) => !r.errors.length && restart()) }],
});
await ctx.watch();
const vite = spawn(process.execPath, ["node_modules/vite/bin/vite.js"], { stdio: "inherit", env: { ...process.env, AXIOM_API: `http://127.0.0.1:${port}` } });
const stop = () => {
  server?.kill();
  vite.kill();
  void ctx.dispose();
  process.exit(0);
};
process.on("SIGINT", stop);
process.on("SIGTERM", stop);

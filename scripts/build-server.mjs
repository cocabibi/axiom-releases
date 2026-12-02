import { build } from "esbuild";
import fs from "node:fs";
const pkg = JSON.parse(fs.readFileSync("package.json", "utf8"));
await build({
  entryPoints: ["server/main.ts"],
  outfile: "dist-server/server.cjs",
  bundle: true,
  platform: "node",
  format: "cjs",
  target: "node22",
  sourcemap: true,
  external: ["electron"],
  define: { "process.env.AXIOM_VERSION": JSON.stringify(pkg.version) },
  logLevel: "warning",
});
console.log("server built → dist-server/server.cjs");

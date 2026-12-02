// Client for resources/mcp/axiom-bridge.mjs: talks to the AI accounts the
// person is already signed in to (Grok, ChatGPT, Claude, Gemini) with no API key.
import fs from "node:fs";
import path from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport, getDefaultEnvironment } from "@modelcontextprotocol/sdk/client/stdio.js";
import { CallToolResultSchema } from "@modelcontextprotocol/sdk/types.js";
import { resourcesDir } from "./paths";

export class BridgeError extends Error {
  constructor(
    public code: string,
    message: string,
  ) {
    super(message);
  }
}

function bridgeScript() {
  if (process.env.AXIOM_BRIDGE_SCRIPT) return process.env.AXIOM_BRIDGE_SCRIPT;
  return path.join(resourcesDir(), "mcp", "axiom-bridge.mjs");
}

class Bridge {
  private client: Client | null = null;
  private connecting: Promise<Client> | null = null;

  private async connect(): Promise<Client> {
    const script = bridgeScript();
    if (!fs.existsSync(script)) throw new BridgeError("bridge_down", `The accounts bridge is missing (${script}). Reinstall Axiom.`);
    const env: Record<string, string> = { ...getDefaultEnvironment() };
    for (const [k, v] of Object.entries(process.env)) if (typeof v === "string") env[k] = v;
    env.ELECTRON_RUN_AS_NODE = "1";
    const transport = new StdioClientTransport({
      command: process.env.AXIOM_NODE_COMMAND || process.execPath,
      args: [script],
      env,
      stderr: "pipe",
    });
    let stderr = "";
    transport.stderr?.on("data", (d: Buffer) => {
      stderr = (stderr + d.toString()).slice(-4000);
    });
    const client = new Client({ name: "axiom", version: "2.0.0" }, { capabilities: {} });
    transport.onclose = () => {
      if (this.client === client) this.client = null;
    };
    try {
      await Promise.race([
        client.connect(transport),
        new Promise((_, rej) => setTimeout(() => rej(new Error("timed out")), 20000)),
      ]);
    } catch (e) {
      transport.close().catch(() => {});
      throw new BridgeError("bridge_down", `The accounts bridge didn't start (${e instanceof Error ? e.message : String(e)}). ${stderr.slice(-400)}`.trim());
    }
    this.client = client;
    return client;
  }

  async get(): Promise<Client> {
    if (this.client) return this.client;
    this.connecting ??= this.connect().finally(() => {
      this.connecting = null;
    });
    return this.connecting;
  }

  async call(
    name: string,
    args: Record<string, unknown>,
    opts: { signal?: AbortSignal; timeoutMs?: number; onText?: (t: string) => void; onThink?: (t: string) => void } = {},
  ) {
    const client = await this.get();
    const res = await client.callTool({ name, arguments: args }, CallToolResultSchema, {
      signal: opts.signal,
      timeout: opts.timeoutMs ?? 600000,
      resetTimeoutOnProgress: true,
      maxTotalTimeout: 1800000,
      onprogress: opts.onText
        ? (p) => {
            if (!p.message) return;
            if (p.message.startsWith("\u0001")) opts.onThink?.(p.message.slice(1));
            else opts.onText?.(p.message);
          }
        : undefined,
    });
    const content = (res.content as Array<{ type: string; text?: string }>) ?? [];
    const text = content.map((c) => (c.type === "text" ? (c.text ?? "") : "")).join("");
    if (res.isError) {
      let code = "failed";
      let message = text;
      try {
        const j = JSON.parse(text);
        code = j.code ?? code;
        message = j.message ?? message;
      } catch {
        /* plain text error */
      }
      throw new BridgeError(code, message || "The accounts bridge returned an error.");
    }
    return { text, meta: res._meta as Record<string, unknown> | undefined };
  }

  async accounts(refresh = false) {
    const r = await this.call("list_accounts", { refresh }, { timeoutMs: 30000 });
    return JSON.parse(r.text).accounts as unknown[];
  }

  async close() {
    try {
      await this.client?.close();
    } catch {
      /* ignore */
    }
    this.client = null;
  }
}

const g = globalThis as unknown as { __axiomBridge?: Bridge };
export const bridge = (g.__axiomBridge ??= new Bridge());

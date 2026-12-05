import { useEffect, useMemo, useState } from "react";
import { Check, Cpu, Eye, EyeOff, GraduationCap, Info, Loader2, RefreshCw, Cloud, Wrench, LogIn, LogOut, Download, FolderOpen, AlertTriangle, Plug, Repeat, X } from "lucide-react";
import type { AccountInfo, Provider } from "@shared/types";
import { PROVIDER_PRESETS, accountOf } from "@shared/defaults";
import { DEFAULT_PROMPTS, PROMPT_INFO, type PromptKey } from "@shared/prompts";
import { useStore } from "@/lib/store";
import { getJson, sendJson } from "@/lib/api";
import { ask, errorText } from "@/lib/ai";
import { syncNow, useSyncStatus } from "@/lib/sync";
import { openFeedback } from "@/lib/feedback";
import { checkVoice } from "@/lib/voice";
import { Button, Card, Field, Modal, Segmented, Switch, inputCls, Pill, Spinner } from "@/components/ui";
import { cx, timeAgo } from "@/lib/util";

type Tab = "model" | "learning" | "sync" | "advanced" | "about";

export function SettingsView() {
  const [tab, setTab] = useState<Tab>("model");
  const tabs: { id: Tab; label: string; icon: React.ReactNode }[] = [
    { id: "model", label: "Model", icon: <Cpu size={17} /> },
    { id: "learning", label: "Learning", icon: <GraduationCap size={17} /> },
    { id: "sync", label: "Sync & data", icon: <Cloud size={17} /> },
    { id: "advanced", label: "Advanced", icon: <Wrench size={17} /> },
    { id: "about", label: "About", icon: <Info size={17} /> },
  ];
  return (
    <div className="flex h-full min-h-0">
      <nav className="w-52 shrink-0 space-y-1 border-r border-line-soft p-3 max-md:hidden">
        {tabs.map((t) => (
          <button key={t.id} onClick={() => setTab(t.id)} className={cx("flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-semibold", tab === t.id ? "bg-hover text-ink" : "text-dim hover:bg-hover/60 hover:text-ink")}>
            {t.icon} {t.label}
          </button>
        ))}
      </nav>
      <div className="min-w-0 flex-1 overflow-y-auto">
        <div className="mx-auto w-full max-w-3xl px-6 pb-16 pt-6">
          <div className="mb-5 md:hidden">
            <Segmented value={tab} onChange={setTab} options={tabs.map((t) => ({ value: t.id, label: t.label }))} />
          </div>
          {tab === "model" && <ModelTab />}
          {tab === "learning" && <LearningTab />}
          {tab === "sync" && <SyncTab />}
          {tab === "advanced" && <AdvancedTab />}
          {tab === "about" && <AboutTab />}
        </div>
      </div>
    </div>
  );
}

function Section({ title, desc, children }: { title: string; desc?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="mb-10">
      <h2 className="text-lg font-bold">{title}</h2>
      {desc && <p className="mt-1 text-sm text-dim">{desc}</p>}
      <div className="mt-4">{children}</div>
    </section>
  );
}

const ACCOUNT_META: Record<string, { label: string; note: string }> = {
  grok: { label: "Grok", note: "Sign in with your X / xAI account." },
  chatgpt: { label: "ChatGPT", note: "Uses the Codex sign-in on this computer." },
  claude: { label: "Claude", note: "Uses the Claude Code sign-in on this computer." },
  gemini: { label: "Gemini", note: "Uses the Gemini CLI sign-in on this computer." },
};

function ModelTab() {
  const provider = useStore((s) => s.data.settings.settings.provider);
  const saved = useStore((s) => s.data.settings.settings.savedProviders);
  const mutate = useStore((s) => s.mutate);
  const [accounts, setAccounts] = useState<AccountInfo[] | null>(null);
  const [accountsError, setAccountsError] = useState<string | null>(null);
  const [signing, setSigning] = useState<string | null>(null);
  const keyDraft = (): Provider => {
    if (!accountOf(provider.baseUrl)) return provider;
    const prev = saved.find((p) => !accountOf(p.baseUrl));
    if (prev) return prev;
    const xai = PROVIDER_PRESETS.find((p) => p.id === "xai")!;
    return { id: xai.id, label: xai.label, baseUrl: xai.baseUrl, model: xai.model, temperature: xai.temperature, jsonMode: xai.jsonMode, apiKey: "" };
  };
  const [draft, setDraft] = useState<Provider>(keyDraft);
  const [showKey, setShowKey] = useState(false);
  const [models, setModels] = useState<{ id: string; label?: string }[] | null>(null);
  const [loadingModels, setLoadingModels] = useState(false);
  const [test, setTest] = useState<{ ok: boolean; text: string } | "busy" | null>(null);
  const isAccount = !!accountOf(provider.baseUrl);

  useEffect(() => setDraft(keyDraft()), [provider]); // eslint-disable-line react-hooks/exhaustive-deps

  const loadAccounts = async (refresh = false) => {
    try {
      const r = await getJson<{ accounts: AccountInfo[]; error?: string }>(`/api/accounts${refresh ? "?refresh=1" : ""}`);
      setAccounts(r.accounts);
      setAccountsError(r.error ?? null);
    } catch (e) {
      setAccountsError(errorText(e));
      setAccounts([]);
    }
  };
  useEffect(() => {
    void loadAccounts();
  }, []);

  const setProvider = (p: Provider) =>
    mutate(["settings"], (d) => {
      const s = d.settings.settings;
      if (s.provider.baseUrl !== p.baseUrl || s.provider.apiKey !== p.apiKey) {
        const prev = s.provider;
        s.savedProviders = [prev, ...s.savedProviders.filter((x) => !(x.baseUrl === prev.baseUrl && x.apiKey === prev.apiKey) && !(x.baseUrl === p.baseUrl && x.apiKey === p.apiKey))].slice(0, 6);
      }
      s.provider = p;
    });

  const useAccount = (a: AccountInfo) => {
    const preset = PROVIDER_PRESETS.find((p) => p.baseUrl === `account://${a.id}`);
    const firstModel = a.defaultModel || (a.models?.[0] ? (typeof a.models[0] === "string" ? a.models[0] : a.models[0].id) : "");
    const model = provider.baseUrl === `account://${a.id}` ? provider.model : firstModel;
    setProvider({ id: `account-${a.id}`, label: preset?.label ?? a.name ?? a.id, baseUrl: `account://${a.id}`, apiKey: "", model, fastModel: a.fastModel && a.fastModel !== model ? a.fastModel : "", temperature: 0.6 });
    useStore.getState().toast({ text: `Using ${ACCOUNT_META[a.id]?.label ?? a.name}.`, tone: "good" });
  };

  const call = async (id: string, action: "sign_in" | "sign_out") => {
    const r = await sendJson<{ error?: string; message?: string }>("/api/accounts", "POST", { action, account: id });
    if (r.error) throw new Error(r.error);
    return r;
  };

  /** Polls until the account reaches the wanted state (sign-in finishes in a browser or terminal). */
  const waitFor = async (id: string, signedIn: boolean, tries: number) => {
    for (let i = 0; i < tries; i++) {
      await new Promise((res) => setTimeout(res, i ? 3000 : 500));
      const list = await getJson<{ accounts: AccountInfo[] }>("/api/accounts?refresh=1");
      setAccounts(list.accounts);
      if (!!list.accounts.find((x) => x.id === id)?.signedIn === signedIn) return true;
    }
    return false;
  };

  const signIn = async (id: string, action: "sign_in" | "sign_out" | "switch") => {
    const name = ACCOUNT_META[id]?.label ?? id;
    setSigning(id);
    try {
      if (action !== "sign_in") {
        await call(id, "sign_out");
        await waitFor(id, false, 1);
        if (action === "sign_out") useStore.getState().toast({ text: `Signed out of ${name}.` });
      }
      if (action !== "sign_out") {
        const r = await call(id, "sign_in");
        useStore.getState().toast({
          text: action === "switch" ? `Sign in with the other ${name} account. If the browser signs you straight back in, sign out of ${name} on that website first.` : (r.message ?? `Finish signing in to ${name}.`),
        });
        await waitFor(id, true, 40);
      }
    } catch (e) {
      useStore.getState().toast({ text: errorText(e), tone: "bad" });
    } finally {
      setSigning(null);
      // Grok's voice depends on the Grok sign-in.
      if (id === "grok") void checkVoice(true);
    }
  };

  const loadModels = async (p = draft) => {
    setLoadingModels(true);
    try {
      const r = await sendJson<{ models: { id: string; label?: string }[]; error?: string }>("/api/models", "POST", { provider: p });
      setModels(r.models);
      if (r.error) useStore.getState().toast({ text: r.error, tone: "bad" });
    } finally {
      setLoadingModels(false);
    }
  };

  const runTest = async () => {
    setTest("busy");
    try {
      const { text } = await ask({ system: "You are a connection test.", messages: [{ role: "user", content: "Reply with exactly: OK" }], maxTokens: 20 });
      setTest({ ok: true, text: `Connected. The model replied: "${text.trim().slice(0, 80)}"` });
    } catch (e) {
      setTest({ ok: false, text: errorText(e) });
    }
  };

  const preset = PROVIDER_PRESETS.find((p) => p.baseUrl === draft.baseUrl);
  const dirty = JSON.stringify(draft) !== JSON.stringify(provider);
  const accountModels = useMemo(() => {
    const id = accountOf(provider.baseUrl);
    const a = accounts?.find((x) => x.id === id);
    return (a?.models ?? []).map((m) => (typeof m === "string" ? { id: m } : m));
  }, [accounts, provider.baseUrl]);

  return (
    <>
      <Section title="Sign in with an account" desc="Use an AI subscription you already have. No API key, and nothing to pay extra.">
        {accountsError && (
          <div className="mb-3 flex items-start gap-2 rounded-2xl border border-bad/40 bg-bad/10 px-4 py-3 text-sm text-bad">
            <AlertTriangle size={16} className="mt-0.5 shrink-0" />
            <span className="min-w-0 break-words">{accountsError}</span>
          </div>
        )}
        <div className="grid gap-3 sm:grid-cols-2">
          {(["grok", "chatgpt", "claude", "gemini"] as const).map((id) => {
            const a = accounts?.find((x) => x.id === id);
            const active = provider.baseUrl === `account://${id}`;
            return (
              <Card key={id} className={cx("p-4", active && "border-accent bg-accent/5")}>
                <div className="flex items-start gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 font-bold">
                      {ACCOUNT_META[id].label}
                      {active && <Pill tone="accent">In use</Pill>}
                    </div>
                    <div className="mt-0.5 text-[13px] leading-snug text-mute">
                      {!accounts ? "Checking…" : a?.signedIn ? (a.who ? `Signed in as ${a.who}` : (a.detail ?? "Signed in")) : a?.detail ?? ACCOUNT_META[id].note}
                    </div>
                  </div>
                  {signing === id && <Spinner className="shrink-0 text-mute" />}
                </div>
                <div className="mt-3 flex flex-wrap gap-2">
                  {a?.signedIn ? (
                    <>
                      <Button size="sm" variant={active ? "soft" : "primary"} disabled={active} onClick={() => useAccount(a)}>
                        {active ? <Check size={14} /> : <Plug size={14} />} {active ? "Using" : "Use"}
                      </Button>
                      <Button size="sm" variant="ghost" disabled={!!signing} onClick={() => void signIn(id, "switch")}>
                        <Repeat size={14} /> Switch account
                      </Button>
                      <Button size="sm" variant="ghost" disabled={!!signing} onClick={() => void signIn(id, "sign_out")}>
                        <LogOut size={14} /> Sign out
                      </Button>
                    </>
                  ) : (
                    <Button size="sm" variant="primary" disabled={!!signing || !accounts} onClick={() => void signIn(id, "sign_in")}>
                      <LogIn size={14} /> {a?.installed === false && id !== "grok" ? "Set up" : "Sign in"}
                    </Button>
                  )}
                </div>
                {typeof a?.hint === "string" && !a.signedIn && <div className="mt-2 text-xs text-mute">{a.hint}</div>}
              </Card>
            );
          })}
        </div>
        {isAccount && (
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <Field label="Model">
              <select className={inputCls} value={provider.model} onChange={(e) => setProvider({ ...provider, model: e.target.value })}>
                {!accountModels.some((m) => m.id === provider.model) && <option value={provider.model}>{provider.model || "Account default"}</option>}
                {accountModels.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.label || m.id}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Faster model for grading" hint="Optional. Checks answers quicker.">
              <select className={inputCls} value={provider.fastModel ?? ""} onChange={(e) => setProvider({ ...provider, fastModel: e.target.value })}>
                <option value="">Same as above</option>
                {accountModels.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.label || m.id}
                  </option>
                ))}
              </select>
            </Field>
          </div>
        )}
        <Button variant="ghost" size="sm" className="mt-3" onClick={() => void loadAccounts(true)}>
          <RefreshCw size={14} /> Check again
        </Button>
      </Section>

      <LocalModels current={provider} onUse={(p) => setProvider(p)} />

      <Section title="Or use an API key" desc="Any OpenAI-compatible provider works.">
        <Card className="space-y-4 p-5">
          <Field label="Provider">
            <select
              className={inputCls}
              value={preset?.id ?? "custom"}
              onChange={(e) => {
                const p = PROVIDER_PRESETS.find((x) => x.id === e.target.value);
                setModels(null);
                if (p) setDraft({ ...p, apiKey: draft.baseUrl === p.baseUrl ? draft.apiKey : (saved.find((s) => s.baseUrl === p.baseUrl)?.apiKey ?? ""), model: saved.find((s) => s.baseUrl === p.baseUrl)?.model || p.model });
                else setDraft({ ...draft, id: "custom", label: "Custom", baseUrl: "" });
              }}
            >
              {PROVIDER_PRESETS.filter((p) => !p.baseUrl.startsWith("account://")).map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
              <option value="custom">Custom (OpenAI-compatible)</option>
            </select>
          </Field>
          {(!preset || preset.id === "local") && (
            <Field label="Base URL" hint="Ends in /v1 for most providers.">
              <input className={inputCls} value={draft.baseUrl} placeholder="https://…/v1" onChange={(e) => setDraft({ ...draft, baseUrl: e.target.value.trim() })} />
            </Field>
          )}
          {!draft.baseUrl.startsWith("account://") && (
            <Field label="API key" hint={preset?.keyUrl ? <a href={preset.keyUrl} target="_blank" rel="noreferrer" className="text-accent-2 hover:underline">Get a key</a> : preset?.note}>
              <div className="relative">
                <input className={cx(inputCls, "pr-11 font-mono text-sm")} type={showKey ? "text" : "password"} value={draft.apiKey} placeholder="Paste your key" autoComplete="off" onChange={(e) => setDraft({ ...draft, apiKey: e.target.value.trim() })} />
                <button className="absolute right-3 top-1/2 -translate-y-1/2 text-mute hover:text-ink" onClick={() => setShowKey(!showKey)} aria-label={showKey ? "Hide key" : "Show key"}>
                  {showKey ? <EyeOff size={17} /> : <Eye size={17} />}
                </button>
              </div>
            </Field>
          )}
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Model">
              <input className={inputCls} list="model-list" value={draft.model} placeholder="e.g. grok-4.7" onChange={(e) => setDraft({ ...draft, model: e.target.value.trim() })} />
            </Field>
            <Field label="Faster model for grading" hint="Optional.">
              <input className={inputCls} list="model-list" value={draft.fastModel ?? ""} placeholder="Same as main" onChange={(e) => setDraft({ ...draft, fastModel: e.target.value.trim() })} />
            </Field>
          </div>
          <datalist id="model-list">
            {(models ?? []).map((m) => (
              <option key={m.id} value={m.id}>
                {m.label}
              </option>
            ))}
          </datalist>
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" variant="ghost" onClick={() => void loadModels()} disabled={!draft.baseUrl || loadingModels}>
              {loadingModels ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />} Load models
            </Button>
            {models && <span className="text-xs text-mute">{models.length} found. Type to pick.</span>}
          </div>
          <Field label={`Creativity (${(draft.temperature ?? 0.6).toFixed(1)})`} hint="Lower is more precise, higher is more varied.">
            <input type="range" min={0} max={1.2} step={0.1} className="w-full" value={draft.temperature ?? 0.6} onChange={(e) => setDraft({ ...draft, temperature: Number(e.target.value) })} />
          </Field>
          <div className="flex flex-wrap gap-2 border-t border-line-soft pt-4">
            <Button
              variant="primary"
              disabled={!draft.baseUrl || draft.baseUrl.startsWith("account://") || !draft.model || (!dirty && !isAccount)}
              onClick={() => {
                setProvider({ ...draft, label: preset?.label ?? (draft.label || "Custom") });
                useStore.getState().toast({ text: "Model saved.", tone: "good" });
              }}
            >
              {provider.baseUrl === draft.baseUrl ? "Save changes" : "Use this provider"}
            </Button>
          </div>
        </Card>
      </Section>

      <Section title="Test" desc={`Now using: ${provider.label}${provider.model ? ` · ${provider.model}` : ""}`}>
        <div className="flex flex-wrap items-center gap-3">
          <Button onClick={() => void runTest()} disabled={test === "busy"}>
            {test === "busy" ? <Loader2 size={15} className="animate-spin" /> : <Plug size={15} />} Test connection
          </Button>
          {test && test !== "busy" && <span className={cx("min-w-0 break-words text-sm", test.ok ? "text-good" : "text-bad")}>{test.text}</span>}
        </div>
        {saved.length > 0 && (
          <div className="mt-5">
            <div className="mb-2 text-sm font-semibold text-dim">Recently used</div>
            <div className="flex flex-wrap gap-2">
              {saved.map((p, i) => (
                <span key={i} className="inline-flex items-center">
                  <Button size="sm" variant="outline" className="rounded-r-none border-r-0" onClick={() => setProvider(p)}>
                    {p.label}
                    {p.model ? ` · ${p.model}` : ""}
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    className="rounded-l-none px-2"
                    aria-label={`Forget ${p.label}`}
                    title={p.apiKey ? "Forget this provider and its key" : "Forget this provider"}
                    onClick={() => mutate(["settings"], (d) => void d.settings.settings.savedProviders.splice(i, 1))}
                  >
                    <X size={13} />
                  </Button>
                </span>
              ))}
            </div>
          </div>
        )}
      </Section>

      <NetworkSection />
      <RelaySection />
    </>
  );
}

interface LocalServer {
  id: string;
  label: string;
  baseUrl: string;
  models: string[];
}

export function useLocalModels() {
  const [servers, setServers] = useState<LocalServer[] | null>(null);
  const [busy, setBusy] = useState(false);
  const scan = async () => {
    setBusy(true);
    try {
      setServers((await getJson<{ servers: LocalServer[] }>("/api/local-models")).servers);
    } catch {
      setServers([]);
    } finally {
      setBusy(false);
    }
  };
  useEffect(() => {
    void scan();
  }, []);
  return { servers, busy, scan };
}

export function localProvider(s: LocalServer, model: string): Provider {
  return { id: `local-${s.id}`, label: `${s.label} (this computer)`, baseUrl: s.baseUrl, apiKey: "", model, temperature: 0.6, jsonMode: true };
}

function LocalModels({ current, onUse }: { current: Provider; onUse: (p: Provider) => void }) {
  const { servers, busy, scan } = useLocalModels();
  const [picked, setPicked] = useState<Record<string, string>>({});
  return (
    <Section title="Run a model on this computer" desc="Private, free, and works offline. Teach Me finds Ollama, LM Studio, llama.cpp, Jan, vLLM and KoboldCpp automatically.">
      <Card className="p-4">
        {!servers ? (
          <div className="flex items-center gap-2 text-sm text-mute">
            <Spinner size={15} /> Looking for local models…
          </div>
        ) : servers.length ? (
          <div className="space-y-3">
            {servers.map((s) => {
              const model = picked[s.id] ?? (current.baseUrl === s.baseUrl ? current.model : s.models[0]) ?? "";
              const active = current.baseUrl === s.baseUrl;
              return (
                <div key={s.id} className="flex flex-wrap items-center gap-3">
                  <div className="min-w-[120px] font-semibold">
                    {s.label} {active && <Pill tone="accent">In use</Pill>}
                  </div>
                  <select className={cx(inputCls, "h-10 min-w-0 flex-1 py-0")} value={model} onChange={(e) => setPicked({ ...picked, [s.id]: e.target.value })} aria-label={`${s.label} model`}>
                    {s.models.length ? s.models.map((m) => <option key={m}>{m}</option>) : <option value="">No models loaded</option>}
                  </select>
                  <Button
                    size="sm"
                    variant={active && current.model === model ? "soft" : "primary"}
                    disabled={!model || (active && current.model === model)}
                    onClick={() => {
                      onUse(localProvider(s, model));
                      useStore.getState().toast({ text: `Using ${model} on ${s.label}.`, tone: "good" });
                    }}
                  >
                    {active && current.model === model ? "Using" : "Use"}
                  </Button>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="text-sm leading-relaxed text-dim">
            No local model found. Install <a className="text-accent-2 hover:underline" href="https://ollama.com" target="_blank" rel="noreferrer">Ollama</a> and run <code className="rounded bg-card-2 px-1.5 py-0.5 font-mono text-[13px]">ollama pull qwen3</code>, or open LM Studio and start its local server. Then check again.
            <div className="mt-1 text-mute">Smaller models are quicker but can write weaker lessons; 8B+ works well for most subjects.</div>
          </div>
        )}
        <Button size="sm" variant="ghost" className="mt-3" onClick={() => void scan()} disabled={busy}>
          {busy ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />} Check again
        </Button>
      </Card>
    </Section>
  );
}

interface ProxyStatus {
  mode: "auto" | "custom" | "off";
  url: string;
  through: string | null;
  via: "system" | "custom" | null;
  desktop: boolean;
}
interface ServiceCheck {
  id: string;
  label: string;
  ok: boolean;
  ms: number;
  note: string;
}

/** VPN apps, proxies, and a check of which AI services this network lets through. */
function NetworkSection() {
  const [st, setSt] = useState<ProxyStatus | null>(null);
  const [url, setUrl] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [checks, setChecks] = useState<ServiceCheck[] | "busy" | null>(null);
  useEffect(() => {
    getJson<ProxyStatus>("/api/proxy")
      .then((r) => {
        setSt(r);
        setUrl(r.url);
      })
      .catch(() => {});
  }, []);
  const save = async (mode: ProxyStatus["mode"], u = url) => {
    try {
      const r = await sendJson<ProxyStatus>("/api/proxy", "PUT", { mode, url: u });
      setSt(r);
      setErr(null);
      setChecks(null);
      if (mode === "custom") useStore.getState().toast({ text: `Teach Me now connects through ${r.through}.`, tone: "good" });
    } catch (e) {
      setErr(errorText(e));
    }
  };
  const check = async () => {
    setChecks("busy");
    try {
      setChecks((await getJson<{ services: ServiceCheck[] }>("/api/proxy/check")).services);
    } catch (e) {
      setErr(errorText(e));
      setChecks(null);
    }
  };
  return (
    <Section
      title="VPN and proxy"
      desc="A VPN that covers your whole computer works with Teach Me automatically. If your VPN app runs as a proxy instead (it shows an address like 127.0.0.1:8080), pick Custom and paste that address."
    >
      <Card className="space-y-4 p-5">
        <Segmented
          value={st?.mode ?? "auto"}
          onChange={(m) => (m === "custom" && !url.trim() ? setSt(st ? { ...st, mode: "custom" } : st) : void save(m))}
          options={[
            { value: "auto", label: "Automatic" },
            { value: "custom", label: "Custom proxy" },
            { value: "off", label: "Off" },
          ]}
        />
        {st?.mode === "custom" && (
          <div className="flex flex-wrap gap-2">
            <input className={cx(inputCls, "min-w-[220px] flex-1 font-mono text-sm")} value={url} placeholder="127.0.0.1:8080" onChange={(e) => setUrl(e.target.value)} onKeyDown={(e) => e.key === "Enter" && void save("custom")} aria-label="Proxy address" />
            <Button variant="primary" onClick={() => void save("custom")} disabled={!url.trim()}>
              Use this proxy
            </Button>
          </div>
        )}
        <div className="text-sm text-dim">
          {!st
            ? "Checking…"
            : st.through
              ? `Connecting through ${st.through}${st.via === "system" ? " (your computer's proxy setting)" : ""}.`
              : st.mode === "off"
                ? "Connecting directly, ignoring any proxy setting."
                : "Connecting directly. Your computer has no proxy set, and a whole-computer VPN still covers Teach Me."}
          {st?.through && !st.desktop ? " Model calls follow it in the desktop app; here only the account tools do." : ""}
        </div>
        {err && <div className="text-sm text-bad">{err}</div>}
        <div className="border-t border-line-soft pt-4">
          <Button size="sm" onClick={() => void check()} disabled={checks === "busy"}>
            {checks === "busy" ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />} Check connection
          </Button>
          {Array.isArray(checks) && (
            <ul className="mt-3 space-y-1.5 text-sm">
              {checks.map((c) => (
                <li key={c.id} className="flex flex-wrap items-center gap-2">
                  <span className={cx("inline-block h-2 w-2 shrink-0 rounded-full", c.ok ? "bg-good" : "bg-bad")} />
                  <span className="font-semibold">{c.label}</span>
                  <span className={c.ok ? "text-mute" : "text-bad"}>{c.ok ? `reachable (${c.ms} ms)` : c.note}</span>
                </li>
              ))}
            </ul>
          )}
          {Array.isArray(checks) && checks.some((c) => !c.ok) && checks.some((c) => c.ok) && (
            <p className="mt-2 text-xs text-mute">Anything marked reachable works from here. You can switch to one of those above, or run a model on this computer, which needs no internet.</p>
          )}
        </div>
      </Card>
    </Section>
  );
}

function RelaySection() {
  const [url, setUrl] = useState("");
  const [saved, setSaved] = useState("");
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    getJson<{ url: string }>("/api/relay")
      .then((r) => {
        setUrl(r.url || "");
        setSaved(r.url || "");
      })
      .catch(() => {});
  }, []);
  return (
    <Section
      title="School network"
      desc="If a school filter blocks the model's website, paste an https relay you control. Teach Me sends the same encrypted call through it. Leave empty at home."
    >
      <div className="flex flex-wrap gap-2">
        <input className={cx(inputCls, "min-w-[240px] flex-1")} value={url} placeholder="https://your-relay.example.com/private-path" onChange={(e) => setUrl(e.target.value)} />
        <Button
          variant="primary"
          disabled={url.trim() === saved}
          onClick={async () => {
            try {
              const r = await sendJson<{ url: string }>("/api/relay", "PUT", { url: url.trim() });
              setSaved(r.url);
              setErr(null);
              useStore.getState().toast({ text: r.url ? "Relay saved." : "Relay cleared.", tone: "good" });
            } catch (e) {
              setErr(errorText(e));
            }
          }}
        >
          Save
        </Button>
      </div>
      {err && <div className="mt-2 text-sm text-bad">{err}</div>}
      <div className="mt-2 text-xs text-mute">The relay worker to deploy ships with Teach Me (resources/server/axiom-school-relay.js).</div>
    </Section>
  );
}

function LearningTab() {
  const s = useStore((x) => x.data.settings.settings);
  const myStyle = useStore((x) => x.data.model.learner.myStyle as { on?: boolean; text?: string } | undefined);
  const mutate = useStore((x) => x.mutate);
  const set = (fn: (d: typeof s) => void) => mutate(["settings"], (d) => fn(d.settings.settings));
  const goals = [
    { xp: 10, label: "Casual" },
    { xp: 20, label: "Regular" },
    { xp: 30, label: "Serious" },
    { xp: 50, label: "Intense" },
    { xp: 100, label: "Insane" },
  ];
  return (
    <>
      <Section title="Daily goal" desc="XP to earn each day. A lesson is roughly 40 to 80 XP.">
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
          {goals.map((g) => (
            <button
              key={g.xp}
              onClick={() => set((d) => void (d.dailyGoalXp = g.xp))}
              className={cx("rounded-2xl border-2 px-3 py-3 text-center", s.dailyGoalXp === g.xp ? "border-accent bg-accent/10" : "border-line bg-card hover:bg-card-2")}
            >
              <div className="font-bold">{g.label}</div>
              <div className="text-xs text-mute">{g.xp} XP/day</div>
            </button>
          ))}
        </div>
      </Section>
      <Section title="Lesson length">
        <Segmented
          value={s.lessonLength}
          onChange={(v) => set((d) => void (d.lessonLength = v))}
          options={[
            { value: "short", label: "Short (~3 min)" },
            { value: "standard", label: "Standard (~6 min)" },
            { value: "long", label: "Long (~10 min)" },
          ]}
        />
      </Section>
      <Section title="How you like to be taught" desc="In your own words. Every lesson and chat follows it.">
        <textarea
          className={cx(inputCls, "min-h-[110px] resize-y")}
          placeholder="e.g. Show me a real-world example first. Keep it short. I'm visual."
          value={myStyle?.text ?? ""}
          maxLength={1500}
          onChange={(e) =>
            mutate(["model"], (d) => {
              d.model.learner.myStyle = { on: true, text: e.target.value };
            })
          }
        />
      </Section>
      <Section title="Feel">
        <Card className="divide-y divide-line-soft">
          {[
            { label: "Sound effects", desc: "Dings and celebrations.", value: s.sound, set: (v: boolean) => set((d) => void (d.sound = v)) },
            { label: "Reduce motion", desc: "Fewer animations, no confetti.", value: s.reducedMotion, set: (v: boolean) => set((d) => void (d.reducedMotion = v)) },
            { label: "Show model reasoning", desc: "When a model shares its thinking, show it in chat.", value: s.showReasoning, set: (v: boolean) => set((d) => void (d.showReasoning = v)) },
          ].map((row) => (
            <div key={row.label} className="flex items-center gap-4 px-5 py-4">
              <div className="min-w-0 flex-1">
                <div className="font-semibold">{row.label}</div>
                <div className="text-sm text-mute">{row.desc}</div>
              </div>
              <Switch checked={row.value} onChange={row.set} label={row.label} />
            </div>
          ))}
        </Card>
      </Section>
      <Section title="Accessibility" desc="Make Teach Me comfortable to read and use. Everything also works with the keyboard and screen readers.">
        <Card className="space-y-5 p-5">
          <div>
            <div className="mb-2 font-semibold">Text size</div>
            <Segmented
              value={String(s.textScale ?? 1)}
              onChange={(v) => set((d) => void (d.textScale = Number(v)))}
              options={[
                { value: "0.9", label: "Small" },
                { value: "1", label: "Normal" },
                { value: "1.15", label: "Large" },
                { value: "1.3", label: "Extra large" },
              ]}
            />
          </div>
          <div className="flex items-center gap-4">
            <div className="min-w-0 flex-1">
              <div className="font-semibold">High contrast</div>
              <div className="text-sm text-mute">Brighter text and borders.</div>
            </div>
            <Switch checked={!!s.highContrast} onChange={(v) => set((d) => void (d.highContrast = v))} label="High contrast" />
          </div>
          <div>
            <div className="mb-2 font-semibold">Read-aloud speed</div>
            <Segmented
              value={(() => {
                try {
                  return localStorage.getItem("axiom.speechRate") || "1";
                } catch {
                  return "1";
                }
              })()}
              onChange={(v) => {
                try {
                  localStorage.setItem("axiom.speechRate", v);
                } catch {
                  /* ignore */
                }
                set((d) => void (d.speechRate = Number(v)));
              }}
              options={[
                { value: "0.8", label: "Slower" },
                { value: "1", label: "Normal" },
                { value: "1.25", label: "Faster" },
              ]}
            />
            <div className="mt-1.5 text-sm text-mute">Use the speaker button on any lesson card to hear it.</div>
          </div>
        </Card>
      </Section>
    </>
  );
}

function SyncTab() {
  const status = useSyncStatus((s) => s.status);
  const busy = useSyncStatus((s) => s.busy);
  const enabled = useStore((s) => s.data.settings.settings.syncEnabled);
  const mutate = useStore((s) => s.mutate);
  const [folder, setFolder] = useState("");
  const [reset, setReset] = useState(false);
  const [dataDir, setDataDir] = useState<string | null>(null);

  useEffect(() => {
    if (!status) void syncNow();
    getJson<{ dataDir: string }>("/api/health")
      .then((r) => setDataDir(r.dataDir))
      .catch(() => {});
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => setFolder(status?.folder ?? ""), [status?.folder]);

  const exportData = () => {
    const d = useStore.getState().data;
    const blob = new Blob([JSON.stringify({ exportedAt: new Date().toISOString(), model: d.model, sessions: d.sessions }, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `axiom-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  };

  return (
    <>
      <Section
        title="Sync across computers"
        desc="Goals, progress, chats, your bot and your preferences follow you through OneDrive, Dropbox, Google Drive, or your signed-in AI account. API keys, sign-ins and the model you picked stay on each computer."
      >
        <Card className="space-y-4 p-5">
          <div className="flex items-center gap-4">
            <div className="min-w-0 flex-1">
              <div className="font-semibold">Sync</div>
              <div className="text-sm text-mute">
                {!status ? "Checking…" : status.enabled ? `On${status.devices ? ` · ${status.devices} device${status.devices === 1 ? "" : "s"}` : ""}${status.lastSync ? ` · last ${timeAgo(status.lastSync)}` : ""}` : "Off"}
              </div>
            </div>
            <Switch
              checked={enabled && !!status?.enabled}
              onChange={async (v) => {
                mutate(["settings"], (d) => void (d.settings.settings.syncEnabled = v));
                await sendJson("/api/sync", "PATCH", { enabled: v });
                if (v) void syncNow(true);
                else useSyncStatus.getState().set({ status: { ...(status ?? {}), enabled: false } });
              }}
              label="Sync"
            />
          </div>
          {status?.accounts && status.accounts.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {status.accounts.map((a) => (
                <Pill key={a.id} tone="accent">
                  {a.label}
                  {a.who ? `: ${a.who}` : ""}
                </Pill>
              ))}
            </div>
          )}
          {(status?.note || status?.error) && <div className={cx("text-sm", status.error ? "text-bad" : "text-dim")}>{status.error || status.note}</div>}
          <Field label="Sync folder" hint="A folder inside OneDrive, Dropbox or Google Drive works best.">
            <div className="flex flex-wrap gap-2">
              <input className={cx(inputCls, "min-w-[220px] flex-1")} value={folder} onChange={(e) => setFolder(e.target.value)} />
              <Button
                disabled={!folder.trim() || folder === status?.folder}
                onClick={async () => {
                  const r = await sendJson<{ config: { error?: string } }>("/api/sync", "PATCH", { folder });
                  if (r.config.error) useStore.getState().toast({ text: r.config.error, tone: "bad" });
                  else void syncNow(true);
                }}
              >
                Use folder
              </Button>
            </div>
          </Field>
          <Button onClick={() => void syncNow(true)} disabled={busy}>
            {busy ? <Loader2 size={15} className="animate-spin" /> : <RefreshCw size={15} />} Sync now
          </Button>
        </Card>
      </Section>
      <Section title="Your data" desc={dataDir ? `Stored on this computer in ${dataDir}` : undefined}>
        <div className="flex flex-wrap gap-2">
          <Button onClick={exportData}>
            <Download size={15} /> Export a backup
          </Button>
          {window.axiomDesktop && dataDir && (
            <Button onClick={() => void window.axiomDesktop!.openPath(dataDir)}>
              <FolderOpen size={15} /> Open data folder
            </Button>
          )}
          <Button variant="ghost" className="text-bad hover:text-bad" onClick={() => setReset(true)}>
            Reset progress…
          </Button>
        </div>
      </Section>
      <Modal
        open={reset}
        onClose={() => setReset(false)}
        title="Reset all progress?"
        footer={
          <>
            <Button variant="ghost" onClick={() => setReset(false)}>
              Cancel
            </Button>
            <Button
              variant="bad"
              onClick={() => {
                mutate(["model", "settings"], (d) => {
                  for (const c of Object.values(d.model.concepts)) {
                    c.mastery = 0;
                    c.status = "unknown";
                    c.evidence = [];
                    c.chains = [];
                    c.misconceptions = [];
                    c.srs = undefined;
                    c.updatedAt = Date.now();
                  }
                  d.settings.streak = { days: 0, best: 0 };
                  d.settings.xp = { total: 0, byDay: {} };
                  d.model.learner.daily = {};
                });
                setReset(false);
                useStore.getState().toast({ text: "Progress reset. Your goals and chats are still here." });
              }}
            >
              Reset progress
            </Button>
          </>
        }
      >
        <p className="text-dim">Mastery, reviews, XP and your streak go back to zero on every synced device. Goals and chats stay. Export a backup first if you might want it back.</p>
      </Modal>
    </>
  );
}

function AdvancedTab() {
  const prompts = useStore((s) => s.data.settings.settings.prompts);
  const mutate = useStore((s) => s.mutate);
  const [key, setKey] = useState<PromptKey>("lesson");
  const value = prompts[key] ?? DEFAULT_PROMPTS[key];
  const custom = !!prompts[key]?.trim();
  return (
    <Section title="Prompts" desc="The instructions behind each part of Teach Me. Edit carefully; JSON prompts must keep their output format.">
      <Segmented value={key} onChange={setKey} options={(Object.keys(PROMPT_INFO) as PromptKey[]).map((k) => ({ value: k, label: PROMPT_INFO[k].label }))} />
      <div className="mt-3 text-sm text-dim">{PROMPT_INFO[key].help}</div>
      <textarea
        className={cx(inputCls, "mt-3 min-h-[420px] resize-y font-mono text-[13px] leading-relaxed")}
        value={value}
        spellCheck={false}
        onChange={(e) => mutate(["settings"], (d) => void (d.settings.settings.prompts[key] = e.target.value === DEFAULT_PROMPTS[key] ? undefined : e.target.value))}
      />
      <div className="mt-3 flex items-center gap-3">
        {custom ? <Pill tone="gold">Customized</Pill> : <Pill>Default</Pill>}
        <Button variant="ghost" size="sm" disabled={!custom} onClick={() => mutate(["settings"], (d) => void delete d.settings.settings.prompts[key])}>
          Reset to default
        </Button>
      </div>
    </Section>
  );
}

function AboutTab() {
  const [version, setVersion] = useState<string>("");
  const [update, setUpdate] = useState<{ status: string; version?: string; percent?: number } | null>(null);
  useEffect(() => {
    getJson<{ version: string }>("/api/health")
      .then((r) => setVersion(r.version))
      .catch(() => {});
    return window.axiomDesktop?.onUpdate((u) => setUpdate(u));
  }, []);
  return (
    <>
      <Section title="Teach Me" desc="An adaptive learning partner that learns how you learn.">
        <Card className="space-y-3 p-5 text-sm">
          <div className="flex justify-between">
            <span className="text-dim">Version</span>
            <span className="font-mono">{version || "…"}</span>
          </div>
          {window.axiomDesktop && (
            <div className="flex flex-wrap items-center gap-3 border-t border-line-soft pt-3">
              <Button
                size="sm"
                onClick={async () => {
                  setUpdate({ status: "checking" });
                  setUpdate(await window.axiomDesktop!.checkUpdates());
                }}
              >
                <RefreshCw size={14} /> Check for updates
              </Button>
              {update && (
                <span className="text-dim">
                  {update.status === "checking" && "Checking…"}
                  {update.status === "none" && "You're up to date."}
                  {update.status === "available" && `Downloading ${update.version}…`}
                  {update.status === "progress" && `Downloading… ${Math.round(update.percent ?? 0)}%`}
                  {update.status === "ready" && `Version ${update.version} is ready.`}
                  {update.status === "error" && "Couldn't check right now."}
                  {update.status === "store" && "Updates come from the Microsoft Store."}
                </span>
              )}
              {update?.status === "ready" && (
                <Button size="sm" variant="good" onClick={() => window.axiomDesktop!.installUpdate()}>
                  Restart to update
                </Button>
              )}
            </div>
          )}
        </Card>
      </Section>
      <Section title="Keyboard shortcuts">
        <div className="grid gap-x-8 gap-y-2 text-sm sm:grid-cols-2">
          {[
            ["Alt + R", "Read the screen aloud (again to stop)"],
            ["Alt + C", "Open or close the calculator"],
            ["Ctrl + ,", "Open Settings"],
            ["1 to 4", "Pick an answer in a lesson"],
            ["Enter", "Check, then continue"],
            ["Esc", "Close a panel, or leave a lesson"],
          ].map(([k, what]) => (
            <div key={k} className="flex items-center gap-3">
              <kbd className="min-w-[72px] rounded-lg bg-card-2 px-2 py-1 text-center font-mono text-xs text-ink">{k}</kbd>
              <span className="text-dim">{what}</span>
            </div>
          ))}
        </div>
      </Section>
      <Section title="Quick tour" desc="See where everything is again.">
        <Button
          onClick={() => {
            useStore.getState().mutate(["settings"], (d) => void (d.settings.settings.toured = false));
            useStore.getState().setView("learn");
          }}
        >
          Show the tour
        </Button>
      </Section>
      <FeedbackSection />
      <Section title="Credits">
        <div className="space-y-2 text-sm text-dim">
          <p>Teaching method: LearnHarness (probe, plan, one step at a time).</p>
          <p>TI-84 Plus CE emulator core: hunterchen7/ti84ce (MIT). Bring your own ROM; none is included. CEmu's ROM dumper (GPL-3.0, source at github.com/CE-Programming/CEmu) is included unmodified.</p>
          <p>Spaced repetition: FSRS via ts-fsrs. Math: KaTeX. Diagrams: Mermaid. PDFs: pdf.js. 3D: three.js. Font: Geist (SIL Open Font License).</p>
          <p>Photos come from Wikimedia Commons with their authors and licenses shown under each one. Simulations are by PhET Interactive Simulations, University of Colorado Boulder (CC BY 4.0).</p>
          <Licenses />
        </div>
      </Section>
      <Section title="Legal">
        <div className="space-y-2 text-sm text-dim">
          <p>Teach Me is free, open-source software provided as is, without any warranty.</p>
          <p>AI tutors can make mistakes. Double-check anything important, and follow your school's rules on using AI.</p>
          <p>
            Teach Me is an independent project. It isn't affiliated with or endorsed by xAI, OpenAI, Anthropic, Google or Texas Instruments. Grok, ChatGPT, Claude, Gemini and TI-84 Plus CE are trademarks of their owners and are named only to say what Teach Me works with. When you sign in with one of these accounts, that provider's own terms apply to how you use it.
          </p>
          <p>
            Privacy: Teach Me has no servers and collects nothing. See the{" "}
            <a className="text-accent-2 hover:underline" href="https://github.com/cocabibi/axiom-releases/blob/main/PRIVACY.md" target="_blank" rel="noreferrer">
              privacy policy
            </a>
            .
          </p>
        </div>
      </Section>
    </>
  );
}

/** The licenses of the open-source software inside Teach Me. */
function Licenses() {
  const [text, setText] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        className="font-semibold text-accent-2 hover:underline"
        onClick={() => {
          setOpen(true);
          if (text === null)
            fetch("/THIRD_PARTY_NOTICES.txt")
              .then((r) => r.text())
              .then(setText)
              .catch(() => setText("Couldn't load the license list."));
        }}
      >
        Open-source licenses
      </button>
      <Modal open={open} onClose={() => setOpen(false)} title="Open-source licenses">
        <pre className="max-h-[60vh] overflow-auto whitespace-pre-wrap break-words font-mono text-xs leading-relaxed text-dim">{text ?? "Loading…"}</pre>
      </Modal>
    </>
  );
}

export function FeedbackSection() {
  const [kind, setKind] = useState<"bug" | "idea">("idea");
  const [text, setText] = useState("");
  return (
    <Section title="Send feedback" desc="Opens a GitHub issue in your browser with your note filled in. You see everything before it's sent, and nothing else from Teach Me (no chats, keys or progress) is included.">
      <Card className="space-y-3 p-5">
        <Segmented
          value={kind}
          onChange={setKind}
          options={[
            { value: "idea", label: "Suggest an idea" },
            { value: "bug", label: "Report a problem" },
          ]}
        />
        <textarea
          className={cx(inputCls, "min-h-[110px] resize-y")}
          placeholder={kind === "bug" ? "What happened, and what did you expect?" : "What would make Teach Me better for you?"}
          value={text}
          maxLength={4000}
          onChange={(e) => setText(e.target.value)}
          aria-label="Your feedback"
        />
        <Button
          variant="primary"
          disabled={!text.trim()}
          onClick={() => {
            openFeedback(kind, kind === "bug" ? `Problem: ${text.trim().slice(0, 60)}` : `Idea: ${text.trim().slice(0, 60)}`, text);
            setText("");
          }}
        >
          Open in GitHub
        </Button>
      </Card>
    </Section>
  );
}

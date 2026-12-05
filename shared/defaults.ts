import type { AppState, Learner, Model, Provider, Settings, SettingsFile, SessionsFile, Streak, VoiceSettings } from "./types";
import { normalizeCompanion } from "./companions";

export const SETTINGS_VERSION = 2;

export const PROVIDER_PRESETS: Array<Omit<Provider, "apiKey"> & { keyUrl?: string; note?: string }> = [
  { id: "account-grok", label: "Grok (your account)", baseUrl: "account://grok", model: "grok-4.7", temperature: 0.6 },
  { id: "account-chatgpt", label: "ChatGPT (your account)", baseUrl: "account://chatgpt", model: "", temperature: 0.6 },
  { id: "account-claude", label: "Claude (your account)", baseUrl: "account://claude", model: "", temperature: 0.6 },
  { id: "account-gemini", label: "Gemini (your account)", baseUrl: "account://gemini", model: "", temperature: 0.6 },
  { id: "xai", label: "xAI API", baseUrl: "https://api.x.ai/v1", model: "grok-4.7", temperature: 0.6, jsonMode: true, keyUrl: "https://console.x.ai" },
  { id: "openai", label: "OpenAI API", baseUrl: "https://api.openai.com/v1", model: "", temperature: 0.6, jsonMode: true, keyUrl: "https://platform.openai.com/api-keys" },
  { id: "anthropic", label: "Anthropic API", baseUrl: "https://api.anthropic.com/v1", model: "", temperature: 0.6, jsonMode: false, keyUrl: "https://console.anthropic.com" },
  { id: "gemini", label: "Google Gemini API", baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai", model: "", temperature: 0.6, jsonMode: true, keyUrl: "https://aistudio.google.com/apikey" },
  { id: "openrouter", label: "OpenRouter", baseUrl: "https://openrouter.ai/api/v1", model: "", temperature: 0.6, jsonMode: true, keyUrl: "https://openrouter.ai/keys" },
  { id: "groq", label: "Groq", baseUrl: "https://api.groq.com/openai/v1", model: "", temperature: 0.6, jsonMode: true },
  { id: "deepseek", label: "DeepSeek", baseUrl: "https://api.deepseek.com/v1", model: "", temperature: 0.6, jsonMode: true },
  { id: "local", label: "Local (Ollama / LM Studio)", baseUrl: "http://127.0.0.1:11434/v1", model: "", temperature: 0.6, jsonMode: true, note: "No key needed for a local server." },
];

export const ACCOUNT_PREFIX = "account://";
export const accountOf = (baseUrl: string | undefined) => {
  if (!baseUrl?.startsWith(ACCOUNT_PREFIX)) return null;
  const id = baseUrl.slice(ACCOUNT_PREFIX.length).replace(/\/+$/, "");
  return ["claude", "chatgpt", "gemini", "grok"].includes(id) ? id : null;
};

export function defaultProvider(): Provider {
  const p = PROVIDER_PRESETS[0];
  return { ...p, apiKey: "" };
}

export function defaultSettings(): Settings {
  return {
    provider: defaultProvider(),
    savedProviders: [],
    prompts: {},
    companion: normalizeCompanion(null),
    showReasoning: false,
    dailyGoalXp: 30,
    lessonLength: "standard",
    sound: true,
    reducedMotion: false,
    onboarded: false,
    syncEnabled: true,
    voice: defaultVoice(),
    settingsVersion: SETTINGS_VERSION,
  };
}

export const defaultVoice = (): VoiceSettings => ({ engine: "grok", replies: false, lessons: false });

export function normalizeVoice(raw: unknown): VoiceSettings {
  const d = defaultVoice();
  if (!isObj(raw)) return d;
  const r = raw as Partial<VoiceSettings>;
  return {
    engine: r.engine === "system" || r.engine === "off" || r.engine === "grok" ? r.engine : d.engine,
    replies: typeof r.replies === "boolean" ? r.replies : d.replies,
    lessons: typeof r.lessons === "boolean" ? r.lessons : d.lessons,
    systemVoice: typeof r.systemVoice === "string" ? r.systemVoice.slice(0, 200) : "",
  };
}

export function defaultLearner(): Learner {
  const arm = () => ({ a: 1, b: 1, n: 0 });
  return {
    version: 1,
    arms: {
      modality: {
        symbolic: arm(),
        visual: arm(),
        spatial: arm(),
        example: arm(),
        analogy: arm(),
        reverse: arm(),
        socratic: arm(),
        narrative: arm(),
      },
      length: { tight: arm(), standard: arm(), deep: arm() },
      challenge: { gentle: arm(), stretch: arm(), hard: arm() },
    },
    armsByKind: {},
    daily: {},
    onboarded: false,
  };
}

export function emptyModel(): Model {
  return { version: 1, updatedAt: 0, goals: {}, concepts: {}, learner: defaultLearner(), tombstones: {}, derived: {} };
}

export function emptyState(): AppState {
  return {
    model: emptyModel(),
    sessions: { sessions: {}, activeSessionId: null },
    settings: { settings: defaultSettings(), streak: { days: 0, best: 0 }, xp: { total: 0, byDay: {} }, processedInbox: [] },
  };
}

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

function normalizeProvider(raw: unknown): Provider {
  const d = defaultProvider();
  if (!isObj(raw)) return d;
  return {
    id: typeof raw.id === "string" ? raw.id : d.id,
    label: typeof raw.label === "string" ? raw.label : d.label,
    baseUrl: typeof raw.baseUrl === "string" && raw.baseUrl ? raw.baseUrl : d.baseUrl,
    apiKey: typeof raw.apiKey === "string" ? raw.apiKey : "",
    model: typeof raw.model === "string" ? raw.model : "",
    fastModel: typeof raw.fastModel === "string" ? raw.fastModel : "",
    temperature: typeof raw.temperature === "number" ? raw.temperature : 0.6,
    jsonMode: typeof raw.jsonMode === "boolean" ? raw.jsonMode : undefined,
    reasoningEffort: typeof raw.reasoningEffort === "string" ? raw.reasoningEffort : undefined,
  };
}

/** Accept whatever is on disk (1.x or 2.x) and return a complete, valid state. */
export function normalizeState(raw: Partial<{ model: unknown; sessions: unknown; settings: unknown }>): AppState {
  const base = emptyState();

  // ---- model ----
  const m = isObj(raw.model) ? (raw.model as Partial<Model>) : {};
  const model: Model = {
    ...base.model,
    ...m,
    goals: isObj(m.goals) ? (m.goals as Model["goals"]) : {},
    concepts: isObj(m.concepts) ? (m.concepts as Model["concepts"]) : {},
    learner: isObj(m.learner) ? ({ ...defaultLearner(), ...(m.learner as Learner) } as Learner) : defaultLearner(),
    tombstones: isObj(m.tombstones) ? (m.tombstones as Record<string, number>) : {},
    updatedAt: typeof m.updatedAt === "number" ? m.updatedAt : 0,
    version: typeof m.version === "number" ? m.version : 1,
  };
  if (!isObj(model.learner.arms)) model.learner.arms = defaultLearner().arms;
  if (!isObj(model.learner.daily)) model.learner.daily = {};
  for (const [id, c] of Object.entries(model.concepts)) {
    if (!isObj(c)) {
      delete model.concepts[id];
      continue;
    }
    c.id = c.id || id;
    c.name = typeof c.name === "string" ? c.name : id;
    c.summary = typeof c.summary === "string" ? c.summary : "";
    c.prereqs = Array.isArray(c.prereqs) ? c.prereqs.filter((p) => typeof p === "string") : [];
    c.goalIds = Array.isArray(c.goalIds) ? c.goalIds : [];
    c.evidence = Array.isArray(c.evidence) ? c.evidence : [];
    c.misconceptions = Array.isArray(c.misconceptions) ? c.misconceptions.filter((x) => typeof x === "string") : [];
    c.mastery = typeof c.mastery === "number" && Number.isFinite(c.mastery) ? Math.max(0, Math.min(1, c.mastery)) : 0;
    c.status = (["unknown", "learning", "shaky", "mastered"] as const).includes(c.status) ? c.status : "unknown";
    c.difficulty = typeof c.difficulty === "number" ? Math.max(1, Math.min(5, Math.round(c.difficulty))) : 2;
    c.kind = (["conceptual", "procedural", "formal", "factual"] as const).includes(c.kind) ? c.kind : "conceptual";
  }
  for (const [id, g] of Object.entries(model.goals)) {
    if (!isObj(g)) {
      delete model.goals[id];
      continue;
    }
    g.id = g.id || id;
    g.title = typeof g.title === "string" && g.title.trim() ? g.title : "Untitled goal";
    g.conceptIds = (Array.isArray(g.conceptIds) ? g.conceptIds : []).filter((c) => typeof c === "string" && model.concepts[c]);
    g.plan = (Array.isArray(g.plan) ? g.plan : []).filter((c) => typeof c === "string" && model.concepts[c]);
    // Every concept of the goal is somewhere on the path.
    for (const c of g.conceptIds) if (!g.plan.includes(c)) g.plan.push(c);
    if (Array.isArray(g.units)) {
      g.units = g.units
        .filter((u) => isObj(u) && Array.isArray(u.conceptIds))
        .map((u) => ({ title: String(u.title || "Unit"), conceptIds: u.conceptIds.filter((c) => model.concepts[c]) }))
        .filter((u) => u.conceptIds.length);
    }
    g.createdAt = typeof g.createdAt === "number" ? g.createdAt : Date.now();
    g.updatedAt = typeof g.updatedAt === "number" ? g.updatedAt : g.createdAt;
  }

  // ---- sessions ----
  const sRaw = isObj(raw.sessions) ? (raw.sessions as Partial<SessionsFile>) : {};
  const sessions: SessionsFile = {
    sessions: isObj(sRaw.sessions) ? (sRaw.sessions as SessionsFile["sessions"]) : {},
    activeSessionId: typeof sRaw.activeSessionId === "string" ? sRaw.activeSessionId : null,
  };
  for (const [id, s] of Object.entries(sessions.sessions)) {
    if (!isObj(s)) {
      delete sessions.sessions[id];
      continue;
    }
    s.id = s.id || id;
    s.title = typeof s.title === "string" && s.title.trim() ? s.title : "Chat";
    s.messages = Array.isArray(s.messages) ? s.messages.filter((x) => isObj(x) && typeof x.content === "string") : [];
    for (const msg of s.messages) if (msg.streaming) delete msg.streaming;
    s.mode = typeof s.mode === "string" ? s.mode : "chat";
    s.createdAt = typeof s.createdAt === "number" ? s.createdAt : Date.now();
    s.updatedAt = typeof s.updatedAt === "number" ? s.updatedAt : s.createdAt;
  }

  // ---- settings ----
  const fRaw = isObj(raw.settings) ? (raw.settings as Partial<SettingsFile>) : {};
  const sIn = isObj(fRaw.settings) ? (fRaw.settings as Partial<Settings> & Record<string, unknown>) : {};
  const d = defaultSettings();
  const fromV1 = sIn.settingsVersion !== SETTINGS_VERSION && Object.keys(sIn).length > 0;
  const settings: Settings = {
    ...d,
    ...sIn,
    provider: normalizeProvider(sIn.provider),
    savedProviders: Array.isArray(sIn.savedProviders) ? sIn.savedProviders.map(normalizeProvider) : [],
    // 1.x prompts were written for its chat-based lesson format. Start 2.x on the new defaults.
    prompts: fromV1 ? {} : isObj(sIn.prompts) ? (sIn.prompts as Settings["prompts"]) : {},
    companion: normalizeCompanion(sIn.companion),
    dailyGoalXp:
      typeof sIn.dailyGoalXp === "number"
        ? sIn.dailyGoalXp
        : typeof sIn.dailyGoalMinutes === "number"
          ? Math.max(10, Math.min(100, Math.round(sIn.dailyGoalMinutes * 1.5)))
          : d.dailyGoalXp,
    lessonLength: (["short", "standard", "long"] as const).includes(sIn.lessonLength as "short") ? (sIn.lessonLength as Settings["lessonLength"]) : "standard",
    sound: typeof sIn.sound === "boolean" ? sIn.sound : true,
    reducedMotion: !!sIn.reducedMotion,
    // Someone with goals has clearly used Teach Me before.
    onboarded: typeof sIn.onboarded === "boolean" ? sIn.onboarded : Object.keys(model.goals).length > 0,
    syncEnabled: typeof sIn.syncEnabled === "boolean" ? sIn.syncEnabled : true,
    voice: normalizeVoice(sIn.voice),
    // People who set Teach Me up before the tour existed don't need it.
    toured: typeof sIn.toured === "boolean" ? sIn.toured : sIn.onboarded === true || Object.keys(model.goals).length > 0,
    prefsUpdatedAt: typeof sIn.prefsUpdatedAt === "number" ? sIn.prefsUpdatedAt : 0,
    settingsVersion: SETTINGS_VERSION,
  };
  const streakIn = isObj(fRaw.streak) ? (fRaw.streak as Partial<Streak>) : {};
  const xpIn = isObj(fRaw.xp) ? (fRaw.xp as { total?: number; byDay?: Record<string, number> }) : {};
  const settingsFile: SettingsFile = {
    ...fRaw,
    settings,
    streak: {
      days: typeof streakIn.days === "number" ? streakIn.days : 0,
      best: typeof streakIn.best === "number" ? streakIn.best : 0,
      lastDay: typeof streakIn.lastDay === "string" ? streakIn.lastDay : undefined,
      freezes: typeof streakIn.freezes === "number" ? streakIn.freezes : 0,
    },
    xp: { total: typeof xpIn.total === "number" ? xpIn.total : 0, byDay: isObj(xpIn.byDay) ? (xpIn.byDay as Record<string, number>) : {} },
    processedInbox: Array.isArray(fRaw.processedInbox) ? fRaw.processedInbox : [],
  };
  return { model, sessions, settings: settingsFile };
}

// Data model shared by the app and the local server.
// Field names match what Teach Me 1.x wrote to ~/.axiom so existing goals,
// concepts and chats load without conversion. New fields are optional.

export type ConceptKind = "conceptual" | "procedural" | "formal" | "factual";
export type ConceptStatus = "unknown" | "learning" | "shaky" | "mastered";

export interface SrsCard {
  due: number;
  stability: number;
  difficulty: number;
  elapsed_days: number;
  scheduled_days: number;
  learning_steps: number;
  reps: number;
  lapses: number;
  state: number;
  last_review?: number;
}

export interface Evidence {
  ts: number;
  type: string; // "check" | "probe" | "lesson" | "review" | ...
  score: number;
  confidence?: number;
  reasoning?: number;
}

export interface Chain {
  ts: number;
  prompt: string;
  answer: string;
  summary?: string;
  verdict?: string;
  score?: number;
}

export interface Concept {
  id: string;
  name: string;
  summary: string;
  kind: ConceptKind;
  difficulty: number;
  prereqs: string[];
  related?: string[];
  goalIds: string[];
  mastery: number;
  certainty?: number;
  status: ConceptStatus;
  evidence: Evidence[];
  chains?: Chain[];
  misconceptions: string[];
  createdAt: number;
  updatedAt: number;
  lastTaughtAt?: number;
  inferred?: boolean;
  srs?: SrsCard;
}

export interface GoalUnit {
  title: string;
  conceptIds: string[];
}

export interface Goal {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  phase: string; // "mapping" | "teaching" | "done" | legacy values
  conceptIds: string[];
  plan: string[];
  summary?: string;
  capstone?: string;
  sessionId?: string;
  units?: GoalUnit[];
  emoji?: string;
  /** Mapping still has areas left to fill in. */
  remaining?: string[];
  archived?: boolean;
  // Legacy 1.x fields kept so nothing is lost on save.
  probe?: unknown;
  current?: unknown;
  [k: string]: unknown;
}

export interface Attachment {
  id: string; // file id under ~/.axiom/images
  name: string;
  mime: string;
  kind: "image" | "pdf" | "text";
  text?: string; // extracted text for pdf/text docs
}

export interface ChatMessage {
  id: string;
  ts: number;
  role: "user" | "assistant" | "system";
  content: string;
  images?: unknown[]; // legacy 1.x
  attachments?: Attachment[];
  reasoning?: string;
  error?: string;
  streaming?: boolean;
  [k: string]: unknown;
}

export interface Session {
  id: string;
  title: string;
  goalId?: string;
  mode: string; // "chat" | legacy "teach"
  createdAt: number;
  updatedAt: number;
  messages: ChatMessage[];
  pinned?: boolean;
  summary?: string;
  [k: string]: unknown;
}

export interface Arm {
  a: number;
  b: number;
  n: number;
  last?: number;
}

export type ArmGroup = Record<string, Arm>;

export interface Learner {
  version: number;
  arms: Record<string, ArmGroup>;
  armsByKind?: Record<string, Record<string, ArmGroup>>;
  calibration?: unknown;
  events?: unknown[];
  notes?: unknown[];
  insights?: unknown[];
  daily?: Record<string, DailyLog>;
  onboarded?: boolean;
  [k: string]: unknown;
}

export interface DailyLog {
  xp?: number;
  lessons?: number;
  reviews?: number;
  correct?: number;
  answered?: number;
  minutes?: number;
  [k: string]: unknown;
}

export interface Model {
  version: number;
  updatedAt: number;
  goals: Record<string, Goal>;
  concepts: Record<string, Concept>;
  learner: Learner;
  tombstones: Record<string, number>;
  derived?: Record<string, unknown>;
  [k: string]: unknown;
}

// ---------- Settings ----------

export interface Provider {
  id: string;
  label: string;
  baseUrl: string; // "account://grok" for signed-in accounts
  apiKey: string;
  model: string;
  fastModel?: string;
  temperature?: number;
  jsonMode?: boolean;
  reasoningEffort?: string;
}

export interface CompanionTraits {
  humor: number; // 0..100
  warmth: number;
  brevity: number;
  challenge: number;
  formality: number;
}

/**
 * The learner's adjustments to one accessory, on top of where it sits by default:
 * a move along each axis, a size (and optional stretch per axis), and a turn
 * around each axis in radians.
 */
export interface ItemFit {
  x: number;
  y: number;
  z: number;
  s: number;
  sx: number;
  sy: number;
  sz: number;
  rx: number;
  ry: number;
  rz: number;
}

export type ItemSlot = "head" | "face" | "extra";

/** How the 3D companion looks beyond its body color and shape. */
export interface CompanionLook {
  /** Proportions along each axis (width, height, depth), 0.7 to 1.4. */
  sx: number;
  sy: number;
  sz: number;
  /** Ring and antenna color. Empty means a deeper shade of the body. */
  trim: string;
  screen: string;
  eyes: string;
  /** Accessory ids ("none" for nothing), one per slot, each with its own color. */
  head: string;
  headColor: string;
  face: string;
  faceColor: string;
  extra: string;
  extraColor: string;
  /** Per-slot adjustments. Reset whenever the item in that slot changes. */
  fit: Record<ItemSlot, ItemFit>;
}

export interface Companion {
  /** preset companion id or "custom" */
  persona: string;
  name: string;
  color: string;
  shape: string;
  look: CompanionLook;
  tone: string;
  customTone: string;
  traits: CompanionTraits;
  emoji: boolean;
  catchphrase: string;
  /** Grok voice id (eve, ara, rex, ...). */
  voice: string;
}

export interface VoiceSettings {
  /** "grok" uses xAI's voices when an xAI key or Grok sign-in is available; "system" uses the computer's voices. */
  engine: "grok" | "system" | "off";
  /** Read chat replies aloud as they arrive. */
  replies: boolean;
  /** Say feedback out loud during lessons. */
  lessons: boolean;
  /** Name of the computer voice to use (empty: pick a good one automatically). */
  systemVoice?: string;
}

export interface Settings {
  provider: Provider;
  savedProviders: Provider[];
  prompts: Partial<Record<"tutor" | "mapper" | "grader" | "summarizer" | "lesson", string>>;
  companion: Companion;
  showReasoning: boolean;
  dailyGoalXp: number;
  dailyGoalMinutes?: number; // legacy
  lessonLength: "short" | "standard" | "long";
  sound: boolean;
  reducedMotion: boolean;
  onboarded: boolean;
  /** The guided tour after first setup has been shown. */
  toured?: boolean;
  relay?: string;
  syncEnabled: boolean;
  voice: VoiceSettings;
  textScale?: number;
  highContrast?: boolean;
  speechRate?: number;
  /** When a preference that syncs across devices last changed (ms). */
  prefsUpdatedAt?: number;
  [k: string]: unknown;
}

export interface Streak {
  days: number;
  best: number;
  lastDay?: string;
  freezes?: number;
}

export interface SettingsFile {
  settings: Settings;
  streak: Streak;
  xp?: { total: number; byDay: Record<string, number> };
  processedInbox?: string[];
  [k: string]: unknown;
}

export interface SessionsFile {
  sessions: Record<string, Session>;
  activeSessionId?: string | null;
}

export interface AppState {
  model: Model;
  sessions: SessionsFile;
  settings: SettingsFile;
}

// ---------- Chat streaming wire format ----------

export type StreamEvent =
  | { t: "delta"; text: string }
  | { t: "reasoning"; text: string }
  | { t: "usage"; usage: unknown }
  | { t: "notice"; text: string }
  | { t: "error"; message: string; code?: string; status?: number }
  | { t: "done"; aborted?: boolean };

export interface WireImage {
  mime: string;
  data: string; // base64
}

export interface WireMessage {
  role: "system" | "user" | "assistant";
  content: string;
  images?: WireImage[];
}

export interface ChatRequest {
  provider: Provider;
  model?: string;
  messages: WireMessage[];
  json?: boolean;
  maxTokens?: number;
  temperature?: number;
}

export interface AccountInfo {
  id: string;
  /** The bridge calls it "name"; older code used "label". */
  name?: string;
  label?: string;
  vendor?: string;
  via?: string;
  detail?: string;
  fastModel?: string;
  installed?: boolean;
  signedIn?: boolean;
  models?: Array<{ id: string; label?: string } | string>;
  defaultModel?: string;
  who?: string | null;
  hint?: string;
  [k: string]: unknown;
}

// Lessons: card types, generation (streamed so the first card shows fast),
// grading, and applying the results to the learner model.
import type { Concept, Goal, Model } from "@shared/types";
import { completeArrayItems, partialStringField } from "@shared/json";
import { REVIEW_PROMPT, REPAIR_PROMPT, VERIFY_PROMPT, WALKTHROUGH_PROMPT } from "@shared/prompts";
import { tryNumber } from "@shared/mathexpr";
import { comesBefore, comesLater } from "@shared/path";
import { ask, askJson, learnerContext, prompt, styleInstructions } from "./ai";
import { applyEvidence, chooseStyle, logActivity, markKnown, rewardStyle, scheduleReview, touchStreak, XP, addXp, type LessonStyle } from "./learning";
import { useStore } from "./store";
import { shuffle, uid } from "./util";

// ---------------- card types ----------------

export type Card =
  | { type: "teach"; title?: string; body: string; keyIdea?: string }
  | { type: "predict"; prompt: string; options: string[]; answer: number; explain?: string }
  | { type: "choice"; prompt: string; options: string[]; answer: number; explain?: string; misses?: (string | null)[]; hint?: string }
  | { type: "input"; prompt: string; answer: string; accept?: string[]; numeric?: boolean; tolerance?: number; unit?: string; explain?: string; hint?: string }
  | { type: "order"; prompt: string; items: string[]; explain?: string }
  | { type: "explain"; prompt: string; rubric?: string; explain?: string }
  | { type: "recap"; body: string };

export type QuestionCard = Exclude<Card, { type: "teach" } | { type: "recap" }>;
export const isQuestion = (c: Card): c is QuestionCard => c.type !== "teach" && c.type !== "recap";

export interface LessonCard {
  key: string;
  card: Card;
  conceptId: string;
  /** Shown again at the end because it was missed. */
  retry?: boolean;
  /** For choice/predict: the shuffled order of option indexes. */
  order?: number[];
  /** A quick recall question on an earlier concept. */
  warmup?: boolean;
}

export interface CardResult {
  correct: boolean;
  score: number;
  attempts: number;
  answer: string;
  feedback?: string;
  misconception?: string | null;
}

export interface LessonRun {
  id: string;
  kind: "lesson" | "review" | "practice" | "placement";
  goalId?: string;
  conceptIds: string[];
  title: string;
  emoji: string;
  cards: LessonCard[];
  streaming: boolean;
  error?: string;
  startedAt: number;
  style?: LessonStyle;
  results: Record<string, CardResult>;
  /** Streak day before the run started, to tell whether this run extended it. */
  streakDay?: string;
}

const str = (v: unknown, max = 4000) => (typeof v === "string" ? v.slice(0, max) : "");
const strs = (v: unknown, max = 8) => (Array.isArray(v) ? v.map((x) => (typeof x === "string" ? x : x == null ? "" : String(x))).slice(0, max) : []);

/** Turn whatever the model wrote into a valid card, or null. */
export function normalizeCard(raw: unknown): Card | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const type = String(r.type || "").toLowerCase();
  const answerIdx = (opts: string[]) => {
    let a = Number(r.answer);
    if (!Number.isInteger(a) && typeof r.answer === "string") {
      const letter = r.answer.trim().match(/^([A-D])\b/i);
      if (letter) a = letter[1].toUpperCase().charCodeAt(0) - 65;
      else a = opts.findIndex((o) => o.trim() === String(r.answer).trim());
    }
    return Number.isInteger(a) && a >= 0 && a < opts.length ? a : -1;
  };
  switch (type) {
    case "teach":
    case "concept":
    case "explanation": {
      const body = str(r.body || r.text || r.content);
      return body ? { type: "teach", title: str(r.title, 120) || undefined, body, keyIdea: str(r.keyIdea, 300) || undefined } : null;
    }
    case "predict":
    case "choice":
    case "mcq":
    case "truefalse":
    case "blank": {
      const options = strs(r.options, 6).filter((o) => o.trim());
      const prompt = str(r.prompt || r.question);
      const answer = answerIdx(options);
      if (!prompt || options.length < 2 || answer < 0) return null;
      if (type === "predict") return { type: "predict", prompt, options, answer, explain: str(r.explain) || undefined };
      const misses = Array.isArray(r.misses) ? r.misses.map((m) => (typeof m === "string" ? m : null)) : undefined;
      return { type: "choice", prompt, options, answer, explain: str(r.explain) || undefined, misses, hint: str(r.hint, 400) || undefined };
    }
    case "input":
    case "numeric":
    case "short": {
      const prompt = str(r.prompt || r.question);
      const answer = r.answer == null ? "" : String(r.answer).slice(0, 300);
      if (!prompt || !answer) return null;
      return {
        type: "input",
        prompt,
        answer,
        accept: strs(r.accept, 12),
        numeric: !!r.numeric || tryNumber(answer) !== null,
        tolerance: typeof r.tolerance === "number" ? r.tolerance : undefined,
        unit: str(r.unit, 30) || undefined,
        explain: str(r.explain) || undefined,
        hint: str(r.hint, 400) || undefined,
      };
    }
    case "order":
    case "sequence": {
      const items = strs(r.items, 7).filter((x) => x.trim());
      const prompt = str(r.prompt || r.question) || "Put these in order.";
      return items.length >= 2 ? { type: "order", prompt, items, explain: str(r.explain) || undefined } : null;
    }
    case "explain":
    case "free":
    case "open": {
      const prompt = str(r.prompt || r.question);
      return prompt ? { type: "explain", prompt, rubric: str(r.rubric) || undefined, explain: str(r.explain) || undefined } : null;
    }
    case "recap":
    case "summary": {
      const body = str(r.body || r.text || r.content);
      return body ? { type: "recap", body } : null;
    }
  }
  return null;
}

export function toLessonCard(card: Card, conceptId: string): LessonCard {
  const lc: LessonCard = { key: uid("c"), card, conceptId };
  if (card.type === "choice" || card.type === "predict") lc.order = shuffle(card.options.map((_, i) => i));
  return lc;
}

// ---------------- context ----------------

const pct = (v: number) => `${Math.round(v * 100)}%`;

/** An earlier idea worth a quick retrieval question at the start of this lesson. */
export function pickWarmup(model: Model, concept: Concept, goal?: Goal): Concept | null {
  const now = Date.now();
  const pool = Object.values(model.concepts).filter(
    (c) => c.id !== concept.id && c.evidence.length && c.mastery > 0.3 && (!goal || c.goalIds.includes(goal.id) || concept.prereqs.includes(c.id)),
  );
  if (!pool.length) return null;
  // Prefer what's due, then what it builds on, then what was learned longest ago.
  const score = (c: Concept) => (c.srs && c.srs.due <= now ? 3 : 0) + (concept.prereqs.includes(c.id) ? 2 : 0) + (c.lastTaughtAt ? Math.min(1, (now - c.lastTaughtAt) / 6048e5) : 0.5);
  return pool.sort((a, b) => score(b) - score(a))[0];
}

/** The last few things they studied, so the lesson can pick up the thread. */
function recentLessons(model: Model, exclude: string) {
  return Object.values(model.concepts)
    .filter((c) => c.id !== exclude && c.lastTaughtAt)
    .sort((a, b) => (b.lastTaughtAt ?? 0) - (a.lastTaughtAt ?? 0))
    .slice(0, 3)
    .map((c) => {
      const last = c.chains?.[c.chains.length - 1];
      return `- ${c.name} (mastery ${pct(c.mastery)})${last && last.verdict !== "correct" ? `; they missed: "${last.prompt.slice(0, 120)}"` : ""}`;
    })
    .join("\n");
}

export function lessonContext(model: Model, concept: Concept, goal?: Goal, cardCount = 7, style?: LessonStyle, warmup?: Concept | null) {
  const prereqs = concept.prereqs
    .map((id) => model.concepts[id])
    .filter(Boolean)
    .map((p) => `- ${p.name}: ${p.summary} (mastery ${pct(p.mastery)})`)
    .join("\n");
  const chains = (concept.chains ?? [])
    .slice(-4)
    .map((c) => `- Q: ${c.prompt.slice(0, 200)} | Their answer: ${c.answer.slice(0, 160)} | ${c.verdict ?? ""}`)
    .join("\n");
  const misc = concept.misconceptions.slice(-5).map((m) => `- ${m}`).join("\n");
  const seen = concept.evidence.length;
  const names = (ids: string[]) =>
    ids
      .map((id) => model.concepts[id])
      .filter(Boolean)
      .map((c) => `- ${c.name}`)
      .join("\n");
  const before = goal ? names(comesBefore(goal, concept.id)) : "";
  const later = goal ? names(comesLater(goal, concept.id)) : "";
  return [
    goal ? `GOAL: ${goal.title}${goal.summary ? `: ${goal.summary}` : ""}` : "",
    `CONCEPT TO TEACH: ${concept.name} (${concept.id}): ${concept.summary}`,
    `Kind: ${concept.kind}. Difficulty ${concept.difficulty} of 5.`,
    `LEARNER'S CURRENT MASTERY: ${pct(concept.mastery)} (${concept.status}${seen ? `, ${seen} answers so far` : ", first time seeing it"}).`,
    prereqs ? `BUILDS ON:\n${prereqs}` : "",
    before ? `ALREADY COVERED EARLIER IN THIS PATH (you may use these):\n${before}` : "",
    later
      ? `COMES LATER IN THIS PATH (do not teach or rely on these yet; at most mention that one is coming):\n${later}\nTeach this concept from the ground up using only what is listed above. If this idea has a formula or rule, build it here from the idea itself before using it.`
      : "",
    chains ? `WHAT THEY HAVE SHOWN BEFORE:\n${chains}` : "",
    misc ? `KNOWN MISCONCEPTIONS TO REPAIR:\n${misc}` : "",
    style ? `STYLE FOR THIS LESSON: ${styleInstructions(style)}` : "",
    (() => {
      const recent = recentLessons(model, concept.id);
      return recent ? `WHAT THEY STUDIED RECENTLY (connect to it when natural, in one sentence, like a tutor who remembers them):
${recent}` : "";
    })(),
    warmup
      ? `WARM-UP: make the very first card ONE quick question (choice or input) that makes them recall an earlier idea: "${warmup.name}" (${warmup.summary}). Add "warmup": "${warmup.id}" to that card. Then start the new concept.`
      : "",
    `LENGTH: about ${cardCount} cards in total, including the recap${warmup ? " and the warm-up" : ""}.`,
  ]
    .filter(Boolean)
    .join("\n\n");
}

export const CARD_COUNT = { short: 5, standard: 8, long: 11 } as const;

// ---------------- generation ----------------

/**
 * Generate a lesson for one concept. Cards are pushed through `onCards` as
 * soon as each one is complete in the stream.
 */
export async function generateLesson(args: {
  concept: Concept;
  goal?: Goal;
  signal: AbortSignal;
  onCards: (cards: LessonCard[], title?: string, emoji?: string) => void;
}): Promise<{ cards: LessonCard[]; title: string; emoji: string; style: LessonStyle }> {
  const { data } = useStore.getState();
  const settings = data.settings.settings;
  const style = chooseStyle(data.model.learner, args.concept.kind);
  const count = CARD_COUNT[settings.lessonLength] ?? 8;
  const system = `${prompt("lesson")}\n\n${learnerContext()}`;
  const warmup = pickWarmup(data.model, args.concept, args.goal);
  const user = lessonContext(data.model, args.concept, args.goal, count, style, warmup);
  let emitted = 0;
  const cards: LessonCard[] = [];
  let title = "";
  let emoji = "";
  const absorb = (full: string) => {
    const items = completeArrayItems(full, "cards");
    title = partialStringField(full, "title") ?? title;
    emoji = partialStringField(full, "emoji") ?? emoji;
    if (items.length > emitted) {
      for (const raw of items.slice(emitted)) {
        const c = normalizeCard(raw);
        if (!c) continue;
        // The warm-up question counts toward the earlier concept it reviews.
        const w = (raw as Record<string, unknown>)?.warmup;
        const isWarm = !!warmup && isQuestion(c) && (w === warmup.id || (w && cards.length === 0));
        const lc = toLessonCard(c, isWarm ? warmup!.id : args.concept.id);
        if (isWarm) lc.warmup = true;
        cards.push(lc);
      }
      emitted = items.length;
      args.onCards(cards.slice(), title, emoji);
    }
  };
  let attempt = 0;
  for (;;) {
    const { text, aborted } = await ask({
      system,
      messages: [{ role: "user", content: user }],
      json: true,
      signal: args.signal,
      onDelta: (_t, full) => absorb(full),
    });
    if (aborted) throw new DOMException("Aborted", "AbortError");
    absorb(text);
    if (cards.some((c) => isQuestion(c.card)) || attempt >= 1) break;
    attempt++; // Nothing usable came back; ask once more.
    emitted = 0;
    cards.length = 0;
  }
  if (!cards.length) throw new Error("The model didn't write a usable lesson. Try again, or pick a different model in Settings.");
  if (!cards.some((c) => c.card.type === "recap")) {
    const keys = cards.map((c) => (c.card.type === "teach" ? c.card.keyIdea : null)).filter(Boolean);
    if (keys.length) cards.push(toLessonCard({ type: "recap", body: keys.map((k) => `- ${k}`).join("\n") }, args.concept.id));
  }
  args.onCards(cards.slice(), title, emoji);
  return { cards, title: title || args.concept.name, emoji: emoji || "✦", style };
}

/** One question per due concept, in a single call. */
export async function generateReview(concepts: Concept[], signal: AbortSignal, onCards: (cards: LessonCard[]) => void) {
  const list = concepts.map((c) => `- ${c.id}: ${c.name}. ${c.summary}${c.misconceptions.length ? ` (watch for: ${c.misconceptions.slice(-2).join("; ")})` : ""}`).join("\n");
  const system = `${REVIEW_PROMPT}\n\n${learnerContext()}`;
  const ids = new Set(concepts.map((c) => c.id));
  let emitted = 0;
  const cards: LessonCard[] = [];
  const absorb = (full: string) => {
    const items = completeArrayItems(full, "cards");
    if (items.length <= emitted) return;
    for (const raw of items.slice(emitted)) {
      const c = normalizeCard(raw);
      const cid = String((raw as Record<string, unknown>)?.conceptId ?? "");
      if (c && isQuestion(c)) cards.push(toLessonCard(c, ids.has(cid) ? cid : concepts[cards.length % concepts.length].id));
    }
    emitted = items.length;
    onCards(cards.slice());
  };
  const { text, aborted } = await ask({ system, messages: [{ role: "user", content: `CONCEPTS TO REVIEW:\n${list}` }], json: true, signal, onDelta: (_t, f) => absorb(f) });
  if (aborted) throw new DOMException("Aborted", "AbortError");
  absorb(text);
  if (!cards.length) throw new Error("The model didn't write any review questions. Try again.");
  return cards;
}

// ---------------- grading ----------------

export function normalizeAnswer(s: string): string {
  return s
    .toLowerCase()
    .replace(/\$|\\,|\\!|\\;|\\text\{([^}]*)\}/g, "$1")
    .replace(/\\left|\\right/g, "")
    .replace(/\s+/g, " ")
    .replace(/[.。!]+$/, "")
    .replace(/^(x|y|a|the answer is|answer)\s*[=:]\s*/, "")
    .trim();
}

/** Quick local check. Returns null when only a model can judge it. */
export function localGrade(card: QuestionCard, answer: string | number[] | number): { correct: boolean } | null {
  switch (card.type) {
    case "choice":
    case "predict": {
      if (typeof answer === "number") return { correct: answer === card.answer };
      // A typed answer instead of a tap: compare values, otherwise the model judges it.
      const raw = String(answer).trim();
      if (!raw) return { correct: false };
      const right = card.options[card.answer] ?? "";
      if (normalizeAnswer(raw) === normalizeAnswer(right)) return { correct: true };
      const n = tryNumber(normalizeAnswer(raw));
      const t = tryNumber(normalizeAnswer(right));
      if (n !== null && t !== null) return { correct: Math.abs(n - t) <= Math.max(1e-9, Math.abs(t) * 0.005) };
      return null;
    }
    case "order": {
      const got = answer as number[];
      return { correct: got.every((v, i) => v === i) };
    }
    case "input": {
      const raw = String(answer).trim();
      if (!raw) return { correct: false };
      const wants = [card.answer, ...(card.accept ?? [])].filter(Boolean);
      const norm = normalizeAnswer(raw.replace(card.unit ? new RegExp(`\\s*${card.unit.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*$`, "i") : /$^/, ""));
      if (wants.some((w) => normalizeAnswer(w) === norm)) return { correct: true };
      // Compare values, so 80, 20+60, 5P2+5P3 and P(5,2)+P(5,3) all count the same.
      const n = tryNumber(norm);
      const targets = wants.map((w) => tryNumber(normalizeAnswer(w))).filter((t): t is number => t !== null);
      if (n !== null && targets.length) {
        const tol = card.tolerance ?? 0.005;
        const hit = targets.some((t) => (t === 0 ? Math.abs(n) < 1e-9 + tol : Math.abs(n - t) / Math.abs(t) <= tol));
        return { correct: hit };
      }
      // Words, units, or a different but equivalent form: the model judges the meaning.
      return null;
    }
    case "explain":
      return null;
  }
}

export interface ModelGrade {
  verdict: "correct" | "partial" | "incorrect";
  score: number;
  feedback: string;
  misconception: string | null;
  intent?: string;
}

export async function modelGrade(card: QuestionCard, answer: string, concept: Concept | undefined, signal?: AbortSignal): Promise<ModelGrade> {
  const expected =
    card.type === "choice" || card.type === "predict"
      ? `EXPECTED ANSWER: ${card.options[card.answer]}`
      : card.type === "input" ? `EXPECTED ANSWER: ${card.answer}${card.accept?.length ? ` (also accept: ${card.accept.join(", ")})` : ""}` : card.type === "explain" ? `RUBRIC: ${card.rubric ?? ""}\nMODEL ANSWER: ${card.explain ?? ""}` : "";
  const g = await askJson<ModelGrade>({
    system: `${prompt("grader")}\n\n${learnerContext()}`,
    messages: [
      {
        role: "user",
        content: [concept ? `CONCEPT: ${concept.name}: ${concept.summary}` : "", `QUESTION: ${"prompt" in card ? card.prompt : ""}`, expected, `LEARNER ANSWER: ${answer}`].filter(Boolean).join("\n"),
      },
    ],
    fast: true,
    signal,
    validate: (v): v is ModelGrade => !!v && typeof v === "object" && "score" in (v as object),
  });
  const score = Math.max(0, Math.min(1, Number(g.score) || 0));
  return {
    verdict: g.verdict === "correct" || g.verdict === "partial" ? g.verdict : score >= 0.8 ? "correct" : score >= 0.4 ? "partial" : "incorrect",
    score,
    feedback: typeof g.feedback === "string" ? g.feedback : "",
    misconception: typeof g.misconception === "string" && g.misconception.trim() && g.misconception !== "null" ? g.misconception : null,
    intent: g.intent,
  };
}

/**
 * Solves a question card independently before the learner sees it. Returns a
 * corrected card when the marked answer, the options or the explanation are
 * wrong, or null when the card is fine (or can't be checked).
 */
export async function verifyCard(card: Card, concept: Concept | undefined, signal: AbortSignal): Promise<Card | null> {
  if (!isQuestion(card) || card.type === "explain") return null;
  try {
    const r = await askJson<{ ok?: boolean; card?: unknown }>({
      system: VERIFY_PROMPT,
      messages: [{ role: "user", content: `${concept ? `CONCEPT: ${concept.name}: ${concept.summary}
` : ""}CARD:
${JSON.stringify(card)}` }],
      fast: true,
      signal,
    });
    if (!r || r.ok !== false || !r.card) return null;
    const fixed = normalizeCard(r.card);
    return fixed && fixed.type === card.type ? fixed : null;
  } catch {
    return null;
  }
}

/** "I don't know": a step-by-step walkthrough of this exact question. */
export async function walkThrough(card: QuestionCard, concept: Concept | undefined, signal: AbortSignal, onDelta: (full: string) => void) {
  const correct =
    card.type === "choice" || card.type === "predict" ? card.options[card.answer] : card.type === "input" ? card.answer : card.type === "order" ? card.items.join(" → ") : (card.explain ?? "");
  const { text } = await ask({
    system: `${WALKTHROUGH_PROMPT}

${learnerContext()}`,
    messages: [{ role: "user", content: [concept ? `CONCEPT: ${concept.name}: ${concept.summary}` : "", `QUESTION: ${"prompt" in card ? card.prompt : ""}`, `CORRECT ANSWER: ${correct}`].filter(Boolean).join("\n") }],
    signal,
    onDelta: (_t, full) => onDelta(full),
  });
  return text;
}

export async function explainAgain(card: QuestionCard, answer: string, concept: Concept | undefined, signal: AbortSignal, onDelta: (full: string) => void) {
  const correct =
    card.type === "choice" || card.type === "predict" ? card.options[card.answer] : card.type === "input" ? card.answer : card.type === "order" ? card.items.join(" → ") : (card.explain ?? "");
  const { text } = await ask({
    system: `${REPAIR_PROMPT}\n\n${learnerContext()}`,
    messages: [
      {
        role: "user",
        content: [concept ? `CONCEPT: ${concept.name}: ${concept.summary}` : "", `QUESTION: ${"prompt" in card ? card.prompt : ""}`, `CORRECT ANSWER: ${correct}`, `THEY ANSWERED: ${answer}`, card.explain ? `THE EXPLANATION THEY ALREADY SAW: ${card.explain}` : ""].filter(Boolean).join("\n"),
      },
    ],
    signal,
    onDelta: (_t, full) => onDelta(full),
  });
  return text;
}

// ---------------- applying results ----------------

export function xpFor(card: QuestionCard, r: CardResult): number {
  if (card.type === "predict") return XP.predict;
  if (card.type === "explain") return Math.round(XP.explainMax * r.score);
  if (!r.correct) return 0;
  return r.attempts <= 1 ? XP.correct : XP.retry;
}

/** Record one answer immediately (mastery + chains), so quitting mid-lesson keeps progress. */
export function recordAnswer(run: LessonRun, lc: LessonCard, r: CardResult) {
  const card = lc.card;
  if (!isQuestion(card)) return;
  const weight = card.type === "predict" ? 0.25 : run.kind === "placement" ? 0.4 : run.kind === "review" ? 1.2 : lc.retry ? 0.6 : card.type === "explain" ? 1.2 : 1;
  const xp = xpFor(card, r);
  useStore.getState().mutate(["model", "settings"], (d) => {
    const c = d.model.concepts[lc.conceptId];
    if (c && !(card.type === "predict" && !r.correct)) {
      // A wrong prediction before teaching is expected, not evidence of a gap.
      applyEvidence(c, r.score, run.kind === "review" ? "review" : card.type === "predict" || run.kind === "placement" ? "probe" : "check", weight);
      c.chains = [
        ...(c.chains ?? []),
        { ts: Date.now(), prompt: "prompt" in card ? card.prompt : "", answer: r.answer, summary: r.feedback, verdict: r.correct ? "correct" : r.score > 0.3 ? "partial" : "incorrect", score: r.score },
      ].slice(-20);
      if (r.misconception && !c.misconceptions.includes(r.misconception)) c.misconceptions = [...c.misconceptions, r.misconception].slice(-10);
      if (r.correct && card.type !== "predict" && c.misconceptions.length && r.attempts <= 1 && !lc.retry) {
        // A clean answer on the idea weakens the oldest listed misconception.
        if (c.evidence.slice(-3).every((e) => e.score >= 0.8)) c.misconceptions = c.misconceptions.slice(1);
      }
    }
    if (xp) addXp(d.settings, d.model.learner, xp);
    logActivity(d.model.learner, { answered: card.type === "predict" ? 0 : 1, correct: r.correct && card.type !== "predict" ? 1 : 0 });
  });
  return xp;
}

export interface LessonSummary {
  xp: number;
  bonus: number;
  accuracy: number;
  correct: number;
  total: number;
  seconds: number;
  perfect: boolean;
  mastery: Array<{ id: string; name: string; before: number; after: number }>;
  streakExtended: boolean;
  streak: number;
}

/** Finish: spaced repetition, the style bandit, bonus XP, activity log. */
export function finishLesson(run: LessonRun, masteryBefore: Record<string, number>): LessonSummary {
  const graded = run.cards.filter((lc) => isQuestion(lc.card) && lc.card.type !== "predict" && !lc.retry && run.results[lc.key]);
  const correct = graded.filter((lc) => run.results[lc.key].correct).length;
  const total = graded.length;
  const accuracy = total ? graded.reduce((s, lc) => s + run.results[lc.key].score, 0) / total : 1;
  const perfect = total > 0 && correct === total;
  const bonus = (run.kind === "lesson" || run.kind === "practice" ? XP.lessonBonus : 0) + (perfect ? XP.perfectBonus : 0);
  const seconds = Math.round((Date.now() - run.startedAt) / 1000);
  const prevDay = run.streakDay;
  let earned = 0;
  for (const lc of run.cards) {
    const r = run.results[lc.key];
    if (r && isQuestion(lc.card)) earned += xpFor(lc.card, r);
  }
  useStore.getState().mutate(["model", "settings"], (d) => {
    const perConcept = new Map<string, number[]>();
    for (const lc of graded) {
      const arr = perConcept.get(lc.conceptId) ?? [];
      arr.push(run.results[lc.key].score);
      perConcept.set(lc.conceptId, arr);
    }
    for (const [id, scores] of perConcept) {
      const c = d.model.concepts[id];
      if (!c) continue;
      const acc = scores.reduce((s, v) => s + v, 0) / scores.length;
      if (run.kind === "placement") {
        if (acc < 0.8) continue;
        // Knowing this means its foundations are known too.
        markKnown(c, "placement");
        const seen = new Set<string>();
        const stack = [...c.prereqs];
        while (stack.length) {
          const p = d.model.concepts[stack.pop()!];
          if (!p || seen.has(p.id)) continue;
          seen.add(p.id);
          if (!p.evidence.length) markKnown(p, "inferred");
          stack.push(...p.prereqs);
        }
      }
      scheduleReview(c, acc);
      if (run.kind !== "placement") c.lastTaughtAt = Date.now();
    }
    if (run.style && run.kind !== "review" && run.kind !== "placement") {
      const kind = d.model.concepts[run.conceptIds[0]]?.kind;
      rewardStyle(d.model.learner, run.style, accuracy, kind);
    }
    if (bonus) addXp(d.settings, d.model.learner, bonus);
    // Finishing anything counts for the streak, even a rough review.
    touchStreak(d.settings);
    logActivity(d.model.learner, {
      lessons: run.kind === "review" || run.kind === "placement" ? 0 : 1,
      reviews: run.kind === "review" ? 1 : 0,
      minutes: Math.max(1, Math.round(seconds / 60)),
    });
    if (run.goalId && d.model.goals[run.goalId]) d.model.goals[run.goalId].updatedAt = Date.now();
  });
  const after = useStore.getState().data;
  return {
    xp: earned + bonus,
    bonus,
    accuracy,
    correct,
    total,
    seconds,
    perfect,
    mastery: run.conceptIds
      .map((id) => after.model.concepts[id])
      .filter(Boolean)
      .map((c) => ({ id: c.id, name: c.name, before: masteryBefore[c.id] ?? 0, after: c.mastery })),
    streakExtended: after.settings.streak.lastDay !== prevDay,
    streak: after.settings.streak.days,
  };
}

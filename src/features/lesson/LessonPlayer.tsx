import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { X, Flame, MessageCircleQuestion, RefreshCw, Sparkles, Zap, Flag } from "lucide-react";
import { useLesson } from "./state";
import { ChoiceCard, ExplainCard, InputCard, OrderCard, TeachCard, type Answer } from "./Cards";
import { LessonComplete } from "./Complete";
import { AskPanel } from "./AskPanel";
import { explainAgain, finishLesson, isQuestion, localGrade, modelGrade, recordAnswer, toLessonCard, xpFor, CARD_COUNT, type CardResult, type LessonSummary } from "@/lib/lesson";
import { useStore } from "@/lib/store";
import { companionLine } from "@shared/companions";
import { Bot, SpeechBubble, type Mood } from "@/components/Bot";
import { Button, Dots, Modal, ProgressBar } from "@/components/ui";
import { Markdown, MathText } from "@/components/Markdown";
import { errorText, isAbort } from "@/lib/ai";
import { play } from "@/lib/sound";
import { cx } from "@/lib/util";

type Phase = "answering" | "grading" | "checked";

const NUDGES = ["Your turn.", "Try this one.", "What do you think?", "Take a shot.", "Think it through."];

const TIPS = [
  "Tip: guessing before you're taught makes the idea stick better.",
  "Tip: press 1 to 4 to pick an answer, Enter to check.",
  "Tip: missed questions come back at the end of the lesson.",
  "Tip: \"Explain differently\" gets you a fresh angle on any miss.",
  "Tip: Axiom schedules reviews right before you'd forget.",
];

export function LessonPlayer() {
  const run = useLesson((s) => s.run)!;
  const close = useLesson((s) => s.close);
  const retryRun = useLesson((s) => s.retry);
  const patch = useLesson((s) => s.patch);
  const masteryBefore = useLesson((s) => s.masteryBefore);
  const companion = useStore((s) => s.data.settings.settings.companion);
  const lessonLength = useStore((s) => s.data.settings.settings.lessonLength);
  const concepts = useStore((s) => s.data.model.concepts);

  const [index, setIndex] = useState(0);
  const [answer, setAnswer] = useState<Answer>(null);
  const [phase, setPhaseState] = useState<Phase>("answering");
  // Mirror of phase that updates immediately, so two handlers in one tick can't both act.
  const phaseRef = useRef<Phase>("answering");
  const setPhase = useCallback((p: Phase) => {
    phaseRef.current = p;
    setPhaseState(p);
  }, []);
  const [result, setResult] = useState<CardResult | null>(null);
  const [line, setLine] = useState<{ text: string; mood: Mood } | null>(null);
  const [combo, setCombo] = useState(0);
  const [xp, setXp] = useState(0);
  const [summary, setSummary] = useState<LessonSummary | null>(null);
  const [askOpen, setAskOpen] = useState(false);
  const [quitOpen, setQuitOpen] = useState(false);
  const [again, setAgain] = useState<{ text: string; busy: boolean } | null>(null);
  const [tip] = useState(() => TIPS[Math.floor(Math.random() * TIPS.length)]);
  const gradeAc = useRef<AbortController | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

  const lc = run.cards[index];
  const card = lc?.card;
  const concept = lc ? concepts[lc.conceptId] : undefined;
  const question = card && isQuestion(card);
  const waiting = !lc && run.streaming;
  // If the stream broke partway, finish with what was answered instead of showing an error.
  const atEnd = !lc && !run.streaming && (!run.error || index > 0);

  // Steps for the progress bar: real cards, plus the ones still being written.
  const expected = run.streaming ? Math.max(run.cards.length + 1, run.kind === "review" ? run.conceptIds.length : CARD_COUNT[lessonLength]) : run.cards.length;
  const progress = expected ? (index + (phase === "checked" ? 1 : 0)) / expected : 0;

  useEffect(() => {
    if (!line && run.cards.length) setLine({ text: companionLine(companion, "start"), mood: "happy" });
  }, [run.cards.length]); // eslint-disable-line react-hooks/exhaustive-deps

  // Reaching the end: finish once.
  useEffect(() => {
    if (atEnd && !summary && run.cards.length) {
      const s = finishLesson(run, masteryBefore);
      setSummary(s);
      play("complete");
    }
  }, [atEnd]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: 0 });
  }, [index]);

  // Take focus away from whatever was clicked to open the lesson, so Enter can't re-trigger it.
  const rootRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    (document.activeElement as HTMLElement | null)?.blur?.();
    rootRef.current?.focus();
  }, []);

  const canCheck = useMemo(() => {
    if (!card || !question) return true;
    if (card.type === "choice" || card.type === "predict") return typeof answer === "number";
    if (card.type === "order") return Array.isArray(answer) && answer.length === card.items.length;
    return typeof answer === "string" && answer.trim().length > 0;
  }, [card, question, answer]);

  const next = useCallback(() => {
    setIndex((i) => i + 1);
    setAnswer(null);
    setResult(null);
    setAgain(null);
    setPhase("answering");
    setLine((l) => (l ? { text: NUDGES[Math.floor(Math.random() * NUDGES.length)], mood: "idle" } : l));
    play("tap");
  }, [setPhase]);

  const finishResult = useCallback(
    (r: CardResult) => {
      if (!lc || !card || !isQuestion(card)) return;
      setResult(r);
      setPhase("checked");
      patch((x) => void (x.results[lc.key] = r));
      const gained = recordAnswer(run, lc, r) ?? 0;
      setXp((v) => v + gained);
      if (card.type === "predict") {
        setLine({ text: r.correct ? companionLine(companion, "correct") : "Good guess. Here's what actually happens.", mood: r.correct ? "happy" : "think" });
        play(r.correct ? "correct" : "select");
        return;
      }
      if (r.correct) {
        const c = combo + 1;
        setCombo(c);
        setLine({ text: c >= 3 && c % 2 === 1 ? companionLine(companion, "streak") : companionLine(companion, "correct"), mood: "happy" });
        play(c >= 3 && c % 2 === 1 ? "streak" : "correct");
      } else {
        setCombo(0);
        setLine({ text: companionLine(companion, "wrong"), mood: "sad" });
        play("wrong");
        // Missed questions come back once at the end.
        if (!lc.retry && card.type !== "explain") {
          patch((x) => {
            const copy = toLessonCard(card, lc.conceptId);
            copy.retry = true;
            // Retries go after everything already seen, but before a recap that hasn't been shown yet.
            const recapAt = x.cards.findIndex((c, i) => i > index && c.card.type === "recap" && !c.retry);
            if (recapAt >= 0 && !x.streaming) x.cards.splice(recapAt, 0, copy);
            else x.cards.push(copy);
          });
        }
      }
    },
    [lc, card, run, patch, companion, combo, index],
  );

  const check = useCallback(async () => {
    if (!lc || !card) return;
    if (!question) return next();
    const ph = phaseRef.current;
    if (ph === "checked") return next();
    if (ph !== "answering" || !canCheck) return;
    const ansText =
      card.type === "choice" || card.type === "predict"
        ? card.options[answer as number]
        : card.type === "order"
          ? (answer as number[]).map((i) => card.items[i]).join(" → ")
          : String(answer ?? "");
    const local = localGrade(card, answer as never);
    if (local) {
      finishResult({ correct: local.correct, score: local.correct ? 1 : 0, attempts: lc.retry ? 2 : 1, answer: ansText });
      return;
    }
    setPhase("grading");
    gradeAc.current = new AbortController();
    try {
      const g = await modelGrade(card, ansText, concept, gradeAc.current.signal);
      const correct = g.verdict === "correct" || g.score >= 0.8;
      finishResult({ correct, score: g.score, attempts: lc.retry ? 2 : 1, answer: ansText, feedback: g.feedback, misconception: g.misconception });
    } catch (e) {
      if (isAbort(e)) return;
      setPhase("answering");
      useStore.getState().toast({ text: `Couldn't check that answer: ${errorText(e)}`, tone: "bad" });
    }
  }, [lc, card, question, canCheck, answer, concept, finishResult, next, setPhase]);

  const skipGrading = () => {
    gradeAc.current?.abort();
    setPhase("answering");
  };

  // Keyboard: 1-6 pick, Enter checks/continues, Esc closes panels.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (summary || quitOpen || e.repeat) return;
      const t = e.target as HTMLElement;
      const typing = t.tagName === "TEXTAREA" || (t.tagName === "INPUT" && (t as HTMLInputElement).type !== "range");
      if (e.key === "Escape") {
        if (askOpen) setAskOpen(false);
        else if (summary || !Object.keys(run.results).length) close();
        else setQuitOpen(true);
        return;
      }
      if (askOpen) return;
      if (e.key === "Enter" && (!typing || e.ctrlKey || e.metaKey || t.tagName === "INPUT")) {
        // A focused helper button inside the lesson (Explain differently, Ask) keeps its own Enter.
        const inLesson = !!t.closest?.("[data-lesson-root]");
        if (t.tagName === "BUTTON" && inLesson && t.getAttribute("role") !== "radio" && !t.hasAttribute("data-primary")) return;
        e.preventDefault();
        void check();
        return;
      }
      if (!typing && phase === "answering" && card && (card.type === "choice" || card.type === "predict")) {
        const n = Number(e.key);
        if (n >= 1 && n <= card.options.length) {
          const order = lc.order ?? card.options.map((_, i) => i);
          setAnswer(order[n - 1]);
          play("select");
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [check, phase, card, lc, askOpen, summary, quitOpen, run.results, close]);

  const requestClose = () => {
    if (summary || !Object.keys(run.results).length) close();
    else setQuitOpen(true);
  };

  const explainDifferently = async () => {
    if (!card || !isQuestion(card) || !result) return;
    setAgain({ text: "", busy: true });
    const ac = new AbortController();
    try {
      const text = await explainAgain(card, result.answer, concept, ac.signal, (full) => setAgain({ text: full, busy: true }));
      setAgain({ text, busy: false });
    } catch (e) {
      setAgain({ text: errorText(e), busy: false });
    }
  };

  if (summary) return <LessonComplete run={run} summary={summary} onClose={close} />;

  const right = phase === "checked" && result?.correct;
  const isPredict = card?.type === "predict";
  const feedbackTone = phase !== "checked" ? null : isPredict ? "neutral" : right ? "good" : result && result.score >= 0.4 ? "partial" : "bad";
  const correctText = (() => {
    if (!card || !isQuestion(card)) return "";
    if (card.type === "choice" || card.type === "predict") return card.options[card.answer];
    if (card.type === "input") return `${card.answer}${card.unit ? ` ${card.unit}` : ""}`;
    return "";
  })();
  const missNote = card?.type === "choice" && typeof answer === "number" && !right ? card.misses?.[answer] : null;

  return (
    <div ref={rootRef} tabIndex={-1} data-lesson-root className="fixed inset-0 z-40 flex flex-col bg-black outline-none animate-fade">
      {/* Top bar */}
      <div className="drag flex h-[max(64px,var(--titlebar-h))] shrink-0 items-center gap-4 pl-4 pr-[max(16px,var(--titlebar-right))]">
        <button onClick={requestClose} className="no-drag rounded-xl p-2 text-mute hover:bg-hover hover:text-ink" aria-label="Close lesson">
          <X size={24} />
        </button>
        <ProgressBar value={progress} className="no-drag min-w-0 flex-1" height={16} />
        <div className="no-drag flex shrink-0 items-center gap-3 text-sm font-bold">
          {combo >= 2 && (
            <span className="inline-flex items-center gap-1 text-flame animate-pop" title="Answers in a row">
              <Flame size={18} fill="currentColor" /> {combo}
            </span>
          )}
          <span className="inline-flex items-center gap-1 text-gold" title="XP this lesson">
            <Zap size={17} fill="currentColor" /> {xp}
          </span>
        </div>
      </div>

      <div className="flex min-h-0 flex-1">
        <div ref={scrollRef} className="min-w-0 flex-1 overflow-y-auto">
          <div className="mx-auto w-full max-w-[720px] px-5 pb-10 pt-4 sm:px-8">
            {run.error && !lc && index === 0 ? (
              <div className="flex flex-col items-center py-16 text-center">
                <Bot companion={companion} mood="sad" size={96} />
                <div className="mt-5 text-xl font-bold">That lesson didn't load</div>
                <div className="mt-2 max-w-md break-words text-dim">{run.error}</div>
                <div className="mt-6 flex gap-3">
                  <Button variant="ghost" onClick={close}>
                    Close
                  </Button>
                  <Button variant="primary" onClick={retryRun}>
                    <RefreshCw size={16} /> Try again
                  </Button>
                </div>
              </div>
            ) : waiting ? (
              <div className="flex flex-col items-center py-14 text-center">
                <Bot companion={companion} mood="think" size={104} />
                <div className="mt-6 text-2xl font-extrabold tracking-tight">{index === 0 ? `${companion.name} is writing your lesson` : "Writing the next card"}</div>
                <div className="mt-2 text-dim">{run.title}</div>
                <Dots className="mt-5 text-accent-2" />
                {index === 0 && <div className="mt-10 max-w-sm text-sm text-mute">{tip}</div>}
                <div className="mt-8 w-full space-y-3">
                  <div className="shimmer h-6 w-2/3 rounded-lg" />
                  <div className="shimmer h-4 w-full rounded-lg" />
                  <div className="shimmer h-4 w-5/6 rounded-lg" />
                </div>
              </div>
            ) : lc ? (
              <div key={lc.key}>
                {lc.retry && (
                  <div className="mb-4 inline-flex items-center gap-1.5 rounded-full border border-flame/40 bg-flame/10 px-3 py-1 text-xs font-bold uppercase tracking-wider text-flame">
                    <RefreshCw size={12} /> Let's try this again
                  </div>
                )}
                {question && line && (
                  <div className="mb-6 flex items-center gap-3">
                    <Bot companion={companion} mood={phase === "grading" ? "think" : line.mood} size={60} />
                    <SpeechBubble>{phase === "grading" ? "Let me check that…" : line.text}</SpeechBubble>
                  </div>
                )}
                {(card.type === "teach" || card.type === "recap") && <TeachCard lc={lc} />}
                {(card.type === "choice" || card.type === "predict") && <ChoiceCard lc={lc} answer={answer} setAnswer={setAnswer} checked={phase !== "answering"} submit={() => void check()} />}
                {card.type === "input" && <InputCard lc={lc} answer={answer} setAnswer={setAnswer} checked={phase !== "answering"} submit={() => void check()} />}
                {card.type === "order" && <OrderCard lc={lc} answer={answer} setAnswer={setAnswer} checked={phase === "checked"} submit={() => void check()} />}
                {card.type === "explain" && <ExplainCard lc={lc} answer={answer} setAnswer={setAnswer} checked={phase !== "answering"} submit={() => void check()} />}
                {again && (
                  <div className="mt-6 rounded-2xl border border-accent/40 bg-accent/5 p-5 animate-rise">
                    <div className="mb-2 flex items-center gap-2 text-xs font-extrabold uppercase tracking-[0.14em] text-accent-2">
                      <Sparkles size={14} /> Another way to see it
                    </div>
                    {again.text ? <Markdown text={again.text} /> : <Dots className="text-accent-2" />}
                  </div>
                )}
              </div>
            ) : null}
          </div>
        </div>
        {askOpen && lc && <AskPanel key={lc.key} lc={lc} concept={concept} answer={result?.answer} onClose={() => setAskOpen(false)} />}
      </div>

      {/* Footer: check / feedback */}
      {lc && (
        <div
          data-lesson-footer
          className={cx(
            "shrink-0 border-t-2 transition-colors",
            feedbackTone === "good" && "border-good/40 bg-good-bg",
            feedbackTone === "bad" && "border-bad/40 bg-bad-bg",
            feedbackTone === "partial" && "border-flame/40 bg-[#1f1405]",
            feedbackTone === "neutral" && "border-accent/40 bg-[#120d26]",
            !feedbackTone && "border-line-soft bg-black",
          )}
        >
          <div className="mx-auto flex w-full max-w-[920px] flex-col gap-4 px-5 py-5 sm:flex-row sm:items-end sm:px-8">
            <div className="min-w-0 flex-1">
              {phase === "checked" && result ? (
                <div className="animate-rise">
                  <div
                    className={cx(
                      "text-xl font-extrabold",
                      feedbackTone === "good" && "text-good",
                      feedbackTone === "bad" && "text-bad",
                      feedbackTone === "partial" && "text-flame",
                      feedbackTone === "neutral" && "text-accent-2",
                    )}
                  >
                    {isPredict ? (result.correct ? "Good instinct!" : "Here's what happens") : right ? (lc.retry ? "Got it this time!" : "Correct!") : feedbackTone === "partial" ? "Almost there" : "Not quite"}
                    {!isPredict && xpFor(card as never, result) > 0 && <span className="ml-2 text-sm font-bold text-gold">+{xpFor(card as never, result)} XP</span>}
                  </div>
                  {!right && correctText && !isPredict && (
                    <div className="mt-1 text-[15px]">
                      <span className="font-semibold text-dim">Answer: </span>
                      <MathText text={correctText} />
                    </div>
                  )}
                  {missNote && <MathText text={missNote} className="mt-1 block text-[15px] text-dim" />}
                  {result.feedback && <MathText text={result.feedback} className="mt-1 block text-[15px] text-dim" />}
                  {"explain" in card && card.explain && (right || isPredict || !result.feedback) && (
                    <div className="mt-2 max-h-40 overflow-y-auto pr-2 text-[15px] text-[#d4d4d8]">
                      <Markdown text={card.explain} />
                    </div>
                  )}
                  <div className="mt-3 flex flex-wrap gap-x-4 gap-y-2 text-sm font-semibold">
                    {!right && !isPredict && !again && (
                      <button onClick={() => void explainDifferently()} className="inline-flex items-center gap-1.5 text-accent-2 hover:underline">
                        <Sparkles size={15} /> Explain differently
                      </button>
                    )}
                    <button onClick={() => setAskOpen(true)} className="inline-flex items-center gap-1.5 text-dim hover:text-ink">
                      <MessageCircleQuestion size={15} /> Ask {companion.name}
                    </button>
                  </div>
                </div>
              ) : phase === "grading" ? (
                <div className="flex items-center gap-3 text-dim">
                  <Dots className="text-accent-2" /> Checking your answer…
                  <button onClick={skipGrading} className="text-sm text-mute hover:text-ink">
                    Cancel
                  </button>
                </div>
              ) : (
                question && (
                  <div className="flex items-center gap-4">
                    <button onClick={() => setAskOpen(true)} className="hidden items-center gap-1.5 text-sm font-semibold text-dim hover:text-ink sm:inline-flex">
                      <MessageCircleQuestion size={16} /> Ask {companion.name}
                    </button>
                    {card.type !== "predict" && (
                      <button
                        onClick={() => finishResult({ correct: false, score: 0, attempts: 1, answer: "(skipped)" })}
                        className="hidden items-center gap-1.5 text-sm font-semibold text-mute hover:text-ink sm:inline-flex"
                        title="Show me the answer"
                      >
                        <Flag size={14} /> I don't know
                      </button>
                    )}
                  </div>
                )
              )}
            </div>
            <Button
              data-primary
              size="xl"
              className="shrink-0 sm:min-w-[200px]"
              variant={phase === "checked" ? (feedbackTone === "bad" ? "bad" : feedbackTone === "partial" ? "gold" : feedbackTone === "neutral" ? "accent" : "good") : question ? "good" : "primary"}
              disabled={phase === "grading" || (phase === "answering" && question && !canCheck)}
              onClick={() => void check()}
            >
              {phase === "checked" || !question ? (card.type === "recap" ? "Finish" : "Continue") : "Check"}
            </Button>
          </div>
        </div>
      )}

      <Modal
        open={quitOpen}
        onClose={() => setQuitOpen(false)}
        title="Quit this lesson?"
        footer={
          <>
            <Button variant="ghost" onClick={close}>
              Quit
            </Button>
            <Button variant="primary" onClick={() => setQuitOpen(false)} data-autofocus>
              Keep learning
            </Button>
          </>
        }
      >
        <div className="flex items-center gap-4">
          <Bot companion={companion} mood="sad" size={64} />
          <p className="text-dim">Your answers so far are saved. You'll miss the lesson bonus and the review schedule update.</p>
        </div>
      </Modal>
    </div>
  );
}

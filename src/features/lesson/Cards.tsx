import { useEffect, useMemo, useRef, useState } from "react";
import { Lightbulb, X } from "lucide-react";
import type { LessonCard } from "@/lib/lesson";
import { Markdown, MathText } from "@/components/Markdown";
import { inputCls, Kbd } from "@/components/ui";
import { cx, plainText, shuffle } from "@/lib/util";
import { play } from "@/lib/sound";

export type Answer = number | number[] | string | null;

export interface CardUIProps {
  lc: LessonCard;
  answer: Answer;
  setAnswer: (a: Answer) => void;
  checked: boolean;
  /** For choice cards after checking: which option index was right. */
  submit: () => void;
}

export function TeachCard({ lc }: { lc: LessonCard }) {
  const c = lc.card;
  if (c.type !== "teach" && c.type !== "recap") return null;
  return (
    <div className="animate-rise">
      {c.type === "recap" ? (
        <div className="mb-3 text-xs font-extrabold uppercase tracking-[0.16em] text-gold">Key takeaways</div>
      ) : (
        c.title && <h2 className="mb-3 text-2xl font-extrabold leading-tight tracking-tight break-words">{c.title}</h2>
      )}
      <Markdown text={c.body} className="text-[17px] leading-relaxed text-[#e9e9ec]" />
      {c.type === "teach" && c.keyIdea && (
        <div className="mt-5 rounded-2xl border border-accent/40 bg-accent/10 px-5 py-4">
          <div className="mb-1 text-xs font-extrabold uppercase tracking-[0.14em] text-accent-2">Key idea</div>
          <MathText text={c.keyIdea} className="block text-[16px] font-semibold leading-snug" />
        </div>
      )}
    </div>
  );
}

export function ChoiceCard({ lc, answer, setAnswer, checked }: CardUIProps) {
  const c = lc.card;
  const order = useMemo(() => lc.order ?? (c.type === "choice" || c.type === "predict" ? c.options.map((_, i) => i) : []), [lc.order, c]);
  // Any question can take a typed answer instead of a tap.
  const [typing, setTyping] = useState(false);
  useEffect(() => setTyping(false), [lc.key]);
  if (c.type !== "choice" && c.type !== "predict") return null;
  const typed = typeof answer === "string";
  return (
    <div className="animate-rise">
      {c.type === "predict" && <div className="mb-2 text-xs font-extrabold uppercase tracking-[0.16em] text-accent-2">Make a prediction</div>}
      <Markdown text={c.prompt} className="text-xl font-bold leading-snug" />
      <div className={cx("mt-6 grid gap-3", c.options.length > 2 && c.options.every((o) => o.length < 40) ? "sm:grid-cols-2" : "grid-cols-1")} role="radiogroup">
        {order.map((oi, pos) => {
          const selected = answer === oi;
          const isRight = oi === c.answer;
          const state = !checked ? (selected ? "selected" : "idle") : isRight ? "right" : selected ? "wrong" : "dim";
          return (
            <button
              key={oi}
              role="radio"
              aria-checked={selected}
              aria-label={`${pos + 1}. ${plainText(c.options[oi])}`}
              disabled={checked}
              onClick={() => {
                play("select");
                setAnswer(oi);
              }}
              className={cx(
                "btn3d flex min-h-[64px] w-full items-center gap-3 rounded-2xl border-2 px-4 py-3 text-left text-[16px] transition-colors",
                state === "idle" && "border-line border-b-[#2e2e33] bg-card hover:bg-card-2",
                state === "selected" && "border-accent border-b-[#5a3fd6] bg-accent/15",
                state === "right" && "border-good border-b-good-lip bg-good/15",
                state === "wrong" && "border-bad border-b-bad-lip bg-bad/15 animate-shake",
                state === "dim" && "border-line-soft bg-card opacity-50",
              )}
            >
              <span
                className={cx(
                  "flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border-2 text-[13px] font-bold",
                  state === "selected" ? "border-accent text-accent-2" : state === "right" ? "border-good text-good" : state === "wrong" ? "border-bad text-bad" : "border-line text-mute",
                )}
              >
                {pos + 1}
              </span>
              <MathText text={c.options[oi]} className="min-w-0 flex-1 break-words font-medium" />
            </button>
          );
        })}
      </div>
      {c.type === "choice" &&
        (typing || typed ? (
          <input
            autoFocus
            className={cx(inputCls, "mt-4 h-12 font-semibold", checked && "opacity-70")}
            value={typed ? (answer as string) : ""}
            onChange={(e) => setAnswer(e.target.value)}
            placeholder="Type your own answer"
            disabled={checked}
            aria-label="Type your own answer"
            autoComplete="off"
            spellCheck={false}
          />
        ) : (
          !checked && (
            <button onClick={() => setTyping(true)} className="mt-3 text-sm font-semibold text-mute hover:text-ink">
              Or type your own answer
            </button>
          )
        ))}
    </div>
  );
}

export function InputCard({ lc, answer, setAnswer, checked, submit }: CardUIProps) {
  const c = lc.card;
  const [hint, setHint] = useState(false);
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    setHint(false);
    setTimeout(() => ref.current?.focus(), 80);
  }, [lc.key]);
  if (c.type !== "input") return null;
  return (
    <div className="animate-rise">
      <Markdown text={c.prompt} className="text-xl font-bold leading-snug" />
      <div className="mt-6 flex items-center gap-3">
        <input
          ref={ref}
          className={cx(inputCls, "h-14 text-lg font-semibold", checked && "opacity-70")}
          value={typeof answer === "string" ? answer : ""}
          onChange={(e) => setAnswer(e.target.value)}
          placeholder={c.numeric ? "Type a number or expression" : "Type your answer"}
          disabled={checked}
          aria-label="Your answer"
          autoComplete="off"
          spellCheck={false}
        />
        {c.unit && <span className="shrink-0 text-lg font-semibold text-dim">{c.unit}</span>}
      </div>
      {c.numeric && !checked && <div className="mt-2 text-[13px] text-mute">Fractions, roots and π work too: 3/4, sqrt(2), 2pi.</div>}
      {c.hint && !checked && (
        <div className="mt-4">
          {hint ? (
            <div className="flex gap-2 rounded-2xl border border-gold/30 bg-gold/10 px-4 py-3 text-[15px]">
              <Lightbulb size={18} className="mt-0.5 shrink-0 text-gold" />
              <MathText text={c.hint} className="min-w-0 flex-1" />
            </div>
          ) : (
            <button onClick={() => setHint(true)} className="inline-flex items-center gap-1.5 text-sm font-semibold text-gold hover:underline">
              <Lightbulb size={15} /> Show a hint
            </button>
          )}
        </div>
      )}
    </div>
  );
}

export function OrderCard({ lc, answer, setAnswer, checked }: CardUIProps) {
  const c = lc.card;
  const items = c.type === "order" ? c.items : [];
  const bankOrder = useMemo(() => {
    let s = shuffle(items.map((_, i) => i));
    // Never start already solved.
    if (s.length > 1 && s.every((v, i) => v === i)) s = [...s.slice(1), s[0]];
    return s;
  }, [lc.key]); // eslint-disable-line react-hooks/exhaustive-deps
  if (c.type !== "order") return null;
  const placed = Array.isArray(answer) ? answer : [];
  const bank = bankOrder.filter((i) => !placed.includes(i));
  return (
    <div className="animate-rise">
      <Markdown text={c.prompt} className="text-xl font-bold leading-snug" />
      <div className="mt-6 min-h-[64px] rounded-2xl border-2 border-dashed border-line p-3">
        {placed.length === 0 && <div className="px-2 py-3 text-sm text-mute">Tap the steps below in order.</div>}
        <ol className="flex flex-col gap-2">
          {placed.map((i, pos) => {
            const right = checked && i === pos;
            const wrong = checked && i !== pos;
            return (
              <li key={i}>
                <button
                  disabled={checked}
                  onClick={() => setAnswer(placed.filter((x) => x !== i))}
                  className={cx(
                    "flex w-full items-center gap-3 rounded-xl border-2 px-3 py-2.5 text-left",
                    right ? "border-good bg-good/10" : wrong ? "border-bad bg-bad/10" : "border-accent/60 bg-accent/10 hover:bg-accent/15",
                  )}
                >
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-black/40 text-xs font-bold">{pos + 1}</span>
                  <MathText text={items[i]} className="min-w-0 flex-1 break-words" />
                  {!checked && <X size={14} className="shrink-0 text-mute" />}
                </button>
              </li>
            );
          })}
        </ol>
      </div>
      {bank.length > 0 && (
        <div className="mt-4 flex flex-col gap-2">
          {bank.map((i) => (
            <button
              key={i}
              disabled={checked}
              aria-label={plainText(items[i])}
              onClick={() => {
                play("select");
                setAnswer([...placed, i]);
              }}
              className="btn3d flex w-full items-center rounded-xl border-2 border-line border-b-[#2e2e33] bg-card px-4 py-3 text-left hover:bg-card-2"
            >
              <MathText text={items[i]} className="min-w-0 flex-1 break-words" />
            </button>
          ))}
        </div>
      )}
      {checked && placed.some((v, i) => v !== i) && (
        <div className="mt-5 rounded-2xl border border-line bg-card p-4">
          <div className="mb-2 text-xs font-extrabold uppercase tracking-[0.14em] text-good">Correct order</div>
          <ol className="list-decimal space-y-1 pl-5">
            {items.map((it, i) => (
              <li key={i}>
                <MathText text={it} />
              </li>
            ))}
          </ol>
        </div>
      )}
    </div>
  );
}

export function ExplainCard({ lc, answer, setAnswer, checked }: CardUIProps) {
  const c = lc.card;
  const ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    setTimeout(() => ref.current?.focus(), 80);
  }, [lc.key]);
  if (c.type !== "explain") return null;
  return (
    <div className="animate-rise">
      <div className="mb-2 text-xs font-extrabold uppercase tracking-[0.16em] text-blue">In your own words</div>
      <Markdown text={c.prompt} className="text-xl font-bold leading-snug" />
      <textarea
        ref={ref}
        className={cx(inputCls, "mt-6 min-h-[150px] resize-y text-[16px] leading-relaxed")}
        value={typeof answer === "string" ? answer : ""}
        onChange={(e) => setAnswer(e.target.value)}
        placeholder="Explain it like you're teaching a friend…"
        disabled={checked}
        aria-label="Your explanation"
      />
      {!checked && (
        <div className="mt-2 flex items-center gap-1.5 text-[13px] text-mute">
          <Kbd>Ctrl</Kbd>+<Kbd>Enter</Kbd> to check
        </div>
      )}
    </div>
  );
}

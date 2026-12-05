import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, Plus, Star, Check, Crown, Sparkles, Trash2, MessageSquare, Loader2, Target, Zap, RotateCcw, Flame } from "lucide-react";
import type { Concept, Goal } from "@shared/types";
import { useStore } from "@/lib/store";
import { dueConcepts, goalProgress, liveStreak, nextConcept, nodeState, todayXp, unitsFor, type NodeState, type PathUnit } from "@/lib/learning";
import { continueMapping, deleteGoal, isMapping, stopMapping } from "@/lib/goals";
import { newSession, send as sendChat } from "@/lib/chat";
import { coachAdvice } from "@/lib/coach";
import { useLesson } from "@/features/lesson/state";
import { Bot, SpeechBubble } from "@/components/Bot";
import { Button, Card, Empty, Modal, ProgressBar, Ring, Pill } from "@/components/ui";
import { MathText } from "@/components/Markdown";
import { cx, plural } from "@/lib/util";
import { NewGoalDialog } from "./NewGoalDialog";

const UNIT_COLORS = ["#7c5cff", "#1d9bf0", "#00d4a4", "#ff9600", "#ff4b6e", "#ffc800"];

/** Winding offsets, like a trail. */
const OFFSETS = [0, 52, 84, 52, 0, -52, -84, -52];

export function LearnView() {
  const goals = useStore((s) => s.data.model.goals);
  const model = useStore((s) => s.data.model);
  const goalId = useStore((s) => s.goalId);
  const set = useStore((s) => s.set);
  const draft = useStore((s) => s.newGoalDraft);
  const [newOpen, setNewOpen] = useState(false);

  const list = useMemo(() => Object.values(goals).filter((g) => !g.archived).sort((a, b) => b.updatedAt - a.updatedAt), [goals]);
  const goal = (goalId && goals[goalId]) || list[0] || null;

  useEffect(() => {
    if (draft) setNewOpen(true);
  }, [draft]);

  if (!goal)
    return (
      <div className="h-full overflow-y-auto glow-top">
        <Empty
          icon={<Target size={44} />}
          title="What do you want to learn?"
          body="Tell Teach Me a goal, like a class, an exam, a skill, or something you're curious about. It builds a path of bite-sized lessons and adapts to how you learn."
          action={
            <Button variant="primary" size="xl" onClick={() => setNewOpen(true)}>
              <Plus size={20} /> New goal
            </Button>
          }
        />
        <NewGoalDialog
          open={newOpen}
          initial={draft ?? ""}
          onClose={() => {
            setNewOpen(false);
            set({ newGoalDraft: null });
          }}
        />
      </div>
    );

  return (
    <div className="flex h-full min-h-0">
      <div className="min-w-0 flex-1 overflow-y-auto glow-top" id="learn-scroll">
        <div className="mx-auto w-full max-w-[640px] px-5 pb-32 pt-6">
          <GoalHeader goal={goal} list={list} onNew={() => setNewOpen(true)} />
          <CompactBar goal={goal} />
          <Path goal={goal} />
        </div>
      </div>
      <SidePanel goal={goal} />
      <NewGoalDialog
        open={newOpen}
        initial={draft ?? ""}
        onClose={() => {
          setNewOpen(false);
          set({ newGoalDraft: null });
        }}
        onCreated={(id) => set({ goalId: id })}
      />
    </div>
  );
}

function GoalHeader({ goal, list, onNew }: { goal: Goal; list: Goal[]; onNew: () => void }) {
  const model = useStore((s) => s.data.model);
  const set = useStore((s) => s.set);
  const setView = useStore((s) => s.setView);
  const [open, setOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [, force] = useState(0);
  const prog = goalProgress(goal, model);
  const mapping = isMapping(goal.id);
  const remaining = goal.remaining?.length ?? 0;
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener("mousedown", close);
    return () => window.removeEventListener("mousedown", close);
  }, [open]);

  return (
    <div className="sticky top-0 z-20 -mx-5 mb-4 bg-gradient-to-b from-black via-black/95 to-black/0 px-5 pb-6 pt-1">
      <div ref={ref} className="relative">
        <button
          onClick={() => setOpen(!open)}
          className="btn3d flex w-full items-center gap-4 rounded-3xl border-2 border-b-[5px] border-[#3a2c85] bg-accent px-5 py-4 text-left text-white"
          aria-expanded={open}
        >
          <span className="text-3xl leading-none">{goal.emoji || "🎯"}</span>
          <span className="min-w-0 flex-1">
            <span className="block text-xs font-bold uppercase tracking-[0.12em] text-white/70">
              {plural(prog.total, "concept")} · {Math.round(prog.pct * 100)}% mastered
            </span>
            <span className="block text-lg font-extrabold leading-tight break-words">{goal.title}</span>
          </span>
          <ChevronDown size={22} className={cx("shrink-0 transition-transform", open && "rotate-180")} />
        </button>
        <ProgressBar value={prog.pct} tone="gold" height={8} className="mt-3" />
        {open && (
          <div className="absolute inset-x-0 top-full z-30 mt-2 overflow-hidden rounded-3xl border border-line bg-card-2 shadow-2xl animate-rise">
            <div className="max-h-[50vh] overflow-y-auto p-2">
              {list.map((g) => {
                const p = goalProgress(g, model);
                return (
                  <button
                    key={g.id}
                    onClick={() => {
                      set({ goalId: g.id });
                      setOpen(false);
                      document.getElementById("learn-scroll")?.scrollTo({ top: 0 });
                    }}
                    className={cx("flex w-full items-center gap-3 rounded-2xl px-3 py-2.5 text-left hover:bg-hover", g.id === goal.id && "bg-hover")}
                  >
                    <span className="text-2xl">{g.emoji || "🎯"}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block font-semibold leading-snug break-words">{g.title}</span>
                      <span className="block text-xs text-mute">
                        {p.mastered}/{p.total} mastered
                      </span>
                    </span>
                    <Ring value={p.pct} size={34} stroke={4} color="#ffc800" />
                  </button>
                );
              })}
            </div>
            <div className="flex flex-wrap gap-2 border-t border-line p-3">
              <Button
                variant="primary"
                size="sm"
                onClick={() => {
                  setOpen(false);
                  onNew();
                }}
              >
                <Plus size={16} /> New goal
              </Button>
              <Button
                size="sm"
                onClick={() => {
                  setOpen(false);
                  useLesson.getState().startPlacement(goal.id);
                }}
              >
                <Target size={15} /> Find my level
              </Button>
              <Button
                size="sm"
                onClick={() => {
                  const id = newSession({ goalId: goal.id, title: goal.title });
                  set({ chatId: id });
                  setView("chat");
                }}
              >
                <MessageSquare size={15} /> Chat about it
              </Button>
              <div className="flex-1" />
              <Button size="sm" variant="ghost" className="text-bad hover:text-bad" onClick={() => setConfirmDelete(true)}>
                <Trash2 size={15} /> Delete
              </Button>
            </div>
          </div>
        )}
      </div>
      {(mapping || remaining > 0) && (
        <div className="mt-3 flex flex-wrap items-center gap-3 rounded-2xl border border-line bg-card px-4 py-3 text-sm">
          {mapping ? <Loader2 size={16} className="animate-spin text-accent-2" /> : <Sparkles size={16} className="text-accent-2" />}
          <span className="min-w-0 flex-1 text-dim">
            {mapping ? "Mapping more of this goal…" : `This goal has more to map: ${goal.remaining!.slice(0, 3).join(", ")}${remaining > 3 ? "…" : ""}`}
          </span>
          {mapping ? (
            <Button size="sm" variant="ghost" onClick={() => (stopMapping(goal.id), force((x) => x + 1))}>
              Stop
            </Button>
          ) : (
            <Button size="sm" variant="accent" onClick={() => void continueMapping(goal.id, () => force((x) => x + 1))}>
              Map the rest
            </Button>
          )}
        </div>
      )}
      <Modal
        open={confirmDelete}
        onClose={() => setConfirmDelete(false)}
        title="Delete this goal?"
        footer={
          <>
            <Button variant="ghost" onClick={() => setConfirmDelete(false)}>
              Cancel
            </Button>
            <Button
              variant="bad"
              onClick={() => {
                deleteGoal(goal.id);
                setConfirmDelete(false);
                set({ goalId: list.find((g) => g.id !== goal.id)?.id ?? null });
              }}
            >
              Delete goal
            </Button>
          </>
        }
      >
        <p className="text-dim">
          "{goal.title}" and its path will be removed. Concepts you've already practiced stay in Knowledge, with their mastery.
        </p>
      </Modal>
    </div>
  );
}

function Path({ goal }: { goal: Goal }) {
  const model = useStore((s) => s.data.model);
  const units = useMemo(() => unitsFor(goal, model), [goal, model]);
  const current = useMemo(() => nextConcept(goal, model), [goal, model]);
  const currentUnit = units.findIndex((u) => current && u.conceptIds.includes(current.id));
  const [expanded, setExpanded] = useState<Set<number>>(() => new Set([Math.max(0, currentUnit)]));
  const [selected, setSelected] = useState<string | null>(null);

  useEffect(() => {
    if (currentUnit >= 0) setExpanded((e) => new Set(e).add(currentUnit));
  }, [currentUnit]);

  // Bring the current lesson into view when the path opens.
  useEffect(() => {
    const t = setTimeout(() => document.getElementById("path-current")?.scrollIntoView({ block: "center", behavior: "smooth" }), 250);
    return () => clearTimeout(t);
  }, [goal.id]);

  if (!units.length)
    return (
      <Empty
        icon={<Loader2 className="animate-spin" size={32} />}
        title="This goal has no lessons yet"
        body="Map it to build the path."
        action={
          <Button variant="accent" onClick={() => void continueMapping(goal.id)}>
            Map it
          </Button>
        }
      />
    );

  return (
    <div className="flex flex-col gap-7">
      {units.map((u) => {
        const color = UNIT_COLORS[u.index % UNIT_COLORS.length];
        const open = expanded.has(u.index) || units.length <= 3;
        const done = u.mastered === u.conceptIds.length;
        return (
          <section key={u.index} aria-label={`Unit ${u.index + 1}: ${u.title}`}>
            <UnitBanner
              unit={u}
              color={color}
              open={open}
              done={done}
              onToggle={() =>
                setExpanded((e) => {
                  const n = new Set(e);
                  if (n.has(u.index)) n.delete(u.index);
                  else n.add(u.index);
                  return n;
                })
              }
            />
            {open && (
              <div className="relative mt-7 flex flex-col items-center gap-4">
                {u.conceptIds.map((id, i) => {
                  const c = model.concepts[id];
                  const state = nodeState(c, current);
                  const offset = OFFSETS[(i + u.index * 3) % OFFSETS.length];
                  return (
                    <div key={id} className="relative" style={{ transform: `translateX(${offset}px)`, zIndex: selected === id ? 20 : undefined }}>
                      <PathNode
                        concept={c}
                        state={state}
                        color={color}
                        selected={selected === id}
                        onClick={() => setSelected(selected === id ? null : id)}
                      />
                      {selected === id && <NodePopover concept={c} goal={goal} state={state} color={color} onClose={() => setSelected(null)} />}
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        );
      })}
      {goal.capstone && (
        <Card className="mx-auto mt-4 w-full max-w-md p-5 text-center">
          <Crown className="mx-auto mb-2 text-gold" size={28} />
          <div className="text-xs font-bold uppercase tracking-widest text-mute">Capstone</div>
          <div className="mt-1 break-words text-dim">{goal.capstone}</div>
        </Card>
      )}
    </div>
  );
}

function UnitBanner({ unit, color, open, done, onToggle }: { unit: PathUnit; color: string; open: boolean; done: boolean; onToggle: () => void }) {
  return (
    <button onClick={onToggle} className="flex w-full items-center gap-4 rounded-3xl border border-line bg-card px-5 py-4 text-left transition-colors hover:bg-card-2" aria-expanded={open}>
      <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl text-lg font-black text-black" style={{ background: color }}>
        {done ? <Check size={22} strokeWidth={3} /> : unit.index + 1}
      </div>
      <div className="min-w-0 flex-1">
        <div className="text-xs font-bold uppercase tracking-[0.12em]" style={{ color }}>
          Unit {unit.index + 1}
        </div>
        <div className="font-bold leading-snug break-words">{unit.title}</div>
      </div>
      <div className="shrink-0 text-right text-xs font-semibold text-mute">
        {unit.mastered}/{unit.conceptIds.length}
      </div>
      <ChevronDown size={18} className={cx("shrink-0 text-mute transition-transform", open && "rotate-180")} />
    </button>
  );
}

function PathNode({ concept, state, color, selected, onClick }: { concept: Concept; state: NodeState; color: string; selected: boolean; onClick: () => void }) {
  const companion = useStore((s) => s.data.settings.settings.companion);
  const size = state === "current" ? 84 : 72;
  const upcoming = state === "upcoming";
  const bg = state === "mastered" ? "#ffc800" : upcoming ? "#17171a" : color;
  const lip = state === "mastered" ? "#c99700" : upcoming ? "#0c0c0e" : "rgba(0,0,0,0.35)";
  const shaky = concept.status === "shaky";
  return (
    // The current lesson gets room above it for its START tag, so the tag never covers the lesson before it.
    <div className={cx("relative flex flex-col items-center", state === "current" && "mt-11")} id={state === "current" ? "path-current" : undefined}>
      {state === "current" && (
        <div className="pointer-events-none absolute -top-12 left-1/2 z-10 -translate-x-1/2 animate-float whitespace-nowrap rounded-xl border-2 border-line bg-card-2 px-3 py-1.5 text-sm font-extrabold uppercase tracking-wider text-ink">
          Start
          <span className="absolute -bottom-[7px] left-1/2 h-3 w-3 -translate-x-1/2 rotate-45 border-b-2 border-r-2 border-line bg-card-2" />
        </div>
      )}
      {state === "current" && (
        <div className="pointer-events-none absolute -left-24 top-1 hidden sm:block">
          <Bot companion={companion} size={58} />
        </div>
      )}
      <button
        onClick={onClick}
        aria-label={`${concept.name}${state === "mastered" ? ", mastered" : upcoming ? ", not started" : ""}`}
        className={cx("relative rounded-full transition-transform active:translate-y-[3px]", state === "current" && "animate-pulse-ring", selected && "scale-105")}
        style={{ width: size, height: size }}
      >
        {!upcoming && state !== "mastered" && concept.mastery > 0 && (
          <span className="absolute -inset-[7px]">
            <Ring value={concept.mastery} size={size + 14} stroke={5} color={shaky ? "#ff9600" : color} track="#18181b" />
          </span>
        )}
        <span
          className="absolute inset-0 flex items-center justify-center rounded-full"
          style={{ background: bg, boxShadow: `0 7px 0 ${lip}`, border: upcoming ? `2px solid ${color}55` : undefined }}
        >
          {state === "mastered" ? (
            <Crown size={30} className="text-black" fill="currentColor" />
          ) : upcoming ? (
            <Star size={28} style={{ color }} />
          ) : shaky ? (
            <RotateCcw size={28} className="text-black" strokeWidth={3} />
          ) : (
            <Star size={state === "current" ? 36 : 30} className="text-black" fill="currentColor" />
          )}
        </span>
      </button>
      <div className={cx("mt-4 max-w-[180px] text-center text-[13px] font-semibold leading-tight break-words", upcoming ? "text-mute" : "text-dim")}>{concept.name}</div>
    </div>
  );
}

function NodePopover({ concept, goal, state, color, onClose }: { concept: Concept; goal: Goal; state: NodeState; color: string; onClose: () => void }) {
  const start = useLesson((s) => s.startLesson);
  const model = useStore((s) => s.data.model);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const close = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node) && !(e.target as HTMLElement).closest?.("button[aria-label]")) onClose();
    };
    const esc = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("mousedown", close);
    window.addEventListener("keydown", esc);
    setTimeout(() => ref.current?.scrollIntoView({ block: "nearest", behavior: "smooth" }), 50);
    return () => {
      window.removeEventListener("mousedown", close);
      window.removeEventListener("keydown", esc);
    };
  }, [onClose]);
  const prereqs = concept.prereqs.map((id) => model.concepts[id]).filter(Boolean);
  const weak = prereqs.filter((p) => p.status !== "mastered");
  const pct = Math.round(concept.mastery * 100);
  return (
    <div ref={ref} className="absolute left-1/2 top-full z-30 mt-3 w-[min(340px,86vw)] -translate-x-1/2 animate-pop">
      <div className="relative rounded-3xl border-2 p-5 shadow-2xl" style={{ background: color, borderColor: "rgba(0,0,0,0.25)" }}>
        <span className="absolute -top-[9px] left-1/2 h-4 w-4 -translate-x-1/2 rotate-45" style={{ background: color }} />
        <div className="relative text-black">
          <div className="text-lg font-extrabold leading-snug break-words">{concept.name}</div>
          {concept.summary && <MathText text={concept.summary} className="mt-1 block text-[14px] leading-snug text-black/75" />}
          <div className="mt-3 flex flex-wrap items-center gap-2 text-xs font-bold text-black/70">
            <span>Mastery {pct}%</span>
            <span>·</span>
            <span>Level {"I II III IV V".split(" ")[concept.difficulty - 1] ?? concept.difficulty}</span>
            {concept.status === "shaky" && (
              <>
                <span>·</span>
                <span>Needs a refresh</span>
              </>
            )}
          </div>
          {state === "upcoming" && weak.length > 0 && (
            <div className="mt-3 text-[13px] leading-snug text-black/70">
              Builds on {weak.slice(0, 3).map((p) => p.name).join(", ")}
              {weak.length > 3 ? ` and ${weak.length - 3} more` : ""}. The lesson will fill in what you need.
            </div>
          )}
          <Button
            block
            size="lg"
            className="mt-4"
            variant="primary"
            style={{ background: "#fff", color: "#000", borderColor: "rgba(0,0,0,0.3)" }}
            onClick={() => {
              onClose();
              start(concept.id, goal.id, state === "mastered" ? "practice" : "lesson");
            }}
          >
            {state === "mastered" ? "Practice +XP" : concept.evidence.length ? "Continue" : "Start lesson"}
          </Button>
        </div>
      </div>
    </div>
  );
}

/** On narrow windows the side panel is hidden; this keeps Continue and reviews one tap away. */
function CompactBar({ goal }: { goal: Goal }) {
  const data = useStore((s) => s.data);
  const startReview = useLesson((s) => s.startReview);
  const startLesson = useLesson((s) => s.startLesson);
  const due = dueConcepts(data.model);
  const next = nextConcept(goal, data.model);
  const xp = todayXp(data.settings);
  const goalXp = data.settings.settings.dailyGoalXp || 30;
  return (
    <div className="-mt-2 mb-6 flex flex-wrap items-center gap-2 xl:hidden">
      <Pill tone={xp >= goalXp ? "gold" : "accent"}>
        <Zap size={12} fill="currentColor" /> {xp}/{goalXp} XP today
      </Pill>
      {due.length > 0 && (
        <button onClick={() => startReview(due)} className="inline-flex items-center gap-1 rounded-full border border-blue/40 bg-blue/10 px-2.5 py-0.5 text-xs font-semibold text-blue hover:bg-blue/20">
          <RotateCcw size={12} /> Review {Math.min(due.length, 12)}
        </button>
      )}
      <div className="flex-1" />
      {next && (
        <Button variant="good" size="sm" onClick={() => startLesson(next.id, goal.id)}>
          Continue
        </Button>
      )}
    </div>
  );
}

function SidePanel({ goal }: { goal: Goal }) {
  const data = useStore((s) => s.data);
  const setView = useStore((s) => s.setView);
  const startReview = useLesson((s) => s.startReview);
  const startLesson = useLesson((s) => s.startLesson);
  const companion = data.settings.settings.companion;
  const xp = todayXp(data.settings);
  const goalXp = data.settings.settings.dailyGoalXp || 30;
  const streak = liveStreak(data.settings);
  const due = dueConcepts(data.model);
  const next = nextConcept(goal, data.model);
  const startPlacement = useLesson((s) => s.startPlacement);
  const setStore = useStore((s) => s.set);
  const advice = coachAdvice(data.model, goal);
  const greeting = xp >= goalXp && advice.action === "lesson" ? `Daily goal done${streak > 1 ? `, ${streak} days strong` : ""}. ${advice.text}` : advice.text;
  const act = () => {
    if (advice.action === "review") startReview(due);
    else if (advice.action === "placement") startPlacement(goal.id);
    else if (advice.action === "switch" && advice.goalId) {
      setStore({ goalId: advice.goalId });
      const other = data.model.goals[advice.goalId];
      const n = other && nextConcept(other, data.model);
      if (n) startLesson(n.id, advice.goalId);
    } else if (advice.conceptId) startLesson(advice.conceptId, goal.id, advice.action === "fix" ? "practice" : "lesson");
  };
  const actLabel = { review: "Review now", placement: "Find my level", switch: "Switch topic", fix: "Refresh it", lesson: "Continue" }[advice.action ?? "lesson"];
  const askWhere = () => {
    const id = newSession({ title: "Where to start" });
    setStore({ chatId: id });
    setView("chat");
    void sendChat(id, "Where should I start today, and should I switch topics? Look at all my goals and what I've learned.");
  };

  return (
    <aside className="hidden w-[340px] shrink-0 flex-col gap-4 overflow-y-auto border-l border-line-soft px-5 py-6 xl:flex">
      <div className="flex items-start gap-3">
        <Bot companion={companion} size={56} mood={xp >= goalXp ? "happy" : "idle"} />
        <SpeechBubble className="flex-1">
          <span className="font-semibold">{companion.name}:</span> {greeting}
        </SpeechBubble>
      </div>
      {advice.action && (
        <Button variant="good" size="xl" block onClick={act}>
          {actLabel}
        </Button>
      )}
      <button onClick={askWhere} className="-mt-1 inline-flex items-center justify-center gap-1.5 text-sm font-semibold text-dim hover:text-ink">
        <MessageSquare size={14} /> Ask {companion.name} where to start
      </button>
      <Card className="p-5">
        <div className="mb-3 flex items-center justify-between">
          <div className="font-bold">Daily goal</div>
          <Pill tone={xp >= goalXp ? "gold" : "accent"}>
            <Zap size={12} fill="currentColor" /> {xp}/{goalXp} XP
          </Pill>
        </div>
        <ProgressBar value={xp / goalXp} tone={xp >= goalXp ? "gold" : "accent"} />
        <div className="mt-3 flex items-center gap-2 text-sm text-dim">
          <Flame size={16} className={streak && xp > 0 ? "text-flame" : "text-mute"} fill={streak && xp > 0 ? "currentColor" : "none"} />
          {!streak ? "Start a streak today" : xp > 0 ? `${streak} day streak` : `${streak} day streak. Learn today to keep it.`}
        </div>
      </Card>
      <Card className="p-5">
        <div className="mb-1 flex items-center gap-2 font-bold">
          <RotateCcw size={16} className="text-blue" /> Review
        </div>
        <div className="text-sm text-dim">{due.length ? `${plural(due.length, "concept")} ready for a quick refresh. Reviewing at the right time is how memories stick.` : "Nothing due. Teach Me schedules reviews right before you'd forget."}</div>
        {due.length > 0 && (
          <Button block className="mt-4" variant="soft" onClick={() => startReview(due)}>
            Review {Math.min(due.length, 12)} now
          </Button>
        )}
      </Card>
      <button onClick={() => setView("progress")} className="text-left text-sm text-mute hover:text-ink">
        See your progress →
      </button>
    </aside>
  );
}

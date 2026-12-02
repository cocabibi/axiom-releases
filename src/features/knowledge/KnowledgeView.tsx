import { useMemo, useState } from "react";
import { Search, Crown, X, BookOpen, AlertTriangle } from "lucide-react";
import type { Concept } from "@shared/types";
import { useStore } from "@/lib/store";
import { useLesson } from "@/features/lesson/state";
import { Button, Empty, IconButton, Pill, ProgressBar, Ring, Segmented } from "@/components/ui";
import { MathText } from "@/components/Markdown";
import { cx, timeAgo } from "@/lib/util";

type Filter = "all" | "mastered" | "learning" | "shaky" | "new";
const STATUS_LABEL: Record<string, string> = { mastered: "Mastered", learning: "Learning", shaky: "Shaky", unknown: "New" };

export function KnowledgeView() {
  const model = useStore((s) => s.data.model);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [goal, setGoal] = useState<string>("all");
  const [open, setOpen] = useState<string | null>(null);
  const goals = Object.values(model.goals).sort((a, b) => b.updatedAt - a.updatedAt);

  const list = useMemo(() => {
    const q = query.trim().toLowerCase();
    return Object.values(model.concepts)
      .filter((c) => (goal === "all" ? true : c.goalIds.includes(goal)))
      .filter((c) => (filter === "all" ? true : filter === "new" ? c.status === "unknown" : c.status === filter))
      .filter((c) => !q || c.name.toLowerCase().includes(q) || c.summary.toLowerCase().includes(q))
      .sort((a, b) => b.mastery - a.mastery || a.name.localeCompare(b.name));
  }, [model.concepts, query, filter, goal]);

  const counts = useMemo(() => {
    const all = Object.values(model.concepts);
    return { mastered: all.filter((c) => c.status === "mastered").length, learning: all.filter((c) => c.status === "learning").length, shaky: all.filter((c) => c.status === "shaky").length, total: all.length };
  }, [model.concepts]);

  const selected = open ? model.concepts[open] : null;

  return (
    <div className="flex h-full min-h-0">
      <div className="min-w-0 flex-1 overflow-y-auto">
        <div className="mx-auto w-full max-w-5xl px-6 pb-16 pt-6">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {[
              { label: "Concepts", value: counts.total, color: "text-ink" },
              { label: "Mastered", value: counts.mastered, color: "text-gold" },
              { label: "Learning", value: counts.learning, color: "text-accent-2" },
              { label: "Shaky", value: counts.shaky, color: "text-flame" },
            ].map((s) => (
              <div key={s.label} className="rounded-3xl border border-line bg-card px-5 py-4">
                <div className={cx("text-3xl font-extrabold tabular-nums", s.color)}>{s.value}</div>
                <div className="text-sm text-mute">{s.label}</div>
              </div>
            ))}
          </div>
          <div className="mt-6 flex flex-wrap items-center gap-3">
            <div className="relative min-w-[200px] flex-1">
              <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-mute" />
              <input className="h-10 w-full rounded-2xl border border-line bg-[#0b0b0c] pl-10 pr-3 text-sm outline-none placeholder:text-mute focus:border-accent" placeholder="Search concepts" value={query} onChange={(e) => setQuery(e.target.value)} />
            </div>
            <select className="h-10 max-w-[260px] rounded-2xl border border-line bg-[#0b0b0c] px-3 text-sm outline-none focus:border-accent" value={goal} onChange={(e) => setGoal(e.target.value)} aria-label="Goal">
              <option value="all">All goals</option>
              {goals.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.title}
                </option>
              ))}
            </select>
          </div>
          <Segmented
            className="mt-3"
            value={filter}
            onChange={setFilter}
            options={[
              { value: "all", label: "All" },
              { value: "mastered", label: "Mastered" },
              { value: "learning", label: "Learning" },
              { value: "shaky", label: "Shaky" },
              { value: "new", label: "New" },
            ]}
          />
          {!list.length ? (
            <Empty icon={<BookOpen size={40} />} title={counts.total ? "Nothing matches" : "No concepts yet"} body={counts.total ? "Try a different search or filter." : "Add a goal on the Learn tab and its concepts show up here as you learn them."} />
          ) : (
            <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {list.slice(0, 400).map((c) => (
                <ConceptCard key={c.id} c={c} onClick={() => setOpen(c.id)} />
              ))}
            </div>
          )}
          {list.length > 400 && <div className="mt-4 text-center text-sm text-mute">Showing 400 of {list.length}. Search to narrow it down.</div>}
        </div>
      </div>
      {selected && <ConceptDrawer c={selected} onClose={() => setOpen(null)} />}
    </div>
  );
}

function ConceptCard({ c, onClick }: { c: Concept; onClick: () => void }) {
  const color = c.status === "mastered" ? "#ffc800" : c.status === "shaky" ? "#ff9600" : "#7c5cff";
  return (
    <button onClick={onClick} className="flex items-center gap-3 rounded-3xl border border-line bg-card p-4 text-left transition-colors hover:bg-card-2">
      <Ring value={c.mastery} size={46} stroke={5} color={color}>
        {c.status === "mastered" ? <Crown size={16} className="text-gold" fill="currentColor" /> : <span className="text-[11px] font-bold tabular-nums text-dim">{Math.round(c.mastery * 100)}</span>}
      </Ring>
      <div className="min-w-0 flex-1">
        <div className="font-semibold leading-snug break-words">{c.name}</div>
        <div className="mt-0.5 text-xs text-mute">
          {STATUS_LABEL[c.status]}
          {c.lastTaughtAt ? ` · ${timeAgo(c.lastTaughtAt)}` : ""}
        </div>
      </div>
    </button>
  );
}

function ConceptDrawer({ c, onClose }: { c: Concept; onClose: () => void }) {
  const model = useStore((s) => s.data.model);
  const start = useLesson((s) => s.startLesson);
  const prereqs = c.prereqs.map((id) => model.concepts[id]).filter(Boolean);
  const unlocks = Object.values(model.concepts).filter((x) => x.prereqs.includes(c.id));
  const goals = c.goalIds.map((g) => model.goals[g]).filter(Boolean);
  const recent = [...c.evidence].reverse().slice(0, 12);
  return (
    <aside className="flex w-full max-w-[420px] shrink-0 flex-col border-l border-line bg-side animate-fade max-lg:fixed max-lg:inset-y-0 max-lg:right-0 max-lg:z-30">
      <div className="flex items-start gap-3 border-b border-line-soft px-5 py-4">
        <div className="min-w-0 flex-1">
          <div className="text-lg font-extrabold leading-snug break-words">{c.name}</div>
          <div className="mt-1 flex flex-wrap gap-1.5">
            <Pill tone={c.status === "mastered" ? "gold" : c.status === "shaky" ? "bad" : "accent"}>{STATUS_LABEL[c.status]}</Pill>
            <Pill>{c.kind}</Pill>
            <Pill>Level {c.difficulty}</Pill>
          </div>
        </div>
        <IconButton label="Close" onClick={onClose}>
          <X size={18} />
        </IconButton>
      </div>
      <div className="min-h-0 flex-1 space-y-6 overflow-y-auto px-5 py-5">
        {c.summary && <MathText text={c.summary} className="block text-dim" />}
        <div>
          <div className="mb-1.5 flex justify-between text-sm">
            <span className="font-semibold">Mastery</span>
            <span className="tabular-nums text-dim">{Math.round(c.mastery * 100)}%</span>
          </div>
          <ProgressBar value={c.mastery} tone={c.mastery >= 0.85 ? "gold" : "accent"} height={10} />
          {c.srs && c.evidence.length > 0 && <div className="mt-2 text-xs text-mute">Next review {c.srs.due <= Date.now() ? "is due now" : new Date(c.srs.due).toLocaleDateString(undefined, { month: "short", day: "numeric" })}</div>}
        </div>
        <Button variant="accent" block size="lg" onClick={() => (onClose(), start(c.id, c.goalIds[0], c.status === "mastered" ? "practice" : "lesson"))}>
          {c.evidence.length ? "Practice" : "Learn this"}
        </Button>
        {c.misconceptions.length > 0 && (
          <section>
            <div className="mb-2 flex items-center gap-2 text-sm font-bold">
              <AlertTriangle size={15} className="text-flame" /> Watch out for
            </div>
            <ul className="space-y-1.5 text-sm text-dim">
              {c.misconceptions.map((m, i) => (
                <li key={i} className="rounded-xl bg-card px-3 py-2">
                  <MathText text={m} />
                </li>
              ))}
            </ul>
          </section>
        )}
        {prereqs.length > 0 && (
          <section>
            <div className="mb-2 text-sm font-bold">Builds on</div>
            <div className="flex flex-wrap gap-1.5">
              {prereqs.map((p) => (
                <Pill key={p.id} tone={p.status === "mastered" ? "gold" : "default"}>
                  {p.name}
                </Pill>
              ))}
            </div>
          </section>
        )}
        {unlocks.length > 0 && (
          <section>
            <div className="mb-2 text-sm font-bold">Unlocks</div>
            <div className="flex flex-wrap gap-1.5">
              {unlocks.slice(0, 12).map((p) => (
                <Pill key={p.id}>{p.name}</Pill>
              ))}
            </div>
          </section>
        )}
        {goals.length > 0 && (
          <section>
            <div className="mb-2 text-sm font-bold">Part of</div>
            <div className="space-y-1 text-sm text-dim">
              {goals.map((g) => (
                <div key={g.id} className="break-words">
                  {g.emoji} {g.title}
                </div>
              ))}
            </div>
          </section>
        )}
        {recent.length > 0 && (
          <section>
            <div className="mb-2 text-sm font-bold">Recent answers</div>
            <div className="flex flex-wrap gap-1.5">
              {recent.map((e, i) => (
                <span key={i} title={`${e.type} · ${new Date(e.ts).toLocaleString()}`} className={cx("h-6 w-6 rounded-md", e.score >= 0.8 ? "bg-good" : e.score >= 0.4 ? "bg-flame" : "bg-bad")} />
              ))}
            </div>
          </section>
        )}
      </div>
    </aside>
  );
}

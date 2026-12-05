import { useMemo } from "react";
import { Flame, Zap, Trophy, Target, Brain, Crown } from "lucide-react";
import { useStore } from "@/lib/store";
import { insights, liveStreak, todayXp } from "@/lib/learning";
import { Card, ProgressBar, Ring } from "@/components/ui";
import { Bot, SpeechBubble } from "@/components/Bot";
import { addDays, cx, dayKey } from "@/lib/util";

const BADGES = [
  { id: "first", label: "First lesson", test: (s: Stats) => s.lessons >= 1 },
  { id: "streak3", label: "3-day streak", test: (s: Stats) => s.best >= 3 },
  { id: "streak7", label: "Week streak", test: (s: Stats) => s.best >= 7 },
  { id: "streak30", label: "Month streak", test: (s: Stats) => s.best >= 30 },
  { id: "xp500", label: "500 XP", test: (s: Stats) => s.totalXp >= 500 },
  { id: "xp2000", label: "2,000 XP", test: (s: Stats) => s.totalXp >= 2000 },
  { id: "master5", label: "5 mastered", test: (s: Stats) => s.mastered >= 5 },
  { id: "master25", label: "25 mastered", test: (s: Stats) => s.mastered >= 25 },
  { id: "master100", label: "100 mastered", test: (s: Stats) => s.mastered >= 100 },
];

interface Stats {
  lessons: number;
  best: number;
  totalXp: number;
  mastered: number;
}

export function ProgressView() {
  const data = useStore((s) => s.data);
  const companion = data.settings.settings.companion;
  const streak = liveStreak(data.settings);
  const today = dayKey();
  const xpToday = todayXp(data.settings);
  const goalXp = data.settings.settings.dailyGoalXp || 30;

  const week = useMemo(() => {
    const days = [];
    for (let i = 6; i >= 0; i--) {
      const d = addDays(today, -i);
      days.push({ day: d, xp: data.settings.xp?.byDay?.[d] ?? data.model.learner.daily?.[d]?.xp ?? 0 });
    }
    return days;
  }, [data, today]);
  const max = Math.max(goalXp, ...week.map((d) => d.xp));

  const calendar = useMemo(() => {
    const cells = [];
    for (let i = 34; i >= 0; i--) {
      const d = addDays(today, -i);
      const xp = data.settings.xp?.byDay?.[d] ?? data.model.learner.daily?.[d]?.xp ?? 0;
      const log = data.model.learner.daily?.[d];
      const active = xp > 0 || (log?.answered ?? 0) > 0 || Number(log?.checks ?? 0) > 0;
      cells.push({ d, xp, active });
    }
    return cells;
  }, [data, today]);

  const stats = useMemo(() => {
    const daily = Object.values(data.model.learner.daily ?? {});
    const lessons = daily.reduce((s, d) => s + (d.lessons ?? 0), 0);
    const answered = daily.reduce((s, d) => s + (d.answered ?? 0), 0);
    const correct = daily.reduce((s, d) => s + (d.correct ?? 0), 0);
    const concepts = Object.values(data.model.concepts);
    const mastered = concepts.filter((c) => c.status === "mastered").length;
    return {
      lessons,
      answered,
      accuracy: answered ? correct / answered : 0,
      mastered,
      learning: concepts.filter((c) => c.status === "learning" || c.status === "shaky").length,
      total: concepts.length,
      totalXp: data.settings.xp?.total ?? 0,
      best: Math.max(data.settings.streak.best ?? 0, streak),
    };
  }, [data, streak]);

  const ranked = insights(data.model.learner);
  const modality = ranked.filter((i) => i.group === "modality").slice(0, 4);
  const best = modality[0];

  return (
    <div className="h-full overflow-y-auto glow-top">
      <div className="mx-auto w-full max-w-5xl px-6 pb-16 pt-6">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Card className="flex items-center gap-4 p-5">
            <Flame size={36} className={streak ? "text-flame" : "text-mute"} fill={streak ? "currentColor" : "none"} />
            <div>
              <div className="text-3xl font-extrabold tabular-nums">{streak}</div>
              <div className="text-sm text-mute">day streak · best {stats.best}</div>
            </div>
          </Card>
          <Card className="flex items-center gap-4 p-5">
            <Zap size={36} className="text-gold" fill="currentColor" />
            <div>
              <div className="text-3xl font-extrabold tabular-nums">{stats.totalXp.toLocaleString()}</div>
              <div className="text-sm text-mute">total XP</div>
            </div>
          </Card>
          <Card className="flex items-center gap-4 p-5">
            <Crown size={36} className="text-gold" />
            <div>
              <div className="text-3xl font-extrabold tabular-nums">{stats.mastered}</div>
              <div className="text-sm text-mute">concepts mastered</div>
            </div>
          </Card>
          <Card className="flex items-center gap-4 p-5">
            <Target size={36} className="text-good" />
            <div>
              <div className="text-3xl font-extrabold tabular-nums">{stats.answered ? `${Math.round(stats.accuracy * 100)}%` : "—"}</div>
              <div className="text-sm text-mute">accuracy · {stats.answered} answers</div>
            </div>
          </Card>
        </div>

        <div className="mt-4 grid gap-4 lg:grid-cols-[1.4fr_1fr]">
          <Card className="p-6">
            <div className="mb-5 flex items-center justify-between">
              <div className="font-bold">This week</div>
              <div className="text-sm text-dim">
                Today {xpToday}/{goalXp} XP
              </div>
            </div>
            <div className="flex items-end gap-3">
              {week.map((d) => {
                const h = max ? (d.xp / max) * 100 : 0;
                const label = new Date(`${d.day}T12:00:00`).toLocaleDateString(undefined, { weekday: "short" });
                return (
                  <div key={d.day} className="flex min-w-0 flex-1 flex-col items-center gap-2">
                    <div className="h-4 text-xs tabular-nums text-mute">{d.xp || ""}</div>
                    <div className="relative flex h-36 w-full items-end">
                      <div className="absolute inset-x-0 border-t border-dashed border-line" style={{ bottom: `${(goalXp / max) * 100}%` }} />
                      <div className={cx("w-full rounded-t-xl transition-all", d.xp >= goalXp ? "bg-gold" : "bg-accent", d.day === today && "ring-2 ring-white/30")} style={{ height: `${Math.max(h, d.xp ? 4 : 0)}%` }} />
                    </div>
                    <div className={cx("text-xs", d.day === today ? "font-bold text-ink" : "text-mute")}>{label}</div>
                  </div>
                );
              })}
            </div>
          </Card>
          <Card className="p-6">
            <div className="mb-4 font-bold">Last 5 weeks</div>
            <div className="grid grid-cols-7 gap-1.5">
              {calendar.map((c) => (
                <div
                  key={c.d}
                  title={`${c.d}: ${c.xp} XP`}
                  className={cx("aspect-square rounded-lg", c.d === today && "ring-2 ring-white/40", !c.active ? "bg-[#18181b]" : c.xp >= goalXp ? "bg-flame" : "bg-flame/45")}
                />
              ))}
            </div>
            <div className="mt-4 flex items-center gap-2 text-xs text-mute">
              <span className="h-3 w-3 rounded bg-[#18181b]" /> none <span className="h-3 w-3 rounded bg-flame/45" /> some <span className="h-3 w-3 rounded bg-flame" /> goal met
            </div>
          </Card>
        </div>

        <div className="mt-4 grid gap-4 lg:grid-cols-2">
          <Card className="p-6">
            <div className="mb-4 flex items-center gap-2 font-bold">
              <Brain size={18} className="text-accent-2" /> How you learn best
            </div>
            {modality.length ? (
              <>
                <div className="mb-5 flex items-start gap-3">
                  <Bot companion={companion} size={44} float={false} mood="happy" />
                  <SpeechBubble className="flex-1 text-sm">
                    <b>{best.label}</b> explanations work best for you so far ({Math.round(best.rate * 100)}% success). Lessons lean that way, and keep testing the others.
                  </SpeechBubble>
                </div>
                <div className="space-y-3">
                  {modality.map((m) => (
                    <div key={m.arm}>
                      <div className="mb-1 flex justify-between text-sm">
                        <span>{m.label}</span>
                        <span className="tabular-nums text-mute">
                          {Math.round(m.rate * 100)}% · {Math.round(m.n)} lessons
                        </span>
                      </div>
                      <ProgressBar value={m.rate} tone="accent" height={8} />
                    </div>
                  ))}
                </div>
              </>
            ) : (
              <div className="text-sm text-dim">After a few lessons, Teach Me shows which kinds of explanations actually work for you, measured from your answers, not guessed.</div>
            )}
          </Card>
          <Card className="p-6">
            <div className="mb-4 flex items-center gap-2 font-bold">
              <Trophy size={18} className="text-gold" /> Achievements
            </div>
            <div className="grid grid-cols-3 gap-3">
              {BADGES.map((b) => {
                const got = b.test(stats);
                return (
                  <div key={b.id} className={cx("flex flex-col items-center gap-2 rounded-2xl border p-3 text-center", got ? "border-gold/40 bg-gold/10" : "border-line-soft bg-card-2 opacity-50")}>
                    <Ring value={got ? 1 : 0} size={40} stroke={4} color="#ffc800">
                      <Trophy size={16} className={got ? "text-gold" : "text-mute"} />
                    </Ring>
                    <div className="text-xs font-semibold leading-tight">{b.label}</div>
                  </div>
                );
              })}
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}

import { Flame, Zap, CloudOff, Volume2, Square } from "lucide-react";
import { readScreen, useReading } from "@/lib/voice";
import { useStore } from "@/lib/store";
import { liveStreak, todayXp } from "@/lib/learning";
import { Ring } from "./ui";
import { cx } from "@/lib/util";

const TITLES: Record<string, string> = {
  learn: "Learn",
  review: "Review",
  chat: "Chat",
  knowledge: "Knowledge",
  progress: "Progress",
  bot: "My bot",
  settings: "Settings",
};

export function TopBar() {
  const view = useStore((s) => s.view);
  const setView = useStore((s) => s.setView);
  const settingsFile = useStore((s) => s.data.settings);
  const saveError = useStore((s) => s.saveError);
  const streak = liveStreak(settingsFile);
  const xp = todayXp(settingsFile);
  const goal = settingsFile.settings.dailyGoalXp || 30;
  const doneToday = settingsFile.streak.lastDay && streak > 0 && xp > 0;
  const reading = useReading((s) => s.id === "screen");

  return (
    <header className="drag flex h-[max(56px,var(--titlebar-h))] shrink-0 items-center gap-3 border-b border-line-soft pl-6 pr-[max(16px,var(--titlebar-right))]">
      <h1 className="min-w-0 truncate text-lg font-bold tracking-tight">{TITLES[view]}</h1>
      <div className="flex-1" />
      {saveError && (
        <span className="no-drag inline-flex items-center gap-1.5 rounded-full border border-bad/40 bg-bad/10 px-3 py-1 text-xs font-semibold text-bad" title={saveError}>
          <CloudOff size={14} /> Not saved, retrying
        </span>
      )}
      <button
        onClick={readScreen}
        className={cx("no-drag inline-flex items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-sm font-bold transition-colors", reading ? "bg-accent/15 text-accent-2" : "text-dim hover:bg-hover hover:text-ink")}
        title={reading ? "Stop reading (Alt+R)" : "Read this page aloud (Alt+R)"}
        aria-pressed={reading}
      >
        {reading ? <Square size={14} /> : <Volume2 size={17} />}
        <span className="max-md:hidden">{reading ? "Stop" : "Read aloud"}</span>
      </button>
      <button
        onClick={() => setView("progress")}
        data-tour="streak"
        className="no-drag inline-flex items-center gap-1.5 rounded-xl px-2.5 py-1.5 font-bold hover:bg-hover"
        title={streak ? `${streak} day streak${doneToday ? " (today done)" : " (learn today to keep it)"}` : "Start a streak today"}
      >
        <Flame size={20} className={cx(doneToday ? "text-flame" : "text-mute")} fill={doneToday ? "currentColor" : "none"} />
        <span className={cx("tabular-nums", doneToday ? "text-flame" : "text-mute")}>{streak}</span>
      </button>
      <button onClick={() => setView("progress")} className="no-drag inline-flex items-center gap-2 rounded-xl px-2.5 py-1.5 font-bold hover:bg-hover" title={`${xp} of ${goal} XP today`}>
        <Ring value={xp / goal} size={26} stroke={3.5} color={xp >= goal ? "#ffc800" : "#7c5cff"}>
          <Zap size={12} className={xp >= goal ? "text-gold" : "text-accent-2"} fill="currentColor" />
        </Ring>
        <span className="tabular-nums text-ink">
          {xp}
          <span className="text-mute">/{goal}</span>
        </span>
      </button>
    </header>
  );
}

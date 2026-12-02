import { useMemo } from "react";
import { RotateCcw, CalendarClock, Sparkles } from "lucide-react";
import { useStore } from "@/lib/store";
import { dueConcepts } from "@/lib/learning";
import { useLesson } from "@/features/lesson/state";
import { Bot, SpeechBubble } from "@/components/Bot";
import { Button, Card, Pill, ProgressBar } from "@/components/ui";
import { plural } from "@/lib/util";

function when(ts: number) {
  const days = Math.round((ts - Date.now()) / 86400000);
  if (days <= 0) return "today";
  if (days === 1) return "tomorrow";
  if (days < 7) return `in ${days} days`;
  if (days < 60) return `in ${Math.round(days / 7)} weeks`;
  return `in ${Math.round(days / 30)} months`;
}

export function ReviewView() {
  const model = useStore((s) => s.data.model);
  const companion = useStore((s) => s.data.settings.settings.companion);
  const startReview = useLesson((s) => s.startReview);
  const startLesson = useLesson((s) => s.startLesson);
  const due = useMemo(() => dueConcepts(model), [model]);
  const upcoming = useMemo(
    () =>
      Object.values(model.concepts)
        .filter((c) => c.srs && c.srs.due > Date.now() && c.evidence.length)
        .sort((a, b) => a.srs!.due - b.srs!.due)
        .slice(0, 12),
    [model],
  );
  const shaky = useMemo(() => Object.values(model.concepts).filter((c) => c.status === "shaky").sort((a, b) => a.mastery - b.mastery).slice(0, 8), [model]);

  return (
    <div className="h-full overflow-y-auto glow-top">
      <div className="mx-auto w-full max-w-[760px] px-6 pb-20 pt-8">
        <div className="flex items-start gap-4">
          <Bot companion={companion} size={72} mood={due.length ? "wow" : "happy"} />
          <SpeechBubble className="mt-2 flex-1">
            {due.length
              ? `${plural(due.length, "concept")} ${due.length === 1 ? "is" : "are"} about to slip. A quick review now locks ${due.length === 1 ? "it" : "them"} in for much longer.`
              : "You're all caught up. Reviews show up here right before you'd forget something."}
          </SpeechBubble>
        </div>

        <Card className="mt-8 p-6">
          <div className="flex flex-wrap items-center gap-4">
            <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-blue/15 text-blue">
              <RotateCcw size={28} />
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-xl font-extrabold">{due.length ? `${due.length} due` : "Nothing due"}</div>
              <div className="text-sm text-dim">One quick question per concept, about {Math.max(1, Math.ceil(Math.min(due.length, 12) * 0.5))} min.</div>
            </div>
            <Button variant="accent" size="lg" disabled={!due.length} onClick={() => startReview(due)}>
              Start review
            </Button>
          </div>
          {due.length > 0 && (
            <div className="mt-5 flex flex-wrap gap-2">
              {due.slice(0, 16).map((c) => (
                <Pill key={c.id}>{c.name}</Pill>
              ))}
              {due.length > 16 && <Pill>+{due.length - 16} more</Pill>}
            </div>
          )}
        </Card>

        {shaky.length > 0 && (
          <section className="mt-10">
            <h2 className="mb-3 flex items-center gap-2 text-lg font-bold">
              <Sparkles size={18} className="text-flame" /> Needs a refresh
            </h2>
            <div className="grid gap-3 sm:grid-cols-2">
              {shaky.map((c) => (
                <Card key={c.id} className="flex items-center gap-3 p-4" onClick={() => startLesson(c.id, c.goalIds[0], "practice")}>
                  <div className="min-w-0 flex-1">
                    <div className="font-semibold leading-snug break-words">{c.name}</div>
                    <ProgressBar value={c.mastery} tone="accent" height={6} className="mt-2" />
                  </div>
                  <span className="shrink-0 text-sm font-bold text-accent-2">Practice</span>
                </Card>
              ))}
            </div>
          </section>
        )}

        {upcoming.length > 0 && (
          <section className="mt-10">
            <h2 className="mb-3 flex items-center gap-2 text-lg font-bold">
              <CalendarClock size={18} className="text-mute" /> Coming up
            </h2>
            <div className="divide-y divide-line-soft overflow-hidden rounded-3xl border border-line bg-card">
              {upcoming.map((c) => (
                <div key={c.id} className="flex items-center gap-3 px-5 py-3">
                  <span className="min-w-0 flex-1 break-words">{c.name}</span>
                  <span className="shrink-0 text-sm text-mute">{when(c.srs!.due)}</span>
                </div>
              ))}
            </div>
          </section>
        )}
      </div>
    </div>
  );
}

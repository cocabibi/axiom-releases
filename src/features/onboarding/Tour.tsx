import { useEffect, useLayoutEffect, useState } from "react";
import { useStore, type View } from "@/lib/store";
import { Bot, SpeechBubble } from "@/components/Bot";
import { Button } from "@/components/ui";

interface Stop {
  target: string;
  view?: View;
  text: () => string;
}

const STOPS: Stop[] = [
  { target: "learn", view: "learn", text: () => "This is your path. Each lesson takes a few minutes, and every one is open. Start with the glowing one." },
  { target: "review", text: () => "Review brings ideas back right before you'd forget them. A couple of minutes a day keeps them for good." },
  { target: "chat", text: () => "Ask me anything here. Attach homework, or tap Talk to speak with me out loud." },
  { target: "bot", text: () => "Dress me up, give me a voice, and choose how I talk. It's all on the My bot page." },
  { target: "streak", text: () => "Hit your daily goal to grow your streak. Miss a day and it starts over, so keep it going." },
  { target: "settings", text: () => "Switch AI accounts, sync to your other computers, and make text bigger in Settings." },
];

/**
 * A short guided tour after first setup: the bot points at each part of the
 * app with a spotlight, like the first run of a game.
 */
export function Tour() {
  const companion = useStore((s) => s.data.settings.settings.companion);
  const mutate = useStore((s) => s.mutate);
  const setView = useStore((s) => s.setView);
  const [i, setI] = useState(0);
  const [rect, setRect] = useState<DOMRect | null>(null);
  const stop = STOPS[i];

  const done = () => {
    mutate(["settings"], (d) => void (d.settings.settings.toured = true));
    setView("learn");
    // Open the New goal dialog with what they said they want to learn.
    try {
      const first = sessionStorage.getItem("axiom.firstGoal");
      sessionStorage.removeItem("axiom.firstGoal");
      if (first && !Object.keys(useStore.getState().data.model.goals).length) useStore.getState().set({ newGoalDraft: first });
    } catch {
      /* ignore */
    }
  };

  useEffect(() => {
    if (stop.view) setView(stop.view);
  }, [i]); // eslint-disable-line react-hooks/exhaustive-deps

  useLayoutEffect(() => {
    const measure = () => {
      const el = document.querySelector(`[data-tour="${stop.target}"]`);
      setRect(el ? el.getBoundingClientRect() : null);
    };
    measure();
    const t = setTimeout(measure, 120);
    window.addEventListener("resize", measure);
    return () => {
      clearTimeout(t);
      window.removeEventListener("resize", measure);
    };
  }, [i, stop.target]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") done();
      if (e.key === "Enter" || e.key === "ArrowRight") i < STOPS.length - 1 ? setI(i + 1) : done();
      if (e.key === "ArrowLeft" && i > 0) setI(i - 1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }); // eslint-disable-line react-hooks/exhaustive-deps

  const pad = 6;
  const spot = rect ? { left: rect.left - pad, top: rect.top - pad, width: rect.width + pad * 2, height: rect.height + pad * 2 } : null;
  // Put the bubble beside the spotlight, inside the window.
  const W = 360;
  // Right of the target when it fits, otherwise to its left (the streak sits at the top right).
  const right = spot ? spot.left + spot.width + 18 : 0;
  const left = !spot ? window.innerWidth / 2 - W / 2 : right + W <= window.innerWidth - 16 ? right : Math.max(16, spot.left - W - 18);
  const top = spot ? Math.max(16, Math.min(window.innerHeight - 240, spot.top + spot.height / 2 - 40)) : window.innerHeight / 2 - 100;

  return (
    <div className="fixed inset-0 z-[60]" role="dialog" aria-modal="true" aria-label="Quick tour">
      {spot ? (
        <div
          className="pointer-events-none absolute rounded-2xl ring-2 ring-accent transition-all duration-300"
          style={{ ...spot, boxShadow: "0 0 0 9999px rgb(0 0 0 / 0.72)" }}
        />
      ) : (
        <div className="absolute inset-0 bg-black/70" />
      )}
      <div className="absolute flex items-start gap-3 animate-pop" style={{ left, top, width: W }} key={i}>
        <Bot companion={companion} size={64} mood={i === 0 ? "happy" : "talk"} float={false} />
        <div className="min-w-0 flex-1">
          <SpeechBubble>{stop.text()}</SpeechBubble>
          <div className="mt-3 flex items-center gap-2">
            <Button size="sm" variant="primary" onClick={() => (i < STOPS.length - 1 ? setI(i + 1) : done())}>
              {i < STOPS.length - 1 ? "Next" : "Start learning"}
            </Button>
            {i > 0 && (
              <Button size="sm" variant="ghost" onClick={() => setI(i - 1)}>
                Back
              </Button>
            )}
            <span className="ml-auto text-xs text-mute">
              {i + 1} / {STOPS.length}
            </span>
          </div>
          {i < STOPS.length - 1 && (
            <button onClick={done} className="mt-2 text-xs font-semibold text-mute hover:text-ink">
              Skip the tour
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

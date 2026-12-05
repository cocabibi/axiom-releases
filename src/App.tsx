import { lazy, Suspense, useEffect } from "react";
import { AlertTriangle, RefreshCw } from "lucide-react";
import { useStore } from "./lib/store";
import { Sidebar } from "./components/Sidebar";
import { TopBar } from "./components/TopBar";
import { Toasts } from "./components/Toasts";
import { Button, Spinner } from "./components/ui";
import { Logo } from "./components/Logo";
import { useLesson } from "./features/lesson/state";
import { LearnView } from "./features/learn/LearnView";
import { useSync } from "./lib/sync";
import { useInbox } from "./lib/inbox";
import { cx } from "./lib/util";
import { hideBoot } from "./lib/boot";

const LessonPlayer = lazy(() => import("./features/lesson/LessonPlayer").then((m) => ({ default: m.LessonPlayer })));
const ChatView = lazy(() => import("./features/chat/ChatView").then((m) => ({ default: m.ChatView })));
const KnowledgeView = lazy(() => import("./features/knowledge/KnowledgeView").then((m) => ({ default: m.KnowledgeView })));
const ReviewView = lazy(() => import("./features/review/ReviewView").then((m) => ({ default: m.ReviewView })));
const ProgressView = lazy(() => import("./features/progress/ProgressView").then((m) => ({ default: m.ProgressView })));
const BotView = lazy(() => import("./features/bot/BotView").then((m) => ({ default: m.BotView })));
const SettingsView = lazy(() => import("./features/settings/SettingsView").then((m) => ({ default: m.SettingsView })));
const Onboarding = lazy(() => import("./features/onboarding/Onboarding").then((m) => ({ default: m.Onboarding })));
const Tour = lazy(() => import("./features/onboarding/Tour").then((m) => ({ default: m.Tour })));
const CalculatorPanel = lazy(() => import("./features/calculator/CalculatorPanel").then((m) => ({ default: m.CalculatorPanel })));

function Loading() {
  return (
    <div className="flex h-full items-center justify-center text-mute">
      <Spinner size={22} />
    </div>
  );
}

export function App() {
  const ready = useStore((s) => s.ready);
  const loadError = useStore((s) => s.loadError);
  const load = useStore((s) => s.load);
  const view = useStore((s) => s.view);
  const onboarded = useStore((s) => s.data.settings.settings.onboarded);
  const toured = useStore((s) => s.data.settings.settings.toured !== false);
  const reduced = useStore((s) => s.data.settings.settings.reducedMotion);
  const textScale = useStore((s) => Number(s.data.settings.settings.textScale) || 1);
  const highContrast = useStore((s) => !!s.data.settings.settings.highContrast);
  const calcOpen = useStore((s) => s.calcOpen);
  const run = useLesson((s) => s.run);

  useEffect(() => {
    void load();
  }, [load]);
  useEffect(() => {
    document.documentElement.classList.toggle("reduce-motion", !!reduced);
    void import("./components/bot3d/engine").then((m) => m.setReducedMotion(!!reduced)).catch(() => {});
  }, [reduced]);
  useEffect(() => {
    document.documentElement.classList.toggle("hc", highContrast);
    // Zoom scales everything (text, spacing, buttons) so nothing gets cut off.
    (document.body.style as CSSStyleDeclaration & { zoom: string }).zoom = textScale === 1 ? "" : String(textScale);
  }, [textScale, highContrast]);
  useSync(ready);
  useInbox(ready);
  useEffect(() => {
    if (ready) void import("./lib/voice").then((m) => m.checkVoice());
  }, [ready]);
  // Shortcuts that work everywhere: Alt+R reads the screen aloud, Alt+C opens the
  // calculator, Ctrl+, opens Settings.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat) return;
      const k = e.key.toLowerCase();
      if (e.altKey && !e.ctrlKey && !e.metaKey && k === "r") {
        e.preventDefault();
        void import("./lib/voice").then((m) => m.readScreen());
      } else if (e.altKey && !e.ctrlKey && !e.metaKey && k === "c") {
        e.preventDefault();
        const st = useStore.getState();
        st.set({ calcOpen: !st.calcOpen });
      } else if ((e.ctrlKey || e.metaKey) && e.key === "," && !useLesson.getState().run) {
        e.preventDefault();
        useStore.getState().setView("settings");
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  useEffect(() => {
    if (ready || loadError) hideBoot();
  }, [ready, loadError]);

  if (loadError)
    return (
      <div className="flex h-full flex-col items-center justify-center gap-4 p-8 text-center">
        <AlertTriangle className="text-bad" size={36} />
        <div className="text-xl font-bold">Teach Me couldn't load your data</div>
        <div className="max-w-md text-dim">{loadError}</div>
        <Button variant="primary" onClick={() => void load()}>
          <RefreshCw size={16} /> Try again
        </Button>
      </div>
    );
  if (!ready) return null; // the startup animation in index.html is showing

  if (!onboarded)
    return (
      <Suspense fallback={<Loading />}>
        <Onboarding />
        <Toasts />
      </Suspense>
    );

  return (
    <div className="flex h-full min-h-0">
      <div className="flex min-h-0 min-w-0 flex-1" inert={!!run}>
      <Sidebar />
      <main className="relative flex min-w-0 flex-1 flex-col">
        <TopBar />
        <div className={cx("flex min-h-0 flex-1")}>
          {calcOpen && !run && (
            <Suspense fallback={null}>
              <CalculatorPanel />
            </Suspense>
          )}
          <div className="relative min-h-0 min-w-0 flex-1 overflow-hidden" data-read-root>
            <Suspense fallback={<Loading />}>
              {view === "learn" && <LearnView />}
              {view === "review" && <ReviewView />}
              {view === "chat" && <ChatView />}
              {view === "knowledge" && <KnowledgeView />}
              {view === "progress" && <ProgressView />}
              {view === "bot" && <BotView />}
              {view === "settings" && <SettingsView />}
            </Suspense>
          </div>
        </div>
      </main>
      </div>
      {run && (
        <Suspense fallback={<div className="fixed inset-0 z-40 bg-black" />}>
          <LessonPlayer key={run.id} />
        </Suspense>
      )}
      {!toured && !run && (
        <Suspense fallback={null}>
          <Tour />
        </Suspense>
      )}
      <Toasts />
    </div>
  );
}

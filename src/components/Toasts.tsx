import { X } from "lucide-react";
import { useStore } from "@/lib/store";
import { cx } from "@/lib/util";

export function Toasts() {
  const toasts = useStore((s) => s.toasts);
  const dismiss = useStore((s) => s.dismissToast);
  if (!toasts.length) return null;
  return (
    <div className="pointer-events-none fixed bottom-5 left-1/2 z-[70] flex w-[min(92vw,440px)] -translate-x-1/2 flex-col gap-2">
      {toasts.map((t) => (
        <div
          key={t.id}
          role="status"
          className={cx(
            "pointer-events-auto flex items-start gap-3 rounded-2xl border px-4 py-3 text-sm shadow-2xl animate-rise",
            t.tone === "bad" ? "border-bad/40 bg-[#1d0b0b]" : t.tone === "good" ? "border-good/40 bg-[#0d1a06]" : "border-line bg-card-2",
          )}
        >
          <div className="min-w-0 flex-1 break-words leading-snug">{t.text}</div>
          {t.action && (
            <button
              className="shrink-0 font-bold text-accent-2 hover:underline"
              onClick={() => {
                t.action!.run();
                dismiss(t.id);
              }}
            >
              {t.action.label}
            </button>
          )}
          <button className="shrink-0 text-mute hover:text-ink" onClick={() => dismiss(t.id)} aria-label="Dismiss">
            <X size={16} />
          </button>
        </div>
      ))}
    </div>
  );
}

import { useEffect, useRef, useState } from "react";
import { Paperclip, X, FileText, Sparkles, Compass, Play } from "lucide-react";
import { Bot } from "@/components/Bot";
import { Button, Modal, inputCls } from "@/components/ui";
import { useStore } from "@/lib/store";
import { createGoal, continueMapping, type MapProgress } from "@/lib/goals";
import { errorText, hasModel, isAbort } from "@/lib/ai";
import { attach, FILE_ACCEPT, isAttachable } from "@/lib/attachments";
import type { Attachment } from "@shared/types";
import { useLesson } from "@/features/lesson/state";

const IDEAS = ["Ace AP Calculus BC", "Understand how neural networks learn", "Learn Python from zero", "Get good at chess openings", "Pass the SAT math section", "Understand rocket propulsion"];

export function NewGoalDialog({ open, onClose, initial = "", onCreated }: { open: boolean; onClose: () => void; initial?: string; onCreated?: (id: string) => void }) {
  const companion = useStore((s) => s.data.settings.settings.companion);
  const setView = useStore((s) => s.setView);
  const set = useStore((s) => s.set);
  const [text, setText] = useState(initial);
  const [files, setFiles] = useState<Attachment[]>([]);
  const [reading, setReading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<MapProgress | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** The goal that was just built: ask where to start before closing. */
  const [built, setBuilt] = useState<{ id: string; title: string; count: number } | null>(null);
  const ac = useRef<AbortController | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setText(initial);
      setError(null);
      setProgress(null);
      setBuilt(null);
    }
  }, [open, initial]);

  const close = () => {
    ac.current?.abort();
    setBusy(false);
    setFiles([]);
    onClose();
  };

  const addFiles = async (list: FileList | File[]) => {
    setReading(true);
    try {
      for (const f of Array.from(list).filter(isAttachable)) {
        const added = await attach(f);
        setFiles((prev) => [...prev, ...added]);
      }
    } catch (e) {
      setError(errorText(e));
    } finally {
      setReading(false);
    }
  };

  const go = async () => {
    if (!text.trim() || busy) return;
    if (!hasModel()) {
      setError("Connect a model first (Settings → Model).");
      return;
    }
    setBusy(true);
    setError(null);
    ac.current = new AbortController();
    try {
      const context = files
        .filter((f) => f.text)
        .map((f) => `[${f.name}]\n${f.text}`)
        .join("\n\n");
      const id = await createGoal(text, context, ac.current.signal, setProgress);
      set({ goalId: id });
      onCreated?.(id);
      setView("learn");
      const g = useStore.getState().data.model.goals[id];
      if (g?.remaining?.length) void continueMapping(id);
      setBusy(false);
      setFiles([]);
      setBuilt({ id, title: g?.title ?? text.trim(), count: g?.conceptIds.length ?? 0 });
    } catch (e) {
      if (!isAbort(e)) setError(errorText(e));
      setBusy(false);
    }
  };

  // What they told Teach Me during setup decides which start is suggested.
  const level = (() => {
    try {
      return sessionStorage.getItem("axiom.firstLevel");
    } catch {
      return null;
    }
  })();
  const beginner = level === "new";
  const begin = (check: boolean) => {
    const id = built?.id;
    try {
      sessionStorage.removeItem("axiom.firstLevel");
    } catch {
      /* ignore */
    }
    setBuilt(null);
    onClose();
    if (id && check) useLesson.getState().startPlacement(id);
  };

  return (
    <Modal open={open} onClose={built ? () => begin(false) : close} title={busy || built ? null : "New goal"} dismissable={!busy}>
      {built ? (
        <div className="flex flex-col items-center py-2 text-center">
          <Bot companion={companion} mood="happy" size={84} />
          <div className="mt-4 text-xl font-bold">Your path is ready</div>
          <div className="mt-1 text-sm text-dim">
            {built.title}: {built.count} lessons, starting from the very first idea.
          </div>
          <p className="mt-4 max-w-sm text-[15px] text-dim">Know some of it already? A 2-minute level check skips everything you know, so you start exactly where you need to.</p>
          <div className="mt-6 flex w-full flex-col gap-2">
            <Button variant={beginner ? "soft" : "primary"} size="lg" block onClick={() => begin(true)}>
              <Compass size={18} /> Find my level (2 min)
            </Button>
            <Button variant={beginner ? "primary" : "soft"} size="lg" block onClick={() => begin(false)}>
              <Play size={18} /> Start from the beginning
            </Button>
          </div>
        </div>
      ) : busy ? (
        <div className="flex flex-col items-center py-6 text-center">
          <Bot companion={companion} mood="think" size={84} />
          <div className="mt-4 text-lg font-bold">{progress?.title || "Building your path"}</div>
          <div className="mt-1 text-sm text-dim">{progress?.names.length ? `${progress.names.length} concepts so far` : "Figuring out what you need to learn…"}</div>
          <div className="mt-5 flex max-h-56 w-full flex-col gap-1.5 overflow-hidden text-left">
            {(progress?.names ?? []).slice(-7).map((n, i, arr) => (
              <div key={`${n}${i}`} className="flex items-center gap-2 rounded-xl bg-card-2 px-3 py-2 text-sm animate-rise" style={{ opacity: 0.4 + (0.6 * (i + 1)) / arr.length }}>
                <Sparkles size={14} className="shrink-0 text-accent-2" />
                <span className="min-w-0 break-words">{n}</span>
              </div>
            ))}
          </div>
          <Button variant="ghost" className="mt-5" onClick={close}>
            Cancel
          </Button>
        </div>
      ) : (
        <div className="space-y-4">
          <p className="text-dim">Say it however you like. A class, an exam, a skill, a big dream. Attach notes or a worksheet and the path will follow them.</p>
          <textarea
            className={`${inputCls} min-h-[96px] resize-none`}
            placeholder="I want to…"
            value={text}
            maxLength={2000}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                void go();
              }
            }}
            onPaste={(e) => {
              if (e.clipboardData.files.length) {
                e.preventDefault();
                void addFiles(e.clipboardData.files);
              }
            }}
          />
          {!text && (
            <div className="flex flex-wrap gap-2">
              {IDEAS.map((i) => (
                <button key={i} onClick={() => setText(i)} className="rounded-full border border-line px-3 py-1.5 text-sm text-dim hover:border-accent/50 hover:text-ink">
                  {i}
                </button>
              ))}
            </div>
          )}
          {files.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {files.map((f) => (
                <span key={f.id} className="inline-flex max-w-full items-center gap-2 rounded-xl border border-line bg-card-2 px-3 py-1.5 text-sm">
                  <FileText size={14} className="shrink-0 text-mute" />
                  <span className="min-w-0 truncate">{f.name}</span>
                  <button aria-label={`Remove ${f.name}`} onClick={() => setFiles(files.filter((x) => x.id !== f.id))} className="text-mute hover:text-ink">
                    <X size={14} />
                  </button>
                </span>
              ))}
            </div>
          )}
          {error && <div className="rounded-2xl border border-bad/40 bg-bad/10 px-4 py-3 text-sm text-bad">{error}</div>}
          <div className="flex items-center gap-2 pt-1">
            <input ref={fileRef} type="file" multiple accept={FILE_ACCEPT} className="hidden" onChange={(e) => e.target.files && void addFiles(e.target.files)} />
            <Button variant="ghost" onClick={() => fileRef.current?.click()} disabled={reading}>
              <Paperclip size={16} /> {reading ? "Reading…" : "Attach notes"}
            </Button>
            <div className="flex-1" />
            <Button variant="primary" size="lg" onClick={() => void go()} disabled={!text.trim() || reading}>
              Build my path
            </Button>
          </div>
        </div>
      )}
    </Modal>
  );
}

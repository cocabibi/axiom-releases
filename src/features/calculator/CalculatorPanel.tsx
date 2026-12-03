import { useEffect, useRef, useState } from "react";
import { X, Delete } from "lucide-react";
import { compile, formatNumber } from "@shared/mathexpr";
import { useStore } from "@/lib/store";
import { IconButton, Segmented } from "@/components/ui";
import { cx } from "@/lib/util";

type Mode = "sci" | "ti84";

const KEYS: Array<{ k: string; label?: string; insert?: string; tone?: "op" | "fn" | "eq" | "clr" }> = [
  { k: "sin", insert: "sin(", tone: "fn" },
  { k: "cos", insert: "cos(", tone: "fn" },
  { k: "tan", insert: "tan(", tone: "fn" },
  { k: "ln", insert: "ln(", tone: "fn" },
  { k: "log", insert: "log(", tone: "fn" },
  { k: "√", insert: "sqrt(", tone: "fn" },
  { k: "x²", insert: "^2", tone: "fn" },
  { k: "^", insert: "^", tone: "fn" },
  { k: "(", tone: "fn" },
  { k: ")", tone: "fn" },
  { k: "π", insert: "π", tone: "fn" },
  { k: "e", tone: "fn" },
  { k: "7" },
  { k: "8" },
  { k: "9" },
  { k: "÷", insert: "/", tone: "op" },
  { k: "4" },
  { k: "5" },
  { k: "6" },
  { k: "×", insert: "*", tone: "op" },
  { k: "1" },
  { k: "2" },
  { k: "3" },
  { k: "−", insert: "-", tone: "op" },
  { k: "0" },
  { k: "." },
  { k: "ans", label: "Ans", insert: "ans", tone: "fn" },
  { k: "+", tone: "op" },
];

function Scientific() {
  const [expr, setExpr] = useState("");
  const [history, setHistory] = useState<Array<{ expr: string; value: string }>>(() => {
    try {
      return JSON.parse(localStorage.getItem("axiom.calc") || "[]");
    } catch {
      return [];
    }
  });
  const [deg, setDeg] = useState(() => localStorage.getItem("axiom.calc.deg") === "1");
  const ans = useRef(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    try {
      localStorage.setItem("axiom.calc", JSON.stringify(history.slice(-30)));
      localStorage.setItem("axiom.calc.deg", deg ? "1" : "0");
    } catch {
      /* ignore */
    }
  }, [history, deg]);

  let preview = "";
  let error = "";
  if (expr.trim()) {
    try {
      const v = compile(expr, ["ans"], { degrees: deg })({ ans: ans.current });
      preview = formatNumber(v);
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    }
  }

  const evaluate = () => {
    if (!expr.trim() || error) return;
    try {
      const v = compile(expr, ["ans"], { degrees: deg })({ ans: ans.current });
      ans.current = v;
      setHistory((h) => [...h, { expr, value: formatNumber(v) }].slice(-30));
      setExpr("");
    } catch {
      /* shown as error */
    }
  };

  const press = (s: string) => {
    const el = inputRef.current;
    if (!el) return setExpr((x) => x + s);
    const a = el.selectionStart ?? expr.length;
    const b = el.selectionEnd ?? expr.length;
    const next = expr.slice(0, a) + s + expr.slice(b);
    setExpr(next);
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(a + s.length, a + s.length);
    });
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="min-h-0 flex-1 space-y-2 overflow-y-auto px-4 py-3 text-right">
        {history.map((h, i) => (
          <button key={i} onClick={() => press(h.value)} className="block w-full rounded-lg px-2 py-1 text-right hover:bg-hover" title="Insert result">
            <div className="break-all font-mono text-xs text-mute">{h.expr}</div>
            <div className="break-all font-mono text-lg">= {h.value}</div>
          </button>
        ))}
      </div>
      <div className="border-t border-line-soft px-4 py-3">
        <input
          ref={inputRef}
          className="w-full bg-transparent text-right font-mono text-2xl outline-none placeholder:text-mute"
          placeholder="0"
          value={expr}
          onChange={(e) => setExpr(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") evaluate();
            if (e.key === "Escape") setExpr("");
          }}
          aria-label="Expression"
          spellCheck={false}
          autoFocus
        />
        <div className={cx("h-5 truncate text-right font-mono text-sm", error ? "text-mute" : "text-accent-2")}>{error ? "" : preview && `= ${preview}`}</div>
      </div>
      <div className="grid grid-cols-4 gap-1.5 p-3">
        <button onClick={() => setDeg(!deg)} className="col-span-1 h-10 rounded-xl border border-line text-xs font-bold text-dim hover:bg-hover">
          {deg ? "DEG" : "RAD"}
        </button>
        <button onClick={() => setExpr("")} className="h-10 rounded-xl bg-bad/15 text-sm font-bold text-bad hover:bg-bad/25">
          AC
        </button>
        <button onClick={() => setExpr((x) => x.slice(0, -1))} className="flex h-10 items-center justify-center rounded-xl border border-line text-dim hover:bg-hover" aria-label="Backspace">
          <Delete size={16} />
        </button>
        <button onClick={() => setHistory([])} className="h-10 rounded-xl border border-line text-xs font-bold text-dim hover:bg-hover">
          CLR
        </button>
        {KEYS.map((k) => (
          <button
            key={k.k}
            onClick={() => press(k.insert ?? k.k)}
            className={cx(
              "h-11 rounded-xl font-semibold transition-colors",
              k.tone === "op" ? "bg-accent/20 text-accent-2 hover:bg-accent/30" : k.tone === "fn" ? "bg-card-2 text-[13px] text-dim hover:bg-hover hover:text-ink" : "bg-elev text-lg hover:bg-hover",
            )}
          >
            {k.label ?? k.k}
          </button>
        ))}
        <button onClick={evaluate} className="col-span-4 h-12 rounded-xl bg-ink text-lg font-bold text-black hover:bg-white">
          =
        </button>
      </div>
    </div>
  );
}

export function CalculatorPanel() {
  const set = useStore((s) => s.set);
  const [mode, setMode] = useState<Mode>(() => (localStorage.getItem("axiom.calc.mode") as Mode) || "sci");
  useEffect(() => {
    try {
      localStorage.setItem("axiom.calc.mode", mode);
    } catch {
      /* ignore */
    }
  }, [mode]);
  return (
    <aside data-calc className={cx("flex shrink-0 flex-col border-r border-line-soft bg-side animate-fade", mode === "ti84" ? "w-[380px]" : "w-[320px]")}>
      <div className="flex items-center gap-2 border-b border-line-soft px-3 py-2">
        <Segmented
          value={mode}
          onChange={setMode}
          options={[
            { value: "sci", label: "Scientific" },
            { value: "ti84", label: "TI-84" },
          ]}
        />
        <div className="flex-1" />
        <IconButton label="Close calculator" onClick={() => set({ calcOpen: false })}>
          <X size={17} />
        </IconButton>
      </div>
      {mode === "sci" ? (
        <Scientific />
      ) : (
        <div className="flex min-h-0 flex-1 flex-col">
          <iframe src="/ti84/index.html" title="TI-84 Plus CE" className="min-h-0 w-full flex-1 bg-[#111]" />
          <div className="border-t border-line-soft px-4 py-2 text-xs leading-snug text-mute">Uses your own TI-84 Plus CE ROM. It's kept on this computer and synced with your other devices.</div>
        </div>
      )}
    </aside>
  );
}

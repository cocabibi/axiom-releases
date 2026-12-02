export const uid = (prefix: string) => {
  const b = new Uint8Array(8);
  crypto.getRandomValues(b);
  return `${prefix}_${Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("")}`;
};

/** Local calendar day as YYYY-MM-DD. */
export function dayKey(d: Date | number = new Date()): string {
  const x = typeof d === "number" ? new Date(d) : d;
  return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}-${String(x.getDate()).padStart(2, "0")}`;
}

export function addDays(day: string, n: number): string {
  const [y, m, d] = day.split("-").map(Number);
  const x = new Date(y, m - 1, d);
  x.setDate(x.getDate() + n);
  return dayKey(x);
}

export function clamp(v: number, lo = 0, hi = 1) {
  return Math.max(lo, Math.min(hi, v));
}

export function shuffle<T>(arr: T[]): T[] {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export function timeAgo(ts: number): string {
  const s = Math.round((Date.now() - ts) / 1000);
  if (s < 60) return "just now";
  const m = Math.round(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h}h ago`;
  const d = Math.round(h / 24);
  if (d < 7) return `${d}d ago`;
  return new Date(ts).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

export function plural(n: number, word: string, many = `${word}s`) {
  return `${n} ${n === 1 ? word : many}`;
}

export const cx = (...c: Array<string | false | null | undefined>) => c.filter(Boolean).join(" ");

/** Strip the 1.x hidden control block and other machine text from a message. */
export function cleanMessage(text: string): string {
  return text
    .replace(/<axiom>[\s\S]*?(<\/axiom>|$)/g, "")
    .replace(/<remember>[\s\S]*?(<\/remember>|$)/gi, "")
    .trim();
}

const TEX_SYMBOLS: Record<string, string> = {
  times: "×",
  div: "÷",
  cdot: "·",
  pi: "π",
  le: "≤",
  leq: "≤",
  ge: "≥",
  geq: "≥",
  neq: "≠",
  ne: "≠",
  sqrt: "√",
  infty: "∞",
  theta: "θ",
  pm: "±",
  to: "→",
  rightarrow: "→",
  Rightarrow: "⇒",
};

/** A plain-text reading of a short markdown/LaTeX string, for labels. */
export function plainText(s: string): string {
  return s
    .replace(/\$+/g, "")
    .replace(/\\[dt]?frac\{([^{}]*)\}\{([^{}]*)\}/g, "$1/$2")
    .replace(/\\([a-zA-Z]+)/g, (_m, name: string) => TEX_SYMBOLS[name] ?? "")
    .replace(/[{}*_`]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function debounce<T extends (...a: any[]) => void>(fn: T, ms: number) {
  let t: ReturnType<typeof setTimeout> | null = null;
  const d = (...args: Parameters<T>) => {
    if (t) clearTimeout(t);
    t = setTimeout(() => {
      t = null;
      fn(...args);
    }, ms);
  };
  d.flush = (...args: Parameters<T>) => {
    if (t) clearTimeout(t);
    t = null;
    fn(...args);
  };
  d.pending = () => t !== null;
  return d;
}

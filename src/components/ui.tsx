import { forwardRef, useEffect, useId, useRef, type ButtonHTMLAttributes, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { cx } from "@/lib/util";

type Variant = "primary" | "accent" | "good" | "bad" | "gold" | "soft" | "ghost" | "outline";
type Size = "sm" | "md" | "lg" | "xl";

const VARIANTS: Record<Variant, string> = {
  primary: "btn3d bg-ink text-black border-[#9d9da5] font-bold",
  accent: "btn3d bg-accent text-white border-[#5a3fd6] font-bold",
  good: "btn3d bg-good text-black border-good-lip font-bold",
  bad: "btn3d bg-bad text-white border-bad-lip font-bold",
  gold: "btn3d bg-gold text-black border-gold-lip font-bold",
  soft: "btn3d bg-card-2 text-ink border-[#0b0b0c] border-x border-t border-x-line border-t-line font-semibold",
  outline: "border border-line text-ink hover:bg-hover font-semibold",
  ghost: "text-dim hover:text-ink hover:bg-hover font-medium",
};
const SIZES: Record<Size, string> = {
  sm: "h-8 px-3 text-[13px] rounded-xl gap-1.5",
  md: "h-10 px-4 text-sm rounded-2xl gap-2",
  lg: "h-12 px-6 text-[15px] rounded-2xl gap-2 tracking-wide",
  xl: "h-14 px-8 text-base rounded-2xl gap-2 tracking-wide uppercase",
};

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: Size;
  block?: boolean;
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button({ variant = "soft", size = "md", block, className, ...rest }, ref) {
  return (
    <button
      ref={ref}
      className={cx(
        "inline-flex select-none items-center justify-center whitespace-nowrap transition-colors disabled:opacity-40 disabled:saturate-50",
        VARIANTS[variant],
        SIZES[size],
        block && "w-full",
        className,
      )}
      {...rest}
    />
  );
});

export function IconButton({ label, className, children, active, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { label: string; active?: boolean }) {
  return (
    <button
      aria-label={label}
      title={label}
      className={cx(
        "inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-dim transition-colors hover:bg-hover hover:text-ink disabled:opacity-40",
        active && "bg-hover text-ink",
        className,
      )}
      {...rest}
    >
      {children}
    </button>
  );
}

export function Card({ className, children, onClick }: { className?: string; children: ReactNode; onClick?: () => void }) {
  return (
    <div onClick={onClick} className={cx("rounded-3xl border border-line bg-card", onClick && "cursor-pointer transition-colors hover:bg-card-2", className)}>
      {children}
    </div>
  );
}

export function ProgressBar({ value, className, tone = "good", height = 14 }: { value: number; className?: string; tone?: "good" | "accent" | "gold"; height?: number }) {
  const color = tone === "good" ? "bg-good" : tone === "gold" ? "bg-gold" : "bg-accent";
  const v = Math.max(0, Math.min(1, value));
  return (
    <div className={cx("relative w-full overflow-hidden rounded-full bg-[#1f1f23]", className)} style={{ height }}>
      <div className={cx("absolute inset-y-0 left-0 rounded-full transition-[width] duration-500 ease-out", color)} style={{ width: `${v * 100}%` }}>
        <div className="absolute inset-x-2 top-[3px] h-[3px] rounded-full bg-white/30" style={{ display: height >= 12 && v > 0.04 ? "block" : "none" }} />
      </div>
    </div>
  );
}

export function Ring({ value, size = 44, stroke = 5, color = "#58cc02", track = "#232327", children }: { value: number; size?: number; stroke?: number; color?: string; track?: string; children?: ReactNode }) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const v = Math.max(0, Math.min(1, value));
  return (
    <div className="relative inline-flex shrink-0 items-center justify-center" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={track} strokeWidth={stroke} />
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={color} strokeWidth={stroke} strokeLinecap="round" strokeDasharray={c} strokeDashoffset={c * (1 - v)} style={{ transition: "stroke-dashoffset 0.6s ease" }} />
      </svg>
      {children && <div className="absolute inset-0 flex items-center justify-center">{children}</div>}
    </div>
  );
}

export function Modal({
  open,
  onClose,
  title,
  children,
  footer,
  wide,
  dismissable = true,
}: {
  open: boolean;
  onClose: () => void;
  title?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  wide?: boolean;
  dismissable?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const titleId = useId();
  useEffect(() => {
    if (!open) return;
    const prev = document.activeElement as HTMLElement | null;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && dismissable) onClose();
    };
    window.addEventListener("keydown", onKey);
    setTimeout(() => ref.current?.querySelector<HTMLElement>("input,textarea,button[data-autofocus]")?.focus(), 30);
    return () => {
      window.removeEventListener("keydown", onKey);
      prev?.focus?.();
    };
  }, [open, onClose, dismissable]);
  if (!open) return null;
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 animate-fade">
      <div className="absolute inset-0 bg-black/75 backdrop-blur-sm" onClick={() => dismissable && onClose()} />
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-labelledby={title ? titleId : undefined}
        className={cx("relative flex max-h-[calc(100vh-2rem)] w-full flex-col overflow-hidden rounded-3xl border border-line bg-card shadow-2xl animate-pop", wide ? "max-w-3xl" : "max-w-lg")}
      >
        {(title || dismissable) && (
          <div className="flex shrink-0 items-start gap-3 px-6 pt-5 pb-2">
            <div id={titleId} className="min-w-0 flex-1 text-lg font-bold leading-snug">
              {title}
            </div>
            {dismissable && (
              <IconButton label="Close" onClick={onClose} className="-mr-2 -mt-1">
                <X size={18} />
              </IconButton>
            )}
          </div>
        )}
        <div className="min-h-0 flex-1 overflow-y-auto px-6 pb-5">{children}</div>
        {footer && <div className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-line-soft px-6 py-4">{footer}</div>}
      </div>
    </div>,
    document.body,
  );
}

export function Switch({ checked, onChange, label, disabled }: { checked: boolean; onChange: (v: boolean) => void; label?: string; disabled?: boolean }) {
  return (
    <button
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cx("relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors disabled:opacity-40", checked ? "bg-accent" : "bg-[#2a2a2f]")}
    >
      <span className={cx("inline-block h-5 w-5 rounded-full bg-white shadow transition-transform", checked ? "translate-x-[22px]" : "translate-x-[2px]")} />
    </button>
  );
}

export function Segmented<T extends string>({ value, options, onChange, className }: { value: T; options: { value: T; label: ReactNode }[]; onChange: (v: T) => void; className?: string }) {
  return (
    <div className={cx("inline-flex flex-wrap gap-1 rounded-2xl border border-line bg-card p-1", className)}>
      {options.map((o) => (
        <button
          key={o.value}
          onClick={() => onChange(o.value)}
          className={cx("rounded-xl px-3 py-1.5 text-sm font-semibold transition-colors", value === o.value ? "bg-ink text-black" : "text-dim hover:bg-hover hover:text-ink")}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Field({ label, hint, children, className }: { label: ReactNode; hint?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <label className={cx("block", className)}>
      <div className="mb-1.5 text-sm font-semibold text-ink">{label}</div>
      {children}
      {hint && <div className="mt-1.5 text-[13px] leading-snug text-mute">{hint}</div>}
    </label>
  );
}

export const inputCls =
  "w-full rounded-2xl border border-line bg-[#0b0b0c] px-4 py-2.5 text-[15px] text-ink placeholder:text-mute outline-none transition-colors focus:border-accent focus:bg-black";

export function Spinner({ size = 18, className }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={cx("animate-spin", className)}>
      <circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" strokeOpacity="0.2" strokeWidth="3" />
      <path d="M21 12a9 9 0 0 0-9-9" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
    </svg>
  );
}

export function Dots({ className }: { className?: string }) {
  return (
    <span className={cx("dot-bounce inline-flex items-center gap-1", className)} aria-label="Working">
      <span />
      <span />
      <span />
    </span>
  );
}

export function Empty({ icon, title, body, action }: { icon?: ReactNode; title: ReactNode; body?: ReactNode; action?: ReactNode }) {
  return (
    <div className="mx-auto flex max-w-md flex-col items-center px-6 py-16 text-center animate-rise">
      {icon && <div className="mb-4 text-mute">{icon}</div>}
      <div className="text-xl font-bold">{title}</div>
      {body && <div className="mt-2 text-dim">{body}</div>}
      {action && <div className="mt-6">{action}</div>}
    </div>
  );
}

export function Pill({ children, className, tone = "default" }: { children: ReactNode; className?: string; tone?: "default" | "good" | "bad" | "gold" | "accent" }) {
  const tones = {
    default: "bg-card-2 text-dim border-line",
    good: "bg-good/10 text-good border-good/30",
    bad: "bg-bad/10 text-bad border-bad/30",
    gold: "bg-gold/10 text-gold border-gold/30",
    accent: "bg-accent/15 text-accent-2 border-accent/30",
  };
  return <span className={cx("inline-flex shrink-0 items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-semibold", tones[tone], className)}>{children}</span>;
}

export function Kbd({ children }: { children: ReactNode }) {
  return <kbd className="inline-flex h-5 min-w-5 items-center justify-center rounded-md border border-line bg-card-2 px-1 font-mono text-[11px] text-dim">{children}</kbd>;
}

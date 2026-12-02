import { useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import type { Companion, CompanionLook } from "@shared/types";
import { baseLook, normalizeLook } from "@shared/companions";
import { cx } from "@/lib/util";

export type Mood = "idle" | "happy" | "sad" | "think" | "wow" | "talk";

function shade(hex: string, amt: number) {
  const n = parseInt(hex.slice(1), 16);
  const r = Math.max(0, Math.min(255, ((n >> 16) & 255) + amt));
  const g = Math.max(0, Math.min(255, ((n >> 8) & 255) + amt));
  const b = Math.max(0, Math.min(255, (n & 255) + amt));
  return `#${((r << 16) | (g << 8) | b).toString(16).padStart(6, "0")}`;
}

function isLight(hex: string) {
  const n = parseInt(hex.slice(1), 16);
  const r = (n >> 16) & 255;
  const g = (n >> 8) & 255;
  const b = n & 255;
  return 0.299 * r + 0.587 * g + 0.114 * b > 170;
}

function Body({ shape, fill, dark }: { shape: string; fill: string; dark: string }) {
  switch (shape) {
    case "prism":
      return <path d="M50 8 L92 84 Q94 90 87 90 L13 90 Q6 90 8 84 Z" fill={fill} stroke={dark} strokeWidth="3" strokeLinejoin="round" />;
    case "cube":
      return <rect x="10" y="12" width="80" height="78" rx="20" fill={fill} stroke={dark} strokeWidth="3" />;
    case "bolt":
      return <path d="M50 6 L88 28 L88 72 L50 94 L12 72 L12 28 Z" fill={fill} stroke={dark} strokeWidth="3" strokeLinejoin="round" />;
    case "ring":
      return (
        <g>
          <circle cx="50" cy="52" r="40" fill={fill} stroke={dark} strokeWidth="3" />
          <circle cx="50" cy="52" r="31" fill="none" stroke={dark} strokeOpacity="0.25" strokeWidth="2" />
        </g>
      );
    case "spark":
      return (
        <path
          d="M50 6 C55 30 62 38 92 50 C62 62 55 70 50 94 C45 70 38 62 8 50 C38 38 45 30 50 6 Z"
          fill={fill}
          stroke={dark}
          strokeWidth="3"
          strokeLinejoin="round"
          transform="translate(50 50) scale(1.06) translate(-50 -50)"
        />
      );
    default:
      return <circle cx="50" cy="52" r="40" fill={fill} stroke={dark} strokeWidth="3" />;
  }
}

function Face({ mood, ink, eyeY }: { mood: Mood; ink: string; eyeY: number }) {
  const lx = 38;
  const rx = 62;
  let eyes: ReactNode;
  let mouth: ReactNode;
  switch (mood) {
    case "happy":
      eyes = (
        <g fill="none" stroke={ink} strokeWidth="4.5" strokeLinecap="round">
          <path d={`M${lx - 6} ${eyeY + 2} Q${lx} ${eyeY - 6} ${lx + 6} ${eyeY + 2}`} />
          <path d={`M${rx - 6} ${eyeY + 2} Q${rx} ${eyeY - 6} ${rx + 6} ${eyeY + 2}`} />
        </g>
      );
      mouth = <path d={`M40 ${eyeY + 14} Q50 ${eyeY + 25} 60 ${eyeY + 14}`} fill={ink} />;
      break;
    case "sad":
      eyes = (
        <g fill={ink}>
          <ellipse cx={lx} cy={eyeY + 2} rx="4.5" ry="5.5" />
          <ellipse cx={rx} cy={eyeY + 2} rx="4.5" ry="5.5" />
          <path d={`M${lx - 7} ${eyeY - 8} L${lx + 5} ${eyeY - 5}`} stroke={ink} strokeWidth="3" strokeLinecap="round" />
          <path d={`M${rx + 7} ${eyeY - 8} L${rx - 5} ${eyeY - 5}`} stroke={ink} strokeWidth="3" strokeLinecap="round" />
        </g>
      );
      mouth = <path d={`M42 ${eyeY + 20} Q50 ${eyeY + 13} 58 ${eyeY + 20}`} fill="none" stroke={ink} strokeWidth="4" strokeLinecap="round" />;
      break;
    case "think":
      eyes = (
        <g fill={ink}>
          <ellipse cx={lx + 3} cy={eyeY - 2} rx="4.5" ry="6" />
          <ellipse cx={rx + 3} cy={eyeY - 2} rx="4.5" ry="6" />
        </g>
      );
      mouth = <path d={`M44 ${eyeY + 17} L56 ${eyeY + 15}`} fill="none" stroke={ink} strokeWidth="4" strokeLinecap="round" />;
      break;
    case "wow":
      eyes = (
        <g fill={ink}>
          <circle cx={lx} cy={eyeY} r="6.5" />
          <circle cx={rx} cy={eyeY} r="6.5" />
          <circle cx={lx + 2} cy={eyeY - 2} r="2" fill="#fff" />
          <circle cx={rx + 2} cy={eyeY - 2} r="2" fill="#fff" />
        </g>
      );
      mouth = <ellipse cx="50" cy={eyeY + 18} rx="5" ry="6" fill={ink} />;
      break;
    default:
      eyes = (
        <g fill={ink} style={{ transformOrigin: `50px ${eyeY}px`, animation: "blink 4.5s infinite" }}>
          <ellipse cx={lx} cy={eyeY} rx="4.5" ry="6.5" />
          <ellipse cx={rx} cy={eyeY} rx="4.5" ry="6.5" />
        </g>
      );
      mouth =
        mood === "talk" ? (
          <ellipse cx="50" cy={eyeY + 17} rx="7" ry="4" fill={ink}>
            <animate attributeName="ry" values="4;1.5;4" dur="0.35s" repeatCount="indefinite" />
          </ellipse>
        ) : (
          <path d={`M43 ${eyeY + 15} Q50 ${eyeY + 21} 57 ${eyeY + 15}`} fill="none" stroke={ink} strokeWidth="4" strokeLinecap="round" />
        );
  }
  return (
    <g>
      {eyes}
      {mouth}
    </g>
  );
}

type Engine = typeof import("./bot3d/engine");
let engine: Engine | null = null;
let engineLoad: Promise<Engine | null> | null = null;
let engineFailed = false;
function loadEngine() {
  engineLoad ??= import("./bot3d/engine")
    .then((m) => {
      if (!m.webglAvailable()) {
        engineFailed = true;
        return null;
      }
      engine = m;
      return m;
    })
    .catch(() => {
      engineFailed = true;
      return null;
    });
  return engineLoad;
}

interface BotProps {
  companion: Pick<Companion, "color" | "shape"> & { look?: Partial<CompanionLook> };
  mood?: Mood;
  size?: number;
  /** Animate (float, blink, follow the pointer). Small bots are drawn once. */
  float?: boolean;
  /** Let the learner spin it: drag, or arrow keys when focused. */
  interactive?: boolean;
  className?: string;
}

/**
 * The companion, in real 3D when the device supports WebGL. The flat drawing
 * shows first and is swapped out as soon as the 3D engine has loaded.
 */
export function Bot(props: BotProps) {
  const { companion, mood = "idle", size = 64, float = true, interactive = false, className } = props;
  const [ready, setReady] = useState(() => !!engine);
  const [failed, setFailed] = useState(engineFailed);
  const canvas = useRef<HTMLCanvasElement>(null);
  const handle = useRef<ReturnType<Engine["attach"]>>(null);
  const drag = useRef<{ x: number; y: number } | null>(null);
  const animate = float && size >= 40;
  const lookKey = JSON.stringify(companion.look ?? null);
  const look = useMemo(
    () => ({ color: companion.color, shape: companion.shape, look: normalizeLook(companion.look, baseLook(companion.shape)) }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [companion.color, companion.shape, lookKey],
  );

  useEffect(() => {
    if (engine || engineFailed) return;
    let alive = true;
    void loadEngine().then((m) => {
      if (!alive) return;
      if (m) setReady(true);
      else setFailed(true);
    });
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    if (!ready || !engine || !canvas.current) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.current.width = Math.round(size * 1.5 * dpr);
    canvas.current.height = Math.round(size * 1.5 * dpr);
    handle.current = engine.attach(canvas.current, look, mood, animate, () => setFailed(true));
    if (!handle.current) setFailed(true);
    return () => {
      handle.current?.destroy();
      handle.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, size, animate]);

  useEffect(() => {
    handle.current?.setLook(look);
  }, [look]);
  useEffect(() => {
    handle.current?.setMood(mood);
  }, [mood]);

  if (failed || !ready) return <BotSvg {...props} float={float && !ready ? float : false} />;
  const spin = interactive && animate;
  // The canvas is 1.5x the box so jumps and spins aren't clipped.
  return (
    <div
      className={cx("relative inline-block shrink-0", spin && "cursor-grab touch-none rounded-3xl active:cursor-grabbing", className)}
      style={{ width: size, height: size }}
      {...(spin
        ? {
            role: "img",
            tabIndex: 0,
            "aria-label": "Your companion. Drag or use the arrow keys to turn it around.",
            onPointerDown: (e: ReactPointerEvent) => {
              e.currentTarget.setPointerCapture(e.pointerId);
              drag.current = { x: e.clientX, y: e.clientY };
            },
            onPointerMove: (e: ReactPointerEvent) => {
              if (!drag.current) return;
              handle.current?.drag(e.clientX - drag.current.x, e.clientY - drag.current.y);
              drag.current = { x: e.clientX, y: e.clientY };
            },
            onPointerUp: () => {
              drag.current = null;
              handle.current?.release();
            },
            onPointerCancel: () => {
              drag.current = null;
              handle.current?.release();
            },
            onKeyDown: (e: ReactKeyboardEvent) => {
              const d = { ArrowLeft: [-24, 0], ArrowRight: [24, 0], ArrowUp: [0, -18], ArrowDown: [0, 18] }[e.key];
              if (!d) return;
              e.preventDefault();
              handle.current?.drag(d[0], d[1]);
              handle.current?.release();
            },
          }
        : { "aria-hidden": true })}
    >
      <canvas ref={canvas} className="pointer-events-none absolute" style={{ width: size * 1.5, height: size * 1.5, left: -size * 0.25, top: -size * 0.25 }} />
    </div>
  );
}

export function BotSvg({ companion, mood = "idle", size = 64, float = true, className }: BotProps) {
  const fill = companion.color;
  const dark = shade(fill, -70);
  const ink = isLight(fill) ? "#0b0b0c" : "#ffffff";
  const eyeY = companion.shape === "prism" ? 60 : 48;
  return (
    <div className={cx("relative inline-block shrink-0", float && "animate-float", mood === "happy" && "animate-pop", mood === "sad" && "animate-shake", className)} style={{ width: size, height: size }}>
      <svg viewBox="0 0 100 100" width={size} height={size} className="relative">
        <Body shape={companion.shape} fill={fill} dark={dark} />
        <Face mood={mood} ink={ink} eyeY={eyeY} />
      </svg>
    </div>
  );
}

export function SpeechBubble({ children, className, side = "left" }: { children: ReactNode; className?: string; side?: "left" | "bottom" | "top" }) {
  return (
    <div className={cx("relative min-w-0 rounded-2xl border border-line bg-card-2 px-4 py-2.5 text-[15px] leading-snug animate-pop", className)}>
      {side === "left" ? (
        <span className="absolute -left-[7px] top-4 h-3 w-3 rotate-45 border-b border-l border-line bg-card-2" />
      ) : side === "top" ? (
        <span className="absolute -top-[7px] left-1/2 h-3 w-3 -translate-x-1/2 rotate-45 border-l border-t border-line bg-card-2" />
      ) : (
        <span className="absolute -top-[7px] left-6 h-3 w-3 rotate-45 border-l border-t border-line bg-card-2" />
      )}
      <div className="relative min-w-0 break-words">{children}</div>
    </div>
  );
}

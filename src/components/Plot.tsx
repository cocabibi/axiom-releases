import { useMemo, useState, type ReactElement } from "react";
import { compile, formatNumber } from "@shared/mathexpr";

interface PlotSpec {
  x?: [number, number];
  y?: [number, number];
  fns?: Array<{ expr: string; label?: string; color?: string }>;
  points?: Array<{ x: number; y: number; label?: string }>;
  params?: Array<{ name: string; min: number; max: number; value: number; step?: number }>;
}

const COLORS = ["#7c5cff", "#1d9bf0", "#00d4a4", "#ffc800", "#ff4b6e", "#ff9600"];

function niceStep(range: number) {
  const raw = range / 8;
  const p = Math.pow(10, Math.floor(Math.log10(raw)));
  const m = raw / p;
  return (m < 1.5 ? 1 : m < 3.5 ? 2 : m < 7.5 ? 5 : 10) * p;
}

export function Plot({ source }: { source: string }) {
  const spec = useMemo<PlotSpec | null>(() => {
    try {
      return JSON.parse(source);
    } catch {
      return null;
    }
  }, [source]);
  const [params, setParams] = useState<Record<string, number>>(() => Object.fromEntries((spec?.params ?? []).map((p) => [p.name, Number(p.value) || 0])));
  if (!spec) return <pre className="rounded-xl bg-card-2 p-3 text-xs text-mute">{source}</pre>;

  const [x0, x1] = spec.x && spec.x[1] > spec.x[0] ? spec.x : [-10, 10];
  const W = 640;
  const H = 400;
  const paramNames = (spec.params ?? []).map((p) => p.name);
  const fns = (spec.fns ?? []).map((f, i) => {
    try {
      return { ...f, fn: compile(f.expr, ["x", ...paramNames]), color: f.color || COLORS[i % COLORS.length], error: null as string | null };
    } catch (e) {
      return { ...f, fn: null, color: COLORS[i % COLORS.length], error: e instanceof Error ? e.message : String(e) };
    }
  });

  // Sample first, so the y range can fit the curves when none is given.
  const N = 480;
  const samples = fns.map((f) => {
    const pts: Array<[number, number] | null> = [];
    for (let i = 0; i <= N; i++) {
      const x = x0 + ((x1 - x0) * i) / N;
      let y = NaN;
      try {
        y = f.fn ? f.fn({ x, ...params }) : NaN;
      } catch {
        y = NaN;
      }
      pts.push(Number.isFinite(y) ? [x, y] : null);
    }
    return pts;
  });
  let [y0, y1] = spec.y && spec.y[1] > spec.y[0] ? spec.y : [Infinity, -Infinity];
  if (!Number.isFinite(y0)) {
    const ys = samples.flat().filter(Boolean).map((p) => p![1]);
    ys.push(...(spec.points ?? []).map((p) => p.y));
    ys.sort((a, b) => a - b);
    y0 = ys.length ? ys[Math.floor(ys.length * 0.02)] : -10;
    y1 = ys.length ? ys[Math.ceil(ys.length * 0.98) - 1] : 10;
    if (y1 - y0 < 1e-6) {
      y0 -= 1;
      y1 += 1;
    }
    const pad = (y1 - y0) * 0.1;
    y0 -= pad;
    y1 += pad;
  }
  const sx = (x: number) => ((x - x0) / (x1 - x0)) * W;
  const sy = (y: number) => H - ((y - y0) / (y1 - y0)) * H;

  const paths = samples.map((pts) => {
    let d = "";
    let pen = false;
    for (const p of pts) {
      if (!p || p[1] < y0 - (y1 - y0) * 4 || p[1] > y1 + (y1 - y0) * 4) {
        pen = false;
        continue;
      }
      d += `${pen ? "L" : "M"}${sx(p[0]).toFixed(1)} ${sy(p[1]).toFixed(1)}`;
      pen = true;
    }
    return d;
  });

  const xs = niceStep(x1 - x0);
  const ys = niceStep(y1 - y0);
  const grid: ReactElement[] = [];
  for (let x = Math.ceil(x0 / xs) * xs; x <= x1; x += xs)
    grid.push(<line key={`gx${x}`} x1={sx(x)} x2={sx(x)} y1={0} y2={H} stroke={Math.abs(x) < 1e-9 ? "#6b6b74" : "#1f1f23"} strokeWidth={Math.abs(x) < 1e-9 ? 1.4 : 1} />);
  for (let y = Math.ceil(y0 / ys) * ys; y <= y1; y += ys)
    grid.push(<line key={`gy${y}`} y1={sy(y)} y2={sy(y)} x1={0} x2={W} stroke={Math.abs(y) < 1e-9 ? "#6b6b74" : "#1f1f23"} strokeWidth={Math.abs(y) < 1e-9 ? 1.4 : 1} />);
  const labels: ReactElement[] = [];
  const axisY = Math.min(H - 4, Math.max(14, sy(0) + 14));
  const axisX = Math.min(W - 30, Math.max(4, sx(0) + 4));
  for (let x = Math.ceil(x0 / xs) * xs; x <= x1; x += xs)
    if (Math.abs(x) > 1e-9) labels.push(<text key={`lx${x}`} x={sx(x) + 3} y={axisY} fontSize="11" fill="#8a8a93">{formatNumber(x, 4)}</text>);
  for (let y = Math.ceil(y0 / ys) * ys; y <= y1; y += ys)
    if (Math.abs(y) > 1e-9) labels.push(<text key={`ly${y}`} x={axisX} y={sy(y) - 3} fontSize="11" fill="#8a8a93">{formatNumber(y, 4)}</text>);

  return (
    <div className="my-3 overflow-hidden rounded-2xl border border-line bg-[#09090a]">
      <svg viewBox={`0 0 ${W} ${H}`} className="block h-auto w-full" role="img" aria-label={fns.map((f) => f.label || f.expr).join(", ")}>
        {grid}
        {labels}
        {paths.map((d, i) => (
          <path key={i} d={d} fill="none" stroke={fns[i].color} strokeWidth="2.6" strokeLinejoin="round" strokeLinecap="round" />
        ))}
        {(spec.points ?? []).map((p, i) => (
          <g key={i}>
            <circle cx={sx(p.x)} cy={sy(p.y)} r="5" fill="#fff" stroke="#000" strokeWidth="2" />
            {p.label && (
              <text x={sx(p.x) + 8} y={sy(p.y) - 8} fontSize="13" fill="#e7e9ea">
                {p.label}
              </text>
            )}
          </g>
        ))}
      </svg>
      {(fns.some((f) => f.label || f.error) || spec.params?.length) && (
        <div className="space-y-2 border-t border-line-soft px-4 py-3 text-sm">
          <div className="flex flex-wrap gap-x-4 gap-y-1">
            {fns.map((f, i) => (
              <span key={i} className="inline-flex items-center gap-1.5 text-dim">
                <span className="h-2.5 w-2.5 rounded-full" style={{ background: f.color }} />
                {f.error ? <span className="text-bad">Can't draw {f.expr}</span> : f.label || f.expr}
              </span>
            ))}
          </div>
          {spec.params?.map((p) => (
            <label key={p.name} className="flex items-center gap-3">
              <span className="w-8 shrink-0 font-mono text-accent-2">{p.name}</span>
              <input
                type="range"
                className="min-w-0 flex-1"
                min={p.min}
                max={p.max}
                step={p.step ?? (p.max - p.min) / 100}
                value={params[p.name] ?? p.value}
                onChange={(e) => setParams({ ...params, [p.name]: Number(e.target.value) })}
              />
              <span className="w-14 shrink-0 text-right font-mono tabular-nums text-ink">{formatNumber(params[p.name] ?? p.value, 3)}</span>
            </label>
          ))}
        </div>
      )}
    </div>
  );
}

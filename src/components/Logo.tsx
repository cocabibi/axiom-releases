// The Axiom mark: a fractal triangle (Sierpinski, depth 2).
export function Logo({ size = 28, className }: { size?: number; className?: string }) {
  const tris: string[] = [];
  const build = (x: number, y: number, s: number, depth: number) => {
    if (depth === 0) {
      const h = (s * Math.sqrt(3)) / 2;
      tris.push(`M${x} ${y + h} L${x + s / 2} ${y} L${x + s} ${y + h} Z`);
      return;
    }
    const half = s / 2;
    const h = (half * Math.sqrt(3)) / 2;
    build(x + half / 2, y, half, depth - 1);
    build(x, y + h, half, depth - 1);
    build(x + half, y + h, half, depth - 1);
  };
  build(4, 8, 92, 2);
  return (
    <svg viewBox="0 0 100 100" width={size} height={size} className={className} aria-hidden>
      <defs>
        <linearGradient id="ax-logo" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#ffffff" />
          <stop offset="1" stopColor="#a9a9b3" />
        </linearGradient>
      </defs>
      {tris.map((d, i) => (
        <path key={i} d={d} fill="url(#ax-logo)" stroke="#000" strokeWidth="1.2" strokeLinejoin="round" />
      ))}
    </svg>
  );
}

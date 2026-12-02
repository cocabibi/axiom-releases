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
  // A hair of space between triangles so the fractal reads at small sizes.
  return (
    <svg viewBox="0 0 100 100" width={size} height={size} className={className} aria-hidden>
      {tris.map((d, i) => (
        <path key={i} d={d} fill="#ffffff" stroke="#000" strokeWidth="2.4" strokeLinejoin="round" />
      ))}
    </svg>
  );
}

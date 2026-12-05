// The Teach Me mark: a four-point star bot with an antenna.
const BOT = "<path d=\"M50 20 L61.31 44.69 L86 56 L61.31 67.31 L50 92 L38.69 67.31 L14 56 L38.69 44.69 Z\" fill=\"#ffc800\" stroke=\"#ffc800\" stroke-width=\"5\" stroke-linejoin=\"round\"/><line x1=\"50\" y1=\"18\" x2=\"50\" y2=\"9\" stroke=\"#d19c00\" stroke-width=\"3\" stroke-linecap=\"round\"/><circle cx=\"50\" cy=\"7.2\" r=\"4.3\" fill=\"#ffffff\"/><rect x=\"35.5\" y=\"47.5\" width=\"29\" height=\"17\" rx=\"7\" fill=\"#0b0d12\"/><rect x=\"41.3\" y=\"50.4\" width=\"4.6\" height=\"7.6\" rx=\"2.3\" fill=\"#ffffff\"/><rect x=\"54.1\" y=\"50.4\" width=\"4.6\" height=\"7.6\" rx=\"2.3\" fill=\"#ffffff\"/><path d=\"M46.6 60.4 Q50 63.2 53.4 60.4\" fill=\"none\" stroke=\"#ffffff\" stroke-width=\"1.9\" stroke-linecap=\"round\"/>";

export function Logo({ size = 28, className }: { size?: number; className?: string }) {
  return <svg viewBox="0 0 100 100" width={size} height={size} className={className} aria-hidden dangerouslySetInnerHTML={{ __html: BOT }} />;
}

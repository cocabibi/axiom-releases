// Tiny synthesized sound effects (no audio files).
import { useStore } from "./store";

let ctx: AudioContext | null = null;
function ac() {
  ctx ??= new AudioContext();
  if (ctx.state === "suspended") void ctx.resume();
  return ctx;
}

function tone(freq: number, start: number, dur: number, type: OscillatorType = "sine", gain = 0.12) {
  const c = ac();
  const o = c.createOscillator();
  const g = c.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, c.currentTime + start);
  g.gain.setValueAtTime(0.0001, c.currentTime + start);
  g.gain.exponentialRampToValueAtTime(gain, c.currentTime + start + 0.015);
  g.gain.exponentialRampToValueAtTime(0.0001, c.currentTime + start + dur);
  o.connect(g).connect(c.destination);
  o.start(c.currentTime + start);
  o.stop(c.currentTime + start + dur + 0.05);
}

export type Sfx = "correct" | "wrong" | "tap" | "complete" | "streak" | "select";

export function play(s: Sfx) {
  if (!useStore.getState().data.settings.settings.sound) return;
  try {
    switch (s) {
      case "correct":
        tone(660, 0, 0.12, "triangle");
        tone(990, 0.09, 0.22, "triangle");
        break;
      case "wrong":
        tone(220, 0, 0.18, "sawtooth", 0.05);
        tone(180, 0.12, 0.25, "sawtooth", 0.05);
        break;
      case "tap":
        tone(1200, 0, 0.04, "sine", 0.04);
        break;
      case "select":
        tone(880, 0, 0.06, "triangle", 0.05);
        break;
      case "complete":
        [523, 659, 784, 1047].forEach((f, i) => tone(f, i * 0.1, 0.3, "triangle", 0.1));
        break;
      case "streak":
        [392, 523, 659, 784, 1047, 1319].forEach((f, i) => tone(f, i * 0.07, 0.25, "square", 0.04));
        break;
    }
  } catch {
    /* audio unavailable */
  }
}

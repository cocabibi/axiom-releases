// Read-aloud using the system's voices (works offline on Windows, macOS, Linux).
import { plainText } from "./util";

export const canSpeak = () => typeof window !== "undefined" && "speechSynthesis" in window;

let speakingId = 0;

/** Strip markdown/LaTeX into something a voice can read. */
export function speakable(md: string): string {
  return plainText(
    md
      .replace(/```[\s\S]*?```/g, " (see the diagram) ")
      .replace(/^>\s*/gm, "")
      .replace(/^#+\s*/gm, "")
      .replace(/^\s*[-*]\s+/gm, "")
      .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
      .replace(/\\frac\{([^{}]*)\}\{([^{}]*)\}/g, "$1 over $2")
      .replace(/\^\{?2\}?/g, " squared")
      .replace(/\^\{?3\}?/g, " cubed")
      .replace(/\^/g, " to the power "),
  );
}

export function speak(text: string, onEnd?: () => void): number {
  if (!canSpeak()) return 0;
  window.speechSynthesis.cancel();
  const id = ++speakingId;
  const u = new SpeechSynthesisUtterance(speakable(text));
  u.rate = Number(localStorage.getItem("axiom.speechRate") || 1);
  u.onend = () => id === speakingId && onEnd?.();
  u.onerror = () => id === speakingId && onEnd?.();
  window.speechSynthesis.speak(u);
  return id;
}

export function stopSpeaking() {
  speakingId++;
  if (canSpeak()) window.speechSynthesis.cancel();
}

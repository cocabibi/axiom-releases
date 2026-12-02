// Read-aloud for lesson cards. Uses the bot's voice (Grok's voices when
// available, the computer's voices otherwise).
import { canUseSystemVoice, say, speakable, stopVoice, useVoice } from "./voice";

export { speakable };

export const canSpeak = () => canUseSystemVoice() || useVoice.getState().available === true;

export function speak(text: string, onEnd?: () => void): number {
  say(text, onEnd);
  return 1;
}

export function stopSpeaking() {
  stopVoice();
}

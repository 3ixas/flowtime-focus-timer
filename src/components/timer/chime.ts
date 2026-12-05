import type { Chime } from "./timer-controller";

// The Break-end chime: two soft tones synthesised with Web Audio, so there is no
// sound file to fail to load. Safari only plays audio after a gesture, so the
// context is created and resumed from a tap (`unlock`) and reused at Break end.
export function createChime(): Chime {
  let context: AudioContext | null = null;

  return {
    unlock() {
      if (context?.state === "running") return;
      try {
        context ??= new AudioContext();
        context.resume().catch(() => {});
        // iOS unlocks output only once something actually plays inside the gesture.
        const silence = context.createBufferSource();
        silence.buffer = context.createBuffer(1, 1, context.sampleRate);
        silence.connect(context.destination);
        silence.start();
      } catch (error) {
        console.error("Couldn't unlock audio", error);
      }
    },
    play() {
      if (!context) return;
      try {
        context.resume().catch(() => {});
        const start = context.currentTime;
        for (const [frequency, delay] of [
          [660, 0],
          [880, 0.22],
        ] as const) {
          const tone = context.createOscillator();
          const gain = context.createGain();
          tone.type = "sine";
          tone.frequency.value = frequency;
          gain.gain.setValueAtTime(0, start + delay);
          gain.gain.linearRampToValueAtTime(0.18, start + delay + 0.02);
          gain.gain.exponentialRampToValueAtTime(0.001, start + delay + 1.2);
          tone.connect(gain).connect(context.destination);
          tone.start(start + delay);
          tone.stop(start + delay + 1.3);
        }
      } catch (error) {
        console.error("Couldn't play the chime", error);
      }
    },
  };
}

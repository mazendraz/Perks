import { useSyncExternalStore } from 'react';

const KEY = 'nuqta-queue-alerts';
const listeners = new Set<() => void>();
const read = () => {
  try {
    // On unless this device turned it off: a waiting customer must be noticed.
    return localStorage.getItem(KEY) !== 'false';
  } catch {
    return true;
  }
};
let current: boolean | undefined;
let audio: AudioContext | undefined;

/** One sound switch for the whole counter screen: menu orders and stamp requests alike. */
export function useQueueAlerts(): [boolean, (on: boolean) => void] {
  const on = useSyncExternalStore(
    (changed) => {
      listeners.add(changed);
      return () => listeners.delete(changed);
    },
    () => (current ??= read()),
  );
  return [
    on,
    (next) => {
      current = next;
      try {
        localStorage.setItem(KEY, String(next));
      } catch {
        /* Kept until the page reloads. */
      }
      if (next) prime();
      listeners.forEach((changed) => changed());
    },
  ];
}
/** Browsers only allow sound after a tap, so any first tap on the page opens it. */
function prime() {
  try {
    const Context =
      window.AudioContext ??
      (window as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Context) return;
    audio ??= new Context();
    if (audio.state !== 'running') void audio.resume().catch(() => {});
  } catch {
    /* Optional feedback. */
  }
}
if (typeof document !== 'undefined') document.addEventListener('pointerdown', prime);
/** False while the browser still waits for a tap before it lets the page make a sound. */
export const soundReady = () => audio?.state === 'running';

/** Two rising tones for a new order, one for a stamp request. */
export function ring(kind: 'order' | 'stamp' = 'order') {
  if (!(current ??= read())) return;
  try {
    prime();
    if (audio?.state === 'running') {
      const start = audio.currentTime;
      (kind === 'order' ? [880, 1175, 880, 1175] : [740]).forEach((frequency, at) => {
        const tone = audio!.createOscillator(),
          gain = audio!.createGain(),
          from = start + at * 0.22;
        tone.frequency.value = frequency;
        gain.gain.setValueAtTime(0.0001, from);
        gain.gain.exponentialRampToValueAtTime(0.3, from + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.0001, from + 0.2);
        tone.connect(gain).connect(audio!.destination);
        tone.start(from);
        tone.stop(from + 0.21);
      });
    }
    navigator.vibrate?.(kind === 'order' ? [200, 100, 200] : 60);
  } catch {
    /* No sound: the list still shows it. */
  }
}

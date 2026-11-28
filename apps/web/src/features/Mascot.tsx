import { useEffect, useRef, useState } from 'react';
import type { Language } from '../../../../packages/contracts/src/index.js';
import { Icon } from '../../../../packages/ui/src/Icon.js';
import { RECORDED_VOICE } from '../guide/voice.js';
import './mascot.css';

/**
 * Poses drawn by the Perks mascot engine: /mascot/<mood>.png is a 5-frame strip
 * (idle, 3 talking mouths, blink), 80×96 art pixels per frame.
 */
export type MascotMood =
  | 'share'
  | 'add'
  | 'menu'
  | 'inapp'
  | 'done'
  | 'hello'
  | 'idle'
  | 'point'
  | 'point-l'
  | 'point-up'
  | 'think'
  | 'present'
  | 'shrug'
  | 'cheer'
  | 'thumbs';

/** A line the mascot can say aloud: its recording lives at /mascot/voice/<id>.mp3. */
export type MascotLine = string;

/** Recordings that exist: see guide/voice.ts. */
export const MASCOT_VOICE: ReadonlySet<MascotLine> = RECORDED_VOICE;

/**
 * One shared player. iOS Safari only lets audio play straight from a tap, and the guide opens
 * one render later, so the tap that opens it calls primeLine() and the guide reuses this player.
 * Once it has played from a tap, iOS lets it play the next lines on its own.
 */
let player: HTMLAudioElement | null = null;
const voiceUrl = (line: MascotLine) => '/mascot/voice/' + line + '.mp3';
const playerOn = (line: MascotLine) =>
  !!player && !player.paused && !player.ended && player.src.endsWith(voiceUrl(line));

export const hasVoice = (line: MascotLine, lang: Language) =>
  lang === 'ar' && MASCOT_VOICE.has(line);

/** Call synchronously inside the tap that opens a guide, so its first line can be heard on iOS. */
export function primeLine(line: MascotLine, lang: Language) {
  if (!hasVoice(line, lang)) {
    // Still unlock the player from this tap, so later recorded lines can play.
    player ??= new Audio();
    return;
  }
  player ??= new Audio();
  player.src = voiceUrl(line);
  player.play().catch(() => {});
}

/** Stops whatever the mascot is saying (e.g. the guide was closed). */
export function hush() {
  if (player && !player.paused) player.pause();
}

/** Plays a line once, outside a guide (e.g. the thumbs-up after installing). */
export function sayLine(line: MascotLine, lang: Language, onTalking?: (talking: boolean) => void) {
  if (!hasVoice(line, lang)) return;
  const sound = new Audio(voiceUrl(line));
  sound.onplay = () => onTalking?.(true);
  sound.onended = sound.onerror = () => onTalking?.(false);
  sound.play().catch(() => onTalking?.(false));
}

const reducedMotion = () =>
  typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Just the animated sprite, for places that draw their own bubble. */
export function MascotSprite({
  mood,
  talking,
  size = 96,
  className,
}: {
  mood: MascotMood;
  talking?: boolean;
  size?: number;
  className?: string;
}) {
  return (
    <span
      className={'mascot-sprite' + (className ? ' ' + className : '')}
      data-talking={talking || undefined}
      style={{ backgroundImage: `url(/mascot/${mood}.png)`, inlineSize: size }}
      aria-hidden="true"
    />
  );
}

/**
 * Makes the mascot say `line`: plays its recording when there is one (and `muted` is off),
 * otherwise moves his mouth for about as long as the text takes to read.
 * Returns whether he is talking and a function to say it again.
 */
export function useMascotVoice(
  line: MascotLine,
  lang: Language,
  textLength: number,
  muted = false,
) {
  const [talking, setTalking] = useState(false);
  const voiced = hasVoice(line, lang) && !muted;
  const timer = useRef<number>(0);

  const speak = () => {
    window.clearTimeout(timer.current);
    if (voiced) {
      player ??= new Audio();
      const sound = player;
      sound.onplay = () => setTalking(true);
      sound.onended = sound.onerror = sound.onpause = () => setTalking(false);
      // Already started by the tap that opened the guide: just follow it.
      if (playerOn(line)) {
        setTalking(true);
        return;
      }
      sound.src = voiceUrl(line);
      sound.play().catch(() => setTalking(false));
      return;
    }
    if (reducedMotion()) return;
    setTalking(true);
    timer.current = window.setTimeout(
      () => setTalking(false),
      Math.min(3600, 900 + textLength * 38),
    );
  };

  useEffect(() => {
    speak();
    return () => {
      window.clearTimeout(timer.current);
      if (voiced && player) {
        player.onplay = player.onended = player.onerror = player.onpause = null;
        player.pause();
      }
    };
  }, [line, voiced]);

  return { talking, speak, voiced };
}

export function Mascot({
  mood,
  line,
  lang,
  muted,
  children,
}: {
  mood: MascotMood;
  line: MascotLine;
  lang: Language;
  muted?: boolean;
  children: React.ReactNode;
}) {
  const ar = lang === 'ar';
  const text = typeof children === 'string' ? children : '';
  const { talking, speak, voiced } = useMascotVoice(line, lang, text.length || 40, muted);

  return (
    <div className="mascot-say">
      <MascotSprite mood={mood} talking={talking} />
      <div className="mascot-bubble" key={line}>
        <p dir={ar ? 'rtl' : 'ltr'}>{children}</p>
        {voiced && (
          <button
            type="button"
            className="mascot-replay"
            aria-label={ar ? 'اسمعها تاني' : 'Play again'}
            onClick={() => speak()}
          >
            <Icon name="refresh" size={16} />
          </button>
        )}
      </div>
    </div>
  );
}

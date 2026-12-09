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

/**
 * The mascot always speaks Arabic, whatever language the page is in: every Perks audience
 * speaks Arabic. `lang` is kept so callers do not change if that ever does.
 */
export const hasVoice = (line: MascotLine, _lang?: Language) => MASCOT_VOICE.has(line);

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
  player ??= new Audio();
  const sound = player;
  owner = null;
  sound.onplay = () => onTalking?.(true);
  sound.onended = sound.onerror = sound.onpause = () => onTalking?.(false);
  sound.src = voiceUrl(line);
  sound.play().catch(() => onTalking?.(false));
}

/** Whether the mascot is saying something right now. */
export const mascotSpeaking = () => !!player && !player.paused && !player.ended && !player.error;

const reducedMotion = () =>
  typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;

type PlaybackOptions = {
  retryOnInteraction?: boolean;
  onPlaybackStarted?: () => void;
};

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

/** Which component the shared player is currently speaking for. */
let owner: object | null = null;

/**
 * Makes the mascot say `line`: plays its recording when there is one (and `muted` is off),
 * otherwise moves his mouth for about as long as the text takes to read.
 * There is one shared player, so a new line always replaces the previous one (never two at
 * once), and a component only ever stops audio it started itself.
 * With `autoplay` off the line waits for speak() (the replay button).
 * Returns whether he is talking and a function to say it (again).
 */
export function useMascotVoice(
  line: MascotLine,
  lang: Language,
  textLength: number,
  muted = false,
  autoplay = true,
  { retryOnInteraction, onPlaybackStarted }: PlaybackOptions = {},
) {
  const [talking, setTalking] = useState(false);
  const voiced = hasVoice(line, lang) && !muted;
  const timer = useRef<number>(0);
  const me = useRef({});
  const attempt = useRef(0);
  const waitingForGesture = useRef(false);

  const mouthOnly = () => {
    if (reducedMotion()) return;
    setTalking(true);
    timer.current = window.setTimeout(
      () => setTalking(false),
      Math.min(3600, 900 + textLength * 38),
    );
  };
  const speak = (restart = false) => {
    window.clearTimeout(timer.current);
    waitingForGesture.current = false;
    if (!voiced) return mouthOnly();
    player ??= new Audio();
    const sound = player;
    const speaker = me.current;
    const request = ++attempt.current;
    owner = speaker;
    const isCurrent = () => owner === speaker && attempt.current === request;
    sound.onplay = null;
    sound.onplaying = () => setTalking(true);
    sound.onended = sound.onerror = sound.onpause = () => setTalking(false);
    // A tap that opened the guide may have started this recording already.
    if (restart || !playerOn(line)) {
      setTalking(false);
      if (!sound.src.endsWith(voiceUrl(line)) || sound.error) sound.src = voiceUrl(line);
      sound.currentTime = 0;
    }
    void sound.play().then(
      () => {
        if (!isCurrent()) return;
        setTalking(true);
        onPlaybackStarted?.();
      },
      (error: DOMException) => {
        if (!isCurrent()) return;
        waitingForGesture.current = !!retryOnInteraction && error.name === 'NotAllowedError';
        mouthOnly();
      },
    );
  };

  useEffect(() => {
    // Keep the retry inside the trusted event so it can satisfy autoplay restrictions.
    const retry = (event: Event) => {
      if (event.isTrusted && waitingForGesture.current && !mascotSpeaking()) speak();
    };
    if (retryOnInteraction && voiced) {
      window.addEventListener('click', retry);
      window.addEventListener('keydown', retry);
    }
    if (autoplay) speak();
    return () => {
      window.removeEventListener('click', retry);
      window.removeEventListener('keydown', retry);
      window.clearTimeout(timer.current);
      waitingForGesture.current = false;
      if (owner === me.current && player) {
        player.onplaying = player.onended = player.onerror = player.onpause = null;
        player.pause();
        owner = null;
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
  autoplay = true,
  retryOnInteraction,
  onPlaybackStarted,
  children,
}: {
  mood: MascotMood;
  line: MascotLine;
  lang: Language;
  muted?: boolean;
  /** Off: he only speaks when the replay button is tapped. */
  autoplay?: boolean;
  children: React.ReactNode;
} & PlaybackOptions) {
  const ar = lang === 'ar';
  const text = typeof children === 'string' ? children : '';
  const { talking, speak, voiced } = useMascotVoice(
    line,
    lang,
    text.length || 40,
    muted,
    autoplay,
    {
      retryOnInteraction,
      onPlaybackStarted,
    },
  );
  const playLabel = retryOnInteraction
    ? ar
      ? 'اسمع الإرشادات'
      : 'Play guidance'
    : ar
      ? 'اسمعها تاني'
      : 'Play again';

  return (
    <div className="mascot-say">
      <MascotSprite mood={mood} talking={talking} />
      <div className="mascot-bubble" key={line}>
        <p dir="rtl" lang="ar">
          {children}
        </p>
        {voiced && (
          <button
            type="button"
            className="mascot-replay"
            aria-label={playLabel}
            title={playLabel}
            onClick={() => speak(true)}
          >
            <Icon name="refresh" size={16} />
          </button>
        )}
      </div>
    </div>
  );
}

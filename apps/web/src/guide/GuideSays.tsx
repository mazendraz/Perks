import type { Language } from '../../../../packages/contracts/src/index.js';
import { Mascot, mascotSpeaking } from '../features/Mascot.js';
import type { GuideLine } from './guides.js';

const read = (key: string) => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};
/**
 * Sign-up and setup speak when each step opens. The dashboard checklist speaks once per browser.
 */
export function GuideSays({
  line,
  lang,
  once = false,
}: {
  line: GuideLine;
  lang: Language;
  once?: boolean;
}) {
  const muted = read('perks-guide-voice:merchant') === 'off';
  const playedKey = 'perks-voice-played:' + line.voice;
  const rememberPlayback = () => {
    try {
      localStorage.setItem(playedKey, '1');
    } catch {
      /* The checklist may speak again if storage is unavailable. */
    }
  };
  return (
    <div className="guide-inline">
      <Mascot
        key={line.voice}
        mood={line.mood}
        line={line.voice}
        lang={lang}
        muted={muted}
        autoplay={!once || (!read(playedKey) && !mascotSpeaking())}
        retryOnInteraction
        onPlaybackStarted={once ? rememberPlayback : undefined}
      >
        {line.ar}
      </Mascot>
    </div>
  );
}

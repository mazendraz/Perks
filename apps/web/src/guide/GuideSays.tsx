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
const heardKey = (voice: string) => 'perks-voice-heard:' + voice;

/**
 * The mascot saying one line inside a page (sign-up, new-shop setup, the setup checklist),
 * always in Arabic like everything he says.
 * He says it aloud the first time only; after that the line is shown with a replay button,
 * so the dashboard does not talk on every visit. He never talks over a guide card.
 */
export function GuideSays({ line, lang }: { line: GuideLine; lang: Language }) {
  const muted = read('perks-guide-voice:merchant') === 'off';
  const autoplay = !read(heardKey(line.voice)) && !mascotSpeaking();
  if (autoplay && !muted)
    try {
      localStorage.setItem(heardKey(line.voice), '1');
    } catch {
      /* Private mode: he may say it again next time. */
    }
  return (
    <div className="guide-inline">
      <Mascot mood={line.mood} line={line.voice} lang={lang} muted={muted} autoplay={autoplay}>
        {line.ar}
      </Mascot>
    </div>
  );
}

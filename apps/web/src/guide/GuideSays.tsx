import type { Language } from '../../../../packages/contracts/src/index.js';
import { Mascot } from '../features/Mascot.js';
import type { GuideLine } from './guides.js';

/** The voice setting chosen in "Ask Perks" on the dashboard (on unless turned off). */
const dashboardVoiceOff = () => {
  try {
    return localStorage.getItem('perks-guide-voice:merchant') === 'off';
  } catch {
    return false;
  }
};

/** The mascot saying one line inside a page (new-shop setup, the setup checklist). */
export function GuideSays({ line, lang }: { line: GuideLine; lang: Language }) {
  return (
    <div className="guide-inline">
      <Mascot mood={line.mood} line={line.voice} lang={lang} muted={dashboardVoiceOff()}>
        {lang === 'ar' ? line.ar : line.en}
      </Mascot>
    </div>
  );
}

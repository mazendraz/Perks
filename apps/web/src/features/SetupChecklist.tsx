import type { Language } from '../../../../packages/contracts/src/index.js';
import { GuideSays } from '../guide/GuideSays.js';
import { ONBOARDING } from '../guide/guides.js';
import { Icon } from '../../../../packages/ui/src/Icon.js';

type Step = 'logo' | 'program' | 'menu' | 'cashier' | 'stamp';

/** First-week checklist for a new shop. Disappears once every step is done. */
export function SetupChecklist({
  lang,
  done,
  go,
  services = 'both',
}: {
  lang: Language;
  done: Record<Step, boolean>;
  go: (tab: string) => void;
  /** What the shop has: only its own steps are listed. */
  services?: 'both' | 'loyalty' | 'menu';
}) {
  const ar = lang === 'ar';
  const card = services !== 'menu',
    menu = services !== 'loyalty';
  const all: { id: Step; label: string; tab: string; action: string; show: boolean }[] = [
    {
      id: 'logo',
      label: ar ? 'ارفع لوجو المحل' : 'Upload your logo',
      tab: 'identity',
      action: ar ? 'هوية المحل' : 'Shop identity',
      show: true,
    },
    {
      id: 'program',
      label: ar ? 'شغّل برنامج أختام' : 'Turn on a stamp program',
      tab: 'programs',
      action: ar ? 'البرامج' : 'Programs',
      show: card,
    },
    {
      id: 'menu',
      label: ar ? 'ضيف أصنافك وانشر المنيو' : 'Add your items and publish the menu',
      tab: 'menu',
      action: ar ? 'المنيو' : 'Menu',
      show: menu,
    },
    {
      id: 'cashier',
      label: ar ? 'ضيف كاشير' : 'Add a cashier',
      tab: 'team',
      action: ar ? 'الفريق' : 'Team',
      show: card,
    },
    {
      id: 'stamp',
      label: ar ? 'اطبع الـQR وادّي أول ختم' : 'Print the QR and give the first stamp',
      tab: 'materials',
      action: ar ? 'QR وNFC' : 'QR and NFC',
      show: card,
    },
  ];
  const steps = all.filter((s) => s.show);
  const count = steps.filter((s) => done[s.id]).length;
  if (count === steps.length) return null;
  return (
    <section className="panel setup-checklist" data-guide="setup-checklist">
      <div className="section-heading">
        <h2>{ar ? 'جهّز محلك' : 'Get your shop ready'}</h2>
        <span className="muted">
          {count}/{steps.length}
        </span>
      </div>
      {/* His recorded line talks about the card, so a menu-only shop gets the list alone. */}
      {card && <GuideSays line={ONBOARDING.checklist} lang={lang} once />}
      <progress max={steps.length} value={count} aria-hidden="true" />
      <ol>
        {[...steps.filter((s) => !done[s.id]), ...steps.filter((s) => done[s.id])].map((s) => (
          <li key={s.id} className={done[s.id] ? 'done' : ''}>
            <Icon name={done[s.id] ? 'check' : 'spark'} size={18} />
            <span>{s.label}</span>
            {!done[s.id] && (
              <button className="text-button" onClick={() => go(s.tab)}>
                {s.action}
              </button>
            )}
          </li>
        ))}
      </ol>
    </section>
  );
}

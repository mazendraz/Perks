import {
  forwardRef,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import type { Language } from '../../../../packages/contracts/src/index.js';
import { Icon } from '../../../../packages/ui/src/Icon.js';
import { api } from '../api.js';
import { navigate } from '../useRoute.js';
import {
  MascotSprite,
  hasVoice,
  hush,
  primeLine,
  useMascotVoice,
  type MascotMood,
} from '../features/Mascot.js';
import {
  fitsShop,
  GUIDES,
  HELP_ASK,
  TAB_HINTS,
  TASK_DONE,
  WELCOME,
  type Guide,
  type GuideLine,
  type GuidePortal,
  type GuideStep,
  type ShopServices,
  type StaffRole,
} from './guides.js';
import './guide.css';

type Progress = Record<string, 'done' | 'skipped'>;
type Mode =
  | { kind: 'welcome' }
  | { kind: 'help' }
  | { kind: 'hint'; tab: string }
  | { kind: 'run'; guide: Guide; steps: GuideStep[]; index: number }
  | { kind: 'finished' };

// ------------------------------------------------------------------ small storage helpers
const store = {
  get(key: string, session = false) {
    try {
      return (session ? sessionStorage : localStorage).getItem(key);
    } catch {
      return null;
    }
  },
  set(key: string, value: string, session = false) {
    try {
      (session ? sessionStorage : localStorage).setItem(key, value);
    } catch {
      /* Private mode: the guide just asks again next time. */
    }
  },
};
const cacheKey = 'perks-guide-progress';
const readCache = (): Progress => {
  try {
    return JSON.parse(store.get(cacheKey) || '{}') as Progress;
  } catch {
    return {};
  }
};

/** Cashier phones sit at a busy counter, so the voice starts off there and on in the dashboard. */
function useVoicePref(portal: GuidePortal) {
  const key = 'perks-guide-voice:' + portal;
  const [on, setOn] = useState(() => {
    const saved = store.get(key);
    return saved ? saved === 'on' : portal === 'merchant';
  });
  return [
    on,
    (next: boolean) => {
      store.set(key, next ? 'on' : 'off');
      if (!next) hush();
      setOn(next);
    },
  ] as const;
}

const currentTab = () => new URLSearchParams(location.search).get('tab') || 'overview';
function openTab(tab: string) {
  if (currentTab() === tab) return;
  const url = new URL(location.href);
  if (tab === 'overview') url.searchParams.delete('tab');
  else url.searchParams.set('tab', tab);
  history.pushState(history.state, '', url);
  // useUrlTab and useRoute both follow popstate.
  window.dispatchEvent(new PopStateEvent('popstate'));
}

const reducedMotion = () =>
  typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/** The element a step lights up, or null when it is not on the screen. */
function findTarget(key: string): HTMLElement | null {
  const el = document.querySelector<HTMLElement>(`[data-guide="${key}"]`);
  if (!el) return null;
  if (getComputedStyle(el).display === 'contents') {
    for (const child of Array.from(el.children) as HTMLElement[]) {
      const r = child.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) return child;
    }
    return null;
  }
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.height > 0 ? el : null;
}

/** Waits (briefly) for a step's target to render, e.g. after switching tab. */
function waitForTarget(key: string, ms = 1600): Promise<HTMLElement | null> {
  return new Promise((resolve) => {
    const started = performance.now();
    const tick = () => {
      const el = findTarget(key);
      if (el || performance.now() - started > ms) resolve(el);
      else window.setTimeout(tick, 90);
    };
    tick();
  });
}

/** Scrolls so the target sits in the part of the screen the guide card does not cover. */
function bringIntoView(el: HTMLElement, cardHeight: number) {
  const r = el.getBoundingClientRect();
  const free = window.innerHeight - cardHeight - 24;
  const top = r.top + window.scrollY - Math.max(16, (free - Math.min(r.height, free)) / 2);
  window.scrollTo({ top: Math.max(0, top), behavior: reducedMotion() ? 'auto' : 'smooth' });
}

// ------------------------------------------------------------------ the guide
export function StaffGuide({
  portal,
  role,
  lang,
  home,
  services = 'both',
}: {
  portal: GuidePortal;
  role: StaffRole;
  lang: Language;
  /** On the portal's main screen (not a sub page): only there does the first tour get offered. */
  home: boolean;
  /** What the shop has: guides and steps for the other service are left out. */
  services?: ShopServices;
}) {
  const ar = lang === 'ar';
  const [progress, setProgress] = useState<Progress | null>(null);
  const [mode, setMode] = useState<Mode | null>(null);
  const [voiceOn, setVoiceOn] = useVoicePref(portal);
  const [tab, setTab] = useState(currentTab);
  const tourId = 'tour:' + portal;

  const allowed = (r?: StaffRole[]) => !r || r.includes(role);
  const guides = useMemo(
    () =>
      GUIDES.filter(
        (g) =>
          g.portal === portal &&
          allowed(g.roles) &&
          fitsShop(g.shop, services) &&
          (!g.needs || !!document.querySelector(`[data-guide="${g.needs}"]`)),
      ),
    // Looked up again each time he opens: the page has loaded by then.
    [portal, role, services, mode],
  );

  // Progress: the server copy wins; a local copy keeps it working offline or if the call fails.
  useEffect(() => {
    let live = true;
    api<{ progress: Progress }>('/me/guides')
      .then((r) => live && setProgress({ ...readCache(), ...r.progress }))
      .catch(() => live && setProgress(readCache()));
    return () => {
      live = false;
    };
  }, []);
  const remember = (id: string, state: 'done' | 'skipped') => {
    setProgress((p) => {
      const next = { ...(p || {}), [id]: state };
      store.set(cacheKey, JSON.stringify(next));
      return next;
    });
    api('/me/guides/' + encodeURIComponent(id), { method: 'POST', body: { state } }).catch(
      () => {},
    );
  };

  // Follow the dashboard tab (switched by the page, Back, or the guide itself).
  useEffect(() => {
    const sync = () => setTab(currentTab());
    window.addEventListener('popstate', sync);
    window.addEventListener('nuqta:tab', sync);
    return () => {
      window.removeEventListener('popstate', sync);
      window.removeEventListener('nuqta:tab', sync);
    };
  }, []);

  // First visit: ask before touring (never start by itself). "Later" asks again next session.
  useEffect(() => {
    if (!progress || mode || !home) return;
    if (!progress[tourId] && !store.get('perks-guide-later:' + portal, true)) {
      const t = window.setTimeout(() => setMode((m) => m || { kind: 'welcome' }), 900);
      return () => window.clearTimeout(t);
    }
  }, [progress, home]);

  // One line the first time each dashboard tab is opened, once the first tour is answered.
  useEffect(() => {
    if (portal !== 'merchant' || !progress || !progress[tourId]) return;
    if (mode && mode.kind !== 'hint') return;
    const hint = TAB_HINTS[tab];
    const id = 'hint:' + tab;
    if (!hint || progress[id]) {
      if (mode?.kind === 'hint' && mode.tab !== tab) setMode(null);
      return;
    }
    const t = window.setTimeout(() => {
      setMode({ kind: 'hint', tab });
      remember(id, 'done');
    }, 500);
    return () => window.clearTimeout(t);
  }, [tab, progress?.[tourId]]);

  const start = (guide: Guide) => {
    const steps = guide.steps.filter((s) => allowed(s.roles) && fitsShop(s.shop, services));
    if (!steps.length) return;
    // Unlock audio from this tap (iOS) and start the first line straight away.
    if (voiceOn) primeLine(steps[0]!.voice, lang);
    if (portal === 'cashier' && location.pathname !== '/cashier') navigate('/cashier');
    setMode({ kind: 'run', guide, steps, index: 0 });
  };
  const close = () => {
    hush();
    if (mode?.kind === 'run' && mode.guide.kind === 'tour' && !progress?.[mode.guide.id])
      remember(mode.guide.id, 'skipped');
    setMode(null);
  };
  const finish = () => {
    if (mode?.kind !== 'run') return;
    remember(mode.guide.id, 'done');
    if (mode.guide.kind === 'task') setMode({ kind: 'finished' });
    else setMode(null);
  };

  // Leaving the screen (or signing out) silences him.
  useEffect(() => () => hush(), []);

  // Escape closes whatever the mascot is showing.
  useEffect(() => {
    if (!mode) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && close();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const tourGuide = guides.find((g) => g.id === tourId);
  const tasks = guides
    .filter((g) => g.kind === 'task')
    .sort(
      (a, b) =>
        Number(!!b.tabs?.includes(tab)) - Number(!!a.tabs?.includes(tab)) ||
        guides.indexOf(a) - guides.indexOf(b),
    );

  const muted = !voiceOn;
  return (
    <>
      <button
        type="button"
        className="guide-fab"
        data-guide="ask-perks"
        dir={ar ? 'rtl' : 'ltr'}
        lang={lang}
        data-open={mode?.kind === 'help' || undefined}
        aria-label={ar ? 'اسأل Perks: شرح خطوة بخطوة' : 'Ask Perks: step-by-step help'}
        aria-expanded={mode?.kind === 'help'}
        onClick={() => {
          if (mode?.kind === 'help') return close();
          if (voiceOn) primeLine(HELP_ASK.voice, lang);
          setMode({ kind: 'help' });
        }}
      >
        <MascotSprite mood="idle" size={44} className="guide-fab-face" />
        <span className="guide-fab-label">{ar ? 'اسأل Perks' : 'Ask Perks'}</span>
      </button>

      {mode?.kind === 'welcome' && (
        <GuideCard
          line={WELCOME[portal]}
          lang={lang}
          muted={muted}
          onClose={() => {
            store.set('perks-guide-later:' + portal, '1', true);
            setMode(null);
          }}
        >
          <div className="guide-actions">
            <button className="primary" autoFocus onClick={() => tourGuide && start(tourGuide)}>
              {ar ? 'يلا بينا' : 'Let’s go'}
            </button>
            <button
              className="secondary"
              onClick={() => {
                store.set('perks-guide-later:' + portal, '1', true);
                setMode(null);
              }}
            >
              {ar ? 'بعدين' : 'Later'}
            </button>
            <button
              className="text-button"
              onClick={() => {
                remember(tourId, 'skipped');
                setMode(null);
              }}
            >
              {ar ? 'مش محتاج' : 'No thanks'}
            </button>
          </div>
        </GuideCard>
      )}

      {mode?.kind === 'help' && (
        <GuideCard line={HELP_ASK} lang={lang} muted={muted} onClose={close} wide>
          <ul
            className="guide-tasks"
            aria-label={ar ? 'عاوز تعمل إيه؟' : 'What do you want to do?'}
          >
            {tasks.map((g) => (
              <li key={g.id}>
                <button type="button" onClick={() => start(g)}>
                  <span className="guide-task-icon">
                    <Icon name={g.icon} size={18} />
                  </span>
                  <span>{ar ? g.title.ar : g.title.en}</span>
                </button>
              </li>
            ))}
            {tourGuide && (
              <li>
                <button type="button" className="guide-task-tour" onClick={() => start(tourGuide)}>
                  <span className="guide-task-icon">
                    <Icon name="spark" size={18} />
                  </span>
                  <span>{ar ? 'اتفرّج على الجولة من الأول' : 'Watch the tour again'}</span>
                </button>
              </li>
            )}
          </ul>
          {ar && (
            <label className="guide-voice">
              <input
                type="checkbox"
                checked={voiceOn}
                onChange={(e) => setVoiceOn(e.target.checked)}
              />
              {portal === 'cashier' ? 'شغّل صوت الشرح (لو المحل هادي)' : 'شغّل صوت الشرح'}
            </label>
          )}
        </GuideCard>
      )}

      {mode?.kind === 'hint' && TAB_HINTS[mode.tab] && (
        <GuideCard line={TAB_HINTS[mode.tab]!} lang={lang} muted={muted} onClose={close} compact>
          <div className="guide-actions">
            <button className="secondary small" autoFocus onClick={close}>
              {ar ? 'تمام' : 'Got it'}
            </button>
            {tasks.some((g) => g.tabs?.includes(mode.tab)) && (
              <button
                className="text-button small"
                onClick={() => {
                  const task = tasks.find((g) => g.tabs?.includes(mode.tab));
                  if (task) start(task);
                }}
              >
                {ar ? 'وريني إزاي' : 'Show me how'}
              </button>
            )}
          </div>
        </GuideCard>
      )}

      {mode?.kind === 'run' && (
        <StepRunner
          key={mode.guide.id + ':' + mode.index}
          mode={mode}
          lang={lang}
          portal={portal}
          muted={muted}
          onMove={(index) => {
            if (index >= mode.steps.length) return finish();
            if (index < 0) return;
            setMode({ ...mode, index });
          }}
          onClose={close}
        />
      )}

      {mode?.kind === 'finished' && (
        <GuideCard line={TASK_DONE} lang={lang} muted={muted} onClose={close} compact>
          <div className="guide-actions">
            <button className="secondary small" autoFocus onClick={close}>
              {ar ? 'شكراً' : 'Thanks'}
            </button>
            <button
              className="text-button small"
              onClick={() => {
                if (voiceOn) primeLine(HELP_ASK.voice, lang);
                setMode({ kind: 'help' });
              }}
            >
              {ar ? 'حاجة تانية' : 'Something else'}
            </button>
          </div>
        </GuideCard>
      )}
    </>
  );
}

// ------------------------------------------------------------------ one step of a tour or task
function StepRunner({
  mode,
  lang,
  portal,
  muted,
  onMove,
  onClose,
}: {
  mode: Extract<Mode, { kind: 'run' }>;
  lang: Language;
  portal: GuidePortal;
  muted: boolean;
  onMove: (index: number) => void;
  onClose: () => void;
}) {
  const ar = lang === 'ar';
  const step = mode.steps[mode.index]!;
  const [target, setTarget] = useState<HTMLElement | null>(null);
  const [ready, setReady] = useState(!step.target && !step.tab);
  const [top, setTop] = useState(false);
  const card = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let live = true;
    (async () => {
      const switching = !!step.tab && portal === 'merchant' && currentTab() !== step.tab;
      if (switching) openTab(step.tab!);
      // A new tab needs a moment to render; otherwise a missing target is just not there.
      const el = step.target ? await waitForTarget(step.target, switching ? 1600 : 250) : null;
      if (!live) return;
      if (!el && step.optional) {
        onMove(mode.index + 1);
        return;
      }
      setTarget(el);
      setReady(true);
      if (el) {
        bringIntoView(el, card.current?.offsetHeight || 220);
        // Something fixed near the bottom (like the Ask Perks button): move the card up top.
        window.setTimeout(
          () => {
            if (!live) return;
            const r = el.getBoundingClientRect();
            const h = card.current?.offsetHeight || 220;
            setTop(r.bottom > window.innerHeight - h - 16 && r.top > h + 24);
          },
          reducedMotion() ? 0 : 420,
        );
      }
    })();
    return () => {
      live = false;
    };
  }, []);

  const last = mode.index === mode.steps.length - 1;
  return (
    <>
      {ready && <Spotlight target={target} />}
      <GuideCard
        ref={card}
        line={step}
        lang={lang}
        muted={muted}
        onClose={onClose}
        hidden={!ready}
        top={top}
        progress={mode.steps.length > 1 ? [mode.index + 1, mode.steps.length] : undefined}
      >
        <div className="guide-actions guide-step-actions">
          <button className="primary small" autoFocus onClick={() => onMove(mode.index + 1)}>
            {last ? (ar ? 'خلاص، فهمت' : 'Got it') : ar ? 'التالي' : 'Next'}
          </button>
          {mode.index > 0 && (
            <button className="secondary small" onClick={() => onMove(mode.index - 1)}>
              {ar ? 'رجوع' : 'Back'}
            </button>
          )}
        </div>
      </GuideCard>
    </>
  );
}

/** Dims the page except the target. It never blocks taps, so work can go on underneath. */
function Spotlight({ target }: { target: HTMLElement | null }) {
  const box = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!target) return;
    let frame = 0;
    const place = () => {
      const r = target.getBoundingClientRect();
      const el = box.current;
      if (el) {
        const pad = 8;
        el.style.transform = `translate(${r.left - pad}px, ${r.top - pad}px)`;
        el.style.width = r.width + pad * 2 + 'px';
        el.style.height = r.height + pad * 2 + 'px';
      }
      frame = requestAnimationFrame(place);
    };
    place();
    return () => cancelAnimationFrame(frame);
  }, [target]);
  if (!target) return <div className="guide-dim" aria-hidden="true" />;
  return <div ref={box} className="guide-spot" aria-hidden="true" />;
}

// ------------------------------------------------------------------ the mascot card
const GuideCard = forwardRef<
  HTMLDivElement,
  {
    line: GuideLine;
    lang: Language;
    muted: boolean;
    onClose: () => void;
    children?: ReactNode;
    progress?: [number, number];
    hidden?: boolean;
    compact?: boolean;
    wide?: boolean;
    top?: boolean;
  }
>(function GuideCard(
  { line, lang, muted, onClose, children, progress, hidden, compact, wide, top },
  ref,
) {
  const ar = lang === 'ar';
  const text = ar ? line.ar : line.en;
  const { talking, speak, voiced } = useMascotVoice(
    line.voice + (hidden ? ':wait' : ''),
    lang,
    text.length,
    muted || !!hidden,
  );
  const mood: MascotMood = line.mood;
  return (
    <div
      ref={ref}
      className={
        'guide-card' +
        (compact ? ' guide-card-compact' : '') +
        (wide ? ' guide-card-wide' : '') +
        (top ? ' guide-card-top' : '')
      }
      role="dialog"
      aria-modal="false"
      aria-label={ar ? 'Perks بيشرحلك' : 'Perks guide'}
      hidden={hidden}
      dir={ar ? 'rtl' : 'ltr'}
      lang={lang}
    >
      <MascotSprite mood={mood} talking={talking} size={compact ? 64 : 84} className="guide-face" />
      <div className="guide-body">
        <div className="guide-bubble" key={line.voice}>
          <p aria-live="polite">{text}</p>
          {voiced && hasVoice(line.voice, lang) && (
            <button
              type="button"
              className="guide-replay"
              aria-label={ar ? 'اسمعها تاني' : 'Play again'}
              onClick={() => speak(true)}
            >
              <Icon name="refresh" size={14} />
            </button>
          )}
        </div>
        {children}
      </div>
      {progress && (
        <span className="guide-count" aria-label={ar ? 'الخطوة' : 'Step'}>
          {progress[0]}/{progress[1]}
        </span>
      )}
      <button
        type="button"
        className="guide-close"
        aria-label={ar ? 'إغلاق' : 'Close'}
        onClick={onClose}
      >
        <Icon name="close" size={16} />
      </button>
    </div>
  );
});

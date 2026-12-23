import { useEffect, useRef, useState } from 'react';
import type { Language } from '../../../../packages/contracts/src/index.js';
import {
  distanceMeters,
  parseMapsPosition,
  SHORT_MAPS_LINK,
} from '../../../../packages/domain/src/geo.js';
import { api, errorText } from '../api.js';
import { locate } from '../visit-branch.js';
import { AreaMap, type MapPoint } from './AreaMap.js';
import { BRANCH_RANGES } from './CollectionSettings.js';

export interface BranchPlace {
  id: string;
  name: string;
  latitude: number | null;
  longitude: number | null;
  geofence_radius_m: number;
  nearby_alert: boolean;
}

/** The owner puts a branch on the map and says how far around it customers may ask from. */
export function BranchArea({
  branch,
  merchantId,
  lang,
  onClose,
  onSaved,
}: {
  branch: BranchPlace;
  merchantId: string;
  lang: Language;
  onClose: () => void;
  onSaved: () => Promise<void> | void;
}) {
  const ar = lang === 'ar',
    base = '/merchants/' + merchantId,
    [point, setPoint] = useState<MapPoint | null>(
      branch.latitude === null || branch.longitude === null
        ? null
        : { latitude: branch.latitude, longitude: branch.longitude },
    ),
    [you, setYou] = useState<MapPoint | null>(null),
    [address, setAddress] = useState(''),
    [link, setLink] = useState(''),
    [radius, setRadius] = useState(branch.geofence_radius_m),
    [nearby, setNearby] = useState(branch.nearby_alert),
    [locating, setLocating] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [note, setNote] = useState('');
  const phone = async () => {
    setLocating(true);
    setError('');
    setNote('');
    const at = await locate();
    setLocating(false);
    if (typeof at !== 'string') {
      setYou(at);
      return at;
    }
    setError(
      at === 'denied'
        ? ar
          ? 'الموقع مقفول على الجهاز ده. اسمح بيه من إعدادات المتصفح وجرّب تاني، أو دوس على مكان الفرع في الخريطة.'
          : 'Location is blocked on this device. Allow it in the browser settings and try again, or tap the branch on the map.'
        : ar
          ? 'الجهاز ماعرفش يحدد مكانه. جرّب من الموبايل، أو دوس على مكان الفرع في الخريطة.'
          : 'This device could not find its position. Try from a phone, or tap the branch on the map.',
    );
    return null;
  };
  const here = async () => {
    const at = await phone();
    if (!at) return;
    setPoint({ latitude: at.latitude, longitude: at.longitude });
    const metres = Math.round(at.accuracy);
    setNote(
      metres > 100
        ? ar
          ? `ده أقرب مكان عرفناه، بس الدقة ${metres} متر. حرّك الدبوس لحد باب المحل بالظبط.`
          : `This is the closest we found, but only to within ${metres} m. Move the pin to the shop's door.`
        : ar
          ? `ده مكانك دلوقتي، بدقة ${metres} متر. لو الدبوس مش على المحل بالظبط، حرّكه.`
          : `This is where you are, to within ${metres} m. If the pin is not exactly on the shop, move it.`,
    );
  };
  // A branch with no place yet: find the owner at once and show them on the map.
  const asked = useRef(false);
  useEffect(() => {
    if (point || asked.current) return;
    asked.current = true;
    void here();
  }, []);
  // The street's name under the map, so the owner can tell the pin is right.
  useEffect(() => {
    setAddress('');
    if (!point) return;
    let alive = true;
    const timer = window.setTimeout(() => {
      api<{ address: string | null }>(base + '/maps/address', {
        method: 'POST',
        body: { ...point, language: lang },
      })
        .then((found) => {
          if (alive) setAddress(found.address ?? '');
        })
        .catch(() => {
          /* A nicety: the map already shows the place. */
        });
    }, 700);
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [point?.latitude, point?.longitude, lang]);
  const readLink = async () => {
    const value = link.trim();
    setBusy(true);
    setError('');
    try {
      const position =
        parseMapsPosition(value) ??
        // The phone's "Share" button gives a short link; the server follows it to the pin.
        (SHORT_MAPS_LINK.test(value)
          ? await api<MapPoint>(base + '/maps/resolve', { method: 'POST', body: { url: value } })
          : null);
      if (!position)
        return setError(
          ar
            ? 'مش قادرين نقرا المكان. الصق لينك خرايط جوجل أو أرقام زي: 30.0444, 31.2357'
            : 'We could not read that place. Paste a Google Maps link or numbers like 30.0444, 31.2357',
        );
      setPoint(position);
      setLink('');
      setNote(ar ? 'المكان ظهر على الخريطة. راجعه واحفظ.' : 'Shown on the map. Check it and save.');
    } catch (e) {
      setError(errorText(e, lang));
    } finally {
      setBusy(false);
    }
  };
  const test = async () => {
    const at = point && (await phone());
    if (!at || !point) return;
    const away = Math.round(
      distanceMeters(at.latitude, at.longitude, point.latitude, point.longitude),
    );
    setNote(
      away <= radius
        ? ar
          ? `إنت على بعد ${away} متر من الفرع. هنعرف إن العميل هنا في الفرع ده ✓`
          : `You are ${away} m from the branch. A customer here is recognised at this branch ✓`
        : ar
          ? `إنت على بعد ${away} متر، يعني بره المساحة. لو إنت جوه المحل دلوقتي، كبّر المساحة.`
          : `You are ${away} m away, outside the area. If you are inside the shop now, make it larger.`,
    );
  };
  const save = async (clear = false) => {
    setBusy(true);
    setError('');
    try {
      const position = clear ? { latitude: null, longitude: null } : point;
      if (!position) return;
      await api(base + '/branches/' + branch.id + '/area', {
        method: 'PUT',
        body: { ...position, radius, nearbyAlert: nearby },
      });
      await onSaved();
      onClose();
    } catch (e) {
      setError(errorText(e, lang));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="modal-backdrop">
      <form
        className="dialog branch-area"
        role="dialog"
        aria-modal="true"
        aria-labelledby="branch-area-title"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <h2 id="branch-area-title">
          {ar ? 'مكان ' : 'Location of '}
          <bdi>{branch.name}</bdi>
        </h2>
        <p className="muted">
          {ar
            ? 'طلب العميل بيروح لكاشير أقرب فرع ليه، وبينبّه اللي معدي جنبك. المكان مش بيمنع حد من الطلب.'
            : 'Requests go to the cashier of the branch closest to the customer, and people passing by are alerted. It never stops anyone from asking.'}
        </p>
        <AreaMap
          point={point}
          radius={radius}
          you={you}
          lang={lang}
          onMove={(to) => {
            setPoint(to);
            setNote('');
            setError('');
          }}
        />
        {locating && (
          <p className="notice" role="status">
            {ar ? 'بنحدد مكانك…' : 'Finding where you are…'}
          </p>
        )}
        {address && (
          <p className="branch-area-address">
            <strong>{ar ? 'العنوان: ' : 'Address: '}</strong>
            <bdi>{address}</bdi>
          </p>
        )}
        {note && !locating && (
          <p className="notice" role="status">
            {note}
          </p>
        )}
        {error && (
          <p className="error-text" role="alert">
            {error}
          </p>
        )}
        <button
          type="button"
          className="secondary full"
          disabled={busy || locating}
          onClick={() => void here()}
        >
          {ar ? 'هات مكاني دلوقتي' : 'Use where I am now'}
        </button>
        <div>
          <strong>
            {ar ? `المساحة حوالين الفرع: ${radius} متر` : `Area around the branch: ${radius} m`}
          </strong>
          <div
            className="range-choices"
            role="radiogroup"
            aria-label={ar ? 'المساحة حوالين الفرع' : 'Area around the branch'}
          >
            {BRANCH_RANGES.map((range) => (
              <button
                type="button"
                key={range.metres}
                role="radio"
                aria-checked={radius === range.metres}
                className={radius === range.metres ? 'active' : ''}
                onClick={() => setRadius(range.metres)}
              >
                <strong>
                  {range.metres} {ar ? 'متر' : 'm'}
                </strong>
                <small>{ar ? range.ar : range.en}</small>
              </button>
            ))}
          </div>
          <label>
            {ar ? 'مساحة تانية (من 20 لـ 1000 متر)' : 'Another size (20 to 1000 m)'}
            <input
              type="number"
              inputMode="numeric"
              min={20}
              max={1000}
              required
              value={radius || ''}
              onChange={(e) => setRadius(Number(e.target.value))}
            />
          </label>
        </div>
        <details>
          <summary>{ar ? 'عندك لينك خرايط جوجل؟' : 'Have a Google Maps link?'}</summary>
          <label>
            {ar ? 'لينك خرايط جوجل أو الإحداثيات' : 'Google Maps link or coordinates'}
            <input
              dir="ltr"
              lang="en"
              inputMode="url"
              autoComplete="off"
              placeholder="https://maps.app.goo.gl/…"
              value={link}
              onChange={(e) => setLink(e.target.value)}
              onKeyDown={(e) => {
                if (e.key !== 'Enter') return;
                e.preventDefault();
                if (link.trim()) void readLink();
              }}
            />
          </label>
          <button
            type="button"
            className="secondary full"
            disabled={busy || !link.trim()}
            onClick={() => void readLink()}
          >
            {ar ? 'ورّيه على الخريطة' : 'Show on the map'}
          </button>
        </details>
        <label className="checkbox-label">
          <input type="checkbox" checked={nearby} onChange={(e) => setNearby(e.target.checked)} />
          <span>
            {ar ? 'نبّه العميل وهو معدي جنب الفرع' : 'Alert customers who pass near the branch'}
            <small>
              {ar
                ? 'لأي عميل حافظ كارتك في Apple Wallet أو Google Wallet. الموبايل هو اللي بيقرر المسافة والوقت.'
                : 'For customers who keep your card in Apple Wallet or Google Wallet. The phone decides how near and when.'}
            </small>
          </span>
        </label>
        <div className="branch-area-links">
          <button
            type="button"
            className="text-button"
            disabled={busy || locating || !point}
            onClick={() => void test()}
          >
            {ar ? 'جرّب من مكاني' : 'Test from here'}
          </button>
          {branch.latitude !== null && (
            <>
              <a
                className="text-button"
                target="_blank"
                rel="noreferrer"
                href={'https://www.google.com/maps?q=' + branch.latitude + ',' + branch.longitude}
              >
                {ar ? 'افتحه في خرايط جوجل' : 'Open in Google Maps'}
              </a>
              <button
                type="button"
                className="text-button"
                disabled={busy}
                onClick={() => void save(true)}
              >
                {ar ? 'شيل المكان' : 'Remove location'}
              </button>
            </>
          )}
        </div>
        <div className="form-actions">
          <button type="button" className="secondary" data-dialog-close onClick={onClose}>
            {ar ? 'إلغاء' : 'Cancel'}
          </button>
          <button className="primary" disabled={busy || !point}>
            {ar ? 'احفظ المكان' : 'Save location'}
          </button>
        </div>
      </form>
    </div>
  );
}

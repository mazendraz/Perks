import { useEffect, useState } from 'react';
import type { Language } from '../../../../packages/contracts/src/index.js';
import { parseMapsPosition, SHORT_MAPS_LINK } from '../../../../packages/domain/src/geo.js';
import { Icon } from '../../../../packages/ui/src/Icon.js';
import { api, errorText } from '../api.js';
import { locate } from '../visit-branch.js';
import { AreaMap, type MapPoint } from './AreaMap.js';

export const mapsLink = (at: MapPoint) =>
  'https://www.google.com/maps?q=' + at.latitude + ',' + at.longitude;

/** Choosing a place: the phone's position, a tap on the map, or a Google Maps link. */
export function usePlacePicker({
  point,
  setPoint,
  maps,
  lang,
}: {
  point: MapPoint | null;
  setPoint: (point: MapPoint) => void;
  /** Where the address and short links are looked up: `/merchants/:id/maps`. */
  maps: string;
  lang: Language;
}) {
  const ar = lang === 'ar',
    [you, setYou] = useState<MapPoint | null>(null),
    [address, setAddress] = useState(''),
    [link, setLink] = useState(''),
    [locating, setLocating] = useState(false),
    [reading, setBusy] = useState(false),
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
  // The street's name under the map, so the owner can tell the pin is right.
  useEffect(() => {
    setAddress('');
    if (!point) return;
    let alive = true;
    const timer = window.setTimeout(() => {
      api<{ address: string | null }>(maps + '/address', {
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
          ? await api<MapPoint>(maps + '/resolve', { method: 'POST', body: { url: value } })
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
  return {
    point,
    setPoint,
    lang,
    you,
    address,
    link,
    setLink,
    locating,
    reading,
    error,
    setError,
    note,
    setNote,
    phone,
    here,
    readLink,
  };
}
type Place = ReturnType<typeof usePlacePicker>;

/** The map with its pin, the street's name, and the button for "I am at the shop now". */
export function PlaceMap({
  place,
  radius,
  busy,
}: {
  place: Place;
  radius: number;
  busy?: boolean;
}) {
  const { point, setPoint, lang, you, locating, address, note, setNote, error, setError, here } =
      place,
    ar = lang === 'ar';
  return (
    <>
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
        disabled={busy || place.reading || locating}
        onClick={() => void here()}
      >
        {ar ? 'هات مكاني دلوقتي' : 'Use where I am now'}
      </button>
    </>
  );
}

/** For an owner who already has the shop on Google Maps. */
export function PlaceLink({ place, busy }: { place: Place; busy?: boolean }) {
  const { lang, link, setLink, readLink } = place,
    ar = lang === 'ar';
  return (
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
        disabled={busy || place.reading || !link.trim()}
        onClick={() => void readLink()}
      >
        {ar ? 'ورّيه على الخريطة' : 'Show on the map'}
      </button>
    </details>
  );
}

/**
 * A new branch's place, inside another form. Never required: left alone, the branch starts without
 * one and the owner sets it later from the Branches page.
 */
export function PlaceField({
  value,
  onChange,
  maps,
  lang,
  busy,
}: {
  value: MapPoint | null;
  onChange: (value: MapPoint | null) => void;
  maps: string;
  lang: Language;
  busy?: boolean;
}) {
  const ar = lang === 'ar',
    [open, setOpen] = useState(value !== null),
    place = usePlacePicker({ point: value, setPoint: onChange, maps, lang });
  return (
    <div
      className="place-field branch-area"
      role="group"
      aria-label={ar ? 'مكان الفرع' : 'Branch location'}
    >
      <strong>{ar ? 'مكان الفرع على الخريطة (اختياري)' : 'Branch location (optional)'}</strong>
      {open ? (
        <>
          <PlaceMap place={place} radius={75} busy={busy} />
          <PlaceLink place={place} busy={busy} />
          <button
            type="button"
            className="text-button"
            disabled={busy || place.locating}
            onClick={() => {
              onChange(null);
              place.setNote('');
              place.setError('');
              setOpen(false);
            }}
          >
            {ar ? 'هحطه بعدين' : 'Set it later'}
          </button>
        </>
      ) : (
        <>
          <button
            type="button"
            className="secondary full"
            disabled={busy}
            onClick={() => {
              setOpen(true);
              void place.here();
            }}
          >
            <Icon name="branch" size={18} /> {ar ? 'حدّد المكان على الخريطة' : 'Set it on the map'}
          </button>
          <small className="field-hint">
            {ar
              ? 'تقدر تعدّيها دلوقتي وتحط المكان بعدين من صفحة الفروع.'
              : 'You can skip this and set it later from the Branches page.'}
          </small>
        </>
      )}
    </div>
  );
}

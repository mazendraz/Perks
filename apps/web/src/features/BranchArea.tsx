import { useEffect, useRef, useState } from 'react';
import type { Language } from '../../../../packages/contracts/src/index.js';
import { distanceMeters } from '../../../../packages/domain/src/geo.js';
import { api, errorText } from '../api.js';
import type { MapPoint } from './AreaMap.js';
import { mapsLink, PlaceLink, PlaceMap, usePlacePicker } from './BranchPlace.js';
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
    [radius, setRadius] = useState(branch.geofence_radius_m),
    [nearby, setNearby] = useState(branch.nearby_alert),
    [busy, setBusy] = useState(false),
    place = usePlacePicker({ point, setPoint, maps: base + '/maps', lang }),
    { locating, phone, here, setError, setNote } = place;
  // A branch with no place yet: find the owner at once and show them on the map.
  const asked = useRef(false);
  useEffect(() => {
    if (point || asked.current) return;
    asked.current = true;
    void here();
  }, []);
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
        <PlaceMap place={place} radius={radius} busy={busy} />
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
        <PlaceLink place={place} busy={busy} />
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
                href={mapsLink({ latitude: branch.latitude, longitude: branch.longitude! })}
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

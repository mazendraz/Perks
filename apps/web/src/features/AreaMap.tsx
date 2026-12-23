import { useEffect, useRef, useState } from 'react';
import type { Circle, Map as LeafletMap, Marker } from 'leaflet';
import type { Language } from '../../../../packages/contracts/src/index.js';

export interface MapPoint {
  latitude: number;
  longitude: number;
}
/** Cairo, for an owner whose phone does not say where it is: they move the map and tap. */
const START: MapPoint = { latitude: 30.0444, longitude: 31.2357 };

/**
 * A branch and the area around it on a real map. The pin is dragged, or the map tapped, to correct
 * it. Tiles are OpenStreetMap's (https://operations.osmfoundation.org/policies/tiles/): they need
 * the credit on the map, a Referer, and their address in the site's img-src (deploy/Caddyfile).
 */
export function AreaMap({
  point,
  radius,
  you,
  lang,
  onMove,
}: {
  point: MapPoint | null;
  radius: number;
  /** Where the phone was last seen. */
  you?: MapPoint | null;
  lang: Language;
  onMove: (point: MapPoint) => void;
}) {
  const box = useRef<HTMLDivElement>(null),
    move = useRef(onMove),
    parts = useRef<{ L: typeof import('leaflet'); map: LeafletMap; pin?: Marker; area?: Circle }>(
      null,
    ),
    [ready, setReady] = useState(false),
    [failed, setFailed] = useState(false),
    ar = lang === 'ar';
  move.current = onMove;
  useEffect(() => {
    let alive = true,
      map: LeafletMap | undefined;
    // Loaded with the dialog only: customers' pages never carry it.
    void Promise.all([import('leaflet'), import('leaflet/dist/leaflet.css')])
      .then(([module]) => {
        if (!alive || !box.current) return;
        const L = (module as unknown as { default?: typeof module }).default ?? module;
        map = L.map(box.current, { attributionControl: false }).setView(
          [START.latitude, START.longitude],
          11,
        );
        L.control
          .attribution({ prefix: false })
          .addAttribution(
            '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a>',
          )
          .addTo(map);
        L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
          maxZoom: 19,
          // The site sends no Referer anywhere else; these tiles are refused without one.
          referrerPolicy: 'strict-origin-when-cross-origin',
        }).addTo(map);
        map.on('click', (event) =>
          move.current({ latitude: event.latlng.lat, longitude: event.latlng.lng }),
        );
        parts.current = { L, map };
        setReady(true);
      })
      .catch(() => {
        if (alive) setFailed(true);
      });
    return () => {
      alive = false;
      parts.current = null;
      map?.remove();
    };
  }, []);
  useEffect(() => {
    const now = parts.current;
    if (!ready || !now) return;
    if (!point) {
      now.pin?.remove();
      now.area?.remove();
      now.pin = now.area = undefined;
      return;
    }
    const at: [number, number] = [point.latitude, point.longitude],
      metres = Math.min(1000, Math.max(20, radius || 20));
    if (now.pin && now.area) {
      now.pin.setLatLng(at);
      now.area.setLatLng(at).setRadius(metres);
    } else {
      now.area = now.L.circle(at, { radius: metres, className: 'area-map-circle' }).addTo(now.map);
      now.pin = now.L.marker(at, {
        draggable: true,
        keyboard: true,
        title: ar ? 'مكان الفرع' : 'The branch',
        icon: now.L.divIcon({
          className: 'area-map-pin',
          iconSize: [28, 28],
          iconAnchor: [14, 34],
        }),
      }).addTo(now.map);
      now.pin.on('drag', () => now.area?.setLatLng(now.pin!.getLatLng()));
      now.pin.on('dragend', () => {
        const to = now.pin!.getLatLng();
        move.current({ latitude: to.lat, longitude: to.lng });
      });
    }
    // The whole area is always in view, whatever its size.
    now.map.fitBounds(now.area.getBounds(), { padding: [18, 18], maxZoom: 18 });
  }, [ready, point?.latitude, point?.longitude, radius]);
  useEffect(() => {
    const now = parts.current;
    if (!ready || !now || !you) return;
    const dot = now.L.circleMarker([you.latitude, you.longitude], {
      radius: 7,
      className: 'area-map-you',
      interactive: false,
    }).addTo(now.map);
    return () => {
      dot.remove();
    };
  }, [ready, you?.latitude, you?.longitude]);
  if (failed)
    return (
      <p className="muted">
        {ar
          ? 'الخريطة مافتحتش. المكان نفسه متحدد عادي.'
          : 'The map did not open. The place itself is fine.'}
      </p>
    );
  return (
    <div
      ref={box}
      className="area-map"
      dir="ltr"
      role="application"
      aria-label={ar ? 'خريطة مكان الفرع والمساحة حواليه' : 'Map of the branch and its area'}
    />
  );
}

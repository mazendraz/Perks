import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { logoBacking } from '../logo-backing.js';
import { shopPalette, type ShopColors } from '../shop-palette.js';

const MAX_SIDE = 640;
/** The logo's space on the card (join-card.css), to draw the outline at one visible thickness. */
const SHOWN = { width: 260, height: 109, outline: 1.4 };

const corners = (width: number, height: number) =>
  [0, width - 1, (height - 1) * width, height * width - 1].map((p) => p * 4);
/** A picture with an empty background: white in it is the logo itself, not paper around it. */
export function isCutOut(data: Uint8ClampedArray, width: number, height: number) {
  return corners(width, height).every((i) => data[i + 3]! < 16);
}

/** Where the drawing sits inside the picture, or null when the picture has no plain margin. */
export function logoBounds(
  data: Uint8ClampedArray,
  width: number,
  height: number,
): { x: number; y: number; width: number; height: number } | null {
  const at = (x: number, y: number) => (y * width + x) * 4;
  const cutOut = isCutOut(data, width, height);
  const blank = (i: number) =>
    data[i + 3]! < (cutOut ? 128 : 16) ||
    (!cutOut && data[i + 3]! > 240 && data[i]! > 238 && data[i + 1]! > 238 && data[i + 2]! > 238);
  if (!corners(width, height).every(blank)) return null;
  let left = width,
    top = height,
    right = -1,
    bottom = -1;
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      if (blank(at(x, y))) continue;
      if (x < left) left = x;
      if (x > right) right = x;
      if (y < top) top = y;
      if (y > bottom) bottom = y;
    }
  if (right < 0) return null;
  return { x: left, y: top, width: right - left + 1, height: bottom - top + 1 };
}

/**
 * The shop's logo drawn straight on the card: the white or empty margin of the uploaded picture
 * is cut off so the mark itself fills the height. A logo with its own colored background keeps it.
 * A logo with no background gets whatever keeps all of it visible (logo-backing.ts).
 */
export function JoinLogo({ src, colors }: { src: string; colors: ShopColors }) {
  const canvas = useRef<HTMLCanvasElement>(null),
    [state, setState] = useState<'loading' | 'mark' | 'paper' | 'plate' | 'tile' | 'failed'>(
      'loading',
    ),
    [plate, setPlate] = useState<string>();
  const { primary, accent, surface } = colors;
  useEffect(() => {
    let alive = true;
    const image = new Image();
    image.onload = () => {
      const target = canvas.current,
        scale = Math.min(1, MAX_SIDE / Math.max(image.naturalWidth, image.naturalHeight)),
        width = Math.round(image.naturalWidth * scale),
        height = Math.round(image.naturalHeight * scale),
        source = document.createElement('canvas');
      source.width = width;
      source.height = height;
      const from = source.getContext('2d'),
        to = target?.getContext('2d');
      if (!alive) return;
      if (!target || !from || !to || !width || !height) return setState('failed');
      from.drawImage(image, 0, 0, width, height);
      const pixels = from.getImageData(0, 0, width, height).data,
        bounds = logoBounds(pixels, width, height),
        box = bounds ?? { x: 0, y: 0, width, height };
      const paint = (pad = 0, under?: HTMLCanvasElement) => {
        target.width = box.width + pad * 2;
        target.height = box.height + pad * 2;
        if (under)
          for (let turn = 0; turn < 24; turn++) {
            const angle = (turn / 24) * 2 * Math.PI;
            to.drawImage(under, pad + Math.cos(angle) * pad, pad + Math.sin(angle) * pad);
          }
        to.drawImage(source, box.x, box.y, box.width, box.height, pad, pad, box.width, box.height);
      };
      if (!bounds || !isCutOut(pixels, width, height)) {
        paint();
        return setState(bounds ? 'paper' : 'tile');
      }
      const palette = shopPalette({ primary, accent, surface }),
        backing = logoBacking(
          from.getImageData(box.x, box.y, box.width, box.height).data,
          box.width,
          box.height,
          palette.card,
          [palette.shop, palette.accent, palette.title],
        );
      if (backing.kind === 'outline') {
        const under = document.createElement('canvas'),
          shape = under.getContext('2d');
        under.width = box.width;
        under.height = box.height;
        if (shape) {
          const image = shape.createImageData(box.width, box.height),
            ink = parseInt(palette.title.slice(1), 16);
          backing.parts.forEach((part, p) => {
            if (part) image.data.set([ink >> 16, (ink >> 8) & 255, ink & 255, 255], p * 4);
          });
          shape.putImageData(image, 0, 0);
        }
        const shown = Math.max(box.width / SHOWN.width, box.height / SHOWN.height);
        paint(Math.max(1, Math.round(shown * SHOWN.outline)), under);
      } else paint();
      setPlate(backing.kind === 'plate' ? backing.color : undefined);
      setState(backing.kind === 'plate' ? 'plate' : 'mark');
    };
    image.onerror = () => {
      if (alive) setState('failed');
    };
    image.src = src;
    return () => {
      alive = false;
    };
  }, [src, primary, accent, surface]);
  return (
    <span
      className="join-card-logo"
      data-state={state}
      style={plate ? ({ '--logo-plate': plate } as CSSProperties) : undefined}
      aria-hidden="true"
    >
      <canvas ref={canvas} />
    </span>
  );
}

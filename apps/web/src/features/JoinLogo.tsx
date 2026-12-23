import { useEffect, useRef, useState } from 'react';

const MAX_SIDE = 640;

/** Where the drawing sits inside the picture, or null when the picture has no plain margin. */
export function logoBounds(
  data: Uint8ClampedArray,
  width: number,
  height: number,
): { x: number; y: number; width: number; height: number } | null {
  const at = (x: number, y: number) => (y * width + x) * 4;
  const blank = (i: number) =>
    data[i + 3]! < 16 ||
    (data[i + 3]! > 240 && data[i]! > 238 && data[i + 1]! > 238 && data[i + 2]! > 238);
  const corners = [at(0, 0), at(width - 1, 0), at(0, height - 1), at(width - 1, height - 1)];
  if (!corners.every(blank)) return null;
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
 */
export function JoinLogo({ src }: { src: string }) {
  const canvas = useRef<HTMLCanvasElement>(null),
    [state, setState] = useState<'loading' | 'mark' | 'tile' | 'failed'>('loading');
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
      const bounds = logoBounds(from.getImageData(0, 0, width, height).data, width, height),
        box = bounds ?? { x: 0, y: 0, width, height };
      target.width = box.width;
      target.height = box.height;
      to.drawImage(source, box.x, box.y, box.width, box.height, 0, 0, box.width, box.height);
      setState(bounds ? 'mark' : 'tile');
    };
    image.onerror = () => {
      if (alive) setState('failed');
    };
    image.src = src;
    return () => {
      alive = false;
    };
  }, [src]);
  return (
    <span className="join-card-logo" data-state={state} aria-hidden="true">
      <canvas ref={canvas} />
    </span>
  );
}

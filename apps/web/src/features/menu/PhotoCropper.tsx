import { useEffect, useRef, useState } from 'react';
import { cropRect, type Crop, type DecodedImage } from '../../controls/image-prepare.js';

/**
 * The picture fills a frame of the given shape (square for items, wide for offers). The owner
 * drags it to choose what shows, and can zoom in. Nothing is uploaded until they confirm.
 */
export function PhotoCropper({
  image,
  aspect,
  ar,
  current,
  onDone,
  onCancel,
}: {
  image: DecodedImage;
  aspect: number;
  ar: boolean;
  /** Always holds the crop on screen, so closing the sheet can keep it. */
  current?: { current: Crop | null };
  onDone: (crop: Crop) => void;
  onCancel: () => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [position, setPosition] = useState({ x: 0.5, y: 0.5, zoom: 1 });
  const drag = useRef<{ x: number; y: number; start: typeof position } | null>(null);
  const crop = cropRect(image.width, image.height, aspect, position.x, position.y, position.zoom);
  if (current) current.current = crop;
  useEffect(() => {
    const element = canvas.current;
    if (!element) return;
    const context = element.getContext('2d')!;
    context.imageSmoothingQuality = 'high';
    context.clearRect(0, 0, element.width, element.height);
    context.drawImage(
      image.source,
      crop.sx,
      crop.sy,
      crop.sw,
      crop.sh,
      0,
      0,
      element.width,
      element.height,
    );
  }, [image, crop.sx, crop.sy, crop.sw, crop.sh]);
  const width = 600;
  const height = Math.round(width / aspect);
  const move = (dx: number, dy: number, from = position) => {
    const element = canvas.current;
    if (!element) return;
    const rect = cropRect(image.width, image.height, aspect, from.x, from.y, from.zoom);
    // Dragging the picture right shows more of its left side.
    const perPixel = rect.sw / element.clientWidth;
    const spareX = image.width - rect.sw;
    const spareY = image.height - rect.sh;
    setPosition({
      ...from,
      x: spareX > 0 ? Math.min(1, Math.max(0, from.x - (dx * perPixel) / spareX)) : 0.5,
      y: spareY > 0 ? Math.min(1, Math.max(0, from.y - (dy * perPixel) / spareY)) : 0.5,
    });
  };
  return (
    <div className="me-cropper">
      <canvas
        ref={canvas}
        width={width}
        height={height}
        style={{ aspectRatio: String(aspect) }}
        role="img"
        tabIndex={0}
        aria-label={
          ar
            ? 'اسحب الصورة علشان تختار الجزء اللي يبان. الأسهم بتحرّكها كمان.'
            : 'Drag the picture to choose what shows. Arrow keys move it too.'
        }
        onPointerDown={(event) => {
          event.currentTarget.setPointerCapture(event.pointerId);
          drag.current = { x: event.clientX, y: event.clientY, start: position };
        }}
        onPointerMove={(event) => {
          const from = drag.current;
          if (from) move(event.clientX - from.x, event.clientY - from.y, from.start);
        }}
        onPointerUp={() => (drag.current = null)}
        onPointerCancel={() => (drag.current = null)}
        onKeyDown={(event) => {
          const step = 12;
          const keys: Record<string, [number, number]> = {
            ArrowLeft: [step, 0],
            ArrowRight: [-step, 0],
            ArrowUp: [0, step],
            ArrowDown: [0, -step],
          };
          const delta = keys[event.key];
          if (!delta) return;
          event.preventDefault();
          move(delta[0], delta[1]);
        }}
      />
      <label className="me-zoom">
        <span>{ar ? 'تكبير' : 'Zoom'}</span>
        <input
          type="range"
          min={1}
          max={3}
          step={0.05}
          value={position.zoom}
          onChange={(event) => setPosition({ ...position, zoom: event.target.valueAsNumber })}
        />
      </label>
      <div className="me-cropper-actions">
        <button type="button" className="primary small" onClick={() => onDone(crop)}>
          {ar ? 'استخدم الصورة' : 'Use this photo'}
        </button>
        <button type="button" className="text-button" onClick={onCancel}>
          {ar ? 'اختار صورة تانية' : 'Choose another'}
        </button>
      </div>
    </div>
  );
}

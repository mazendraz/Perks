import { resolve } from 'node:path';
import { Worker } from 'node:worker_threads';
import sharp from 'sharp';
import { AppError } from '../errors.js';

const size = 320;
const longSide = 900;
const model = resolve('apps/api/models/u2netp.onnx');
const timeoutMs = 30_000;

type Answer = { id: number; mask?: Float32Array };
let worker: Worker | undefined;
let idle: NodeJS.Timeout | undefined;
let queue: Promise<unknown> = Promise.resolve();
let waiting = 0;
let next = 0;

function stop() {
  void worker?.terminate();
  worker = undefined;
}

/** Runs the model off the main thread, so stamping and scanning never wait for a photo. */
function infer(input: Float32Array) {
  clearTimeout(idle);
  if (!worker) {
    worker = new Worker(
      new URL(
        import.meta.url.endsWith('.ts') ? './cutout-worker.ts' : './cutout-worker.js',
        import.meta.url,
      ),
      { execArgv: [], resourceLimits: { maxOldGenerationSizeMb: 256 } },
    );
    worker.unref();
  }
  const current = worker;
  const id = ++next;
  return new Promise<Float32Array>((done, fail) => {
    const finish = (mask?: Float32Array) => {
      clearTimeout(timer);
      current.off('message', onMessage);
      current.off('error', onError);
      if (!mask) {
        stop();
        fail(new AppError('CUTOUT_UNAVAILABLE', 503, true));
        return;
      }
      // Give the memory back when nobody is adding photos.
      idle = setTimeout(stop, 120_000);
      idle.unref();
      done(mask);
    };
    const onMessage = (answer: Answer) => {
      if (answer.id === id) finish(answer.mask);
    };
    const onError = () => finish();
    const timer = setTimeout(() => finish(), timeoutMs);
    current.on('message', onMessage);
    current.once('error', onError);
    current.postMessage({ id, model, input });
  });
}

/** One photo at a time; a few may wait, the rest are asked to try again. */
function inOrder<T>(work: () => Promise<T>) {
  if (waiting >= 12) throw new AppError('CUTOUT_UNAVAILABLE', 503, true);
  waiting++;
  const result = queue.then(work).finally(() => waiting--);
  queue = result.catch(() => {});
  return result;
}

/**
 * Drops what the model left around the product: a smudge of shadow, the edge of another plate.
 * Everything in `mask` (0-255, `side` wide) that is not joined to a part with a solid core of its
 * own is cleared; a second real product (two cups) has one and stays.
 */
export function clearLeftovers(mask: Buffer, side: number) {
  const part = new Int32Array(mask.length);
  const solid = [0];
  for (let start = 0; start < mask.length; start++) {
    if (!mask[start] || part[start]) continue;
    const id = solid.push(0) - 1;
    const stack = [start];
    part[start] = id;
    while (stack.length) {
      const at = stack.pop()!;
      if (mask[at]! > 220) solid[id]!++;
      const x = at % side;
      for (const near of [
        x ? at - 1 : -1,
        x < side - 1 ? at + 1 : -1,
        at - side,
        at + side < mask.length ? at + side : -1,
      ])
        if (near >= 0 && mask[near] && !part[near]) {
          part[near] = id;
          stack.push(near);
        }
    }
  }
  const biggest = Math.max(...solid);
  for (let at = 0; at < mask.length; at++)
    if (part[at] && solid[part[at]!]! < biggest * 0.08) mask[at] = 0;
  clearHaze(mask, side);
}

/**
 * Drops the faint haze that is joined to the product but reaches away from it (its shadow on the
 * table, a bit of the background): only a short soft edge around solid parts is the product's own.
 */
function clearHaze(mask: Buffer, side: number) {
  const reach = Math.max(3, Math.round(side * 0.05));
  const steps = new Int32Array(mask.length).fill(-1);
  const queue: number[] = [];
  for (let at = 0; at < mask.length; at++)
    if (mask[at]! > 150) {
      steps[at] = 0;
      queue.push(at);
    }
  if (!queue.length) return;
  for (let head = 0; head < queue.length; head++) {
    const at = queue[head]!;
    if (steps[at] === reach) continue;
    const x = at % side;
    for (let down = -side; down <= side; down += side)
      for (let right = -1; right <= 1; right++) {
        const near = at + down + right;
        if (x + right < 0 || x + right >= side || near < 0 || near >= mask.length) continue;
        if (steps[near] !== -1 || !mask[near]) continue;
        steps[near] = steps[at]! + 1;
        queue.push(near);
      }
  }
  for (let at = 0; at < mask.length; at++) if (mask[at] && steps[at] === -1) mask[at] = 0;
}

/**
 * The product alone on a transparent background, trimmed to its edges. Returns null when the
 * photo has no clear product (a table, a room, a busy plate): the menu then frames the photo.
 */
export function cutOutProduct(photo: Buffer) {
  return inOrder(async () => {
    const source = await sharp(photo)
      .resize({ width: longSide, height: longSide, fit: 'inside', withoutEnlargement: true })
      .removeAlpha()
      .toColourspace('srgb')
      .raw()
      .toBuffer({ resolveWithObject: true });
    const { width, height } = source.info;
    const raw = { width, height, channels: 3 as const };
    const small = await sharp(source.data, { raw })
      .resize(size, size, { fit: 'fill' })
      .raw()
      .toBuffer();
    const peak = Math.max(
      1,
      small.reduce((most, value) => Math.max(most, value), 0),
    );
    const input = new Float32Array(3 * size * size);
    const mean = [0.485, 0.456, 0.406];
    const spread = [0.229, 0.224, 0.225];
    for (let at = 0; at < size * size; at++)
      for (let channel = 0; channel < 3; channel++)
        input[channel * size * size + at] =
          (small[at * 3 + channel]! / peak - mean[channel]!) / spread[channel]!;
    const found = await infer(input);
    let low = Infinity;
    let high = -Infinity;
    for (const value of found) {
      low = Math.min(low, value);
      high = Math.max(high, value);
    }
    const mask = Buffer.alloc(size * size);
    let solid = 0;
    let edge = 0;
    let unsure = 0;
    for (let at = 0; at < mask.length; at++) {
      const value = (found[at]! - low) / Math.max(1e-6, high - low);
      const x = at % size;
      if (value > 0.75) {
        solid++;
        if (!x || x === size - 1 || at < size || at >= size * (size - 1)) edge++;
      }
      if (value > 0.2 && value <= 0.75) unsure++;
      mask[at] = Math.round(Math.min(1, Math.max(0, (value - 0.16) / 0.68)) * 255);
    }
    const share = solid / mask.length;
    // A product cut by the frame on several sides would float with flat, sawn-off edges.
    if (share < 0.03 || share > 0.9 || unsure > solid * 0.6 || edge > size * 0.9) return null;
    clearLeftovers(mask, size);
    const alpha = await sharp(mask, { raw: { width: size, height: size, channels: 1 } })
      .resize(width, height, { fit: 'fill', kernel: 'cubic' })
      .toColourspace('b-w')
      .raw()
      .toBuffer();
    const rgba = Buffer.alloc(width * height * 4);
    let [left, top, right, bottom] = [width, height, -1, -1];
    for (let at = 0; at < width * height; at++) {
      const value = alpha[at]!;
      source.data.copy(rgba, at * 4, at * 3, at * 3 + 3);
      rgba[at * 4 + 3] = value;
      if (value > 40) {
        const x = at % width;
        const y = (at - x) / width;
        left = Math.min(left, x);
        right = Math.max(right, x);
        top = Math.min(top, y);
        bottom = Math.max(bottom, y);
      }
    }
    if (right - left < 24 || bottom - top < 24) return null;
    const output = await sharp(rgba, { raw: { width, height, channels: 4 } })
      .extract({ left, top, width: right - left + 1, height: bottom - top + 1 })
      .webp({ quality: 84, alphaQuality: 90 })
      .toBuffer({ resolveWithObject: true });
    return { bytes: output.data, width: output.info.width, height: output.info.height };
  });
}

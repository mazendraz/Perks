import { test } from 'node:test';
import assert from 'node:assert/strict';
import { logoBounds } from '../../apps/web/src/features/JoinLogo.js';
import { logoBacking } from '../../apps/web/src/logo-backing.js';

function picture(side: number, background: number[], mark?: [number, number, number, number]) {
  const data = new Uint8ClampedArray(side * side * 4);
  for (let y = 0; y < side; y++)
    for (let x = 0; x < side; x++) {
      const inside = mark && x >= mark[0] && x < mark[2] && y >= mark[1] && y < mark[3];
      data.set(inside ? [200, 30, 20, 255] : background, (y * side + x) * 4);
    }
  return data;
}

test('the white or empty margin around a shop logo is cut off', () => {
  const box = { x: 3, y: 2, width: 4, height: 6 };
  for (const background of [
    [255, 255, 255, 255],
    [0, 0, 0, 0],
  ])
    assert.deepEqual(logoBounds(picture(10, background, [3, 2, 7, 8]), 10, 10), box);
});

test('a logo with its own background, or an empty picture, is kept whole', () => {
  assert.equal(logoBounds(picture(10, [20, 40, 90, 255], [3, 2, 7, 8]), 10, 10), null);
  assert.equal(logoBounds(picture(10, [255, 255, 255, 255]), 10, 10), null);
});

const WHITE = [255, 255, 255, 255],
  BLACK = [30, 26, 26, 255],
  RED = [200, 30, 20, 255],
  CARD = '#FFFFF5';
/** A 100×100 logo with no background, made of colored boxes [x1, y1, x2, y2]. */
function cutOut(...boxes: [number[], number, number, number, number][]) {
  const data = new Uint8ClampedArray(100 * 100 * 4);
  for (const [color, x1, y1, x2, y2] of boxes)
    for (let y = y1; y < y2; y++) for (let x = x1; x < x2; x++) data.set(color, (y * 100 + x) * 4);
  return data;
}
const behind = (data: Uint8ClampedArray, ...plates: string[]) =>
  logoBacking(data, 100, 100, CARD, plates);

test('white at the edge of a logo with no background is not cut off as if it were paper', () => {
  assert.deepEqual(logoBounds(cutOut([WHITE, 10, 10, 90, 40], [BLACK, 20, 50, 80, 90]), 100, 100), {
    x: 10,
    y: 10,
    width: 80,
    height: 80,
  });
});

test('a logo that already shows on the card is left alone', () => {
  assert.equal(behind(cutOut([BLACK, 10, 10, 90, 90]), '#C81E14').kind, 'card');
  // White writing inside a colored badge, and a thin white sticker rim around it.
  const badge = cutOut([WHITE, 8, 8, 92, 92], [RED, 9, 9, 91, 91], [WHITE, 30, 40, 70, 60]);
  assert.equal(behind(badge, '#C81E14').kind, 'card');
});

test('a white logo gets the first shop color that shows all of it', () => {
  const logo = cutOut([WHITE, 10, 10, 90, 90]);
  assert.deepEqual(behind(logo, '#FFF3B0', '#C81E14'), { kind: 'plate', color: '#C81E14' });
});

test('white and black in one logo: a middle shop color, or an outline on the white part only', () => {
  const logo = cutOut([WHITE, 10, 10, 90, 40], [BLACK, 10, 50, 90, 90]);
  assert.deepEqual(behind(logo, '#141414', '#E0402F'), { kind: 'plate', color: '#E0402F' });
  const backing = behind(logo, '#141414', '#FFFFFF');
  assert.equal(backing.kind, 'outline');
  if (backing.kind !== 'outline') return;
  assert.equal(backing.parts[20 * 100 + 50], 1);
  assert.equal(backing.parts[70 * 100 + 50], 0);
});

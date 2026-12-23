import { test } from 'node:test';
import assert from 'node:assert/strict';
import { logoBounds } from '../../apps/web/src/features/JoinLogo.js';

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

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clearLeftovers } from '../../apps/api/src/storage/cutout.js';

const side = 40;
function box(mask: Buffer, x: number, y: number, size: number, value: number) {
  for (let row = y; row < y + size; row++) mask.fill(value, row * side + x, row * side + x + size);
}
const at = (mask: Buffer, x: number, y: number) => mask[y * side + x];

test('leftovers beside the product go; its soft edge and a second product stay', () => {
  const mask = Buffer.alloc(side * side);
  box(mask, 2, 2, 16, 90); // the cup's soft edge
  box(mask, 4, 4, 12, 255); // the cup
  box(mask, 24, 4, 8, 255); // a second cup
  box(mask, 24, 26, 8, 90); // a smudge of shadow
  box(mask, 4, 30, 2, 255); // a crumb
  clearLeftovers(mask, side);
  assert.equal(at(mask, 2, 2), 90);
  assert.equal(at(mask, 10, 10), 255);
  assert.equal(at(mask, 28, 8), 255);
  assert.equal(at(mask, 28, 30), 0);
  assert.equal(at(mask, 4, 30), 0);
});

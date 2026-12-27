import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openingValue } from '../../apps/web/src/features/step-draft.js';

const saved = { name: 'كافيه الياسمين', shopType: 'cafe' };
const kept = (from: unknown, value: unknown) =>
  JSON.stringify({ from: JSON.stringify(from), value });

test('a setup step opens with what was typed here, until it is saved from somewhere else', () => {
  assert.deepEqual(openingValue(null, saved), saved);
  const typed = { ...saved, name: 'كافيه الياسمين ٢' };
  assert.deepEqual(openingValue(kept(saved, typed), saved), typed, 'a refresh keeps the typing');
  const older = { name: '', shopType: null };
  assert.deepEqual(
    openingValue(kept({ name: '', shopType: null }, older), saved),
    saved,
    'an older empty copy never hides a saved name',
  );
  assert.deepEqual(openingValue(JSON.stringify(typed), saved), typed, 'a copy from before');
  assert.deepEqual(openingValue('{broken', saved), saved);
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ApiError } from '../../apps/web/src/api.js';
import { stampRetryable } from '../../apps/web/src/features/menu/order-follow.js';

test('a promised stamp is asked for again after a lost answer, not after a refusal', () => {
  for (const status of [0, 429, 500, 503])
    assert.equal(stampRetryable(new ApiError('X', status)), true, String(status));
  for (const status of [401, 403, 404, 409, 422])
    assert.equal(stampRetryable(new ApiError('X', status)), false, String(status));
});

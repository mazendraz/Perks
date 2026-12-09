import assert from 'node:assert/strict';
import { statSync } from 'node:fs';
import { test } from 'node:test';
import { ONBOARDING } from '../../apps/web/src/guide/guides.js';
import { RECORDED_VOICE } from '../../apps/web/src/guide/voice.js';

for (const { voice } of Object.values(ONBOARDING)) {
  test(`${voice} is registered and ships with a recording`, () => {
    assert.ok(RECORDED_VOICE.has(voice));
    const asset = new URL(`../../apps/web/public/mascot/voice/${voice}.mp3`, import.meta.url);
    assert.ok(statSync(asset).size > 0);
  });
}

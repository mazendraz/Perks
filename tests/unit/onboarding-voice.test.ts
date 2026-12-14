import assert from 'node:assert/strict';
import { existsSync, statSync } from 'node:fs';
import { test } from 'node:test';
import { ONBOARDING } from '../../apps/web/src/guide/guides.js';
import { RECORDED_VOICE } from '../../apps/web/src/guide/voice.js';

// Lines without a recording yet (e.g. the menu-only steps) show as text; a shipped file must not be empty.
for (const { voice } of Object.values(ONBOARDING)) {
  test(`${voice} offers audio only when its recording ships`, () => {
    const asset = new URL(`../../apps/web/public/mascot/voice/${voice}.mp3`, import.meta.url);
    const exists = existsSync(asset);
    assert.equal(RECORDED_VOICE.has(voice), exists);
    if (exists) assert.ok(statSync(asset).size > 0);
  });
}

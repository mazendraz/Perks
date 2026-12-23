import { test } from 'node:test';
import assert from 'node:assert/strict';
import { contrast, shopPalette } from '../../apps/web/src/shop-palette.js';

const shops = [
  { primary: '#6F3F22', accent: '#E2A85B', surface: '#FBF5EE' },
  { primary: '#D9481C', accent: '#FFFFFF', surface: '#FFFFFF' },
  { primary: '#FFE45C', accent: '#111111', surface: '#FFFDF0' },
  { primary: '#000000', accent: '#CBFF64', surface: '#F5F5F1' },
  { primary: '#FFFFFF', accent: '#FFFFFF', surface: '#FFFFFF' },
];

test('shop colors stay readable on the customer screens whatever the shop picked', () => {
  for (const colors of shops) {
    const p = shopPalette(colors);
    assert.ok(contrast(p.ink, p.shop) >= 3, colors.primary + ' ink on shop');
    assert.ok(contrast(p.accentInk, p.accent) >= 3, colors.accent + ' ink on accent');
    assert.ok(contrast(p.text, p.paper) >= 4.5, colors.primary + ' text on page');
    assert.ok(contrast(p.bandInk, p.band) >= 4.5, colors.primary + ' text on the reward band');
    for (const background of [p.card, p.page, '#FFFFFF']) {
      assert.ok(contrast(p.title, background) >= 7, colors.primary + ' join page title');
      assert.ok(contrast(p.quiet, background) >= 4.5, colors.primary + ' join page small text');
      assert.ok(contrast(p.strong, background) >= 4.5, colors.primary + ' join page link');
    }
  }
});

test('a dark shop color is used as is for text; a pale one is darkened', () => {
  assert.equal(shopPalette(shops[0]!).text, '#6F3F22');
  assert.notEqual(shopPalette(shops[2]!).text, '#FFE45C');
});

test('a broken saved color falls back instead of breaking the page', () => {
  const p = shopPalette({ primary: 'red', accent: '', surface: '' });
  assert.match(p.shop, /^#[0-9A-F]{6}$/);
  assert.match(p.accent, /^#[0-9A-F]{6}$/);
});

test("the join page is drawn in the shop's own three colors", () => {
  const p = shopPalette({ primary: '#6F3F22', accent: '#1F3A5F', surface: '#FBF5EE' });
  assert.equal(p.card, '#FBF5EE');
  assert.equal(p.title, '#1F3A5F');
  assert.equal(p.strong, '#6F3F22');
  // A pale second color cannot be read as text: the shop color is used instead.
  assert.equal(
    shopPalette({ primary: '#5A2D14', accent: '#FFFFFF', surface: '#FFFFFF' }).title,
    '#5A2D14',
  );
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  passJson,
  type AppleWalletSigner,
  type WalletCard,
} from '../../apps/api/src/wallet/apple-pass.js';
import { googleClass, type GoogleWallet } from '../../apps/api/src/wallet/google-wallet.js';

const card: WalletCard = {
  id: 'c',
  merchant_id: 'm',
  merchant_name: 'Double Zero',
  program_name: 'كارت القهوة',
  threshold: 6,
  display_balance: 4,
  pending_rewards: 0,
  primary_color: '#EF4524',
  accent_color: '#000000',
  stamp_shape: 'circle' as WalletCard['stamp_shape'],
  stamp_icon: 'coffee',
  stamp_style: 'solid',
  reward_title: 'قهوة مجانية',
  reward_terms: 'مرة واحدة',
  active: true,
  earning_active: true,
  places: [{ name: 'الزمالك', latitude: 30.06, longitude: 31.21 }],
};
const signer = { passTypeIdentifier: 'pass', teamIdentifier: 'team' } as AppleWalletSigner,
  pass = (changes: Partial<WalletCard>) =>
    passJson(
      { ...card, ...changes },
      { serial: 's', authToken: 't', origin: 'https://perks.example', signer },
    ) as { locations?: { latitude: number; relevantText: string }[] };

test('the lock screen line says where the customer is and what is left on the card', () => {
  assert.equal(
    pass({}).locations![0]!.relevantText,
    'إنت قريب من Double Zero الزمالك. فاضلك ختمين على مكافأتك، عدّي علينا!',
  );
  assert.match(pass({ pending_rewards: 1 }).locations![0]!.relevantText, /مكافأتك جاهزة/);
  assert.match(pass({ display_balance: 5 }).locations![0]!.relevantText, /ختم واحد/);
});

test('no places without branches on the map, or on a card that ended', () => {
  assert.equal(pass({ places: undefined }).locations, undefined);
  assert.equal(pass({ active: false }).locations, undefined);
});

test('Google gets the positions only', () => {
  const g = { issuerId: 'i' } as GoogleWallet;
  assert.deepEqual(googleClass(g, card, 'https://perks.example').merchantLocations, [
    { latitude: 30.06, longitude: 31.21 },
  ]);
  assert.equal(
    'merchantLocations' in googleClass(g, { ...card, places: undefined }, 'https://perks.example'),
    false,
  );
});

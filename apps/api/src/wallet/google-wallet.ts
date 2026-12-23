import { createHash, createSign } from 'node:crypto';
import sharp from 'sharp';
import { readFileSync } from 'node:fs';
import { programLanguage, texts, type WalletCard } from './apple-pass.js';
import { artworkSignature } from './pass-artwork.js';
import { walletTheme } from '../../../../packages/domain/src/wallet-theme.js';

export const GOOGLE_STRIP_PREFIX = '/api/v1/public/wallet/google/strips';
export const GOOGLE_LOGO_PREFIX = '/api/v1/public/wallet/google/logos';
export interface GoogleWallet {
  issuerId: string;
  clientEmail: string;
  privateKey: string;
  fetch: typeof fetch;
}
export function loadGoogleWallet(
  c: {
    GOOGLE_WALLET_ENABLED: string;
    GOOGLE_WALLET_ISSUER_ID?: string | undefined;
    GOOGLE_WALLET_SERVICE_ACCOUNT_FILE?: string | undefined;
  },
  fetchImpl: typeof fetch = fetch,
): GoogleWallet | null {
  if (c.GOOGLE_WALLET_ENABLED !== 'true') return null;
  const account = JSON.parse(readFileSync(c.GOOGLE_WALLET_SERVICE_ACCOUNT_FILE!, 'utf8')) as {
    client_email?: string;
    private_key?: string;
  };
  if (!account.client_email || !account.private_key)
    throw new Error('Google Wallet service account file is missing client_email or private_key.');
  return {
    issuerId: c.GOOGLE_WALLET_ISSUER_ID!,
    clientEmail: account.client_email,
    privateKey: account.private_key,
    fetch: fetchImpl,
  };
}

// Changes whenever the card face or its drawing code changes, so Google re-fetches the image.
export const stripVersion = (card: WalletCard) =>
  createHash('sha1')
    .update(
      JSON.stringify([
        artworkSignature(),
        card.threshold,
        card.display_balance,
        card.primary_color,
        card.accent_color,
        card.template,
        card.surface_color,
        card.id,
        card.stamp_shape,
        card.stamp_icon,
        card.stamp_style,
        // The "Your logo" edition draws the logo, so a new logo means a new picture.
        (card as { logo_asset_id?: string | null }).logo_asset_id ?? null,
        card.logo_mark_position ?? null,
        card.logo_mark_bleed ?? null,
      ]),
    )
    .digest('hex')
    .slice(0, 12);
const b64 = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');
export function signJwt(claims: Record<string, unknown>, privateKey: string) {
  const body = b64({ alg: 'RS256', typ: 'JWT' }) + '.' + b64(claims);
  return body + '.' + createSign('RSA-SHA256').update(body).sign(privateKey, 'base64url');
}
const localized = (ar: string, en: string) => ({
  defaultValue: { language: 'ar', value: ar },
  translatedValues: [{ language: 'en', value: en }],
});
export const classId = (g: GoogleWallet, card: { merchant_id: string }) =>
  g.issuerId + '.perks-merchant-' + card.merchant_id;
export const objectId = (g: GoogleWallet, key: string) => g.issuerId + '.perks-card-' + key;

const passField = (...paths: string[]) => ({
  firstValue: { fields: paths.map((fieldPath) => ({ fieldPath })) },
});

const merchantLocations = (card: WalletCard) =>
  (card.places ?? []).map(({ latitude, longitude }) => ({ latitude, longitude }));

export function googleClass(
  g: GoogleWallet,
  card: WalletCard & { logo_asset_id?: string | null },
  origin: string,
) {
  // Google crops the logo to a circle: this endpoint centres it on the card colour.
  const logo = card.logo_asset_id
    ? origin +
      GOOGLE_LOGO_PREFIX +
      '/' +
      card.merchant_id +
      '/' +
      card.logo_asset_id +
      '/' +
      walletTheme(card).background.slice(1) +
      '.png'
    : origin + '/icons/perks-512.png';
  const t = texts(card);
  return {
    id: classId(g, card),
    issuerName: card.merchant_name,
    // The shop name is already the header; the big title names the card, like the web card.
    programName: t.ar.edition_value,
    localizedProgramName: localized(t.ar.edition_value, t.en.edition_value),
    programLogo: {
      sourceUri: { uri: logo },
      contentDescription: localized('شعار ' + card.merchant_name, card.merchant_name + ' logo'),
    },
    hexBackgroundColor: walletTheme(card).background,
    countryCode: 'EG',
    classTemplateInfo: {
      cardTemplateOverride: {
        cardRowTemplateInfos: [
          {
            twoItems: {
              startItem: passField('object.loyaltyPoints.label', 'object.loyaltyPoints.balance'),
              endItem: passField(
                'object.secondaryLoyaltyPoints.label',
                'object.secondaryLoyaltyPoints.balance',
              ),
            },
          },
        ],
      },
      cardBarcodeSectionDetails: {
        firstTopDetail: {
          fieldSelector: passField('object.accountName', 'class.issuerName').firstValue,
        },
      },
    },
    // Google itself notifies someone who passes a branch; it writes the words.
    ...(card.places?.length ? { merchantLocations: merchantLocations(card) } : {}),
    reviewStatus: 'UNDER_REVIEW',
    multipleDevicesAndHoldersAllowedStatus: 'ONE_USER_ALL_DEVICES',
  };
}
export function googleObject(
  g: GoogleWallet,
  card: WalletCard & { fingerprint?: string },
  key: string,
  origin: string,
  version: string,
) {
  const t = texts(card);
  const lang = programLanguage(card);
  return {
    id: objectId(g, key),
    classId: classId(g, card),
    state: card.active ? 'ACTIVE' : 'INACTIVE',
    accountName: card.active ? card.customer_name || '' : '',
    loyaltyPoints: {
      label: t[lang].stamps_label,
      localizedLabel: localized(t.ar.stamps_label, t.en.stamps_label),
      balance: { string: `${Math.min(card.display_balance, card.threshold)}/${card.threshold}` },
    },
    // Same second field as the Apple pass. A balance cannot be translated, so the words live in
    // the label: a plain number of stamps left, or a gift once the reward is ready.
    ...(card.active
      ? {
          secondaryLoyaltyPoints:
            card.pending_rewards > 0
              ? {
                  label: lang === 'ar' ? 'مكافأتك جاهزة' : 'Reward ready',
                  localizedLabel: localized('مكافأتك جاهزة', 'Reward ready'),
                  balance: { string: '🎁' },
                }
              : {
                  label: lang === 'ar' ? 'أختام فاضلة' : 'Stamps to go',
                  localizedLabel: localized('أختام فاضلة', 'Stamps to go'),
                  balance: { int: Math.max(0, card.threshold - card.display_balance) },
                },
        }
      : {}),
    heroImage: {
      sourceUri: { uri: origin + GOOGLE_STRIP_PREFIX + '/' + key + '/' + version + '.png' },
      contentDescription: localized(t.ar.stamps_label, t.en.stamps_label),
    },
    textModulesData: [
      {
        id: 'status',
        localizedHeader: localized(t.ar.status_label, t.en.status_label),
        localizedBody: localized(t.ar.status_value, t.en.status_value),
      },
      {
        id: 'reward',
        localizedHeader: localized(t.ar.reward_label, t.en.reward_label),
        body: card.reward_title,
      },
      {
        id: 'howto',
        localizedHeader: localized(t.ar.open_label, t.en.open_label),
        localizedBody: localized(t.ar.open_value, t.en.open_value),
      },
    ],
    linksModuleData: {
      uris: [
        {
          id: 'card',
          // With its restore key: on a new phone this brings every card back (wallet/restore.ts).
          uri: card.open_url ?? origin + '/customer/' + card.id + '?wallet=1',
          localizedDescription: localized(t.ar.open_label, t.en.open_label),
        },
      ],
    },
  };
}
// "Add to Google Wallet": the signed JWT carries the class and object, so Google creates both on save.
export function saveUrl(
  g: GoogleWallet,
  card: WalletCard & { logo_asset_id?: string | null },
  key: string,
  origin: string,
  version: string,
) {
  const jwt = signJwt(
    {
      iss: g.clientEmail,
      aud: 'google',
      typ: 'savetowallet',
      iat: Math.floor(Date.now() / 1000),
      origins: [origin],
      payload: {
        loyaltyClasses: [googleClass(g, card, origin)],
        loyaltyObjects: [googleObject(g, card, key, origin, version)],
      },
    },
    g.privateKey,
  );
  return 'https://pay.google.com/gp/v/save/' + jwt;
}

let token: { value: string; expires: number; email: string } | null = null;
export async function accessToken(g: GoogleWallet) {
  if (token && token.email === g.clientEmail && token.expires > Date.now() + 60_000)
    return token.value;
  const now = Math.floor(Date.now() / 1000);
  const assertion = signJwt(
    {
      iss: g.clientEmail,
      scope: 'https://www.googleapis.com/auth/wallet_object.issuer',
      aud: 'https://oauth2.googleapis.com/token',
      iat: now,
      exp: now + 3600,
    },
    g.privateKey,
  );
  const r = await g.fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    signal: AbortSignal.timeout(10000),
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion,
    }).toString(),
  });
  if (!r.ok) throw new Error('Google Wallet token request failed: ' + r.status);
  const body = (await r.json()) as { access_token: string; expires_in: number };
  token = {
    value: body.access_token,
    expires: Date.now() + body.expires_in * 1000,
    email: g.clientEmail,
  };
  return token.value;
}
const api = 'https://walletobjects.googleapis.com/walletobjects/v1';
/**
 * PUT replaces the whole saved card, so fields we stopped sending (the old QR code, an old
 * reminder message) disappear. 404 means the customer never saved the card.
 */
export async function putGoogle(
  g: GoogleWallet,
  kind: 'loyaltyObject',
  id: string,
  body: Record<string, unknown>,
) {
  const r = await g.fetch(api + '/' + kind + '/' + encodeURIComponent(id), {
    method: 'PUT',
    headers: {
      authorization: 'Bearer ' + (await accessToken(g)),
      'content-type': 'application/json',
    },
    body: JSON.stringify(body),
  });
  return r.status;
}
type GoogleMessage = {
  id?: string;
  messageType?: string;
  displayInterval?: { end?: { date?: string }; endTime?: { date?: string } };
  [key: string]: unknown;
};
/**
 * PUT that keeps the shop's messages and reminders. addMessage stores them on the saved card, and a
 * plain PUT would delete them on the next stamp. Messages still in their display window are sent
 * back as plain TEXT, so Google shows them without notifying the customer a second time.
 * Returns the GET status when the card could not be read (404: never saved; 429/5xx: retry).
 */
export async function putGoogleKeepingMessages(
  g: GoogleWallet,
  id: string,
  body: Record<string, unknown>,
) {
  const url = api + '/loyaltyObject/' + encodeURIComponent(id);
  const existing = await g.fetch(url, {
    headers: { authorization: 'Bearer ' + (await accessToken(g)) },
    signal: AbortSignal.timeout(10000),
  });
  if (!existing.ok)
    return { status: existing.status, messages: [] as GoogleMessage[], read: false };
  const saved = (await existing.json().catch(() => ({}))) as { messages?: GoogleMessage[] };
  const now = Date.now();
  const messages = (saved.messages ?? [])
    .filter((m) => {
      const end = m.displayInterval?.end?.date ?? m.displayInterval?.endTime?.date;
      return !end || Date.parse(end) > now;
    })
    .map((m) => ({ ...m, messageType: 'TEXT' }));
  const status = await putGoogle(
    g,
    'loyaltyObject',
    id,
    messages.length ? { ...body, messages } : body,
  );
  return { status, messages, read: true };
}
// PATCH; 404 means the customer never saved the card, which is normal and not an error.
export async function patchGoogle(
  g: GoogleWallet,
  kind: 'loyaltyClass' | 'loyaltyObject',
  id: string,
  body: Record<string, unknown>,
) {
  const r = await g.fetch(api + '/' + kind + '/' + encodeURIComponent(id), {
    method: 'PATCH',
    headers: {
      authorization: 'Bearer ' + (await accessToken(g)),
      'content-type': 'application/json',
    },
    body: JSON.stringify(body),
  });
  return r.status;
}

export function patchGoogleLoyaltyClass(
  g: GoogleWallet,
  card: WalletCard & { logo_asset_id?: string | null },
  origin: string,
) {
  const klass = googleClass(g, card, origin);
  return patchGoogle(g, 'loyaltyClass', klass.id, {
    issuerName: klass.issuerName,
    programName: klass.programName,
    localizedProgramName: klass.localizedProgramName,
    programLogo: klass.programLogo,
    hexBackgroundColor: klass.hexBackgroundColor,
    // Sent empty too, so a branch taken off the map leaves the saved cards.
    merchantLocations: merchantLocations(card),
    // Google PATCH leaves omitted fields in place. Clear both old number layouts.
    accountIdLabel: null,
    localizedAccountIdLabel: null,
    classTemplateInfo: {
      ...klass.classTemplateInfo,
      cardBarcodeSectionDetails: {
        ...klass.classTemplateInfo.cardBarcodeSectionDetails,
        secondTopDetail: null,
      },
    },
  });
}

/**
 * Google crops the program logo to a circle and needs a filled square. The logo, as uploaded, is
 * centred at 70% on the card's own colour, so nothing new appears behind it.
 */
export async function googleLogoTile(source: Buffer, background: string) {
  const size = 660,
    inner = Math.round(size * 0.7);
  let trimmed = source;
  try {
    trimmed = await sharp(source).trim({ threshold: 12 }).png().toBuffer();
  } catch {
    // Nothing to trim.
  }
  const logo = await sharp(trimmed)
    .resize(inner, inner, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .png()
    .toBuffer();
  return sharp({ create: { width: size, height: size, channels: 4, background } })
    .composite([{ input: logo, gravity: 'centre' }])
    .png()
    .toBuffer();
}

/**
 * Google keeps a card it already has and ignores the save link's copy of it. So before a customer
 * (re)adds their card, the stored card and the shop's class are brought up to date: removing a card
 * from Google Wallet and adding it again then shows the current design, not the old one.
 * Best effort and bounded in time; a card Google does not have yet (404) is created by the link.
 */
export async function refreshSavedGoogleCard(
  g: GoogleWallet,
  card: WalletCard & { logo_asset_id?: string | null },
  key: string,
  origin: string,
  version: string,
  timeoutMs = 4000,
) {
  const work = (async () => {
    const { status } = await putGoogleKeepingMessages(
      g,
      objectId(g, key),
      googleObject(g, card, key, origin, version),
    );
    if (status === 200) await patchGoogleLoyaltyClass(g, card, origin);
    return status;
  })().catch(() => 0);
  return Promise.race([
    work,
    new Promise<number>((resolve) => setTimeout(() => resolve(0), timeoutMs).unref()),
  ]);
}

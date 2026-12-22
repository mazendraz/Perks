import {
  createHash,
  createPrivateKey,
  createPublicKey,
  sign,
  verify,
  type JsonWebKey,
} from 'node:crypto';
import { readFileSync } from 'node:fs';
import type { Config } from './config.js';
import { opaqueToken, safeEqual } from './crypto.js';

export const socialProviders = ['google', 'apple'] as const;
export type SocialProvider = (typeof socialProviders)[number];
export type SocialIdentity = {
  subject: string;
  /** Only an address the provider itself confirmed. */
  email: string | null;
  name: string | null;
};
const endpoints = {
  google: {
    authorize: 'https://accounts.google.com/o/oauth2/v2/auth',
    token: 'https://oauth2.googleapis.com/token',
    keys: 'https://www.googleapis.com/oauth2/v3/certs',
    issuers: ['https://accounts.google.com', 'accounts.google.com'],
    scope: 'openid email profile',
  },
  apple: {
    authorize: 'https://appleid.apple.com/auth/authorize',
    token: 'https://appleid.apple.com/auth/token',
    keys: 'https://appleid.apple.com/auth/keys',
    issuers: ['https://appleid.apple.com'],
    scope: 'name email',
  },
} as const;
const CLOCK_SKEW_SECONDS = 60;

export const socialEnabled = (c: Config): SocialProvider[] =>
  socialProviders.filter((provider) =>
    provider === 'google'
      ? c.GOOGLE_SIGNIN_CLIENT_ID && c.GOOGLE_SIGNIN_CLIENT_SECRET
      : c.APPLE_SIGNIN_SERVICE_ID && c.APPLE_SIGNIN_KEY_ID && c.APPLE_SIGNIN_KEY_FILE,
  );
const clientId = (c: Config, provider: SocialProvider) =>
  (provider === 'google' ? c.GOOGLE_SIGNIN_CLIENT_ID : c.APPLE_SIGNIN_SERVICE_ID)!;
export const callbackUrl = (c: Config, provider: SocialProvider) =>
  c.PUBLIC_APP_ORIGIN + '/api/v1/auth/social/' + provider + '/callback';

export function authorizeUrl(
  c: Config,
  provider: SocialProvider,
  flow: { state: string; nonce: string; verifier: string },
) {
  const url = new URL(endpoints[provider].authorize);
  url.search = new URLSearchParams({
    client_id: clientId(c, provider),
    redirect_uri: callbackUrl(c, provider),
    response_type: 'code',
    scope: endpoints[provider].scope,
    state: flow.state,
    nonce: flow.nonce,
    ...(provider === 'google'
      ? {
          code_challenge: createHash('sha256').update(flow.verifier).digest('base64url'),
          code_challenge_method: 'S256',
          prompt: 'select_account',
        }
      : // Apple only sends the name and email back in a form post.
        { response_mode: 'form_post' }),
  }).toString();
  return url.toString();
}

const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
/** Apple takes no fixed secret: each exchange carries a short-lived token signed with our key. */
function appleSecret(c: Config) {
  const now = Math.floor(Date.now() / 1000);
  const body =
    encode({ alg: 'ES256', kid: c.APPLE_SIGNIN_KEY_ID }) +
    '.' +
    encode({
      iss: c.APPLE_TEAM_ID,
      iat: now,
      exp: now + 300,
      aud: 'https://appleid.apple.com',
      sub: c.APPLE_SIGNIN_SERVICE_ID,
    });
  const key = createPrivateKey(readFileSync(c.APPLE_SIGNIN_KEY_FILE!));
  return (
    body +
    '.' +
    sign('sha256', Buffer.from(body), { key, dsaEncoding: 'ieee-p1363' }).toString('base64url')
  );
}

type Key = JsonWebKey & { kid?: string };
const keyCache = new Map<SocialProvider, { keys: Key[]; at: number }>();
async function signingKey(provider: SocialProvider, kid: string, http: typeof fetch) {
  const cached = keyCache.get(provider);
  const known =
    cached && Date.now() - cached.at < 3_600_000 && cached.keys.find((k) => k.kid === kid);
  if (known) return known;
  const response = await http(endpoints[provider].keys, { signal: AbortSignal.timeout(8000) });
  if (!response.ok) throw new Error('social: signing keys unavailable');
  const { keys } = (await response.json()) as { keys: Key[] };
  keyCache.set(provider, { keys, at: Date.now() });
  return keys.find((k) => k.kid === kid);
}

/** Swaps the one-time code for the person's identity, checking the token end to end. */
export async function exchangeCode(
  c: Config,
  provider: SocialProvider,
  code: string,
  flow: { nonce: string; verifier: string },
  http: typeof fetch = fetch,
): Promise<SocialIdentity> {
  const response = await http(endpoints[provider].token, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      client_id: clientId(c, provider),
      client_secret: provider === 'google' ? c.GOOGLE_SIGNIN_CLIENT_SECRET! : appleSecret(c),
      redirect_uri: callbackUrl(c, provider),
      ...(provider === 'google' ? { code_verifier: flow.verifier } : {}),
    }).toString(),
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) throw new Error('social: code refused (' + response.status + ')');
  const { id_token: token } = (await response.json()) as { id_token?: string };
  const [head, payload, signature] = (token ?? '').split('.');
  if (!head || !payload || !signature) throw new Error('social: no identity token');
  const header = JSON.parse(Buffer.from(head, 'base64url').toString()) as {
    alg?: string;
    kid?: string;
  };
  if (header.alg !== 'RS256' || !header.kid) throw new Error('social: unexpected token type');
  const jwk = await signingKey(provider, header.kid, http);
  if (
    !jwk ||
    !verify(
      'RSA-SHA256',
      Buffer.from(head + '.' + payload),
      createPublicKey({ key: jwk, format: 'jwk' }),
      Buffer.from(signature, 'base64url'),
    )
  )
    throw new Error('social: bad signature');
  const claims = JSON.parse(Buffer.from(payload, 'base64url').toString()) as Record<
    string,
    unknown
  >;
  const now = Date.now() / 1000;
  if (
    !(endpoints[provider].issuers as readonly string[]).includes(String(claims.iss)) ||
    claims.aud !== clientId(c, provider) ||
    typeof claims.exp !== 'number' ||
    claims.exp < now - CLOCK_SKEW_SECONDS ||
    typeof claims.nonce !== 'string' ||
    !safeEqual(claims.nonce, flow.nonce) ||
    typeof claims.sub !== 'string' ||
    !claims.sub
  )
    throw new Error('social: token claims rejected');
  // Apple sends booleans as text.
  const confirmed = claims.email_verified === true || claims.email_verified === 'true';
  return {
    subject: claims.sub,
    email: confirmed && typeof claims.email === 'string' ? claims.email.toLowerCase() : null,
    name: typeof claims.name === 'string' ? claims.name.trim().slice(0, 120) || null : null,
  };
}
export const newFlow = () => ({
  token: opaqueToken(),
  state: opaqueToken(),
  nonce: opaqueToken(),
  verifier: opaqueToken(),
});

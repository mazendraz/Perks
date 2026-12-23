import { createHash, createPublicKey, verify } from 'node:crypto';
import { isIP } from 'node:net';
import { safeEqual } from '../crypto.js';

/**
 * The two WebAuthn checks a customer passkey needs (W3C WebAuthn Level 2, sections 7.1 and 7.2).
 * Attestation is not requested, so there is no certificate to parse: the browser hands over the
 * public key itself, and everything that decides trust is checked here.
 */
const UP = 0x01,
  UV = 0x04,
  AT = 0x40;
export const ES256 = -7,
  RS256 = -257;

/** The site a passkey belongs to, or null where browsers do not allow passkeys (an IP address). */
export function passkeySite(origin: string) {
  const url = new URL(origin),
    host = url.hostname.replace(/^\[|\]$/g, '');
  if (isIP(host)) return null;
  return url.protocol === 'https:' || host === 'localhost' ? host : null;
}
const sha256 = (value: Buffer | string) => createHash('sha256').update(value).digest();
const bytes = (value: string) => Buffer.from(value, 'base64url');

/** The challenge this answer was signed for, once its type and origin are right. */
export function signedChallenge(
  clientDataJSON: string,
  type: 'webauthn.create' | 'webauthn.get',
  origin: string,
) {
  try {
    const data = JSON.parse(bytes(clientDataJSON).toString('utf8')) as Record<string, unknown>;
    return data.type === type &&
      data.origin === origin &&
      data.crossOrigin !== true &&
      typeof data.challenge === 'string'
      ? data.challenge
      : null;
  } catch {
    return null;
  }
}
function authenticator(data: Buffer, site: string) {
  if (
    data.length < 37 ||
    !safeEqual(data.subarray(0, 32).toString('hex'), sha256(site).toString('hex'))
  )
    return null;
  const flags = data[32]!;
  // User verification (Face ID, fingerprint, screen lock) is required, not only a tap.
  if (!(flags & UP) || !(flags & UV)) return null;
  return { flags, count: data.readUInt32BE(33) };
}
function publicKey(spki: string, algorithm: number) {
  const key = createPublicKey({ key: bytes(spki), format: 'der', type: 'spki' });
  const details = key.asymmetricKeyDetails;
  if (algorithm === ES256)
    return key.asymmetricKeyType === 'ec' && details?.namedCurve === 'prime256v1' ? key : null;
  return key.asymmetricKeyType === 'rsa' && (details?.modulusLength ?? 0) >= 2048 ? key : null;
}

export function checkNewPasskey(
  answer: { id: string; authenticatorData: string; publicKey: string; algorithm: number },
  site: string,
) {
  try {
    const data = bytes(answer.authenticatorData),
      result = authenticator(data, site);
    if (!result || !(result.flags & AT) || data.length < 55) return null;
    const length = data.readUInt16BE(53);
    if (data.subarray(55, 55 + length).toString('base64url') !== answer.id) return null;
    return publicKey(answer.publicKey, answer.algorithm) ? { count: result.count } : null;
  } catch {
    return null;
  }
}
export function checkPasskey(
  answer: { clientDataJSON: string; authenticatorData: string; signature: string },
  stored: { publicKey: string; algorithm: number },
  site: string,
) {
  try {
    const data = bytes(answer.authenticatorData),
      result = authenticator(data, site),
      key = publicKey(stored.publicKey, stored.algorithm);
    if (!result || !key) return null;
    const signed = Buffer.concat([data, sha256(bytes(answer.clientDataJSON))]);
    return verify('sha256', signed, key, bytes(answer.signature)) ? { count: result.count } : null;
  } catch {
    return null;
  }
}

import { api, ApiError, setCsrf } from './api.js';
import type { Session } from '../../../packages/contracts/src/index.js';

/**
 * The customer's account, opened by the phone's own lock (Face ID, a fingerprint). Safari, Chrome and
 * the home-screen app each keep their own cookies, but all of them can use the phone's passkeys.
 */
const path = '/customer/passkeys';
type Start = {
  challenge: string;
  site: string;
  user?: { id: string; name: string; displayName: string };
  saved?: string[];
  algorithms?: number[];
};
export type PasskeyState = { available: boolean; canAdd: boolean; saved: boolean };

const toBytes = (value: string) =>
  Uint8Array.from(atob(value.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const toText = (value: ArrayBuffer) =>
  btoa(Array.from(new Uint8Array(value), (n) => String.fromCharCode(n)).join(''))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');

let supported: Promise<boolean> | undefined;
/** This browser can ask for Face ID / fingerprint (browsers inside other apps usually cannot). */
export function passkeysSupported() {
  supported ??= (async () => {
    try {
      return (
        typeof PublicKeyCredential === 'function' &&
        (await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable()) &&
        (await api<PasskeyState>(path)).available
      );
    } catch {
      // Offline or a server error is not an answer: ask again next time.
      supported = undefined;
      return false;
    }
  })();
  return supported;
}
export const passkeyState = () => api<PasskeyState>(path);

/** What the phone's lock is called on this device. */
export function lockName(ar: boolean) {
  const apple = /iPhone|iPad|iPod|Macintosh/.test(navigator.userAgent);
  if (apple) return ar ? 'Face ID أو بصمتك' : 'Face ID or Touch ID';
  return ar ? 'بصمتك أو قفل الموبايل' : 'your fingerprint or screen lock';
}
/** The customer closed the phone's sheet, or it had nothing saved for Perks. */
export const passkeyCancelled = (error: unknown) =>
  error instanceof DOMException && ['NotAllowedError', 'AbortError'].includes(error.name);

export async function savePasskey() {
  const start = await api<Start>(path + '/start', { method: 'POST', body: { purpose: 'create' } });
  let made: PublicKeyCredential;
  try {
    made = (await navigator.credentials.create({
      publicKey: {
        challenge: toBytes(start.challenge),
        rp: { id: start.site, name: 'Perks' },
        user: { ...start.user!, id: toBytes(start.user!.id) },
        pubKeyCredParams: start.algorithms!.map((alg) => ({ type: 'public-key' as const, alg })),
        excludeCredentials: start.saved!.map((id) => ({
          type: 'public-key' as const,
          id: toBytes(id),
        })),
        authenticatorSelection: {
          authenticatorAttachment: 'platform',
          residentKey: 'required',
          requireResidentKey: true,
          userVerification: 'required',
        },
        attestation: 'none',
      },
    })) as PublicKeyCredential;
  } catch (error) {
    // The phone already holds this account's passkey.
    if (error instanceof DOMException && error.name === 'InvalidStateError') return;
    throw error;
  }
  const answer = made.response as AuthenticatorAttestationResponse,
    key = answer.getPublicKey();
  if (!key) throw new ApiError('PASSKEY_INVALID', 422);
  await api(path, {
    method: 'POST',
    body: {
      id: made.id,
      clientDataJSON: toText(answer.clientDataJSON),
      authenticatorData: toText(answer.getAuthenticatorData()),
      publicKey: toText(key),
      algorithm: answer.getPublicKeyAlgorithm(),
    },
  });
}
export const removePasskeys = () => api(path, { method: 'DELETE' });

/** Links this browser to the customer's account. The caller refreshes the session after it. */
export async function openWithPasskey() {
  // A browser that is already linked (to one shop, say) has a session token; a new one gets its own.
  try {
    setCsrf((await api<Session>('/session', { workspace: 'customer' })).csrfToken);
  } catch (error) {
    if (!(error instanceof ApiError) || error.status !== 401) throw error;
    setCsrf((await api<{ csrfToken: string }>('/customer/bootstrap')).csrfToken);
  }
  const start = await api<Start>(path + '/start', { method: 'POST', body: { purpose: 'use' } });
  const found = (await navigator.credentials.get({
    publicKey: {
      challenge: toBytes(start.challenge),
      rpId: start.site,
      userVerification: 'required',
    },
  })) as PublicKeyCredential;
  const answer = found.response as AuthenticatorAssertionResponse;
  const result = await api<{ csrfToken: string }>(path + '/open', {
    method: 'POST',
    body: {
      id: found.id,
      clientDataJSON: toText(answer.clientDataJSON),
      authenticatorData: toText(answer.authenticatorData),
      signature: toText(answer.signature),
      userHandle: answer.userHandle ? toText(answer.userHandle) : '',
    },
  });
  setCsrf(result.csrfToken);
}

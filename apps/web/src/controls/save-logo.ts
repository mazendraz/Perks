import { api, ApiError } from '../api.js';
import { prepareLogo } from './image-prepare.js';

/**
 * Prepares any reasonable logo in the browser (SVG, 5000px, 6 MB…) and publishes it.
 * Returns the colors suggested from it too, for the shop identity.
 */
export async function saveLogo<T>(merchantId: string, file: File, revision: number) {
  const { base64, pixels } = await prepareLogo(file);
  const key = crypto.randomUUID(),
    body = { base64, publishLogo: true };
  type Result = { asset: { id: string }; merchant: T };
  const send = () =>
    api<Result>('/merchants/' + merchantId + '/assets', { method: 'POST', body, key, revision });
  try {
    return { ...(await send()), pixels };
  } catch (error) {
    if (!(error instanceof ApiError) || error.code !== 'NETWORK_UNCERTAIN') throw error;
    const recovered = await api<{ status: string; result?: Result }>(
      '/operations/by-key?scope=' +
        encodeURIComponent('branding.logo:' + merchantId) +
        '&key=' +
        key,
    );
    return {
      ...(recovered.status === 'committed' && recovered.result ? recovered.result : await send()),
      pixels,
    };
  }
}

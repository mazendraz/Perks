import { api } from './api.js';

export interface PhonePosition {
  latitude: number;
  longitude: number;
  accuracy: number;
}
export interface VisitBranch {
  id: string;
  name: string;
  /** On the map, so the closest one can be found. */
  located?: boolean;
}

/** One reading of where the phone is. Asked for only when a request needs it. */
export const locate = () =>
  new Promise<PhonePosition | 'denied' | 'unavailable'>((resolve) => {
    if (!navigator.geolocation) return resolve('unavailable');
    const found = (p: GeolocationPosition) =>
      resolve({
        latitude: p.coords.latitude,
        longitude: p.coords.longitude,
        accuracy: Math.max(1, p.coords.accuracy),
      });
    navigator.geolocation.getCurrentPosition(
      found,
      (e) => {
        if (e.code === e.PERMISSION_DENIED) return resolve('denied');
        // No GPS fix (indoors, or a computer): the network's rougher answer, with its accuracy.
        navigator.geolocation.getCurrentPosition(
          found,
          (again) => resolve(again.code === again.PERMISSION_DENIED ? 'denied' : 'unavailable'),
          { enableHighAccuracy: false, timeout: 8000, maximumAge: 30000 },
        );
      },
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 0 },
    );
  });

export type VisitChoice =
  | { branchId: string }
  /** No position, or the shop has a branch missing from the map: the customer picks. */
  | { choose: VisitBranch[]; near?: string };

/**
 * The branch a request goes to: the one scanned, the only one, or the closest to the phone. How far
 * the customer is never stops a request; that branch's cashier accepts or rejects it.
 */
export async function visitBranch(
  membershipId: string,
  branches: VisitBranch[],
  picked?: string | null,
): Promise<VisitChoice> {
  const known =
    branches.find((branch) => branch.id === picked) ??
    (branches.length === 1 ? branches[0] : undefined);
  if (known) return { branchId: known.id };
  if (!branches.some((branch) => branch.located)) return { choose: branches };
  const location = await locate();
  if (typeof location === 'string') return { choose: branches };
  try {
    const nearest = await api<{ branchId: string | null; sure: boolean }>(
      '/me/memberships/' + encodeURIComponent(membershipId) + '/nearest-branch',
      { method: 'POST', body: { location } },
    );
    if (nearest.branchId && nearest.sure) return { branchId: nearest.branchId };
    return { choose: branches, near: nearest.branchId ?? undefined };
  } catch {
    return { choose: branches };
  }
}

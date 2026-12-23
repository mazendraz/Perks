import type { z } from 'zod';
import type { phonePosition } from '../../../packages/contracts/src/commands.js';
import { distanceMeters } from '../../../packages/domain/src/geo.js';
import type { DB } from './db.js';

type Position = z.infer<typeof phonePosition>;
export interface BranchArea {
  id: string;
  /** Null until the shop puts the branch on the map. */
  latitude: number | null;
  longitude: number | null;
  radius: number;
}
/** The open branches of the caller's own card. */
export async function memberBranchAreas(db: DB, membershipId: string) {
  return (await db.query<BranchArea>('SELECT * FROM member_branch_areas($1)', [membershipId])).rows;
}

/**
 * The branch closest to the phone, however far that is: its cashier gets the request and accepts or
 * rejects it. Where the customer is never stops a request. `sure` is false only when the shop has a
 * branch that is not on the map and the phone is outside the closest one, because the customer may
 * be at the missing branch.
 */
export function nearestBranch(
  areas: BranchArea[],
  at: Position,
): { branchId: string | null; sure: boolean } {
  const mapped = areas.filter((area) => area.latitude !== null && area.longitude !== null),
    [first] = mapped
      .map((area) => ({
        area,
        away: distanceMeters(at.latitude, at.longitude, area.latitude!, area.longitude!),
      }))
      .sort((a, b) => a.away - b.away);
  if (!first) return { branchId: null, sure: false };
  return {
    branchId: first.area.id,
    sure:
      mapped.length === areas.length ||
      // Phones are often tens of metres off; believe them about how much, up to a point.
      first.away <= first.area.radius + Math.min(at.accuracy, 200),
  };
}

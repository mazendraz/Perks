import { contactPhone } from './account-management.js';
import { z } from 'zod';
import { legalAcceptanceFields } from './legal.js';

export const enrollmentInput = z
  .object({
    merchantId: z.uuid(),
    programId: z.uuid(),
    programVersionId: z.uuid(),
    alias: z.string().trim().min(1).max(60),
    contactPhone: contactPhone.optional(),
    acceptedTerms: z.literal(true),
    acceptedTermsHash: z.string().regex(/^[a-f0-9]{64}$/),
    acceptedPrivacyVersion: legalAcceptanceFields.acceptedPrivacyVersion.optional(),
    acceptedPrivacyHash: legalAcceptanceFields.acceptedPrivacyHash.optional(),
    acceptedPrivacyLocale: legalAcceptanceFields.acceptedPrivacyLocale.optional(),
    source: z.enum(['qr', 'nfc', 'link']).default('link'),
    branchId: z.uuid().nullable().default(null),
    consents: z
      .object({
        email: z.boolean().default(false),
        sms: z.boolean().default(false),
        whatsapp: z.boolean().default(false),
      })
      .default({ email: false, sms: false, whatsapp: false }),
  })
  .strict();
export const awardInput = z
  .object({
    branchId: z.uuid(),
    membershipId: z.uuid(),
    quantity: z.number().int().min(1).max(100),
    purchaseReference: z
      .object({
        namespace: z.literal('manual').default('manual'),
        reference: z.string().trim().min(1).max(120),
        businessDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      })
      .strict(),
    presentationContext: z.string().max(200),
  })
  .strict();
export type AwardInput = z.infer<typeof awardInput>;
/** Where the customer's phone is, used for one check and never stored. */
export const phonePosition = z
  .object({
    latitude: z.number().min(-90).max(90),
    longitude: z.number().min(-180).max(180),
    accuracy: z.number().positive().max(100000),
  })
  .strict();
export const nearestBranchInput = z.object({ location: phonePosition }).strict();
export const nearestMenuBranchInput = z
  .object({ location: phonePosition, branches: z.array(z.uuid()).min(1).max(20) })
  .strict();
export const stampRequestInput = z
  .object({
    membershipId: z.uuid(),
    branchId: z.uuid(),
    placementCode: z.string().min(20).max(80).optional(),
  })
  .strict();
// A sticker tap or scan. Location is sent only after the server asked for it.
export const stampCollectionInput = z
  .object({
    membershipId: z.uuid(),
    branchId: z.uuid(),
    placementCode: z.string().min(20).max(80),
    location: phonePosition.optional(),
  })
  .strict();
// Independent switches. Every combination has one defined behaviour; the refinements
// reject only combinations that would hand out stamps with no control at all.
export const collectionSettingsInput = z
  .object({
    requireLocation: z.boolean(),
    requireCashier: z.boolean(),
    maxAccuracy: z.number().int().min(20).max(500),
    collectionsPerDay: z.number().int().min(1).max(50).nullable(),
    stampsPerDay: z.number().int().min(1).max(200).nullable(),
    limitWindow: z.enum(['local_day', 'rolling_24h']),
    cooldownMinutes: z.number().int().min(0).max(1440),
    defaultStamps: z.number().int().min(1).max(10),
    allowMultiple: z.boolean(),
    maxStampsPerCollection: z.number().int().min(1).max(100),
    welcomeStamps: z.number().int().min(0).max(10),
    autoBranchHourlyCap: z.number().int().min(1).max(1000),
    openCollectionAcknowledged: z.boolean(),
    // Optional so older clients keep working; omitted means "leave as is".
    revokeWindowMinutes: z.number().int().min(5).max(1440).optional(),
  })
  .strict()
  .superRefine((v, ctx) => {
    const issue = (path: string, message: string) =>
      ctx.addIssue({ code: 'custom', path: [path], message });
    if (!v.requireCashier && v.collectionsPerDay === null)
      issue('collectionsPerDay', 'Automatic stamps need a daily collection limit.');
    if (!v.requireCashier && v.defaultStamps > 3)
      issue('defaultStamps', 'Automatic collections give at most 3 stamps.');
    if (!v.requireCashier && !v.requireLocation && !v.openCollectionAcknowledged)
      issue('openCollectionAcknowledged', 'Confirm the shop accepts unverified collection.');
    if (v.defaultStamps > v.maxStampsPerCollection)
      issue('maxStampsPerCollection', 'The maximum cannot be below the default.');
    if (v.stampsPerDay !== null && v.stampsPerDay < v.defaultStamps)
      issue('stampsPerDay', 'The daily stamp limit cannot be below one collection.');
  });
export type CollectionSettings = z.infer<typeof collectionSettingsInput>;
export const branchPositionInput = z.union([
  z
    .object({
      latitude: z.number().min(-90).max(90),
      longitude: z.number().min(-180).max(180),
      radius: z.number().int().min(20).max(1000),
    })
    .strict(),
  z
    .object({ latitude: z.null(), longitude: z.null(), radius: z.number().int().min(20).max(1000) })
    .strict(),
]);
/** A shop owner's own branch: its area, and whether saved Wallet cards show up near it. */
export const branchAreaInput = z
  .object({
    latitude: z.number().min(-90).max(90).nullable(),
    longitude: z.number().min(-180).max(180).nullable(),
    radius: z.number().int().min(20).max(1000),
    nearbyAlert: z.boolean(),
  })
  .strict()
  .refine((value) => (value.latitude === null) === (value.longitude === null), {
    path: ['longitude'],
  });
export const mapsAddressInput = z
  .object({
    latitude: z.number().min(-90).max(90),
    longitude: z.number().min(-180).max(180),
    language: z.enum(['ar', 'en']),
  })
  .strict();
const clockTime = z.string().regex(/^([01][0-9]|2[0-3]):[0-5][0-9]$/);
/** One line of a cashier's week. A shift that ends at or before its start runs past midnight. */
export const staffShift = z
  .object({
    branchId: z.uuid(),
    /** 0 = Sunday. */
    days: z
      .array(z.number().int().min(0).max(6))
      .min(1)
      .max(7)
      .refine((days) => new Set(days).size === days.length),
    startsAt: clockTime,
    endsAt: clockTime,
  })
  .strict()
  .refine((shift) => shift.startsAt !== shift.endsAt, { path: ['endsAt'] });
export type StaffShift = z.infer<typeof staffShift>;
export const staffShiftsInput = z.object({ shifts: z.array(staffShift).max(20) }).strict();
export interface MyShift {
  /** This cashier has shifts, so outside them the screen is closed. */
  restricted: boolean;
  current: { branchId: string; endsAt: string }[];
  next: { branchId: string; branchName: string; startsAt: string } | null;
}
export const draftInput = z
  .object({
    data: z.record(z.string(), z.unknown()).superRefine((value, ctx) => {
      const walk = (item: unknown, path: (string | number)[]) => {
        if (!item || typeof item !== 'object') return;
        for (const [key, nested] of Object.entries(item)) {
          if (/password|credential|secret/i.test(key))
            ctx.addIssue({
              code: 'custom',
              path: [...path, key],
              message: 'Use the protected credentials endpoint for passwords.',
            });
          else walk(nested, [...path, key]);
        }
      };
      walk(value, []);
    }),
  })
  .strict();
export const draftActivationInput = z.object({ draftRevision: z.number().int().min(1) }).strict();
export const redemptionStartInput = z
  .object({ branchId: z.uuid(), presentationContext: z.string().max(200) })
  .strict();
export const redemptionDecisionInput = z
  .object({ approve: z.boolean(), code: z.string().regex(/^\d{6}$/) })
  .strict();
// The customer asks to redeem a reward; the branch they came through (from the shop's sticker) when known.
export const redeemRequestInput = z.object({ branchId: z.uuid().optional() }).strict();
// A cashier confirms or rejects a customer's redeem request at their branch.
export const redeemDecisionInput = z.object({ approve: z.boolean(), branchId: z.uuid() }).strict();
export const preferenceInput = z
  .object({ channel: z.enum(['email', 'sms', 'whatsapp', 'push']), granted: z.boolean() })
  .strict();
// The receipt number the cashier types to approve: free text, stored as typed, never unique.
export const receiptNote = z.string().trim().min(1).max(120);
// Approving a customer's scan needs only the receipt (and how many stamps). Rejecting can also block
// the customer at this shop; a plain rejection still needs a reason.
export const requestDecisionInput = z.discriminatedUnion('approve', [
  z
    .object({
      approve: z.literal(true),
      receipt: receiptNote,
      quantity: z.number().int().min(1).max(100),
    })
    .strict(),
  z
    .object({
      approve: z.literal(false),
      reason: z.string().trim().max(500).optional(),
      block: z.boolean().default(false),
    })
    .strict()
    .refine((v) => v.block || (v.reason?.length ?? 0) >= 4, {
      path: ['reason'],
      message: 'A rejection needs a reason.',
    }),
]);
// Block the customer behind a card at this shop. Where it came from is kept for the audit log.
export const customerBlockInput = z
  .object({
    membershipId: z.uuid(),
    origin: z.enum(['auto_stamp', 'request', 'manual']).default('manual'),
    originId: z.uuid().optional(),
  })
  .strict();
export const customerBlockOutput = z.object({
  blockId: z.uuid(),
  blocked: z.boolean(),
  changed: z.boolean(),
  operationId: z.uuid().optional(),
});
export const spamListItem = z.object({
  blockId: z.uuid(),
  membershipId: z.uuid().nullable(),
  alias: z.string(),
  attempts: z.number().int(),
  lastAttemptAt: z.string().nullable(),
  blockedAt: z.string(),
  origin: z.enum(['auto_stamp', 'request', 'manual']),
});
export type SpamListItem = z.infer<typeof spamListItem>;
export const spamListOutput = z.object({ blocks: z.array(spamListItem) });
export const enrollmentOutput = z.object({
  membershipId: z.uuid(),
  alreadyMember: z.boolean(),
  operationId: z.uuid(),
});
export const awardOutput = z.object({
  operationId: z.uuid(),
  transactionId: z.uuid(),
  reference: z.string(),
  // Null for an approved scan: its receipt is a note on the stamp, not a unique purchase.
  purchaseId: z.uuid().nullable(),
  // Approved scans only: the same receipt was already used at this shop (a warning, never a refusal).
  receiptAlreadyUsed: z.boolean().optional(),
  membershipId: z.uuid(),
  quantity: z.number().int(),
  balanceAfter: z.number().int(),
  accountRevision: z.number().int(),
  rewardGrants: z.array(
    z
      .object({
        id: z.uuid(),
        title: z.string(),
        terms: z.string(),
        status: z.string(),
        earned_at: z.string(),
        expires_at: z.string(),
      })
      .passthrough(),
  ),
  committedAt: z.string(),
  source: z.string(),
});
export const redemptionOutput = z.object({
  operationId: z.uuid(),
  transactionId: z.uuid(),
  reference: z.string(),
  rewardId: z.uuid(),
  title: z.string(),
  status: z.literal('redeemed'),
  cycleNumber: z.number().int().min(2),
  balanceAfter: z.number().int().min(0),
  accountRevision: z.number().int(),
  committedAt: z.string(),
});
export const failureOutput = z.object({
  error: z.object({
    code: z.string(),
    requestId: z.string().optional(),
    retryable: z.boolean().optional(),
    fields: z.array(z.object({ path: z.string(), code: z.string() })).optional(),
  }),
});

export const draftOutput = z.object({
  draft: z
    .object({
      id: z.uuid(),
      revision: z.number().int(),
      status: z.string(),
      data: z.record(z.string(), z.unknown()),
      updated_at: z.string(),
    })
    .passthrough(),
  operationId: z.uuid().optional(),
});
export const activationOutput = z.object({
  activationId: z.uuid(),
  operationId: z.uuid(),
  merchant: z.object({ id: z.uuid(), name: z.string(), slug: z.string() }).passthrough(),
  branches: z.array(z.object({ id: z.uuid(), name: z.string() }).passthrough()),
  programId: z.uuid(),
  versionId: z.uuid(),
  invitations: z.array(
    z.object({ id: z.uuid(), email: z.email(), status: z.string() }).passthrough(),
  ),
  accounts: z
    .array(
      z.object({
        id: z.uuid(),
        userId: z.uuid(),
        email: z.email(),
        role: z.enum(['owner', 'manager', 'cashier']),
        status: z.literal('active'),
      }),
    )
    .optional(),
  placements: z
    .array(z.object({ id: z.uuid(), branch_id: z.uuid(), label: z.string() }))
    .optional(),
  capabilities: z.record(z.string(), z.string()),
});
export const redemptionStartOutput = z.object({
  challengeId: z.uuid(),
  expiresAt: z.string(),
  code: z.string().regex(/^\d{6}$/),
  operationId: z.uuid(),
});
export const redemptionDecisionOutput = z.object({
  challengeId: z.uuid(),
  status: z.enum(['confirmed', 'declined']),
  operationId: z.uuid(),
});
export const requestDecisionOutput = z.union([
  awardOutput,
  z.object({ status: z.literal('rejected'), id: z.uuid(), operationId: z.uuid() }),
]);
export const preferenceOutput = z.object({
  preference: z.object({
    merchant_id: z.uuid(),
    user_id: z.uuid(),
    channel: z.string(),
    granted: z.boolean(),
    revision: z.number().int(),
    updated_at: z.string(),
  }),
});

// Taking back automatic stamps and resetting a card. The reason is kept in the correction history.
const correctionReason = z.string().trim().min(4).max(1000);
export const autoStampRevokeInput = z.object({ reason: correctionReason }).strict();
export const autoStampRevokeOutput = z.object({
  status: z.literal('applied'),
  correctionId: z.uuid(),
  originalTransactionId: z.uuid(),
  transactionId: z.uuid(),
  reference: z.string(),
  membershipId: z.uuid(),
  quantity: z.number().int(),
  balanceAfter: z.number().int(),
  accountRevision: z.number().int(),
  voidedRewards: z.array(z.uuid()),
  operationId: z.uuid(),
});
export const cardResetInput = z
  .object({ reason: correctionReason, blockAutoCollect: z.boolean().default(false) })
  .strict();
export const cardResetOutput = z.object({
  status: z.literal('applied'),
  correctionId: z.uuid(),
  transactionId: z.uuid(),
  reference: z.string(),
  membershipId: z.uuid(),
  previousBalance: z.number().int(),
  balanceAfter: z.literal(0),
  accountRevision: z.number().int(),
  voidedRewards: z.array(z.uuid()),
  autoCollectBlocked: z.boolean(),
  operationId: z.uuid(),
});
export const autoCollectBlockInput = z
  .object({ blocked: z.boolean(), reason: correctionReason.optional() })
  .strict()
  .refine((v) => !v.blocked || v.reason !== undefined, {
    path: ['reason'],
    message: 'Blocking needs a reason.',
  });
export const autoCollectBlockOutput = z.object({
  membershipId: z.uuid(),
  autoCollectBlocked: z.boolean(),
  blockedAt: z.string().nullable(),
  changed: z.boolean(),
  operationId: z.uuid(),
});
export const autoStampFeedItem = z.object({
  transactionId: z.uuid(),
  reference: z.string(),
  membershipId: z.uuid(),
  alias: z.string(),
  at: z.string(),
  quantity: z.number().int(),
  // An order's stamp comes off with the order's payment, never on its own.
  source: z.enum(['auto', 'welcome', 'order']),
  orderNumber: z.number().int().nullable(),
  branchId: z.uuid(),
  balanceAfter: z.number().int(),
  rewardEarned: z.boolean(),
  revoked: z.boolean(),
  // Counted toward a reward that was already redeemed: never revocable, for any role.
  usedInRedeemedReward: z.boolean(),
  customerBlocked: z.boolean(),
  revocableUntil: z.string().nullable(),
});
export type AutoStampFeedItem = z.infer<typeof autoStampFeedItem>;
export const autoStampFeedOutput = z.object({
  serverTime: z.string(),
  stamps: z.array(autoStampFeedItem),
});

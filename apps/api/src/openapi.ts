import {
  staffSecurityCommand,
  contactPhone,
} from '../../../packages/contracts/src/account-management.js';
import {
  cardTemplate,
  stampDesign,
  logoStyles,
  logoMarkPositions,
  LOGO_MARK_MAX_BLEED,
  brandFont,
} from '../../../packages/contracts/src/branding.js';
import {
  platformAdminInput,
  platformAdminCommand,
} from '../../../packages/contracts/src/platform-admin.js';
import {
  loginInput,
  changePasswordInput,
  resetRequestInput,
  resetPasswordInput,
} from '../../../packages/contracts/src/auth.js';
import { z } from 'zod';
import type { FastifySchema } from 'fastify';
import type swagger from '@fastify/swagger';
import type { OpenAPIV3 } from 'openapi-types';
import {
  enrollmentInput,
  enrollmentOutput,
  awardInput,
  awardOutput,
  draftInput,
  draftActivationInput,
  redemptionStartInput,
  redemptionDecisionInput,
  redeemRequestInput,
  redeemDecisionInput,
  redemptionOutput,
  requestDecisionInput,
  stampRequestInput,
  stampCollectionInput,
  collectionSettingsInput,
  branchAreaInput,
  mapsAddressInput,
  nearestBranchInput,
  branchPositionInput,
  staffShiftsInput,
  preferenceInput,
  failureOutput,
  draftOutput,
  activationOutput,
  redemptionStartOutput,
  redemptionDecisionOutput,
  requestDecisionOutput,
  preferenceOutput,
  autoStampRevokeInput,
  autoStampRevokeOutput,
  cardResetInput,
  cardResetOutput,
  autoCollectBlockInput,
  autoCollectBlockOutput,
  autoStampFeedOutput,
  autoStampFeedItem,
  customerBlockInput,
  customerBlockOutput,
  spamListOutput,
} from '../../../packages/contracts/src/commands.js';
import { brandTerms, provisioningInput } from '../../../packages/contracts/src/provisioning.js';
import { experienceInput } from './modules/experience.js';
import { guideProgressInput, guideProgressOutput } from '../../../packages/contracts/src/guides.js';
import { reminderSettingsInput } from '../../../packages/contracts/src/customer-reminders.js';
import { legalNoticeOutput, customerDeletionInput } from '../../../packages/contracts/src/legal.js';
import {
  subscriptionPaymentInput,
  subscriptionPauseInput,
  subscriptionVoidInput,
  subscriptionStateOutput,
} from '../../../packages/contracts/src/subscriptions.js';
import {
  customerRegistrationInput,
  customerLookupInput,
  customerPairingClaimInput,
  customerPairingStartInput,
  customerPairingDecisionInput,
  deviceNoticeInput,
} from '../../../packages/contracts/src/customer-identity.js';

type Contract = {
  body?: z.ZodType;
  response?: z.ZodType;
  key?: boolean;
  revision?: boolean;
  responseStatus?: number;
};
const contracts: Record<string, Contract> = {
  'GET /api/v1/public/legal': { response: legalNoticeOutput },
  'GET /api/v1/customer/deletion-status': { response: z.object({ deleted: z.boolean() }) },
  'POST /api/v1/me/privacy/delete': {
    body: customerDeletionInput,
    key: true,
    response: z.object({
      deleted: z.literal(true),
      alreadyDeleted: z.boolean().optional(),
      operationId: z.uuid(),
    }),
  },
  'GET /api/v1/platform/merchants/:m/subscription': { response: subscriptionStateOutput },
  'GET /api/v1/merchants/:m/subscription': { response: subscriptionStateOutput },
  'POST /api/v1/platform/merchants/:m/subscription/payments': {
    body: subscriptionPaymentInput,
    key: true,
    revision: true,
    response: z.object({
      paymentId: z.uuid(),
      subscription: subscriptionStateOutput,
      operationId: z.uuid(),
    }),
  },
  'PATCH /api/v1/platform/merchants/:m/subscription': {
    body: subscriptionPauseInput,
    key: true,
    revision: true,
    response: z.object({ subscription: subscriptionStateOutput, operationId: z.uuid() }),
  },
  'POST /api/v1/platform/merchants/:m/subscription/payments/:id/void': {
    body: subscriptionVoidInput,
    key: true,
    revision: true,
    response: z.object({ subscription: subscriptionStateOutput, operationId: z.uuid() }),
  },
  'GET /api/v1/customer/bootstrap': { response: z.object({ csrfToken: z.string() }) },
  'POST /api/v1/customer/register': {
    body: customerRegistrationInput,
    response: z.object({
      membershipId: z.uuid(),
      alreadyMember: z.boolean(),
      csrfToken: z.string(),
    }),
  },
  'POST /api/v1/merchants/:m/customer-recovery/search': { body: customerLookupInput },
  'POST /api/v1/merchants/:m/customer-pairings': {
    body: customerPairingClaimInput,
    response: z.object({ id: z.uuid(), status: z.enum(['approved', 'awaiting_approval']) }),
  },
  'GET /api/v1/merchants/:m/customer-pairings': {
    response: z.object({ pending: z.array(z.unknown()), flaggedStaff: z.array(z.unknown()) }),
  },
  'POST /api/v1/merchants/:m/customer-pairings/:id/decision': {
    body: customerPairingDecisionInput,
    response: z.object({ id: z.uuid(), status: z.enum(['approved', 'rejected']) }),
  },
  'PATCH /api/v1/merchants/:m/customer-recovery-settings': {
    body: z.object({ cashierEnabled: z.boolean() }).strict(),
    revision: true,
  },
  'GET /api/v1/customer/pairing-merchants/:m': {
    response: z.object({ merchantName: z.string(), merchantId: z.uuid() }),
  },
  'POST /api/v1/customer/pairings': {
    body: customerPairingStartInput,
    response: z.object({
      id: z.uuid(),
      status: z.string(),
      code: z.string().optional(),
      expiresAt: z.iso.datetime(),
      merchantName: z.string(),
    }),
  },
  'GET /api/v1/customer/pairings/:id': {
    response: z.object({ id: z.uuid(), status: z.string(), expiresAt: z.iso.datetime() }),
  },
  'POST /api/v1/customer/pairings/:id/consume': {
    response: z.object({ membershipId: z.uuid().nullable(), csrfToken: z.string() }),
  },
  'GET /api/v1/me/device-notices': { response: z.object({ notices: z.array(z.unknown()) }) },
  'POST /api/v1/me/device-notices/:id': { body: deviceNoticeInput },
  'POST /api/v1/me/experience': { body: experienceInput, key: true },
  'GET /api/v1/me/guides': { response: guideProgressOutput },
  'POST /api/v1/me/guides/:id': { body: guideProgressInput },
  'POST /api/v1/me/stamp-requests': { body: stampRequestInput, key: true },
  'POST /api/v1/me/stamp-collections': { body: stampCollectionInput, key: true },
  'PATCH /api/v1/platform/merchants/:m/stamp-collection-settings': {
    body: collectionSettingsInput,
    revision: true,
  },
  'POST /api/v1/me/memberships/:id/nearest-branch': {
    body: nearestBranchInput,
    response: z.object({
      branchId: z.uuid().nullable(),
      sure: z.boolean(),
    }),
  },
  'PUT /api/v1/merchants/:m/branches/:b/area': { body: branchAreaInput },
  'PUT /api/v1/merchants/:m/staff/:id/shifts': { body: staffShiftsInput },
  'POST /api/v1/merchants/:m/maps/address': {
    body: mapsAddressInput,
    response: z.object({ address: z.string().nullable() }),
  },
  'POST /api/v1/merchants/:m/maps/resolve': {
    body: z.object({ url: z.string().max(300) }).strict(),
    response: z.object({ latitude: z.number(), longitude: z.number() }),
  },
  'POST /api/v1/merchant-onboarding/maps/address': {
    body: mapsAddressInput,
    response: z.object({ address: z.string().nullable() }),
  },
  'POST /api/v1/merchant-onboarding/maps/resolve': {
    body: z.object({ url: z.string().max(300) }).strict(),
    response: z.object({ latitude: z.number(), longitude: z.number() }),
  },
  'POST /api/v1/platform/maps/address': {
    body: mapsAddressInput,
    response: z.object({ address: z.string().nullable() }),
  },
  'PUT /api/v1/platform/merchants/:m/branches/:b/position': { body: branchPositionInput },
  'POST /api/v1/platform/maps/resolve': {
    body: z.object({ url: z.string().max(300) }).strict(),
    response: z.object({ latitude: z.number(), longitude: z.number() }),
  },
  'PATCH /api/v1/merchants/:m/stamp-request-settings': {
    body: z.object({ dailyLimit: z.number().int().min(1).max(100) }).strict(),
    revision: true,
  },
  'POST /api/v1/platform/admins': { body: platformAdminInput, key: true },
  'POST /api/v1/platform/admins/:id/security': { body: platformAdminCommand, key: true },
  'POST /api/v1/merchants/:m/assets': {
    body: z
      .object({ base64: z.string().max(2800000), publishLogo: z.boolean().default(false) })
      .strict(),
  },
  'POST /api/v1/platform/provisioning-drafts/:id/credentials': {
    body: z
      .object({
        revision: z.number().int().positive(),
        accounts: z
          .array(
            z
              .object({
                email: z.email(),
                password: z.string().min(12).max(128).meta({ writeOnly: true }),
              })
              .strict(),
          )
          .min(1)
          .max(40),
      })
      .strict(),
    response: z.object({ emails: z.array(z.email()) }),
  },
  'GET /api/v1/platform/provisioning-drafts/:id/credentials': {
    response: z.object({ emails: z.array(z.email()) }),
  },
  'POST /api/v1/platform/provisioning-drafts/:id/logo': {
    body: z.object({ base64: z.string().max(2800000) }).strict(),
    response: z.object({
      asset: z.object({ id: z.uuid(), width: z.number(), height: z.number() }),
    }),
  },
  'POST /api/v1/platform/merchants/:m/accounts': {
    body: z
      .object({
        email: z.email(),
        password: z.string().min(12).max(128).meta({ writeOnly: true }),
        role: z.enum(['owner', 'manager', 'cashier']),
        branchIds: z.array(z.uuid()).min(1).max(10),
        maxQty: z.number().int().min(1).max(100),
      })
      .strict(),
    key: true,
  },
  'POST /api/v1/merchants/:m/invitations': {
    body: z
      .object({
        email: z.email(),
        password: z.string().min(12).max(128).meta({ writeOnly: true }).optional(),
        role: z.enum(['owner', 'manager', 'cashier']),
        branchIds: z.array(z.uuid()).min(1).max(10),
        maxQty: z.number().int().min(1).max(100),
      })
      .strict(),
    key: true,
  },
  'PATCH /api/v1/merchants/:m/branding': {
    body: z
      .object({
        contactPhone: contactPhone.optional(),
        contactEmail: z.email().optional(),
        name: z.string().min(2).max(120).optional(),
        primaryColor: z
          .string()
          .regex(/^#[0-9a-fA-F]{6}$/)
          .optional(),
        accentColor: z
          .string()
          .regex(/^#[0-9a-fA-F]{6}$/)
          .optional(),
        surfaceColor: z
          .string()
          .regex(/^#[0-9a-fA-F]{6}$/)
          .optional(),
        template: cardTemplate.optional(),
        logoStyle: z.enum(logoStyles).optional(),
        logoSize: z.number().int().min(32).max(72).optional(),
        logoMarkPosition: z.enum(logoMarkPositions).optional(),
        logoMarkBleed: z.number().int().min(0).max(LOGO_MARK_MAX_BLEED).optional(),
        stampShape: stampDesign.stampShape.removeDefault().optional(),
        stampIcon: stampDesign.stampIcon.removeDefault().optional(),
        stampStyle: stampDesign.stampStyle.removeDefault().optional(),
        terms: brandTerms.optional(),
        logoAssetId: z.uuid().nullable().optional(),
        brandFont: brandFont.optional(),
      })
      .strict(),
    revision: true,
  },
  'POST /api/v1/merchants/:m/staff/:id/security': { body: staffSecurityCommand, key: true },
  'POST /api/v1/platform/merchants/:m/whatsapp': {
    body: z.object({ message: z.string().trim().min(1).max(2000) }).strict(),
  },
  'POST /api/v1/merchants/:m/customer-outreach/:id/whatsapp': {
    body: z.object({ message: z.string().trim().min(1).max(2000) }).strict(),
  },
  'PATCH /api/v1/merchants/:m/customer-reminders': {
    body: reminderSettingsInput,
    key: true,
    revision: true,
  },
  'PATCH /api/v1/me/merchants/:m/contact': { body: z.object({ contactPhone }).strict() },
  'POST /api/v1/auth/login': {
    body: loginInput,
    response: z.object({
      csrfToken: z.string(),
      portal: z.enum(['platform', 'merchant', 'cashier', 'customer']),
    }),
  },
  'POST /api/v1/auth/register': {
    response: failureOutput,
    responseStatus: 403,
  },
  'POST /api/v1/auth/password/change': {
    body: changePasswordInput,
    response: z.object({
      csrfToken: z.string(),
      portal: z.enum(['platform', 'merchant', 'cashier', 'customer']),
    }),
  },
  'POST /api/v1/auth/password/reset-request': {
    body: resetRequestInput,
    response: z.object({ accepted: z.literal(true) }),
    responseStatus: 202,
  },
  'POST /api/v1/auth/password/reset': {
    body: resetPasswordInput,
    response: z.object({ changed: z.literal(true) }),
  },
  'POST /api/v1/me/memberships': { body: enrollmentInput, response: enrollmentOutput, key: true },
  'POST /api/v1/merchants/:m/stamp-awards': { body: awardInput, response: awardOutput, key: true },
  'POST /api/v1/platform/provisioning-drafts': {
    body: draftInput,
    response: draftOutput,
    key: true,
  },
  'PATCH /api/v1/platform/provisioning-drafts/:id': {
    body: draftInput,
    response: draftOutput,
    revision: true,
  },
  'DELETE /api/v1/platform/provisioning-drafts/:id': {
    response: z.object({ deleted: z.boolean() }),
  },
  'POST /api/v1/platform/provisioning-drafts/:id/activate': {
    body: draftActivationInput,
    response: activationOutput,
    key: true,
  },
  'POST /api/v1/merchants/:m/rewards/:r/redemption-challenges': {
    body: redemptionStartInput,
    response: redemptionStartOutput,
    key: true,
  },
  'POST /api/v1/me/redemption-challenges/:id/decision': {
    body: redemptionDecisionInput,
    response: redemptionDecisionOutput,
    key: true,
  },
  'POST /api/v1/merchants/:m/redemption-challenges/:id/complete': {
    body: z.object({}).strict(),
    response: redemptionOutput,
    key: true,
  },
  'POST /api/v1/me/rewards/:r/redeem-requests': { body: redeemRequestInput, key: true },
  'POST /api/v1/merchants/:m/redeem-requests/:id/decision': {
    body: redeemDecisionInput,
    key: true,
  },
  'POST /api/v1/merchants/:m/stamp-requests/:id/decision': {
    body: requestDecisionInput,
    response: requestDecisionOutput,
    key: true,
  },
  'GET /api/v1/merchants/:m/auto-stamps': { response: autoStampFeedOutput },
  'GET /api/v1/merchants/:m/auto-stamps/:txId': {
    response: z.object({ serverTime: z.string(), stamp: autoStampFeedItem }),
  },
  'GET /api/v1/merchants/:m/receipts/used': { response: z.object({ used: z.boolean() }) },
  'GET /api/v1/merchants/:m/customer-blocks': { response: spamListOutput },
  'POST /api/v1/merchants/:m/customer-blocks': {
    body: customerBlockInput,
    response: customerBlockOutput,
    key: true,
  },
  'POST /api/v1/merchants/:m/customer-blocks/:id/unblock': {
    body: z.object({}).strict(),
    response: customerBlockOutput,
    key: true,
  },
  'POST /api/v1/merchants/:m/auto-stamps/:txId/revoke': {
    body: autoStampRevokeInput,
    response: autoStampRevokeOutput,
    key: true,
  },
  'POST /api/v1/merchants/:m/memberships/:id/reset': {
    body: cardResetInput,
    response: cardResetOutput,
    key: true,
    revision: true,
  },
  'POST /api/v1/merchants/:m/memberships/:id/auto-block': {
    body: autoCollectBlockInput,
    response: autoCollectBlockOutput,
    key: true,
  },
  'PATCH /api/v1/me/merchants/:m/preferences': {
    body: preferenceInput,
    response: preferenceOutput,
  },
};
const json = (schema: z.ZodType): OpenAPIV3.SchemaObject =>
  z.toJSONSchema(schema, {
    target: 'openapi-3.0',
    io: 'input',
    unrepresentable: 'any',
  }) as OpenAPIV3.SchemaObject;
// Documentation-only transform: command handlers remain the sole validators.
// AJV never coerces numbers/booleans, removes properties or changes these bodies.
export const contractDocumentation: swagger.SwaggerTransform = ({ schema = {}, url, route }) => {
  if (url.includes('/auth/challenges') || url === '/api/v1/auth/mfa/verify')
    return { schema: { ...schema, hide: true }, url };
  const method = String(route.method).toUpperCase(),
    contract = contracts[method + ' ' + url];
  const publicRoute =
    url.startsWith('/api/v1/customer/') ||
    url.includes('/public/') ||
    (url.includes('/auth/') &&
      !['/api/v1/auth/mfa/verify', '/api/v1/auth/logout', '/api/v1/auth/password/change'].includes(
        url,
      )) ||
    url.includes('/health/') ||
    url === '/api/v1/local/mail';
  const headers: Record<string, unknown> = {},
    required: string[] = [];
  if (url.startsWith('/api/'))
    headers['x-nuqta-workspace'] = {
      type: 'string',
      enum: ['platform', 'merchant', 'cashier', 'customer'],
      description:
        'Selects the portal session and CSRF cookies. Portal authorization is checked on every request. Omit only for the legacy shared sign-in flow.',
    };
  if (url.startsWith('/api/') && !['GET', 'HEAD', 'OPTIONS'].includes(method)) {
    headers.Origin = {
      type: 'string',
      description: 'Must exactly match the configured public app origin.',
    };
    required.push('Origin');
  }
  if (
    (!publicRoute || url.startsWith('/api/v1/customer/')) &&
    !['GET', 'HEAD', 'OPTIONS'].includes(method)
  ) {
    headers['x-csrf-token'] = {
      type: 'string',
      description:
        'Session CSRF token, or the customer/bootstrap token before a device is bound. The exact configured Origin header is also required.',
    };
    required.push('x-csrf-token');
  }
  if (contract?.key) {
    headers['Idempotency-Key'] = {
      type: 'string',
      minLength: 8,
      maxLength: 120,
      pattern: '^[A-Za-z0-9:_-]+$',
    };
    required.push('Idempotency-Key');
  }
  if (contract?.revision) {
    headers['If-Match'] = {
      type: 'integer',
      minimum: url.endsWith('/customer-reminders') ? 0 : 1,
      description: 'The last observed resource revision.',
    };
    required.push('If-Match');
  }
  const params = Object.fromEntries(
    [...url.matchAll(/:([A-Za-z]+)/g)].map((m) => [
      m[1],
      { type: 'string', ...(['m', 'id', 'r'].includes(m[1]!) ? { format: 'uuid' } : {}) },
    ]),
  );
  const errors = Object.fromEntries(
    [400, 401, 403, 404, 409, 410, 422, 429, 500, 503].map((status) => [
      status,
      {
        ...json(failureOutput),
        description: 'Structured error; fields refer to the submitted command paths.',
      },
    ]),
  );
  const documented: FastifySchema = {
    ...schema,
    ...(Object.keys(params).length
      ? { params: { type: 'object', properties: params, required: Object.keys(params) } }
      : {}),
    ...(Object.keys(headers).length
      ? { headers: { type: 'object', properties: headers, required } }
      : {}),
    ...(contract?.body ? { body: json(contract.body) } : {}),
    response: {
      ...errors,
      [contract?.responseStatus || 200]: contract?.response
        ? json(contract.response)
        : {
            description:
              'Successful response. This route has no strict documented response DTO yet.',
          },
      ...(schema.response as Record<string, unknown> | undefined),
    },
    security: publicRoute ? [] : [{ session: [] }],
    ...(url.startsWith('/api/v1/platform/')
      ? {
          description:
            'Platform authorization and, in staging/production, fresh platform MFA are required. Legacy test sessions also require fresh MFA.',
        }
      : {}),
  };
  return { schema: documented, url };
};
export const activationDataSchema = json(provisioningInput);

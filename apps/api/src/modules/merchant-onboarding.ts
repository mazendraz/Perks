import { defaultMerchantTerms } from '../../../../packages/contracts/src/provisioning.js';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { authenticated } from '../auth.js';
import { transaction, type DB, type Pools } from '../db.js';
import { requireCondition } from '../errors.js';
import type { Config } from '../config.js';
import { sanitizeLogo } from '../storage/logo.js';
import { createFileStore } from '../storage/file-store.js';
import { tokenHash } from '../crypto.js';
import { platform } from '../policy.js';
import { transferMatchesOrder } from '../../../../packages/domain/src/onboarding-payment.js';
import {
  merchantOnboardingSetup,
  onboardingMenu,
  onboardingMenuAddons,
  onboardingServices,
  shopTypes,
} from '../../../../packages/contracts/src/merchant-onboarding.js';
import { randomBytes } from 'node:crypto';

const draftInput = z.object({
  revision: z.number().int().positive(),
  name: z.string().trim().max(120),
  setup: merchantOnboardingSetup.optional(),
  services: z.enum(onboardingServices).optional(),
  shopType: z.enum(shopTypes).optional(),
  menu: onboardingMenu.optional(),
});

const draftFields = 'id, details, revision, publication, logo_id';
/** Free trial of a self-service shop; kept in step with migration 076. */
const TRIAL_DAYS = 14;

export function merchantOnboardingModule(app: FastifyInstance, pools: Pools, c: Config) {
  const path = '/api/v1/merchant-onboarding/draft';
  const files = createFileStore(c);
  const orderPath = '/api/v1/merchant-onboarding/order';
  const orderFields =
    'id, plan_id, onboarding_plan_key(plan_id) AS plan_key, menu_addon, amount_minor, currency, duration_days, recipient_account';
  const reviewPath = '/api/v1/platform/onboarding-payments';

  app.get(path + '/:id/logo', async (req, reply) => {
    const actor = authenticated(req);
    const { id } = z.object({ id: z.uuid() }).parse(req.params);
    const logo = await transaction(
      pools.pool,
      async (db) =>
        (
          await db.query(
            'SELECT logo_image FROM merchant_onboarding_drafts WHERE id=$1 AND owner_id=$2',
            [id, actor.id],
          )
        ).rows[0]?.logo_image,
      actor,
    );
    requireCondition(logo, 'NOT_FOUND', 404);
    return reply.type('image/png').header('Cache-Control', 'no-store').send(logo);
  });

  app.post(path + '/:id/logo', { bodyLimit: 2_700_000 }, async (req) => {
    const actor = authenticated(req);
    requireCondition(actor.authMethod !== 'device' && !actor.preview, 'FORBIDDEN', 403);
    const { id } = z.object({ id: z.uuid() }).parse(req.params);
    const body = z
      .object({ image: z.base64().max(2_666_668), revision: z.number().int().positive() })
      .strict()
      .parse(req.body);
    const logo = await sanitizeLogo(body.image);
    return transaction(
      pools.pool,
      async (db) => {
        const saved = (
          await db.query(
            `UPDATE merchant_onboarding_drafts SET logo_id=gen_random_uuid(),logo_image=$1,
         logo_width=$2,logo_height=$3,revision=revision+1,updated_at=now()
         WHERE id=$4 AND owner_id=$5 AND merchant_id IS NULL AND revision=$6
         RETURNING ${draftFields}`,
            [logo.bytes, logo.width, logo.height, id, actor.id, body.revision],
          )
        ).rows[0];
        requireCondition(saved, 'REVISION_CONFLICT', 409);
        return { draft: saved };
      },
      actor,
    );
  });

  app.post(path + '/:id/correction', async (req) => {
    const actor = authenticated(req);
    requireCondition(actor.authMethod !== 'device' && !actor.preview, 'FORBIDDEN', 403);
    const { id } = z.object({ id: z.uuid() }).parse(req.params);
    return transaction(
      pools.pool,
      async (db) => {
        const correction = (await db.query('SELECT start_onboarding_correction($1) AS id', [id]))
          .rows[0].id;
        const result = await db.query(
          'SELECT id, amount_minor, recipient_account, submitted_reference, confirmed_at FROM merchant_onboarding_orders WHERE id=$1',
          [correction],
        );
        return { order: result.rows[0] };
      },
      actor,
    );
  });

  app.post(path + '/:id/publish', async (req) => {
    const actor = authenticated(req);
    requireCondition(actor.authMethod !== 'device' && !actor.preview, 'FORBIDDEN', 403);
    const { id } = z.object({ id: z.uuid() }).parse(req.params);
    const { revision } = z
      .object({ revision: z.number().int().positive() })
      .strict()
      .parse(req.body);
    return transaction(
      pools.pool,
      async (db) => {
        const draftShop = async () =>
          (
            await db.query(
              'SELECT merchant_id FROM merchant_onboarding_drafts WHERE id=$1 AND owner_id=$2',
              [id, actor.id],
            )
          ).rows[0]?.merchant_id;
        const alreadyLive = !!(await draftShop());
        const result = await db.query('SELECT publish_merchant_onboarding($1,$2) AS publication', [
          id,
          revision,
        ]);
        const publication = result.rows[0].publication;
        // Only on the first publish: a repeated one never brings back terms the owner removed.
        if (!alreadyLive && publication.services !== 'menu')
          await db.query("UPDATE merchants SET terms=$2 WHERE id=$1 AND terms=''", [
            publication.merchantId,
            defaultMerchantTerms,
          ]);
        const logo = (
          await db.query(
            'SELECT logo_id,logo_image FROM merchant_onboarding_drafts WHERE id=$1 AND owner_id=$2',
            [id, actor.id],
          )
        ).rows[0];
        if (logo?.logo_image) {
          const key = publication.merchantId + '/' + logo.logo_id + '.png';
          await files.put(key, logo.logo_image, { contentType: 'image/png' });
          await db.query('SELECT attach_onboarding_logo($1,$2)', [
            id,
            tokenHash(logo.logo_image.toString('base64')),
          ]);
        }
        // The sign-up's first menu: a shop with the menu gets it, live once it has an item.
        const menu = (
          await db.query(
            "SELECT details->'menu' AS menu FROM merchant_onboarding_drafts WHERE id=$1 AND owner_id=$2",
            [id, actor.id],
          )
        ).rows[0]?.menu;
        const parsed = menu ? onboardingMenu.safeParse(menu) : null;
        let menuCode: string | null = null;
        if (parsed?.success && publication.services !== 'loyalty') {
          const live = parsed.data.categories.some((category) => category.items.length);
          await db.query(
            `INSERT INTO merchant_menus(merchant_id, public_code, draft, published, revision)
             VALUES($1,$2,$3::jsonb,CASE WHEN $4 THEN $3::jsonb ELSE NULL END,2)
             ON CONFLICT (merchant_id) DO NOTHING`,
            [
              publication.merchantId,
              randomBytes(16).toString('hex'),
              JSON.stringify(parsed.data),
              live,
            ],
          );
          menuCode =
            (
              await db.query(
                // Only a menu with items is published, so only then is there a link to share.
                'SELECT public_code FROM merchant_menus WHERE merchant_id=$1 AND published IS NOT NULL',
                [publication.merchantId],
              )
            ).rows[0]?.public_code ?? null;
        }
        return { publication: menuCode ? { ...publication, menuCode } : publication };
      },
      actor,
    );
  });

  app.get(reviewPath, async (req) => {
    const actor = authenticated(req);
    platform(actor);
    // pending: every transfer awaiting review (default); live: the ones whose shop is already
    // running on them; verified / rejected: the latest decisions.
    const { status } = z
      .object({ status: z.enum(['pending', 'live', 'verified', 'rejected']).default('pending') })
      .parse(req.query ?? {});
    const where = {
      pending: 'o.receipt_key IS NOT NULL AND o.confirmed_at IS NULL AND o.rejected_at IS NULL',
      live: "o.receipt_key IS NOT NULL AND o.confirmed_at IS NULL AND o.rejected_at IS NULL AND m.status='active'",
      verified: 'o.confirmed_at IS NOT NULL',
      rejected: 'o.rejected_at IS NOT NULL',
    }[status];
    const order =
      status === 'verified'
        ? 'o.confirmed_at DESC'
        : status === 'rejected'
          ? 'o.rejected_at DESC'
          : 'o.receipt_submitted_at NULLS FIRST, o.created_at';
    return transaction(
      pools.pool,
      async (db) => {
        const result = await db.query(
          `SELECT o.id, o.amount_minor, o.currency, o.recipient_account, o.submitted_reference,
                o.receipt_key, o.receipt_submitted_at, d.details->>'name' AS shop_name,
                p.key AS plan_key, p.name_ar AS plan_name_ar, p.name_en AS plan_name_en,
                u.display_name AS owner_name,
                CASE WHEN u.email LIKE '%.invalid' THEN NULL ELSE u.email END AS owner_email,
                u.login_phone AS owner_phone,
                -- Live means customers can use it now: a paused shop awaiting a correction is not.
                coalesce(m.status='active', false) AS live,
                o.corrects_order_id IS NOT NULL AS correction, o.purpose,
                onboarding_payment_status(o) AS payment_status, o.period_start, o.period_end,
                o.confirmed_at, o.confirmed_reference, o.rejected_at, o.rejection_reason,
                (SELECT count(*)::int FROM merchant_onboarding_orders x
                 WHERE x.draft_id=o.draft_id AND x.rejected_at IS NOT NULL) AS earlier_rejections
         FROM merchant_onboarding_orders o JOIN merchant_onboarding_drafts d ON d.id=o.draft_id
         JOIN plans p ON p.id=o.plan_id JOIN users u ON u.id=d.owner_id
         LEFT JOIN merchants m ON m.id=d.merchant_id
         WHERE ${where}
         ORDER BY ${order} LIMIT 100`,
        );
        const counts = (
          await db.query(
            `SELECT count(*) FILTER (WHERE o.receipt_key IS NOT NULL AND o.confirmed_at IS NULL AND o.rejected_at IS NULL)::int AS pending,
                    count(*) FILTER (WHERE o.receipt_key IS NOT NULL AND o.confirmed_at IS NULL AND o.rejected_at IS NULL AND m.status='active')::int AS live
             FROM merchant_onboarding_orders o JOIN merchant_onboarding_drafts d ON d.id=o.draft_id
             LEFT JOIN merchants m ON m.id=d.merchant_id`,
          )
        ).rows[0];
        return { orders: result.rows, counts };
      },
      actor,
    );
  });

  app.post(reviewPath + '/:id/reject', async (req) => {
    const actor = authenticated(req);
    platform(actor);
    const { id } = z.object({ id: z.uuid() }).parse(req.params);
    const { receiptKey, reason } = z
      .object({
        receiptKey: z.uuid(),
        reason: z.string().trim().min(4).max(500),
      })
      .strict()
      .parse(req.body);
    return transaction(
      pools.pool,
      async (db) => {
        const result = await db.query(
          `UPDATE merchant_onboarding_orders
         SET rejected_at=clock_timestamp(), rejected_by=$1, rejection_reason=$2
         WHERE id=$3 AND receipt_key=$4 AND confirmed_at IS NULL AND rejected_at IS NULL
         RETURNING id`,
          [actor.id, reason, id, receiptKey],
        );
        requireCondition(result.rowCount, 'REVISION_CONFLICT', 409);
        return { rejected: true };
      },
      actor,
    );
  });

  // A rejection taken back: the same transfer returns to the review list.
  app.post(reviewPath + '/:id/reopen', async (req) => {
    const actor = authenticated(req);
    platform(actor);
    const { id } = z.object({ id: z.uuid() }).parse(req.params);
    return transaction(
      pools.pool,
      async (db) => {
        await db.query('SELECT reopen_onboarding_order($1)', [id]);
        return { reopened: true };
      },
      actor,
    );
  });

  app.get(reviewPath + '/:id/receipt', async (req, reply) => {
    const actor = authenticated(req);
    platform(actor);
    const { id } = z.object({ id: z.uuid() }).parse(req.params);
    const { version } = z.object({ version: z.uuid() }).parse(req.query);
    const receipt = await transaction(
      pools.pool,
      async (db) =>
        (
          await db.query(
            'SELECT receipt_image FROM merchant_onboarding_orders WHERE id=$1 AND receipt_key=$2',
            [id, version],
          )
        ).rows[0]?.receipt_image,
      actor,
    );
    requireCondition(receipt, 'NOT_FOUND', 404);
    return reply.header('Cache-Control', 'no-store').type('image/png').send(receipt);
  });

  app.post(reviewPath + '/:id/confirm', async (req) => {
    const actor = authenticated(req);
    platform(actor);
    const { id } = z.object({ id: z.uuid() }).parse(req.params);
    const body = z
      .object({
        receiptKey: z.uuid(),
        reference: z.string().trim().min(3).max(120),
        amountMinor: z.number().int().positive(),
        recipientAccountId: z.string().trim().min(1).max(120),
      })
      .strict()
      .parse(req.body);
    return transaction(
      pools.pool,
      async (db) => {
        const order = (
          await db.query(
            `SELECT amount_minor,currency,recipient_account,receipt_key,confirmed_at,confirmed_reference,rejected_at
         FROM merchant_onboarding_orders WHERE id=$1 FOR UPDATE`,
            [id],
          )
        ).rows[0];
        requireCondition(
          order && !order.rejected_at && order.receipt_key === body.receiptKey,
          'REVISION_CONFLICT',
          409,
        );
        requireCondition(
          transferMatchesOrder(
            {
              amountMinor: order.amount_minor,
              currency: order.currency,
              recipientAccountId: order.recipient_account,
            },
            { ...body, currency: 'EGP', direction: 'incoming', status: 'settled' },
          ),
          'ONBOARDING_TRANSFER_MISMATCH',
          422,
        );
        if (order.confirmed_at) {
          requireCondition(order.confirmed_reference === body.reference, 'REVISION_CONFLICT', 409);
          return { confirmed: true };
        }
        await db.query(
          `UPDATE merchant_onboarding_orders SET confirmed_reference=$1, confirmed_by=$2,
         confirmed_at=clock_timestamp() WHERE id=$3`,
          [body.reference, actor.id, id],
        );
        return { confirmed: true };
      },
      actor,
    );
  });

  // The owner's view of a self-service shop's payments: is the latest transfer verified, under
  // review or rejected, and may a renewal be paid now? Shops not set up by self sign-up get null.
  const billingPath = '/api/v1/merchant-onboarding/billing';
  const billingState = async (db: DB, merchantId: string, ownerId: string) => {
    const row = (
      await db.query(
        `SELECT d.id AS draft_id, s.current_period_end, s.price_minor, s.status AS subscription_status,
                q.amount_minor AS next_minor, q.billing_period AS next_period, np.key AS next_plan,
                np.name_ar AS next_plan_ar, np.name_en AS next_plan_en, q.plan_id<>s.plan_id AS plan_changes,
                s.trial_ends_at,
                m.status AS merchant_status, merchant_service_open(d.merchant_id) AS service_open,
                o.id AS order_id, o.purpose, onboarding_payment_status(o) AS payment_status,
                o.amount_minor, o.submitted_reference, o.receipt_submitted_at, o.rejection_reason,
                o.period_start, o.period_end,
                (SELECT row_to_json(r) FROM (
                   SELECT x.id, x.amount_minor, x.recipient_account FROM merchant_onboarding_orders x
                   WHERE x.draft_id=d.id AND x.purpose='renewal' AND x.receipt_key IS NULL
                     AND x.rejected_at IS NULL
                     -- A quote from before the plan changed is made again, not shown.
                     AND x.plan_id=q.plan_id AND x.amount_minor=q.amount_minor AND x.duration_days=q.duration_days
                   ORDER BY x.created_at DESC LIMIT 1) r) AS open_renewal,
                EXISTS (SELECT 1 FROM merchant_onboarding_orders x WHERE x.draft_id=d.id
                  AND x.confirmed_at IS NULL AND x.receipt_key IS NOT NULL AND x.rejected_at IS NULL) AS in_review
         FROM merchant_onboarding_drafts d JOIN merchants m ON m.id=d.merchant_id
         LEFT JOIN merchant_subscriptions s ON s.merchant_id=d.merchant_id
         LEFT JOIN LATERAL next_period_quote(d.merchant_id) q ON true
         LEFT JOIN plans np ON np.id=q.plan_id
         LEFT JOIN LATERAL (SELECT * FROM merchant_onboarding_orders y
           WHERE y.draft_id=d.id AND y.receipt_key IS NOT NULL
           ORDER BY y.receipt_submitted_at DESC NULLS LAST, y.created_at DESC LIMIT 1) o ON true
         WHERE d.merchant_id=$1 AND d.owner_id=$2`,
        [merchantId, ownerId],
      )
    ).rows[0];
    if (!row) return null;
    const end = row.current_period_end ? new Date(row.current_period_end) : null;
    // A free trial that never had a paid month: the first payment can be sent at any time.
    const trial = !end && !!row.trial_ends_at;
    const opensAt = end ? new Date(end.getTime() - 7 * 86_400_000) : null;
    const renewal = row.open_renewal
      ? 'open'
      : row.merchant_status !== 'active' || row.in_review
        ? 'blocked'
        : (!end && !trial) || !row.price_minor
          ? 'blocked'
          : opensAt && opensAt > new Date()
            ? 'too_early'
            : 'available';
    return {
      trial,
      trialEndsAt: trial ? row.trial_ends_at : null,
      trialEnded: trial && row.subscription_status !== 'trialing',
      paymentStatus: row.payment_status ?? 'awaiting_transfer',
      purpose: row.purpose ?? 'activation',
      amountMinor: row.amount_minor,
      reference: row.submitted_reference,
      submittedAt: row.receipt_submitted_at,
      rejectionReason: row.payment_status === 'rejected' ? row.rejection_reason : null,
      periodStart: row.period_start,
      periodEnd: row.period_end,
      currentPeriodEnd: row.current_period_end,
      /** New stamps and menu orders are open as far as the subscription goes. */
      serviceOpen: row.service_open === true,
      merchantStatus: row.merchant_status,
      renewal,
      renewalOpensAt: opensAt,
      // What the renewal charges: the plan, period and add-ons that will be running in it.
      renewalPriceMinor: row.price_minor ? row.next_minor : row.price_minor,
      renewalPeriod: row.next_period ?? 'monthly',
      /** Set when a scheduled change starts with the renewed period. */
      renewalPlan: row.plan_changes
        ? { key: row.next_plan, nameAr: row.next_plan_ar, nameEn: row.next_plan_en }
        : null,
      openRenewal: row.open_renewal,
      recipient: c.ONBOARDING_INSTAPAY_ADDRESS,
    };
  };
  app.get(billingPath, async (req) => {
    const actor = authenticated(req);
    requireCondition(actor.authMethod !== 'device', 'FORBIDDEN', 403);
    const { merchantId } = z.object({ merchantId: z.uuid() }).parse(req.query ?? {});
    return transaction(
      pools.pool,
      async (db) => ({ billing: await billingState(db, merchantId, actor.id) }),
      actor,
    );
  });
  app.post(billingPath + '/renewal', async (req) => {
    const actor = authenticated(req);
    requireCondition(actor.authMethod !== 'device' && !actor.preview, 'FORBIDDEN', 403);
    const { merchantId } = z.object({ merchantId: z.uuid() }).strict().parse(req.body);
    return transaction(
      pools.pool,
      async (db) => {
        await db.query('SELECT start_subscription_renewal($1,$2)', [
          merchantId,
          c.ONBOARDING_INSTAPAY_ADDRESS,
        ]);
        return { billing: await billingState(db, merchantId, actor.id) };
      },
      actor,
    );
  });

  app.get('/api/v1/merchant-onboarding/plans', async (req) => {
    const actor = authenticated(req);
    requireCondition(actor.authMethod !== 'device', 'FORBIDDEN', 403);
    if (!c.ONBOARDING_INSTAPAY_ADDRESS) return { plans: [], trialDays: 0 };
    return transaction(
      pools.pool,
      async (db) => {
        const result = await db.query(
          'SELECT plan_key, name_ar, name_en, amount_minor FROM merchant_onboarding_monthly_plans()',
        );
        const addons = await db.query(
          'SELECT plan_key, addon_key, amount_minor FROM merchant_onboarding_menu_addons()',
        );
        // A first shop goes live on a free trial; anyone else pays before going live.
        const trial = (await db.query('SELECT onboarding_trial_available() AS ok')).rows[0].ok;
        return { plans: result.rows, menuAddons: addons.rows, trialDays: trial ? TRIAL_DAYS : 0 };
      },
      actor,
    );
  });

  app.get(orderPath, async (req) => {
    const actor = authenticated(req);
    requireCondition(actor.authMethod !== 'device', 'FORBIDDEN', 403);
    return transaction(
      pools.pool,
      async (db) => {
        const result = await db.query(
          `SELECT o.id, onboarding_plan_key(o.plan_id) AS plan_key, o.menu_addon, o.amount_minor,
                  o.recipient_account, o.submitted_reference, o.confirmed_at, o.rejection_reason
           FROM merchant_onboarding_orders o JOIN merchant_onboarding_drafts d ON d.id=o.draft_id
           WHERE d.owner_id=$1 AND d.merchant_id IS NULL
           ORDER BY o.confirmed_at DESC NULLS LAST, o.created_at DESC LIMIT 1`,
          [actor.id],
        );
        return { order: result.rows[0] ?? null };
      },
      actor,
    );
  });

  app.post(
    orderPath + '/:id/receipt',
    { config: { rateLimit: { max: 8, timeWindow: '10 minutes' } }, bodyLimit: 2_700_000 },
    async (req) => {
      const actor = authenticated(req);
      requireCondition(actor.authMethod !== 'device', 'FORBIDDEN', 403);
      const { id } = z.object({ id: z.uuid() }).parse(req.params);
      const { reference, image } = z
        .object({
          reference: z.string().trim().min(3).max(120),
          image: z.base64().max(2_666_668),
        })
        .strict()
        .parse(req.body);
      const receipt = await sanitizeLogo(image);
      // The uploaded file's fingerprint: the same receipt cannot pay for a second order.
      const fingerprint = tokenHash(Buffer.from(image, 'base64').toString('base64'));
      return transaction(
        pools.pool,
        async (db) => {
          const result = await db.query(
            `UPDATE merchant_onboarding_orders o
             SET submitted_reference=$1,receipt_key=gen_random_uuid(),receipt_image=$2,
                 receipt_submitted_at=clock_timestamp(),receipt_sha256=$5
             FROM merchant_onboarding_drafts d
             WHERE o.id=$3 AND o.draft_id=d.id AND d.owner_id=$4
               AND (d.merchant_id IS NULL OR o.corrects_order_id IS NOT NULL OR o.purpose='renewal')
               AND o.confirmed_at IS NULL AND o.rejected_at IS NULL
             RETURNING o.id,onboarding_plan_key(o.plan_id) AS plan_key,
               o.amount_minor,o.recipient_account,o.submitted_reference,o.confirmed_at`,
            [reference, receipt.bytes, id, actor.id, fingerprint],
          );
          requireCondition(result.rows[0], 'NOT_FOUND', 404);
          return { order: result.rows[0] };
        },
        actor,
      );
    },
  );

  app.post(orderPath, async (req) => {
    const actor = authenticated(req);
    requireCondition(actor.authMethod !== 'device', 'FORBIDDEN', 403);
    const recipient = c.ONBOARDING_INSTAPAY_ADDRESS;
    requireCondition(recipient, 'ONBOARDING_PAYMENT_UNAVAILABLE', 503);
    const { planKey, menuAddon } = z
      .object({
        planKey: z.string().min(2).max(32),
        menuAddon: z.enum(onboardingMenuAddons).nullable().optional(),
      })
      .strict()
      .parse(req.body);
    const addon = menuAddon ?? null;
    return transaction(
      pools.pool,
      async (db) => {
        const draft = (
          await db.query(
            'SELECT id FROM merchant_onboarding_drafts WHERE owner_id=$1 AND merchant_id IS NULL FOR UPDATE',
            [actor.id],
          )
        ).rows[0];
        requireCondition(draft, 'NOT_FOUND', 404);
        const previous = (
          await db.query(
            `SELECT ${orderFields}, confirmed_at FROM merchant_onboarding_orders
           WHERE draft_id=$1 AND rejected_at IS NULL ORDER BY confirmed_at DESC NULLS LAST, created_at DESC LIMIT 1`,
            [draft.id],
          )
        ).rows[0];
        // Keep the quoted amount when the owner retries or the catalog price changes.
        const existingPlan =
          previous &&
          (
            await db.query(
              'SELECT plan_id FROM merchant_onboarding_monthly_plans() WHERE plan_key=$1',
              [planKey],
            )
          ).rows[0];
        if (
          previous &&
          (previous.confirmed_at ||
            (previous.plan_id === existingPlan?.plan_id && (previous.menu_addon ?? null) === addon))
        )
          return { order: previous };
        // A menu add-on only on a plan that sells it.
        const addonPrice = addon
          ? (
              await db.query(
                'SELECT amount_minor FROM merchant_onboarding_menu_addons() WHERE plan_key=$1 AND addon_key=$2',
                [planKey, addon],
              )
            ).rows[0]?.amount_minor
          : null;
        requireCondition(!addon || addonPrice, 'VALIDATION_FAILED', 422);
        const order = (
          await db.query(
            `INSERT INTO merchant_onboarding_orders
             (draft_id, plan_id, amount_minor, currency, duration_days, recipient_account,
              menu_addon, menu_addon_minor)
           SELECT $1, plan_id, amount_minor + coalesce($5::integer, 0), 'EGP', 30, $2, $4, $5
           FROM merchant_onboarding_monthly_plans() WHERE plan_key=$3
           RETURNING ${orderFields}, confirmed_at`,
            [draft.id, recipient, planKey, addon, addonPrice],
          )
        ).rows[0];
        requireCondition(order, 'NOT_FOUND', 404);
        return { order };
      },
      actor,
    );
  });

  app.get(path, async (req) => {
    const actor = authenticated(req);
    requireCondition(actor.authMethod !== 'device', 'FORBIDDEN', 403);
    // ?merchantId= picks the draft a given published shop came from (the paused-shop notice);
    // otherwise the open draft comes first.
    const { merchantId } = z.object({ merchantId: z.uuid().optional() }).parse(req.query ?? {});
    return transaction(
      pools.pool,
      async (db) => {
        // A published shop is paused while its latest rejected transfer has no confirmed
        // transfer after it; the reason shown is that latest rejection, also after a correction
        // was rejected in turn.
        const result = await db.query(
          `SELECT ${draftFields}, (
             SELECT r.rejection_reason FROM merchant_onboarding_orders r
             WHERE d.merchant_id IS NOT NULL AND r.draft_id=d.id AND r.rejected_at IS NOT NULL
               AND NOT EXISTS (
                 SELECT 1 FROM merchant_onboarding_orders c
                 WHERE c.draft_id=d.id AND c.confirmed_at IS NOT NULL AND c.created_at>r.created_at)
             ORDER BY r.rejected_at DESC LIMIT 1
           ) AS rejection_reason
           FROM merchant_onboarding_drafts d
           WHERE owner_id=$1 AND ($2::uuid IS NULL OR merchant_id=$2)
           ORDER BY (merchant_id IS NULL) DESC, created_at DESC LIMIT 1`,
          [actor.id, merchantId ?? null],
        );
        return { draft: result.rows[0] ?? null };
      },
      actor,
    );
  });

  app.post(path, async (req) => {
    const actor = authenticated(req);
    requireCondition(actor.authMethod !== 'device', 'FORBIDDEN', 403);
    return transaction(
      pools.pool,
      async (db) => {
        await db.query(
          `INSERT INTO merchant_onboarding_drafts(owner_id) VALUES($1)
         ON CONFLICT (owner_id) WHERE merchant_id IS NULL DO NOTHING`,
          [actor.id],
        );
        const result = await db.query(
          `SELECT ${draftFields} FROM merchant_onboarding_drafts
         WHERE owner_id=$1 AND merchant_id IS NULL`,
          [actor.id],
        );
        return { draft: result.rows[0] ?? null };
      },
      actor,
    );
  });

  app.patch(path, async (req) => {
    const actor = authenticated(req);
    requireCondition(actor.authMethod !== 'device', 'FORBIDDEN', 403);
    const { revision, ...details } = draftInput.parse(req.body);
    return transaction(
      pools.pool,
      async (db) => {
        const result = await db.query(
          `UPDATE merchant_onboarding_drafts
         SET details=details || $1::jsonb,
             revision=revision+1, updated_at=now()
         WHERE owner_id=$2 AND merchant_id IS NULL AND revision=$3
         RETURNING ${draftFields}`,
          [JSON.stringify(details), actor.id, revision],
        );
        requireCondition(result.rows[0], 'REVISION_CONFLICT', 409);
        return { draft: result.rows[0] };
      },
      actor,
    );
  });
}

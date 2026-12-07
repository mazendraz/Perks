import { randomBytes } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import QRCode from 'qrcode';
import { z } from 'zod';
import {
  merchantMenuSchema,
  type MerchantMenu,
  type PublicMerchantMenu,
} from '../../../../packages/contracts/src/merchant-menu.js';
import { authenticated } from '../auth.js';
import type { Config } from '../config.js';
import { audit, transaction, type Pools } from '../db.js';
import { requireCondition } from '../errors.js';
import { expectedRevision } from '../operations.js';
import { merchantGrant } from '../policy.js';

const merchantParams = z.object({ m: z.uuid() });
const publicParams = z.object({ code: z.string().regex(/^[a-f0-9]{32}$/) });
const changes = z.discriminatedUnion('action', [
  z.object({ action: z.literal('save'), menu: merchantMenuSchema }).strict(),
  z.object({ action: z.literal('publish'), menu: merchantMenuSchema }).strict(),
  z.object({ action: z.literal('unpublish') }).strict(),
]);

type MenuRow = {
  draft: MerchantMenu;
  revision: number;
  public_code: string;
  is_published: boolean;
  has_unpublished_changes: boolean;
};

export function merchantMenuModule(app: FastifyInstance, pools: Pools, config: Config) {
  const state = (row?: MenuRow) => ({
    menu: row?.draft ?? null,
    revision: row?.revision ?? 1,
    publicUrl: row ? config.PUBLIC_APP_ORIGIN + '/menu/' + row.public_code : null,
    published: row?.is_published ?? false,
    hasUnpublishedChanges: row?.has_unpublished_changes ?? false,
  });
  const fields =
    'draft, revision, public_code, published IS NOT NULL AS is_published, published IS NOT NULL AND draft IS DISTINCT FROM published AS has_unpublished_changes';

  app.get('/api/v1/merchants/:m/menu', async (req) => {
    const actor = authenticated(req);
    const { m } = merchantParams.parse(req.params);
    return transaction(
      pools.pool,
      async (db) => {
        await merchantGrant(db, actor, m, ['owner']);
        return state(
          (
            await db.query<MenuRow>(
              'SELECT ' + fields + ' FROM merchant_menus WHERE merchant_id=$1',
              [m],
            )
          ).rows[0],
        );
      },
      actor,
    );
  });

  app.put('/api/v1/merchants/:m/menu', async (req) => {
    const actor = authenticated(req);
    const { m } = merchantParams.parse(req.params);
    const revision = expectedRevision(req);
    const input = changes.parse(req.body);
    if (input.action === 'publish') {
      requireCondition(
        input.menu.categories.some((category) => category.items.length),
        'VALIDATION_FAILED',
        422,
      );
    }
    return transaction(
      pools.pool,
      async (db) => {
        await merchantGrant(db, actor, m, ['owner'], undefined, true);
        const result =
          input.action === 'unpublish'
            ? await db.query<MenuRow>(
                'UPDATE merchant_menus SET published=NULL, revision=revision+1 WHERE merchant_id=$1 AND revision=$2 RETURNING ' +
                  fields,
                [m, revision],
              )
            : await db.query<MenuRow>(
                revision === 1
                  ? 'INSERT INTO merchant_menus(merchant_id, public_code, draft, published, revision) VALUES($1,$4,$2::jsonb,CASE WHEN $3 THEN $2::jsonb ELSE NULL END,2) ON CONFLICT (merchant_id) DO NOTHING RETURNING ' +
                      fields
                  : 'UPDATE merchant_menus SET draft=$2, published=CASE WHEN $3 THEN $2 ELSE published END, revision=revision+1 WHERE merchant_id=$1 AND revision=$4 RETURNING ' +
                      fields,
                [
                  m,
                  JSON.stringify(input.menu),
                  input.action === 'publish',
                  revision === 1 ? randomBytes(16).toString('hex') : revision,
                ],
              );
        requireCondition(result.rows[0], 'REVISION_CONFLICT', 409);
        await audit(db, actor, 'merchant_menu.' + input.action, m, m);
        return state(result.rows[0]);
      },
      actor,
    );
  });

  async function published(code: string) {
    const row = (
      await pools.pool.query<{ value: PublicMerchantMenu | null }>(
        'SELECT published_merchant_menu($1) AS value',
        [code],
      )
    ).rows[0];
    requireCondition(row?.value, 'NOT_FOUND', 404);
    return row.value;
  }

  app.get('/api/v1/public/menus/:code', async (req, reply) => {
    const { code } = publicParams.parse(req.params);
    reply.header('Cache-Control', 'no-store');
    return published(code);
  });

  app.get(
    '/api/v1/public/menus/:code/qr',
    { config: { rateLimit: { max: 30, timeWindow: '1 minute' } } },
    async (req, reply) => {
      const { code } = publicParams.parse(req.params);
      await published(code);
      const image = await QRCode.toBuffer(config.PUBLIC_APP_ORIGIN + '/menu/' + code, {
        width: 768,
        margin: 4,
      });
      return reply.type('image/png').send(image);
    },
  );
}

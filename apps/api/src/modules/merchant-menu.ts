import { randomBytes, randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import type { FastifyInstance } from 'fastify';
import QRCode from 'qrcode';
import sharp from 'sharp';
import { z } from 'zod';
import {
  menuImageIds,
  merchantMenuDraftSchema,
  merchantMenuSchema,
  type MenuBrand,
  type MenuLoyalty,
  type MenuStats,
  type MenuSummary,
  type MerchantMenu,
  type MenuLevel,
  type MerchantMenuState,
  type PublicMerchantMenu,
} from '../../../../packages/contracts/src/merchant-menu.js';
import { authenticated } from '../auth.js';
import { menuPage, sharePicture } from '../menu-page.js';
import type { Config } from '../config.js';
import { tokenHash } from '../crypto.js';
import { audit, transaction, type Pools } from '../db.js';
import { cutOutProduct } from '../storage/cutout.js';
import { createFileStore } from '../storage/file-store.js';
import { requireCondition } from '../errors.js';
import { expectedRevision } from '../operations.js';
import { merchantGrant } from '../policy.js';

const merchantParams = z.object({ m: z.uuid() });
const publicParams = z.object({ code: z.string().regex(/^[a-f0-9]{32}$/) });
const imageParams = publicParams.extend({ id: z.uuid() });
const photoParams = merchantParams.extend({ id: z.uuid() });
// A list card needs a third of the stored width; asking for "small" saves the customer's data.
const imageQuery = z.object({ size: z.literal('small').optional() });
const changes = z.discriminatedUnion('action', [
  z.object({ action: z.literal('save'), menu: merchantMenuDraftSchema }).strict(),
  z.object({ action: z.literal('publish'), menu: merchantMenuSchema }).strict(),
  z.object({ action: z.literal('unpublish') }).strict(),
]);

type MenuRow = {
  draft: MerchantMenu;
  published: MerchantMenu | null;
  revision: number;
  public_code: string;
  is_published: boolean;
  has_unpublished_changes: boolean;
};

type Db = { query: Pools['pool']['query'] };

export function merchantMenuModule(app: FastifyInstance, pools: Pools, config: Config) {
  const files = createFileStore(config);
  const small = new Map<string, Buffer>();
  type Shop = MenuBrand & Pick<MerchantMenuState, 'loyalty' | 'ordering' | 'level' | 'branches'>;
  const state = (
    { loyalty, ordering, level, branches, ...brand }: Shop,
    row?: MenuRow,
  ): MerchantMenuState => ({
    menu: row?.draft ?? null,
    live: row?.published ?? null,
    revision: row?.revision ?? 1,
    publicUrl: row ? config.PUBLIC_APP_ORIGIN + '/menu/' + row.public_code : null,
    published: row?.is_published ?? false,
    hasUnpublishedChanges: row?.has_unpublished_changes ?? false,
    brand,
    loyalty,
    ordering,
    level,
    branches,
  });
  const fields =
    'draft, published, revision, public_code, published IS NOT NULL AS is_published, published IS NOT NULL AND draft IS DISTINCT FROM published AS has_unpublished_changes';
  // The shop identity (logo, colors, font) every menu follows unless it has its own theme.
  const brandOf = async (db: Db, m: string): Promise<Shop> => {
    const row = (
      await db.query<{
        name: string;
        logo_asset_id: string | null;
        primary_color: string;
        accent_color: string;
        surface_color: string;
        brand_font: MenuBrand['font'];
        loyalty: MenuLoyalty | null;
        ordering: boolean;
        level: MenuLevel;
        branches: MerchantMenuState['branches'];
      }>(
        `SELECT name, logo_asset_id, primary_color, accent_color, surface_color, brand_font,
           menu_loyalty(id) AS loyalty, merchant_ordering(id) AS ordering, merchant_menu_level(id) AS level,
           (SELECT coalesce(jsonb_agg(jsonb_build_object('id', b.id, 'name', b.name, 'address', b.address,
              'located', b.latitude IS NOT NULL) ORDER BY b.name, b.id), '[]'::jsonb)
            FROM branches b WHERE b.merchant_id = merchants.id AND b.status = 'active') AS branches
         FROM merchants WHERE id=$1`,
        [m],
      )
    ).rows[0];
    requireCondition(row, 'NOT_FOUND', 404);
    return {
      name: row.name,
      logoAssetId: row.logo_asset_id,
      primary: row.primary_color,
      accent: row.accent_color,
      surface: row.surface_color,
      font: row.brand_font,
      loyalty: row.loyalty,
      ordering: row.ordering,
      level: row.level,
      branches: row.branches,
    };
  };

  app.get('/api/v1/merchants/:m/menu', async (req) => {
    const actor = authenticated(req);
    const { m } = merchantParams.parse(req.params);
    return transaction(
      pools.pool,
      async (db) => {
        await merchantGrant(db, actor, m, ['owner']);
        return state(
          await brandOf(db, m),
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

  // The menu at a glance for the whole team: the overview, the cashier and the manager.
  app.get('/api/v1/merchants/:m/menu/summary', async (req) => {
    const actor = authenticated(req);
    const { m } = merchantParams.parse(req.params);
    return transaction(
      pools.pool,
      async (db) => {
        await merchantGrant(db, actor, m);
        const value = (
          await db.query<{
            value: {
              code: string | null;
              created: boolean;
              published: boolean;
              changes: boolean;
              ordering: boolean;
              level: MenuLevel;
              categories: number;
              items: number;
            } | null;
          }>('SELECT staff_menu_summary($1) AS value', [m])
        ).rows[0]?.value;
        requireCondition(value, 'NOT_FOUND', 404);
        return {
          publicUrl: value.code ? config.PUBLIC_APP_ORIGIN + '/menu/' + value.code : null,
          code: value.code,
          created: value.created,
          published: value.published,
          hasUnpublishedChanges: value.changes,
          ordering: value.ordering,
          level: value.level,
          categories: value.categories,
          items: value.items,
        } satisfies MenuSummary;
      },
      actor,
    );
  });

  // The menu's numbers for the owner and managers (the cashier does not need them).
  app.get('/api/v1/merchants/:m/menu/stats', async (req) => {
    const actor = authenticated(req);
    const { m } = merchantParams.parse(req.params);
    const { days } = z
      .object({
        days: z.coerce
          .number()
          .int()
          .refine((n) => [7, 30, 90].includes(n))
          .default(7),
      })
      .parse(req.query);
    return transaction(
      pools.pool,
      async (db) => {
        await merchantGrant(db, actor, m, ['owner', 'manager']);
        const value = (
          await db.query<{ value: MenuStats | null }>('SELECT menu_stats($1, $2) AS value', [
            m,
            days,
          ])
        ).rows[0]?.value;
        requireCondition(value, 'NOT_FOUND', 404);
        return value;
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
        requireCondition(
          (await db.query("SELECT 1 FROM merchants WHERE id=$1 AND services<>'loyalty'", [m]))
            .rowCount,
          'FORBIDDEN',
          403,
        );
        if (input.action !== 'unpublish') {
          // Every photo must be one this shop uploaded.
          const images = menuImageIds(input.menu);
          if (images.length)
            requireCondition(
              (
                await db.query<{ count: number }>(
                  'SELECT count(*)::int AS count FROM assets WHERE merchant_id=$1 AND id = ANY($2::uuid[])',
                  [m, images],
                )
              ).rows[0]!.count === images.length,
              'VALIDATION_FAILED',
              422,
            );
        }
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
        return state(await brandOf(db, m), result.rows[0]);
      },
      actor,
    );
  });

  // The product without its background, as a new image. `asset` is null when the photo has no
  // clear product; the menu then keeps the photo as it is.
  app.post(
    '/api/v1/merchants/:m/assets/:id/cutout',
    { config: { rateLimit: { max: 40, timeWindow: '1 minute' } } },
    async (req) => {
      const actor = authenticated(req);
      const { m, id } = photoParams.parse(req.params);
      const photo = await transaction(
        pools.pool,
        async (db) => {
          await merchantGrant(db, actor, m, ['owner']);
          return (
            await db.query<{ storage_key: string }>(
              'SELECT storage_key FROM assets WHERE merchant_id=$1 AND id=$2',
              [m, id],
            )
          ).rows[0];
        },
        actor,
      );
      requireCondition(photo, 'NOT_FOUND', 404);
      const product = await cutOutProduct(await files.get(photo.storage_key));
      if (!product) return { asset: null };
      return transaction(
        pools.pool,
        async (db) => {
          await merchantGrant(db, actor, m, ['owner']);
          const cutout = randomUUID();
          const key = m + '/' + cutout + '.webp';
          await files.put(key, product.bytes, { contentType: 'image/webp' });
          const asset = (
            await db.query<{ id: string }>(
              'INSERT INTO assets(id,merchant_id,storage_key,mime,bytes,width,height,sha256,created_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id,mime,width,height',
              [
                cutout,
                m,
                key,
                'image/webp',
                product.bytes.length,
                product.width,
                product.height,
                tokenHash(product.bytes.toString('base64')),
                actor.id,
              ],
            )
          ).rows[0];
          await audit(db, actor, 'asset.upload', m, cutout);
          return { asset };
        },
        actor,
      );
    },
  );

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

  // The page itself, when this server also serves the web app: the same one with the shop's name
  // and picture in its head, for links shared in WhatsApp. An unknown code gets the plain page,
  // which explains itself.
  const shell = resolve('apps/web/dist/index.html');
  if (existsSync(shell))
    // A whole café opens it from one address.
    app.get(
      '/menu/:code',
      { config: { rateLimit: { max: 600, timeWindow: '1 minute' } } },
      async (req, reply) => {
        const html = await readFile(shell, 'utf8');
        const code = publicParams.safeParse(req.params).data?.code;
        const live = code && (await published(code).catch(() => undefined));
        return reply
          .type('text/html; charset=utf-8')
          .header('Cache-Control', 'no-cache')
          .send(live ? menuPage(html, live, { origin: config.PUBLIC_APP_ORIGIN, code }) : html);
      },
    );

  app.get(
    '/api/v1/public/menus/:code',
    { config: { rateLimit: { max: 1000, timeWindow: '1 minute' } } },
    async (req, reply) => {
      const { code } = publicParams.parse(req.params);
      reply.header('Cache-Control', 'no-store');
      return published(code);
    },
  );

  app.get(
    '/api/v1/public/menus/:code/images/:id',
    { config: { rateLimit: { max: 3000, timeWindow: '1 minute' } } },
    async (req, reply) => {
      const { code, id } = imageParams.parse(req.params);
      const { size } = imageQuery.parse(req.query);
      const asset = (
        await pools.pool.query<{ storage_key: string; mime: string }>(
          'SELECT storage_key, mime FROM published_menu_image($1, $2)',
          [code, id],
        )
      ).rows[0];
      requireCondition(asset, 'NOT_FOUND', 404);
      let image = size && small.get(id);
      if (!image) {
        image = await files.get(asset.storage_key);
        if (size) {
          image = await sharp(image)
            .resize({ width: 480, height: 480, fit: 'inside', withoutEnlargement: true })
            .webp({ quality: 78 })
            .toBuffer();
          // About 10 MB at most; the oldest goes first.
          if (small.size >= 400) small.delete(small.keys().next().value!);
          small.set(id, image);
        }
      }
      // An asset never changes after upload, so phones may keep it; unpublishing stops new fetches.
      return reply
        .type(size ? 'image/webp' : asset.mime)
        .header('Cache-Control', 'public, max-age=86400')
        .header('X-Content-Type-Options', 'nosniff')
        .send(image);
    },
  );

  // The picture under the menu's link in WhatsApp or Facebook: the shop's logo and one product on
  // the shop's own color. Drawn once per published look, then remembered.
  const shares = new Map<string, Buffer>();
  app.get(
    '/api/v1/public/menus/:code/share.jpg',
    { config: { rateLimit: { max: 60, timeWindow: '1 minute' } } },
    async (req, reply) => {
      const { code } = publicParams.parse(req.params);
      const live = await published(code);
      const look = live.menu.theme ?? live.merchant;
      const picture = sharePicture(live);
      const key = [code, look.surface, live.merchant.logoAssetId, picture].join();
      let image = shares.get(key);
      if (!image) {
        const asset =
          picture &&
          (
            await pools.pool.query<{ storage_key: string }>(
              'SELECT storage_key FROM published_menu_image($1, $2)',
              [code, picture],
            )
          ).rows[0];
        const logoKey =
          live.merchant.logoAssetId &&
          (
            await pools.pool.query<{ key: string | null }>('SELECT published_logo($1,$2) AS key', [
              live.merchant.id,
              live.merchant.logoAssetId,
            ])
          ).rows[0]?.key;
        const fitted = async (storageKey: string, side: number) =>
          sharp(await files.get(storageKey))
            .resize({ width: side, height: side, fit: 'inside' })
            .png()
            .toBuffer({ resolveWithObject: true });
        const place = async (storageKey: string, side: number, center: number) => {
          const { data, info } = await fitted(storageKey, side);
          return {
            input: data,
            left: Math.round(center - info.width / 2),
            top: Math.round((630 - info.height) / 2),
          };
        };
        const parts = [
          ...(asset ? [await place(asset.storage_key, 520, logoKey ? 860 : 600)] : []),
          ...(logoKey ? [await place(logoKey, asset ? 300 : 380, asset ? 310 : 600)] : []),
        ];
        image = await sharp({
          create: { width: 1200, height: 630, channels: 3, background: look.surface },
        })
          .composite(parts)
          .jpeg({ quality: 84 })
          .toBuffer();
        if (shares.size >= 200) shares.delete(shares.keys().next().value!);
        shares.set(key, image);
      }
      return reply.type('image/jpeg').header('X-Content-Type-Options', 'nosniff').send(image);
    },
  );

  // Counts from the live menu, with no person behind them (see menu_events). Anything that
  // does not match the live menu is dropped quietly, so a stale page never shows an error.
  const menuEvent = z
    .object({
      kind: z.enum(['open', 'item', 'order']),
      visitor: z.uuid(),
      itemId: z.uuid().optional(),
      lines: z
        .array(z.object({ id: z.uuid(), count: z.number().int().min(1).max(99) }).strict())
        .min(1)
        .max(60)
        .optional(),
    })
    .strict();
  app.post(
    '/api/v1/public/menus/:code/events',
    // Counted per shared shop address: a full café opens and browses at once.
    { config: { rateLimit: { max: 1500, timeWindow: '1 minute' } } },
    async (req, reply) => {
      const { code } = publicParams.parse(req.params);
      const body = menuEvent.parse(req.body);
      await pools.pool.query('SELECT record_menu_event($1, $2, $3, $4, $5)', [
        code,
        body.kind,
        body.visitor,
        body.kind === 'item' ? (body.itemId ?? null) : null,
        body.kind === 'order' && body.lines ? JSON.stringify(body.lines) : null,
      ]);
      return reply.code(204).send();
    },
  );

  app.get(
    '/api/v1/public/menus/:code/qr',
    // A sheet of table codes asks for many at once.
    { config: { rateLimit: { max: 300, timeWindow: '1 minute' } } },
    async (req, reply) => {
      const { code } = publicParams.parse(req.params);
      // A branch's own QR: orders sent from it go to that branch.
      const { branch, table } = z
        .object({
          branch: z.uuid().optional(),
          table: z
            .string()
            .regex(/^\d{1,4}$/)
            .optional(),
        })
        .parse(req.query);
      await published(code);
      if (branch)
        requireCondition(
          (await pools.pool.query('SELECT menu_order_branch($1,$2) AS value', [code, branch]))
            .rows[0]?.value,
          'NOT_FOUND',
          404,
        );
      // A table's QR also carries its number, so the customer never types it.
      const query = new URLSearchParams({
        ...(branch && { b: branch }),
        ...(table && { t: table }),
      });
      const link = config.PUBLIC_APP_ORIGIN + '/menu/' + code + (query.size ? '?' + query : '');
      const image = await QRCode.toBuffer(link, {
        width: 768,
        margin: 4,
      });
      return reply.type('image/png').send(image);
    },
  );
}

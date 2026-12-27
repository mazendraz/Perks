import { randomBytes, randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import {
  menuImageIds,
  merchantMenuSchema,
  type MerchantMenu,
  type MerchantMenuState,
} from '../../../../packages/contracts/src/merchant-menu.js';
import { authenticated } from '../auth.js';
import type { Config } from '../config.js';
import { tokenHash } from '../crypto.js';
import { transaction, type Actor, type DB, type Pools } from '../db.js';
import { requireCondition } from '../errors.js';
import { expectedRevision } from '../operations.js';
import { platform } from '../policy.js';
import { cutOutProduct } from '../storage/cutout.js';
import { createFileStore, type FileStore } from '../storage/file-store.js';
import { sanitizePhoto } from '../storage/logo.js';
import { editable } from './onboarding.js';

const draftParams = z.object({ id: z.uuid() });
const photoParams = draftParams.extend({ photo: z.uuid() });
const save = z.object({ action: z.literal('save'), menu: merchantMenuSchema }).strict();
type Picture = { bytes: Buffer; width: number; height: number };
type MenuRow = { menu: MerchantMenu; revision: number };

/**
 * The menu a Perks admin prepares while setting up a new shop. It answers the same calls as a
 * shop's own menu, so the wizard uses the owner's menu editor as it is.
 */
export function draftMenuModule(app: FastifyInstance, pools: Pools, c: Config) {
  const files = createFileStore(c);
  const root = '/api/v1/platform/provisioning-drafts/:id';
  type Draft = Awaited<ReturnType<typeof editable>>;
  const state = ({ data }: Draft, row?: MenuRow): MerchantMenuState => ({
    menu: row?.menu ?? null,
    live: null,
    revision: row?.revision ?? 1,
    publicUrl: null,
    published: false,
    hasUnpublishedChanges: false,
    brand: {
      name: data.name,
      logoAssetId: data.logoAssetId ?? null,
      primary: data.primaryColor,
      accent: data.accentColor,
      surface: data.surfaceColor,
      font: 'cairo',
    },
    loyalty:
      data.services !== 'menu' && data.program?.rewardTitle
        ? { slug: data.slug, reward: data.program.rewardTitle }
        : null,
    // What the shop gets when it is created (set_merchant_services): only these two plans show.
    ordering: data.plan !== 'menu' && data.plan !== 'growth',
    level: data.plan === 'menu' || data.plan === 'growth' ? 'display' : 'orders',
    branches: [],
  });
  const store = (actor: Actor, draft: string, picture: Picture) =>
    transaction(
      pools.pool,
      async (db) => {
        await editable(db, actor, draft);
        const id = randomUUID();
        await files.put(draft + '/' + id + '.webp', picture.bytes, { contentType: 'image/webp' });
        await db.query(
          'INSERT INTO provisioning_photos(id,draft_id,created_by,bytes,width,height,sha256) VALUES($1,$2,$3,$4,$5,$6,$7)',
          [
            id,
            draft,
            actor.id,
            picture.bytes.length,
            picture.width,
            picture.height,
            tokenHash(picture.bytes.toString('base64')),
          ],
        );
        return { asset: { id, width: picture.width, height: picture.height } };
      },
      actor,
    );
  const photo = async (actor: Actor, draft: string, id: string) => {
    const found = await transaction(
      pools.pool,
      (db) =>
        db.query(
          'SELECT 1 FROM provisioning_photos WHERE id=$1 AND draft_id=$2 AND created_by=$3',
          [id, draft, actor.id],
        ),
      actor,
    );
    requireCondition(found.rowCount, 'NOT_FOUND', 404);
    return files.get(draft + '/' + id + '.webp');
  };

  app.get(root + '/menu', async (req) => {
    const actor = authenticated(req);
    platform(actor);
    const { id } = draftParams.parse(req.params);
    return transaction(
      pools.pool,
      async (db) =>
        state(
          await editable(db, actor, id),
          (
            await db.query<MenuRow>(
              'SELECT menu, revision FROM provisioning_menus WHERE draft_id=$1',
              [id],
            )
          ).rows[0],
        ),
      actor,
    );
  });

  app.put(root + '/menu', async (req) => {
    const actor = authenticated(req);
    platform(actor);
    const { id } = draftParams.parse(req.params);
    const revision = expectedRevision(req);
    const { menu } = save.parse(req.body);
    return transaction(
      pools.pool,
      async (db) => {
        const draft = await editable(db, actor, id);
        const images = menuImageIds(menu);
        requireCondition(
          (
            await db.query(
              'SELECT id FROM provisioning_photos WHERE draft_id=$1 AND id = ANY($2::uuid[])',
              [id, images],
            )
          ).rowCount === images.length,
          'VALIDATION_FAILED',
          422,
        );
        const row = (
          await db.query<MenuRow>(
            revision === 1
              ? 'INSERT INTO provisioning_menus(draft_id, created_by, menu, revision) VALUES($1,$3,$2,2) ON CONFLICT (draft_id) DO NOTHING RETURNING menu, revision'
              : 'UPDATE provisioning_menus SET menu=$2, revision=revision+1 WHERE draft_id=$1 AND revision=$3 RETURNING menu, revision',
            [id, JSON.stringify(menu), revision === 1 ? actor.id : revision],
          )
        ).rows[0];
        requireCondition(row, 'REVISION_CONFLICT', 409);
        return state(draft, row);
      },
      actor,
    );
  });

  app.post(root + '/assets', { bodyLimit: 3_000_000 }, async (req) => {
    const actor = authenticated(req);
    platform(actor);
    const { id } = draftParams.parse(req.params);
    const body = z
      .object({ base64: z.string().max(2_800_000), kind: z.literal('photo') })
      .strict()
      .parse(req.body);
    await transaction(pools.pool, (db) => editable(db, actor, id), actor);
    return store(actor, id, await sanitizePhoto(body.base64));
  });

  app.post(
    root + '/assets/:photo/cutout',
    { config: { rateLimit: { max: 40, timeWindow: '1 minute' } } },
    async (req) => {
      const actor = authenticated(req);
      platform(actor);
      const { id, photo: source } = photoParams.parse(req.params);
      const product = await cutOutProduct(await photo(actor, id, source));
      return product ? store(actor, id, product) : { asset: null };
    },
  );

  app.get(root + '/assets/:photo', async (req, reply) => {
    const actor = authenticated(req);
    platform(actor);
    const { id, photo: source } = photoParams.parse(req.params);
    return reply
      .type('image/webp')
      .header('X-Content-Type-Options', 'nosniff')
      .send(await photo(actor, id, source));
  });
}

/**
 * Gives the prepared menu and its pictures to the new shop. One with items goes live (unless the
 * admin chose not to); one where only the look was chosen waits for the owner to fill it.
 * Returns the public code when it is live.
 */
export async function activateDraftMenu(
  db: DB,
  actor: Actor,
  draftId: string,
  merchantId: string,
  publish: boolean,
  files: FileStore,
) {
  const row = (
    await db.query<MenuRow>('SELECT menu, revision FROM provisioning_menus WHERE draft_id=$1', [
      draftId,
    ])
  ).rows[0];
  if (!row) return null;
  for (const id of menuImageIds(row.menu)) {
    const picture = (
      await db.query<{ bytes: number; width: number; height: number; sha256: string }>(
        'SELECT bytes, width, height, sha256 FROM provisioning_photos WHERE id=$1 AND draft_id=$2',
        [id, draftId],
      )
    ).rows[0];
    requireCondition(picture, 'VALIDATION_FAILED', 422);
    const bytes = await files.get(draftId + '/' + id + '.webp');
    requireCondition(tokenHash(bytes.toString('base64')) === picture.sha256, 'UNSAFE_FILE', 422);
    const key = merchantId + '/' + id + '.webp';
    await files.put(key, bytes, { contentType: 'image/webp' });
    await db.query(
      "INSERT INTO assets(id,merchant_id,storage_key,mime,bytes,width,height,sha256,created_by) VALUES($1,$2,$3,'image/webp',$4,$5,$6,$7,$8)",
      [id, merchantId, key, picture.bytes, picture.width, picture.height, picture.sha256, actor.id],
    );
  }
  const live = publish && row.menu.categories.some((category) => category.items.length);
  const code = randomBytes(16).toString('hex');
  await db.query(
    'INSERT INTO merchant_menus(merchant_id, public_code, draft, published, revision) VALUES($1,$2,$3,$4,2)',
    [merchantId, code, JSON.stringify(row.menu), live ? JSON.stringify(row.menu) : null],
  );
  return live ? code : null;
}

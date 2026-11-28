import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { guideId, guideProgressInput } from '../../../../packages/contracts/src/guides.js';
import { authenticated } from '../auth.js';
import { transaction, type Pools } from '../db.js';

/** Which mascot tours and hints the signed-in person has finished or skipped. */
export function guidesModule(app: FastifyInstance, pools: Pools) {
  app.get('/api/v1/me/guides', async (req) => {
    const actor = authenticated(req);
    return transaction(
      pools.pool,
      async (db) => {
        const rows = (
          await db.query('SELECT guide_id,state FROM guide_progress WHERE user_id=$1', [actor.id])
        ).rows as { guide_id: string; state: 'done' | 'skipped' }[];
        return { progress: Object.fromEntries(rows.map((r) => [r.guide_id, r.state])) };
      },
      actor,
    );
  });
  app.post(
    '/api/v1/me/guides/:id',
    { config: { rateLimit: { max: 60, timeWindow: '1 minute' } } },
    async (req) => {
      const actor = authenticated(req),
        { id } = z.object({ id: guideId }).parse(req.params),
        { state } = guideProgressInput.parse(req.body);
      // The owner-view preview is read-only; nothing to remember there.
      if (actor.preview) return { saved: false };
      await transaction(
        pools.pool,
        (db) =>
          db.query(
            `INSERT INTO guide_progress(user_id,guide_id,state) VALUES($1,$2,$3)
             ON CONFLICT (user_id,guide_id) DO UPDATE SET state=excluded.state, updated_at=clock_timestamp()`,
            [actor.id, id, state],
          ),
        actor,
      );
      return { saved: true };
    },
  );
}

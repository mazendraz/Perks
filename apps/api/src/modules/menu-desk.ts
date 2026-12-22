import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { BranchOrdersState, MenuDesk } from '../../../../packages/contracts/src/menu-order.js';
import { authenticated } from '../auth.js';
import { audit, transaction, type DB, type Pools } from '../db.js';
import { requireCondition } from '../errors.js';
import { merchantGrant } from '../policy.js';

const merchantParams = z.object({ m: z.uuid() });
const branchParams = merchantParams.extend({ b: z.uuid() });
const itemParams = merchantParams.extend({ id: z.uuid() });
const clock = z.string().regex(/^([01][0-9]|2[0-3]):[0-5][0-9]$/);

/** The switches the shop's team needs during a shift: pause orders, order hours, sold out. */
async function desk(db: DB, m: string, role: string): Promise<MenuDesk> {
  const branches = (
    await db.query<{
      id: string;
      name: string;
      state: BranchOrdersState;
      paused_until: string | null;
      open_at: string | null;
      close_at: string | null;
    }>(
      `SELECT b.id,b.name,branch_orders_state(b,m.timezone) AS state,
              CASE WHEN b.orders_paused_until='infinity' THEN NULL
                   ELSE to_char(b.orders_paused_until AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS"Z"') END AS paused_until,
              to_char(b.orders_open_at,'HH24:MI') AS open_at,to_char(b.orders_close_at,'HH24:MI') AS close_at
       FROM branches b JOIN merchants m ON m.id=b.merchant_id
       WHERE b.merchant_id=$1 AND b.status='active' AND ($2 OR branch_access(b.merchant_id,b.id))
       ORDER BY b.name,b.id`,
      [m, role === 'owner'],
    )
  ).rows.map((row) => ({
    id: row.id,
    name: row.name,
    state: row.state,
    pausedUntil: row.state === 'paused' ? row.paused_until : null,
    openAt: row.open_at,
    closeAt: row.close_at,
  }));
  const items = (
    await db.query<{ value: MenuDesk['items'] | null }>('SELECT staff_menu_stock($1) AS value', [m])
  ).rows[0]?.value;
  return { branches, items: items ?? [] };
}

export function menuDeskModule(app: FastifyInstance, pools: Pools) {
  const path = '/api/v1/merchants/:m/menu-desk';
  app.get(path, async (req) => {
    const actor = authenticated(req);
    const { m } = merchantParams.parse(req.params);
    return transaction(
      pools.pool,
      async (db) => desk(db, m, (await merchantGrant(db, actor, m)).role),
      actor,
    );
  });

  // Anyone on the branch's team pauses its orders in a rush, for a while or until resumed.
  app.post(path + '/branches/:b/pause', async (req) => {
    const actor = authenticated(req);
    const { m, b } = branchParams.parse(req.params);
    const { minutes } = z
      .object({ minutes: z.number().int().min(0).max(720).nullable() })
      .strict()
      .parse(req.body);
    return transaction(
      pools.pool,
      async (db) => {
        const grant = await merchantGrant(db, actor, m, undefined, b, true);
        const done = (
          await db.query('SELECT pause_branch_orders($1,$2,$3) AS done', [m, b, minutes])
        ).rows[0].done;
        requireCondition(done, 'NOT_FOUND', 404);
        await audit(
          db,
          actor,
          minutes === null ? 'menu_orders.resumed' : 'menu_orders.paused',
          m,
          b,
          { minutes },
        );
        return desk(db, m, grant.role);
      },
      actor,
    );
  });

  app.put(path + '/branches/:b/hours', async (req) => {
    const actor = authenticated(req);
    const { m, b } = branchParams.parse(req.params);
    const hours = z
      .union([
        z.object({ openAt: clock, closeAt: clock }).strict(),
        z.object({ openAt: z.null(), closeAt: z.null() }).strict(),
      ])
      .parse(req.body);
    requireCondition(
      hours.openAt === null || hours.openAt !== hours.closeAt,
      'VALIDATION_FAILED',
      422,
    );
    return transaction(
      pools.pool,
      async (db) => {
        const grant = await merchantGrant(db, actor, m, ['owner', 'manager'], b, true);
        const saved = await db.query(
          'UPDATE branches SET orders_open_at=$3,orders_close_at=$4 WHERE merchant_id=$1 AND id=$2',
          [m, b, hours.openAt, hours.closeAt],
        );
        requireCondition(saved.rowCount, 'NOT_FOUND', 404);
        await audit(db, actor, 'menu_orders.hours', m, b, hours);
        return desk(db, m, grant.role);
      },
      actor,
    );
  });

  app.post(path + '/items/:id', async (req) => {
    const actor = authenticated(req);
    const { m, id } = itemParams.parse(req.params);
    const { soldOut } = z.object({ soldOut: z.boolean() }).strict().parse(req.body);
    return transaction(
      pools.pool,
      async (db) => {
        const grant = await merchantGrant(db, actor, m, undefined, undefined, true);
        const done = (
          await db.query('SELECT set_menu_item_sold_out($1,$2,$3) AS done', [m, id, soldOut])
        ).rows[0].done;
        requireCondition(done, 'NOT_FOUND', 404);
        await audit(db, actor, soldOut ? 'menu_item.sold_out' : 'menu_item.back', m, id);
        return desk(db, m, grant.role);
      },
      actor,
    );
  });
}

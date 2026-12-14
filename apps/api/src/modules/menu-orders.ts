import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { MerchantMenu } from '../../../../packages/contracts/src/merchant-menu.js';
import {
  menuOrderInput,
  menuOrderNext,
  menuOrderStatuses,
  priceMenuOrder,
  type MenuOrderStatus,
  type PublicMenuOrder,
  type StaffMenuOrder,
} from '../../../../packages/contracts/src/menu-order.js';
import { authenticated } from '../auth.js';
import { tokenHash } from '../crypto.js';
import { audit, transaction, type Pools } from '../db.js';
import { requireCondition } from '../errors.js';
import { merchantGrant } from '../policy.js';

const publicParams = z.object({ code: z.string().regex(/^[a-f0-9]{32}$/) });
const orderParams = publicParams.extend({ id: z.uuid() });
const merchantParams = z.object({ m: z.uuid() });
const staffOrderParams = merchantParams.extend({ id: z.uuid() });
// A secret the customer's phone made for this order; only its hash is stored.
const orderToken = z.string().regex(/^[A-Za-z0-9_-]{32,64}$/);
const placeBody = menuOrderInput.extend({ token: orderToken }).strict();

type OrderRow = {
  id: string;
  number: number;
  status: MenuOrderStatus;
  total: string;
  lines: StaffMenuOrder['lines'];
  label: string | null;
  note: string | null;
  created_at: Date;
  updated_at: Date;
};
const staffOrder = (row: OrderRow): StaffMenuOrder => ({
  id: row.id,
  number: row.number,
  status: row.status,
  total: Number(row.total),
  lines: row.lines,
  label: row.label,
  note: row.note,
  createdAt: row.created_at.toISOString(),
  updatedAt: row.updated_at.toISOString(),
});
const columns = 'id, number, status, total, lines, label, note, created_at, updated_at';

/**
 * Orders sent from a shop's live menu: the customer sends, the shop's team accepts, prepares and
 * hands them over. See db/migrations/087_menu_orders.sql.
 */
export function menuOrdersModule(app: FastifyInstance, pools: Pools) {
  app.post(
    '/api/v1/public/menus/:code/orders',
    { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } },
    async (req, reply) => {
      const { code } = publicParams.parse(req.params);
      const body = placeBody.parse(req.body);
      const target = (
        await pools.pool.query<{ value: { merchantId: string; menu: MerchantMenu } | null }>(
          'SELECT menu_order_target($1) AS value',
          [code],
        )
      ).rows[0]?.value;
      requireCondition(target, 'MENU_ORDERS_CLOSED', 409);
      const priced = priceMenuOrder(target.menu, body.lines);
      // The menu changed under the customer: they check the order again rather than lose a line.
      requireCondition(priced, 'MENU_ORDER_CHANGED', 409);
      const placed = (
        await pools.pool.query<{
          value: { id?: string; number?: number; repeated?: boolean; limited?: boolean } | null;
        }>('SELECT place_menu_order($1,$2,$3,$4,$5,$6,$7,$8,$9) AS value', [
          code,
          body.key,
          body.visitor,
          tokenHash(body.token),
          JSON.stringify(priced.lines),
          priced.count,
          priced.total,
          body.label ?? null,
          body.note ?? null,
        ])
      ).rows[0]?.value;
      requireCondition(placed, 'MENU_ORDERS_CLOSED', 409);
      requireCondition(!placed.limited, 'MENU_ORDER_LIMIT', 429);
      reply.code(placed.repeated ? 200 : 201);
      return { id: placed.id!, number: placed.number!, total: priced.total };
    },
  );

  // The customer's phone asks how its order is going. The token travels in a header, never the URL.
  app.get(
    '/api/v1/public/menus/:code/orders/:id',
    { config: { rateLimit: { max: 120, timeWindow: '1 minute' } } },
    async (req, reply) => {
      const { code, id } = orderParams.parse(req.params);
      const token = orderToken.parse(req.headers['x-order-token']);
      reply.header('Cache-Control', 'no-store');
      const order = (
        await pools.pool.query<{ value: PublicMenuOrder | null }>(
          'SELECT public_menu_order($1,$2,$3) AS value',
          [code, id, tokenHash(token)],
        )
      ).rows[0]?.value;
      requireCondition(order, 'NOT_FOUND', 404);
      return order;
    },
  );

  // The shop's team: open orders, and the ones handled in the last 12 hours.
  app.get('/api/v1/merchants/:m/menu-orders', async (req) => {
    const actor = authenticated(req);
    const { m } = merchantParams.parse(req.params);
    return transaction(
      pools.pool,
      async (db) => {
        await merchantGrant(db, actor, m);
        const rows = (
          await db.query<OrderRow>(
            'SELECT ' +
              columns +
              " FROM menu_orders WHERE merchant_id=$1 AND (status IN ('new','accepted','ready') AND created_at > now() - interval '2 days' OR updated_at > now() - interval '12 hours') ORDER BY created_at DESC LIMIT 100",
            [m],
          )
        ).rows;
        return { orders: rows.map(staffOrder) };
      },
      actor,
    );
  });

  app.post('/api/v1/merchants/:m/menu-orders/:id/status', async (req) => {
    const actor = authenticated(req);
    const { m, id } = staffOrderParams.parse(req.params);
    const { status } = z
      .object({ status: z.enum(menuOrderStatuses) })
      .strict()
      .parse(req.body);
    return transaction(
      pools.pool,
      async (db) => {
        await merchantGrant(db, actor, m, undefined, undefined, true);
        const current = (
          await db.query<{ status: MenuOrderStatus }>(
            'SELECT status FROM menu_orders WHERE id=$1 AND merchant_id=$2 FOR UPDATE',
            [id, m],
          )
        ).rows[0];
        requireCondition(current, 'NOT_FOUND', 404);
        // Two cashiers tapping at once: the second sees the order as the first left it.
        requireCondition(
          current.status === status || menuOrderNext[current.status].includes(status),
          'MENU_ORDER_STATE',
          409,
        );
        const row = (
          await db.query<OrderRow>(
            'UPDATE menu_orders SET status=$3, updated_at=now(), decided_by=$4 WHERE id=$1 AND merchant_id=$2 RETURNING ' +
              columns,
            [id, m, status, actor.id],
          )
        ).rows[0]!;
        if (current.status !== status)
          await audit(db, actor, 'menu_order.' + status, m, id, { from: current.status });
        return staffOrder(row);
      },
      actor,
    );
  });
}

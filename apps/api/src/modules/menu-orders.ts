import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { MerchantMenu } from '../../../../packages/contracts/src/merchant-menu.js';
import {
  menuOrderInput,
  menuOrderNext,
  menuOrderPayable,
  menuOrderStatuses,
  priceMenuOrder,
  type MenuOrderStatus,
  type PublicMenuOrder,
  type StaffMenuOrder,
} from '../../../../packages/contracts/src/menu-order.js';
import { distanceMeters } from '../../../../packages/domain/src/geo.js';
import { authenticated } from '../auth.js';
import { tokenHash } from '../crypto.js';
import { audit, transaction, type DB, type Pools } from '../db.js';
import { requireCondition } from '../errors.js';
import { idempotencyKey, operation } from '../operations.js';
import { merchantGrant } from '../policy.js';

const publicParams = z.object({ code: z.string().regex(/^[a-f0-9]{32}$/) });
const orderParams = publicParams.extend({ id: z.uuid() });
const merchantParams = z.object({ m: z.uuid() });
const staffOrderParams = merchantParams.extend({ id: z.uuid() });
// A secret the customer's phone made for this order; only its hash is stored.
const orderToken = z.string().regex(/^[A-Za-z0-9_-]{32,64}$/);
const placeBody = menuOrderInput.extend({ token: orderToken }).strict();
const listQuery = z
  .object({
    /** Finished orders older than this one (its updatedAt), for the next page of the archive. */
    before: z.iso.datetime().optional(),
  })
  .strict();
const stampBody = z
  // The order's own secret proves it is this customer's order; the menu code only travels along.
  .object({ code: publicParams.shape.code, token: orderToken, membershipId: z.uuid() })
  .strict();

type OrderRow = {
  id: string;
  number: number;
  status: MenuOrderStatus;
  total: string;
  lines: StaffMenuOrder['lines'];
  label: string | null;
  note: string | null;
  branch_id: string | null;
  branch_name: string | null;
  paid_at: Date | null;
  stamped: boolean;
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
  branchId: row.branch_id,
  branchName: row.branch_name,
  paid: row.paid_at !== null,
  paidAt: row.paid_at?.toISOString() ?? null,
  stamped: row.stamped,
  createdAt: row.created_at.toISOString(),
  updatedAt: row.updated_at.toISOString(),
});
const columns =
  'o.id, o.number, o.status, o.total, o.lines, o.label, o.note, o.branch_id, b.name AS branch_name, o.paid_at, o.stamp_transaction_id IS NOT NULL AS stamped, o.created_at, o.updated_at';
const from =
  ' FROM menu_orders o LEFT JOIN branches b ON b.merchant_id=o.merchant_id AND b.id=o.branch_id';
// The orders of the staff member's own branches; the owner sees every branch. Orders sent before
// orders had a branch stay visible to the whole team.
const visible = (role: string) =>
  role === 'owner' ? '' : ' AND (o.branch_id IS NULL OR branch_access(o.merchant_id, o.branch_id))';
// Open orders stay on the screen until someone handles them, however old.
const OPEN_LIMIT = 300;
const DONE_PAGE = 30;

type BranchTarget = {
  id: string;
  name: string;
  latitude: number | null;
  longitude: number | null;
  radius: number;
  maxAccuracy: number;
};

/** One order for the team, locked, within the staff member's branches. */
async function lockedOrder(db: DB, m: string, id: string, role: string) {
  const row = (
    await db.query<OrderRow>(
      'SELECT ' +
        columns +
        from +
        ' WHERE o.id=$1 AND o.merchant_id=$2' +
        visible(role) +
        ' FOR UPDATE OF o',
      [id, m],
    )
  ).rows[0];
  requireCondition(row, 'NOT_FOUND', 404);
  return row;
}

/**
 * Orders sent from a shop's live menu: the customer sends from the branch, the branch's team
 * accepts, prepares, records the payment and hands them over; the customer may then add a stamp
 * to their card. See db/migrations/087_menu_orders.sql and 088_menu_order_branch_payment_stamp.sql.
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
      // The customer agreed to the total they saw; a price edited meanwhile needs a new yes.
      requireCondition(
        body.total === undefined || body.total === priced.total,
        'MENU_ORDER_PRICE_CHANGED',
        409,
      );
      const branch = (
        await pools.pool.query<{ value: BranchTarget | null }>(
          'SELECT menu_order_branch($1,$2) AS value',
          [code, body.branch ?? null],
        )
      ).rows[0]?.value;
      requireCondition(
        branch,
        body.branch ? 'MENU_ORDER_BRANCH_UNAVAILABLE' : 'MENU_ORDER_BRANCH_REQUIRED',
        body.branch ? 409 : 422,
      );
      // A branch with a map position takes orders from inside its zone only, as for stamps.
      if (branch.latitude !== null && branch.longitude !== null) {
        requireCondition(body.location, 'MENU_ORDER_LOCATION_REQUIRED', 422);
        requireCondition(
          body.location.accuracy <= branch.maxAccuracy,
          'MENU_ORDER_LOCATION_INACCURATE',
          422,
        );
        requireCondition(
          distanceMeters(
            body.location.latitude,
            body.location.longitude,
            branch.latitude,
            branch.longitude,
          ) <= branch.radius,
          'MENU_ORDER_OUTSIDE_BRANCH',
          422,
        );
      }
      const placed = (
        await pools.pool.query<{
          value: {
            id?: string;
            number?: number;
            total?: number;
            repeated?: boolean;
            limited?: boolean;
            branch?: false;
          } | null;
        }>('SELECT place_branch_menu_order($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) AS value', [
          code,
          body.key,
          body.visitor,
          tokenHash(body.token),
          JSON.stringify(priced.lines),
          priced.count,
          priced.total,
          body.label ?? null,
          body.note ?? null,
          branch.id,
        ])
      ).rows[0]?.value;
      requireCondition(placed, 'MENU_ORDERS_CLOSED', 409);
      requireCondition(placed.branch !== false, 'MENU_ORDER_BRANCH_UNAVAILABLE', 409);
      requireCondition(!placed.limited, 'MENU_ORDER_LIMIT', 429);
      reply.code(placed.repeated ? 200 : 201);
      return {
        id: placed.id!,
        number: placed.number!,
        total: Number(placed.total ?? priced.total),
        branchName: branch.name,
      };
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

  // The customer adds one stamp for their paid order to their own card at this shop.
  app.post('/api/v1/me/menu-orders/:id/stamp', async (req) => {
    const actor = authenticated(req);
    const { id } = z.object({ id: z.uuid() }).parse(req.params);
    const body = stampBody.parse(req.body);
    const key = idempotencyKey(req);
    return transaction(
      pools.pool,
      async (db) => {
        const merchantId = (
          await db.query<{ merchant_id: string }>(
            "SELECT merchant_id FROM memberships WHERE id=$1 AND user_id=$2 AND status='active'",
            [body.membershipId, actor.id],
          )
        ).rows[0]?.merchant_id;
        requireCondition(merchantId, 'NOT_FOUND', 404);
        await db.query('SELECT customer_merchant_guard($1)', [merchantId]);
        const result = await operation(
          db,
          actor,
          {
            scope: 'menu_order.stamp',
            key,
            payload: { order: id, membershipId: body.membershipId },
            merchantId,
          },
          async (operationId) =>
            (
              await db.query('SELECT stamp_menu_order($1,$2,$3,$4) AS value', [
                id,
                tokenHash(body.token),
                body.membershipId,
                operationId,
              ])
            ).rows[0].value as Record<string, unknown>,
        );
        if (!result.eligible)
          return {
            outcome: 'not_eligible' as const,
            reason: result.reason as string,
            nextAt: result.nextAt as string | undefined,
          };
        return {
          outcome: 'awarded' as const,
          quantity: result.quantity as number,
          balanceAfter: result.balanceAfter as number,
          rewardEarned: (result.rewardGrants as unknown[]).length > 0,
          transactionId: result.transactionId as string,
        };
      },
      actor,
    );
  });

  // The shop's team: every open order of their branches, and a page of the finished ones.
  app.get('/api/v1/merchants/:m/menu-orders', async (req) => {
    const actor = authenticated(req);
    const { m } = merchantParams.parse(req.params);
    const { before } = listQuery.parse(req.query);
    return transaction(
      pools.pool,
      async (db) => {
        const grant = await merchantGrant(db, actor, m);
        const scope = visible(grant.role);
        const open = (
          await db.query<OrderRow & { pending: string }>(
            'SELECT ' +
              columns +
              ', count(*) OVER () AS pending' +
              from +
              " WHERE o.merchant_id=$1 AND o.status IN ('new','accepted','ready')" +
              scope +
              ' ORDER BY o.created_at ASC LIMIT ' +
              OPEN_LIMIT,
            [m],
          )
        ).rows;
        const done = (
          await db.query<OrderRow>(
            'SELECT ' +
              columns +
              from +
              " WHERE o.merchant_id=$1 AND o.status IN ('completed','rejected') AND o.updated_at > now() - interval '2 days'" +
              ' AND ($2::timestamptz IS NULL OR o.updated_at < $2)' +
              scope +
              ' ORDER BY o.updated_at DESC, o.id DESC LIMIT ' +
              (DONE_PAGE + 1),
            [m, before ?? null],
          )
        ).rows;
        return {
          orders: open.map(staffOrder),
          // Every open order, also those past the screen's limit.
          openCount: Number(open[0]?.pending ?? 0),
          finished: done.slice(0, DONE_PAGE).map(staffOrder),
          moreFinished: done.length > DONE_PAGE,
          at: new Date().toISOString(),
        };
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
        const grant = await merchantGrant(db, actor, m, undefined, undefined, true);
        const current = await lockedOrder(db, m, id, grant.role);
        // Two cashiers tapping at once: the second sees the order as the first left it.
        requireCondition(
          current.status === status || menuOrderNext[current.status].includes(status),
          'MENU_ORDER_STATE',
          409,
        );
        if (current.status !== status) {
          requireCondition(status !== 'completed' || current.paid_at, 'MENU_ORDER_NOT_PAID', 409);
          requireCondition(status !== 'rejected' || !current.paid_at, 'MENU_ORDER_PAID', 409);
          await db.query(
            'UPDATE menu_orders SET status=$3, updated_at=now(), decided_by=$4 WHERE id=$1 AND merchant_id=$2',
            [id, m, status, actor.id],
          );
          await audit(db, actor, 'menu_order.' + status, m, id, { from: current.status });
        }
        return staffOrder(await lockedOrder(db, m, id, grant.role));
      },
      actor,
    );
  });

  // The cashier records that the order was paid: once, with who and when. A repeated tap (or a
  // retry after a lost answer) returns the order as it is.
  app.post('/api/v1/merchants/:m/menu-orders/:id/payment', async (req) => {
    const actor = authenticated(req);
    const { m, id } = staffOrderParams.parse(req.params);
    return transaction(
      pools.pool,
      async (db) => {
        const grant = await merchantGrant(db, actor, m, undefined, undefined, true);
        const current = await lockedOrder(db, m, id, grant.role);
        if (current.paid_at) return staffOrder(current);
        requireCondition(
          menuOrderPayable({ status: current.status, paid: false }),
          'MENU_ORDER_STATE',
          409,
        );
        await db.query(
          'UPDATE menu_orders SET paid_at=now(), paid_by=$3, updated_at=now() WHERE id=$1 AND merchant_id=$2',
          [id, m, actor.id],
        );
        await audit(db, actor, 'menu_order.paid', m, id, {
          total: Number(current.total),
          branchId: current.branch_id,
        });
        return staffOrder(await lockedOrder(db, m, id, grant.role));
      },
      actor,
    );
  });
}

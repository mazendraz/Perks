import type { FastifyInstance } from 'fastify';
import {
  branchAreaInput,
  mapsAddressInput,
  staffShiftsInput,
  type MyShift,
} from '../../../../packages/contracts/src/commands.js';
import { SHORT_MAPS_LINK } from '../../../../packages/domain/src/geo.js';
import { resolveShortMapsLink } from './collection.js';
import { assertCan } from '../entitlements.js';
import { z } from 'zod';
import { authenticated } from '../auth.js';
import { audit, transaction, type Actor, type DB, type Pools } from '../db.js';
import { merchantGrant, platform } from '../policy.js';
import { requireCondition } from '../errors.js';
import { operation, idempotencyKey, expectedRevision } from '../operations.js';
import { branchLocation, planLimits } from '../../../../packages/contracts/src/provisioning.js';
const shiftRows = (db: DB, m: string) =>
  db
    .query(
      `SELECT staff_id AS "staffId",branch_id AS "branchId",days,to_char(starts_at,'HH24:MI') AS "startsAt",to_char(ends_at,'HH24:MI') AS "endsAt" FROM staff_shifts WHERE merchant_id=$1 ORDER BY created_at,id`,
      [m],
    )
    .then((r) => r.rows);
export function administrationModule(
  app: FastifyInstance,
  pools: Pools,
  mapsFetch: typeof fetch = fetch,
) {
  // ---- branches on the map: a shop's owner, an owner still signing up, and the platform team
  const mapsRoutes: [string, (db: DB, actor: Actor, params: unknown) => Promise<unknown>][] = [
    [
      '/api/v1/merchants/:m/maps',
      (db, actor, params) =>
        merchantGrant(db, actor, z.object({ m: z.uuid() }).parse(params).m, ['owner']),
    ],
    [
      '/api/v1/merchant-onboarding/maps',
      async (db, actor) => {
        requireCondition(actor.authMethod !== 'device', 'FORBIDDEN', 403);
        const draft = await db.query(
          'SELECT 1 FROM merchant_onboarding_drafts WHERE owner_id=$1 AND merchant_id IS NULL',
          [actor.id],
        );
        requireCondition(draft.rowCount, 'NOT_FOUND', 404);
      },
    ],
    // Its links are read by /platform/maps/resolve (collection.ts).
    ['/api/v1/platform/maps', async (_db, actor) => platform(actor, false)],
  ];
  // The street a branch's pin is on, to show under the map. OpenStreetMap's own service, within its
  // policy (https://operations.osmfoundation.org/policies/nominatim/): asked only when someone
  // places a pin, one request a second at most for the whole site, and never stored.
  let lastLookup = 0;
  for (const [base, allow] of mapsRoutes) {
    const config = { rateLimit: { max: 30, timeWindow: '10 minutes' } };
    if (!base.includes('/platform/'))
      app.post(base + '/resolve', { config }, async (req) => {
        const actor = authenticated(req),
          { url } = z
            .object({ url: z.string().trim().max(300).regex(SHORT_MAPS_LINK) })
            .strict()
            .parse(req.body);
        await transaction(pools.pool, (db) => allow(db, actor, req.params), actor);
        const position = await resolveShortMapsLink(url, mapsFetch).catch(() => null);
        requireCondition(position, 'MAPS_LINK_UNREADABLE', 422);
        return position;
      });
    app.post(base + '/address', { config }, async (req) => {
      const actor = authenticated(req),
        p = mapsAddressInput.parse(req.body);
      await transaction(pools.pool, (db) => allow(db, actor, req.params), actor);
      const now = Date.now();
      if (now - lastLookup < 1100) return { address: null };
      lastLookup = now;
      const url = new URL('https://nominatim.openstreetmap.org/reverse');
      url.search = new URLSearchParams({
        format: 'jsonv2',
        lat: p.latitude.toFixed(6),
        lon: p.longitude.toFixed(6),
        zoom: '18',
        'accept-language': p.language,
      }).toString();
      const address = await mapsFetch(url, {
        headers: { 'user-agent': 'Perks branch setup (https://perks.systems)' },
        signal: AbortSignal.timeout(5000),
      })
        .then(async (r) => (r.ok ? ((await r.json()) as { display_name?: unknown }) : null))
        .then((body) =>
          typeof body?.display_name === 'string' ? body.display_name.slice(0, 300) : null,
        )
        // The map already shows the place; the name is a help, never a failure.
        .catch(() => null);
      return { address };
    });
  }
  app.put('/api/v1/merchants/:m/branches/:b/area', async (req) => {
    const actor = authenticated(req),
      { m, b } = z.object({ m: z.uuid(), b: z.uuid() }).parse(req.params),
      p = branchAreaInput.parse(req.body);
    return transaction(
      pools.pool,
      async (db) => {
        await merchantGrant(db, actor, m, ['owner'], undefined, true);
        await db.query('SELECT set_branch_position($1,$2,$3,$4,$5)', [
          m,
          b,
          p.latitude,
          p.longitude,
          p.radius,
        ]);
        await db.query('UPDATE branches SET nearby_alert=$3 WHERE merchant_id=$1 AND id=$2', [
          m,
          b,
          p.nearbyAlert,
        ]);
        return { id: b, ...p };
      },
      actor,
    );
  });

  // ---- cashier shifts
  app.get('/api/v1/merchants/:m/shifts', async (req) => {
    const actor = authenticated(req),
      { m } = z.object({ m: z.uuid() }).parse(req.params);
    return transaction(
      pools.pool,
      async (db) => {
        if (actor.role === 'platform_admin') platform(actor, false);
        else await merchantGrant(db, actor, m, ['owner']);
        return { shifts: await shiftRows(db, m) };
      },
      actor,
    );
  });
  // Replaces one cashier's whole week. An empty list means "any time".
  app.put('/api/v1/merchants/:m/staff/:id/shifts', async (req) => {
    const actor = authenticated(req),
      { m, id } = z.object({ m: z.uuid(), id: z.uuid() }).parse(req.params),
      { shifts } = staffShiftsInput.parse(req.body);
    return transaction(
      pools.pool,
      async (db) => {
        if (actor.role === 'platform_admin') platform(actor);
        else await merchantGrant(db, actor, m, ['owner'], undefined, true);
        const staff = (
          await db.query(
            'SELECT role FROM staff_memberships WHERE merchant_id=$1 AND id=$2 FOR UPDATE',
            [m, id],
          )
        ).rows[0];
        requireCondition(staff, 'NOT_FOUND', 404);
        requireCondition(staff.role === 'cashier', 'SHIFTS_CASHIER_ONLY', 422);
        const branches = [...new Set(shifts.map((shift) => shift.branchId))],
          allowed = (
            await db.query(
              'SELECT count(*)::int AS n FROM staff_branch_grants WHERE merchant_id=$1 AND staff_id=$2 AND branch_id=ANY($3)',
              [m, id, branches],
            )
          ).rows[0].n;
        requireCondition(allowed === branches.length, 'BRANCH_UNAUTHORIZED', 403);
        await db.query('DELETE FROM staff_shifts WHERE merchant_id=$1 AND staff_id=$2', [m, id]);
        for (const shift of shifts)
          await db.query(
            'INSERT INTO staff_shifts(merchant_id,staff_id,branch_id,days,starts_at,ends_at) VALUES($1,$2,$3,$4,$5,$6)',
            [m, id, shift.branchId, shift.days, shift.startsAt, shift.endsAt],
          );
        await audit(db, actor, 'staff.shifts', m, id, { shifts });
        return { shifts: await shiftRows(db, m) };
      },
      actor,
    );
  });
  app.get('/api/v1/merchants/:m/my-shift', async (req) => {
    const actor = authenticated(req),
      { m } = z.object({ m: z.uuid() }).parse(req.params);
    return transaction(
      pools.pool,
      async (db) => {
        await merchantGrant(db, actor, m);
        return (await db.query<{ value: MyShift }>('SELECT my_shift($1) AS value', [m])).rows[0]!
          .value;
      },
      actor,
    );
  });

  app.get('/api/v1/merchants/:m/branches', async (req) => {
    const actor = authenticated(req),
      { m } = z.object({ m: z.uuid() }).parse(req.params);
    return transaction(
      pools.pool,
      async (db) => {
        await merchantGrant(db, actor, m, ['owner', 'manager']);
        return {
          branches: (
            await db.query('SELECT * FROM branches WHERE merchant_id=$1 ORDER BY name', [m])
          ).rows,
        };
      },
      actor,
    );
  });
  app.post('/api/v1/merchants/:m/branches', async (req) => {
    const actor = authenticated(req),
      { m } = z.object({ m: z.uuid() }).parse(req.params),
      p = z
        .object({
          name: z.string().trim().min(2).max(100),
          address: z.string().trim().max(500).default(''),
          location: branchLocation.optional(),
        })
        .strict()
        .parse(req.body),
      key = idempotencyKey(req);
    return transaction(
      pools.pool,
      async (db) => {
        await merchantGrant(db, actor, m, ['owner'], undefined, true);
        return operation(
          db,
          actor,
          { scope: 'branch.create:' + m, key, payload: p, merchantId: m },
          async () => {
            const b = (
              await db.query('SELECT create_merchant_branch($1,$2,$3) AS branch', [
                m,
                p.name,
                p.address,
              ])
            ).rows[0].branch;
            if (p.location)
              await db.query('SELECT set_branch_position($1,$2,$3,$4,$5)', [
                m,
                b.id,
                p.location.latitude,
                p.location.longitude,
                b.geofence_radius_m,
              ]);
            await audit(db, actor, 'branch.create', m, b.id);
            return { branch: b };
          },
        );
      },
      actor,
    );
  });
  app.patch('/api/v1/merchants/:m/branches/:id', async (req) => {
    const actor = authenticated(req),
      { m, id } = z.object({ m: z.uuid(), id: z.uuid() }).parse(req.params),
      p = z
        .object({
          name: z.string().trim().min(2).max(100),
          /** Left out, the address already on the branch stays. */
          address: z.string().trim().max(500).optional(),
          status: z.enum(['active', 'disabled']),
          reason: z.string().trim().min(4).max(500),
        })
        .strict()
        .parse(req.body),
      revision = expectedRevision(req);
    return transaction(
      pools.pool,
      async (db) => {
        await merchantGrant(db, actor, m, ['owner']);
        await db.query('SELECT id FROM merchants WHERE id=$1 FOR UPDATE', [m]);
        const current = (
          await db.query('SELECT status FROM branches WHERE merchant_id=$1 AND id=$2', [m, id])
        ).rows[0];
        // Re-opening a disabled branch takes a branch slot of the plan again.
        if (current && current.status !== 'active' && p.status === 'active')
          await assertCan(db, m, 'max_branches');
        if (p.status === 'disabled')
          requireCondition(
            Number(
              (
                await db.query(
                  "SELECT count(*) AS n FROM branches WHERE merchant_id=$1 AND status='active' AND id<>$2",
                  [m, id],
                )
              ).rows[0].n,
            ) > 0,
            'LAST_ACTIVE_BRANCH',
            409,
          );
        const b = (
          await db.query(
            // An owner's own change clears any plan lock on the branch.
            'UPDATE branches SET name=$1,address=coalesce($2,address),status=$3,locked_at=NULL,revision=revision+1 WHERE merchant_id=$4 AND id=$5 AND revision=$6 RETURNING *',
            [p.name, p.address ?? null, p.status, m, id, revision],
          )
        ).rows[0];
        requireCondition(b, 'REVISION_CONFLICT', 409);
        await audit(db, actor, 'branch.update', m, id, { reason: p.reason, status: p.status });
        return { branch: b };
      },
      actor,
    );
  });
  app.patch('/api/v1/platform/merchants/:m/entitlements', async (req) => {
    const actor = authenticated(req);
    platform(actor);
    const { m } = z.object({ m: z.uuid() }).parse(req.params),
      p = z
        .object({
          plan: z.enum(['starter', 'growth', 'pro']),
          reason: z.string().trim().min(4).max(500),
        })
        .strict()
        .parse(req.body),
      key = idempotencyKey(req);
    return transaction(
      pools.pool,
      async (db) =>
        operation(
          db,
          actor,
          { scope: 'entitlements.update:' + m, key, payload: p, merchantId: m },
          async () => {
            const limits = planLimits[p.plan];
            await db.query('SELECT * FROM feature_entitlements WHERE merchant_id=$1 FOR UPDATE', [
              m,
            ]);
            const used = (
              await db.query(
                "SELECT (SELECT count(*) FROM branches WHERE merchant_id=$1) AS branches,(SELECT count(*) FROM staff_memberships WHERE merchant_id=$1)+(SELECT count(*) FROM invitations WHERE merchant_id=$1 AND status='pending' AND expires_at>now()) AS staff,(SELECT count(*) FROM programs WHERE merchant_id=$1 AND status='active') AS programs,(SELECT count(*) FROM tenant_customer_profiles WHERE merchant_id=$1) AS customers",
                [m],
              )
            ).rows[0];
            requireCondition(
              Number(used.branches) <= limits.branches &&
                Number(used.staff) <= limits.staff &&
                Number(used.programs) <= limits.programs &&
                Number(used.customers) <= limits.customers,
              'DOWNGRADE_OVER_USAGE',
              409,
            );
            const row = (
              await db.query(
                'UPDATE feature_entitlements SET plan=$1,max_branches=$2,max_staff=$3,max_programs=$4,max_customers=$5,reason=$6,revision=revision+1 WHERE merchant_id=$7 RETURNING *',
                [
                  p.plan,
                  limits.branches,
                  limits.staff,
                  limits.programs,
                  limits.customers,
                  p.reason,
                  m,
                ],
              )
            ).rows[0];
            requireCondition(row, 'NOT_FOUND', 404);
            await audit(db, actor, 'entitlements.update', m, m, { plan: p.plan, reason: p.reason });
            return { entitlements: row };
          },
        ),
      actor,
    );
  });
}

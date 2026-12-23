import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Config } from '../config.js';
import { opaqueToken, tokenHash } from '../crypto.js';
import {
  deviceAgentFamily,
  deviceCookie,
  deviceCsrf,
  issueDeviceSession,
} from '../customer-auth/device-auth.js';
import {
  ES256,
  RS256,
  checkNewPasskey,
  checkPasskey,
  passkeySite,
  signedChallenge,
} from '../customer-auth/webauthn.js';
import { transaction, type Pools } from '../db.js';
import { requireCondition } from '../errors.js';
import {
  passkeyCreateInput,
  passkeyStartInput,
  passkeyUseInput,
} from '../../../../packages/contracts/src/customer-identity.js';

const base = '/api/v1/customer/passkeys';
const limited = (max: number) => ({ config: { rateLimit: { max, timeWindow: '1 minute' } } });

/** Face ID, a fingerprint or the screen lock opens the customer's account in any browser. */
export function customerPasskeysModule(app: FastifyInstance, pools: Pools, c: Config) {
  const site = passkeySite(c.PUBLIC_APP_ORIGIN);
  type Account = { id: string; name: string; phone: string; passkeys: string[] };
  /** Runs as the signed-in customer; `device` is the browser's own hash. */
  const asCustomer = async <T>(req: FastifyRequest, sql: string, values: unknown[]) => {
    const actor = req.actor;
    if (actor?.authMethod !== 'device') return null;
    const raw = req.cookies[deviceCookie(c)];
    if (!raw) return null;
    return transaction(pools.authPool, async (db) => {
      await db.query("SELECT set_config('app.user_id',$1,true)", [actor.id]);
      return (await db.query(sql, [tokenHash(raw), actor.sessionId, ...values])).rows[0]
        .value as T | null;
    });
  };
  const account = (req: FastifyRequest) =>
    asCustomer<Account>(req, 'SELECT customer_passkey_account($1,$2) AS value', []);
  const useChallenge = async (device: string, challenge: string | null, purpose: string) =>
    !!challenge &&
    !!(
      await pools.authPool.query(
        `DELETE FROM customer_passkey_challenges
        WHERE device_hash=$1 AND challenge_hash=$2 AND purpose=$3 AND expires_at>clock_timestamp()`,
        [device, tokenHash(challenge), purpose],
      )
    ).rowCount;

  // `canAdd`: this browser holds every card, so it may save a passkey for the account.
  app.get(base, async (req) => {
    const current = site ? await account(req) : null;
    return { available: !!site, canAdd: !!current, saved: !!current?.passkeys.length };
  });
  if (!site) return;

  app.post(base + '/start', limited(60), async (req) => {
    const device = deviceCsrf(req, c),
      { purpose } = passkeyStartInput.parse(req.body),
      current = purpose === 'create' ? await account(req) : null;
    requireCondition(purpose === 'use' || current, 'DEVICE_SCOPE_RECOVERY_REQUIRED', 409);
    const challenge = opaqueToken();
    await transaction(pools.authPool, async (db) => {
      await db.query(`DELETE FROM customer_passkey_challenges WHERE device_hash IN (
        SELECT device_hash FROM customer_passkey_challenges WHERE expires_at<=clock_timestamp()
        LIMIT 100 FOR UPDATE SKIP LOCKED)`);
      await db.query(
        `INSERT INTO customer_passkey_challenges(device_hash,challenge_hash,purpose) VALUES($1,$2,$3)
        ON CONFLICT(device_hash) DO UPDATE SET challenge_hash=excluded.challenge_hash,
        purpose=excluded.purpose,expires_at=excluded.expires_at`,
        [device, tokenHash(challenge), purpose],
      );
    });
    return {
      challenge,
      site,
      ...(current && {
        user: {
          id: Buffer.from(current.id.replaceAll('-', ''), 'hex').toString('base64url'),
          // What the phone lists under the site name; the number is masked.
          name: [current.name, current.phone].filter(Boolean).join(' · '),
          displayName: current.name,
        },
        saved: current.passkeys,
        algorithms: [ES256, RS256],
      }),
    };
  });

  app.post(base, limited(20), async (req) => {
    const device = deviceCsrf(req, c),
      p = passkeyCreateInput.parse(req.body);
    const challenge = signedChallenge(p.clientDataJSON, 'webauthn.create', c.PUBLIC_APP_ORIGIN),
      fresh = await useChallenge(device, challenge, 'create'),
      checked = fresh ? checkNewPasskey(p, site) : null;
    requireCondition(checked, 'PASSKEY_INVALID', 422);
    const saved = await asCustomer<boolean>(
      req,
      'SELECT add_customer_passkey($1,$2,$3,$4,$5,$6) AS value',
      [p.id, p.publicKey, p.algorithm, checked.count],
    );
    requireCondition(saved, 'PASSKEY_INVALID', 422);
    return { saved: true };
  });

  app.delete(base, limited(20), async (req) => {
    deviceCsrf(req, c);
    const removed = await asCustomer<boolean>(
      req,
      'SELECT remove_customer_passkeys($1,$2) AS value',
      [],
    );
    requireCondition(removed, 'DEVICE_SCOPE_RECOVERY_REQUIRED', 409);
    return { saved: false };
  });

  app.post(base + '/open', limited(60), async (req, reply) => {
    const device = deviceCsrf(req, c),
      p = passkeyUseInput.parse(req.body);
    const challenge = signedChallenge(p.clientDataJSON, 'webauthn.get', c.PUBLIC_APP_ORIGIN),
      fresh = await useChallenge(device, challenge, 'use');
    const stored = fresh
      ? ((
          await pools.authPool.query(
            'SELECT customer_id,public_key,algorithm FROM customer_passkeys WHERE credential_id=$1',
            [p.id],
          )
        ).rows[0] as { customer_id: string; public_key: string; algorithm: number } | undefined)
      : undefined;
    const owner =
      stored && Buffer.from(stored.customer_id.replaceAll('-', ''), 'hex').toString('base64url');
    const checked =
      stored && p.userHandle === owner
        ? checkPasskey(p, { publicKey: stored.public_key, algorithm: stored.algorithm }, site)
        : null;
    requireCondition(checked, 'PASSKEY_INVALID', 401);
    const link = async (browser: string) =>
      (
        await transaction(pools.authPool, (db) =>
          db.query('SELECT consume_customer_passkey($1,$2,$3,$4) AS value', [
            p.id,
            checked.count,
            browser,
            deviceAgentFamily(String(req.headers['user-agent'] || '')),
          ]),
        )
      ).rows[0].value as { deviceConflict?: boolean; newDevice?: boolean } | null;
    let result = await link(device);
    if (result?.newDevice) {
      const raw = opaqueToken();
      req.cookies[deviceCookie(c)] = raw;
      result = await link(tokenHash(raw));
    }
    requireCondition(result, 'PASSKEY_INVALID', 401);
    requireCondition(!result.deviceConflict, 'DEVICE_ALREADY_BOUND', 409);
    const session = await issueDeviceSession(pools, c, req, reply);
    requireCondition(session, 'CUSTOMER_DEVICE_REVOKED', 401);
    return { csrfToken: session.csrfToken };
  });
}

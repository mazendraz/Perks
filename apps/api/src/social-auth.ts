import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { loginPhone, newPassword } from '../../../packages/contracts/src/auth.js';
import { authenticated } from './actor.js';
import type { Config } from './config.js';
import { safeEqual, tokenHash } from './crypto.js';
import { transaction, type Pools } from './db.js';
import { AppError, requireCondition } from './errors.js';
import { hashPassword, verifyPassword } from './passwords.js';
import {
  authorizeUrl,
  exchangeCode,
  newFlow,
  socialEnabled,
  type SocialIdentity,
  type SocialProvider,
} from './social-providers.js';

type Issue = (
  reply: FastifyReply,
  id: string,
  version?: number,
) => Promise<{ csrfToken: string; portal?: string | undefined }>;
type Flow = {
  token_hash: string;
  provider: SocialProvider;
  state_hash: string;
  nonce: string;
  verifier: string;
  locale: 'ar' | 'en';
  link_user: string | null;
  subject: string | null;
  email: string | null;
  name: string | null;
  attempts: number;
};
type Account = {
  id: string;
  email: string;
  password_hash: string | null;
  password_version: number;
};
const PASSWORD_TRIES = 5;
/** Apple's "hide my email" addresses only take mail from senders registered with Apple. */
const mailable = (email: string | null) =>
  email && !email.endsWith('@privaterelay.appleid.com') ? email : null;
export const SOCIAL_CALLBACK = /^\/api\/v1\/auth\/social\/(?:google|apple)\/callback(?:\?|$)/;
const providerParam = z.object({ provider: z.enum(['google', 'apple']) });

/**
 * Google and Apple sign-in for shop owners: out to the provider, back to the callback, then either
 * straight into the account tied to that provider id, or two short questions the first time.
 */
export function socialAuth(
  app: FastifyInstance,
  pools: Pools,
  c: Config,
  issue: Issue,
  http?: typeof fetch,
) {
  const db = pools.authPool;
  const secure = c.COOKIE_SECURE === 'true';
  const cookieName = secure ? '__Host-nq_social' : 'nq_social';
  // Apple answers with a post from its own site, which only a SameSite=None cookie survives. The
  // cookie is random, lives fifteen minutes and opens nothing without the matching state.
  const cookieOptions = {
    path: '/',
    secure,
    httpOnly: true,
    sameSite: secure ? ('none' as const) : ('lax' as const),
  };
  const limit = { config: { rateLimit: { max: 30, timeWindow: '10 minutes' } } };
  const offered = (provider: SocialProvider) =>
    requireCondition(socialEnabled(c).includes(provider), 'SOCIAL_NOT_AVAILABLE', 404);

  async function begin(
    reply: FastifyReply,
    provider: SocialProvider,
    locale: 'ar' | 'en',
    linkUser: string | null,
  ) {
    offered(provider);
    const flow = newFlow();
    await db.query('DELETE FROM social_sign_ins WHERE expires_at<clock_timestamp()');
    await db.query(
      `INSERT INTO social_sign_ins(token_hash,provider,state_hash,nonce,verifier,locale,link_user,expires_at)
       VALUES($1,$2,$3,$4,$5,$6,$7,clock_timestamp()+interval '15 minutes')`,
      [
        tokenHash(flow.token),
        provider,
        tokenHash(flow.state),
        flow.nonce,
        flow.verifier,
        locale,
        linkUser,
      ],
    );
    reply.setCookie(cookieName, flow.token, { ...cookieOptions, maxAge: 900 });
    return authorizeUrl(c, provider, flow);
  }
  const current = async (req: FastifyRequest) => {
    const token = req.cookies[cookieName];
    return token
      ? ((
          await db.query(
            'SELECT * FROM social_sign_ins WHERE token_hash=$1 AND expires_at>clock_timestamp()',
            [tokenHash(token)],
          )
        ).rows[0] as Flow | undefined)
      : undefined;
  };
  const finish = async (reply: FastifyReply, flow: Flow) => {
    await db.query('DELETE FROM social_sign_ins WHERE token_hash=$1', [flow.token_hash]);
    reply.clearCookie(cookieName, cookieOptions);
  };
  const isOwnerAccount = async (id: string) =>
    (await db.query('SELECT password_session_portal($1) AS portal', [id])).rows[0].portal ===
    'merchant';
  /** The account that already uses this confirmed address, when it can be joined with a password. */
  const sameEmail = async (email: string | null) =>
    email
      ? ((
          await db.query(
            "SELECT id,email,password_hash,password_version FROM users WHERE email=$1 AND status='active'",
            [email],
          )
        ).rows[0] as Account | undefined)
      : undefined;
  const join = (userId: string, provider: SocialProvider, subject: string, email: string | null) =>
    db.query(
      `INSERT INTO user_identities(provider,subject,user_id,email) VALUES($1,$2,$3,$4)
       ON CONFLICT DO NOTHING RETURNING user_id`,
      [provider, subject, userId, email],
    );

  app.get('/api/v1/auth/social/:provider/start', limit, async (req, reply) => {
    const { provider } = providerParam.parse(req.params);
    const { lang } = z.object({ lang: z.enum(['ar', 'en']).default('ar') }).parse(req.query);
    return reply.redirect(await begin(reply, provider, lang, null), 303);
  });
  // From "My account": the signed-in owner adds a provider to the account they are in.
  app.post('/api/v1/auth/social/:provider/connect', limit, async (req, reply) => {
    const actor = authenticated(req);
    requireCondition(actor.authMethod !== 'device' && !actor.preview, 'FORBIDDEN', 403);
    requireCondition(await isOwnerAccount(actor.id), 'FORBIDDEN', 403);
    const { provider } = providerParam.parse(req.params);
    return { url: await begin(reply, provider, actor.locale === 'en' ? 'en' : 'ar', actor.id) };
  });

  async function callback(
    req: FastifyRequest,
    reply: FastifyReply,
    provider: SocialProvider,
    answer: { code?: string | undefined; state?: string | undefined; user?: string | undefined },
  ) {
    const back = (path: string) => reply.redirect(c.PUBLIC_APP_ORIGIN + path, 303);
    const flow = await current(req);
    const home = flow?.link_user ? '/merchant/account' : '/login';
    if (
      !flow ||
      flow.provider !== provider ||
      flow.subject ||
      !answer.state ||
      !safeEqual(flow.state_hash, tokenHash(answer.state))
    )
      return back('/login?social=expired');
    // They pressed cancel, or the provider refused: nothing to explain, the buttons are still there.
    if (!answer.code) {
      await finish(reply, flow);
      return back(home);
    }
    let person: SocialIdentity;
    try {
      person = await exchangeCode(c, provider, answer.code, flow, http);
    } catch (error) {
      req.log.warn(
        { reason: error instanceof Error ? error.message : 'unknown' },
        'social_sign_in',
      );
      await finish(reply, flow);
      return back(home + '?social=failed');
    }
    const known = (
      await db.query(
        `SELECT i.user_id,u.status FROM user_identities i JOIN users u ON u.id=i.user_id
         WHERE i.provider=$1 AND i.subject=$2`,
        [provider, person.subject],
      )
    ).rows[0] as { user_id: string; status: string } | undefined;
    if (flow.link_user) {
      await finish(reply, flow);
      if (known) return back(home + (known.user_id === flow.link_user ? '' : '?social=used'));
      const joined = await join(flow.link_user, provider, person.subject, person.email);
      return back(home + (joined.rowCount ? '?social=linked' : '?social=used'));
    }
    if (known) {
      await finish(reply, flow);
      if (known.status !== 'active' || !(await isOwnerAccount(known.user_id)))
        return back('/login?social=blocked');
      await issue(reply, known.user_id);
      return back(await homeOf(known.user_id));
    }
    // Google and Apple both confirmed the same address for one person: the second one opens the
    // account the first one made.
    if (person.email) {
      const twin = (
        await db.query(
          `SELECT u.id FROM user_identities i JOIN users u ON u.id=i.user_id
           WHERE i.email=$1 AND i.provider<>$2 AND u.email=$1 AND u.status='active'`,
          [person.email, provider],
        )
      ).rows[0] as { id: string } | undefined;
      if (
        twin &&
        (await isOwnerAccount(twin.id)) &&
        (await join(twin.id, provider, person.subject, person.email)).rowCount
      ) {
        await finish(reply, flow);
        await issue(reply, twin.id);
        return back(await homeOf(twin.id));
      }
    }
    // Apple gives the name once, beside the token, on the very first visit.
    let name = person.name;
    if (!name && answer.user) {
      try {
        const given = (
          JSON.parse(answer.user) as { name?: { firstName?: unknown; lastName?: unknown } }
        ).name;
        name =
          [given?.firstName, given?.lastName]
            .filter((part): part is string => typeof part === 'string')
            .join(' ')
            .trim()
            .slice(0, 120) || null;
      } catch {
        /* The person types their name instead. */
      }
    }
    await db.query('UPDATE social_sign_ins SET subject=$2,email=$3,name=$4 WHERE token_hash=$1', [
      flow.token_hash,
      person.subject,
      person.email,
      name,
    ]);
    return back('/onboarding/social');
  }
  const homeOf = async (userId: string) =>
    (await db.query('SELECT is_onboarding_owner($1) AS fresh', [userId])).rows[0].fresh
      ? '/onboarding'
      : '/merchant';
  const answerText = z.string().max(4096).optional().catch(undefined);
  const answerInput = z.object({ code: answerText, state: answerText, user: answerText });
  app.get('/api/v1/auth/social/google/callback', limit, (req, reply) =>
    callback(req, reply, 'google', answerInput.parse(req.query)),
  );
  void app.register(async (apple) => {
    apple.addContentTypeParser(
      'application/x-www-form-urlencoded',
      { parseAs: 'string', bodyLimit: 16_384 },
      (_req, body, done) => done(null, Object.fromEntries(new URLSearchParams(String(body)))),
    );
    apple.post('/api/v1/auth/social/apple/callback', limit, (req, reply) =>
      callback(req, reply, 'apple', answerInput.parse(req.body ?? {})),
    );
  });

  /** What the first visit still needs: the old account's password, or a phone number. */
  app.get('/api/v1/auth/social/pending', async (req) => {
    const flow = await current(req);
    requireCondition(flow?.subject, 'SOCIAL_EXPIRED', 410);
    const existing = await sameEmail(flow.email);
    return {
      provider: flow.provider,
      name: flow.name,
      email: flow.email,
      needs: existing?.password_hash && (await isOwnerAccount(existing.id)) ? 'password' : 'phone',
    };
  });
  // The account is found by the confirmed address, or by the phone number the person typed.
  app.post('/api/v1/auth/social/join', limit, async (req, reply) => {
    const { password, phone } = z
      .object({ password: z.string().min(1).max(128), phone: loginPhone.optional() })
      .strict()
      .parse(req.body);
    const flow = await current(req);
    requireCondition(flow?.subject, 'SOCIAL_EXPIRED', 410);
    const existing = phone
      ? ((
          await db.query(
            "SELECT id,email,password_hash,password_version FROM users WHERE login_phone=$1 AND status='active'",
            [phone],
          )
        ).rows[0] as Account | undefined)
      : await sameEmail(flow.email);
    requireCondition(
      existing?.password_hash && (await isOwnerAccount(existing.id)),
      'SOCIAL_EXPIRED',
      410,
    );
    // Counted before checking, so parallel guesses cannot pass the limit.
    const tries = (
      await db.query(
        'UPDATE social_sign_ins SET attempts=attempts+1 WHERE token_hash=$1 AND attempts<$2 RETURNING attempts',
        [flow.token_hash, PASSWORD_TRIES],
      )
    ).rowCount;
    requireCondition(tries, 'LOGIN_LOCKED', 429);
    // The account's own guard counts these too: starting again gives no extra guesses.
    const guard = (
      await db.query(
        `INSERT INTO password_login_guards(email,failures) VALUES($1,1)
         ON CONFLICT(email) DO UPDATE SET
          failures=CASE WHEN password_login_guards.window_started_at<clock_timestamp()-interval '15 minutes' THEN 1 ELSE password_login_guards.failures+1 END,
          locked_until=CASE WHEN password_login_guards.window_started_at<clock_timestamp()-interval '15 minutes' THEN NULL ELSE password_login_guards.locked_until END,
          window_started_at=CASE WHEN password_login_guards.window_started_at<clock_timestamp()-interval '15 minutes' THEN clock_timestamp() ELSE password_login_guards.window_started_at END,
          last_attempt_at=clock_timestamp()
         RETURNING failures,locked_until`,
        [existing.email],
      )
    ).rows[0] as { failures: number; locked_until: Date | null };
    requireCondition(
      guard.failures <= 20 && !(guard.locked_until && guard.locked_until > new Date()),
      'LOGIN_LOCKED',
      429,
    );
    const correct =
      (await verifyPassword(password, existing.password_hash, c.AUTH_PEPPER)) ||
      (await verifyPassword(password.trim(), existing.password_hash, c.AUTH_PEPPER));
    requireCondition(correct, 'INVALID_CREDENTIALS', 401);
    await db.query('UPDATE password_login_guards SET failures=0,locked_until=NULL WHERE email=$1', [
      existing.email,
    ]);
    const joined = await join(existing.id, flow.provider, flow.subject, flow.email);
    requireCondition(joined.rowCount, 'SOCIAL_ALREADY_USED', 409);
    await finish(reply, flow);
    return {
      ...(await issue(reply, existing.id, existing.password_version)),
      next: await homeOf(existing.id),
    };
  });
  app.post('/api/v1/auth/social/complete', limit, async (req, reply) => {
    requireCondition(c.ONBOARDING_INSTAPAY_ADDRESS, 'ONBOARDING_PAYMENT_UNAVAILABLE', 503);
    const { name, phone } = z
      .object({ name: z.string().trim().min(2).max(120), phone: loginPhone })
      .strict()
      .parse(req.body);
    const flow = await current(req);
    requireCondition(flow?.subject, 'SOCIAL_EXPIRED', 410);
    // An address another account holds is left with it: this one starts without an email.
    const taken = await sameEmail(flow.email);
    const email = taken ? null : mailable(flow.email);
    let result: { id: string; version: number; conflict?: 'phone' | 'email' };
    try {
      result = (
        await db.query('SELECT register_social_owner($1,$2,$3,$4,$5,$6,$7) AS value', [
          flow.provider,
          flow.subject,
          flow.email,
          name,
          phone,
          email,
          flow.locale,
        ])
      ).rows[0].value;
    } catch (error) {
      // The same person finished in another tab a moment earlier.
      if ((error as { code?: string }).code === '23505')
        throw new AppError('SOCIAL_ALREADY_USED', 409);
      throw error;
    }
    requireCondition(
      !result.conflict,
      result.conflict === 'phone' ? 'PHONE_ALREADY_REGISTERED' : 'EMAIL_ALREADY_REGISTERED',
      409,
    );
    await finish(reply, flow);
    reply.code(201);
    return { ...(await issue(reply, result.id, result.version)), next: '/onboarding' };
  });

  // ---- "My account": what this owner signs in with
  const methods = async (userId: string) => {
    const user = (
      await db.query('SELECT password_hash IS NOT NULL AS password FROM users WHERE id=$1', [
        userId,
      ])
    ).rows[0];
    const linked = (
      await db.query(
        'SELECT provider,email FROM user_identities WHERE user_id=$1 ORDER BY provider',
        [userId],
      )
    ).rows as { provider: SocialProvider; email: string | null }[];
    return { password: user.password as boolean, offered: socialEnabled(c), linked };
  };
  const staff = (req: FastifyRequest) => {
    const actor = authenticated(req);
    requireCondition(actor.authMethod !== 'device' && !actor.preview, 'FORBIDDEN', 403);
    return actor;
  };
  app.get('/api/v1/me/sign-in-methods', async (req) => methods(staff(req).id));
  app.delete('/api/v1/me/sign-in-methods/:provider', limit, async (req) => {
    const actor = staff(req);
    const { provider } = providerParam.parse(req.params);
    await transaction(db, async (tx) => {
      const user = (
        await tx.query('SELECT password_hash FROM users WHERE id=$1 FOR UPDATE', [actor.id])
      ).rows[0];
      const others = (
        await tx.query('SELECT 1 FROM user_identities WHERE user_id=$1 AND provider<>$2', [
          actor.id,
          provider,
        ])
      ).rowCount;
      // Never the last way in.
      requireCondition(user?.password_hash || others, 'SOCIAL_LAST_METHOD', 409);
      await tx.query('DELETE FROM user_identities WHERE user_id=$1 AND provider=$2', [
        actor.id,
        provider,
      ]);
    });
    return methods(actor.id);
  });
  // Someone who came in with Google or Apple may add a password; changing one asks for the old one.
  app.post('/api/v1/auth/password/set', limit, async (req) => {
    const actor = staff(req);
    const { password } = z.object({ password: newPassword }).strict().parse(req.body);
    const hash = await hashPassword(password, c.AUTH_PEPPER);
    const saved = await db.query(
      `UPDATE users SET password_hash=$2 WHERE id=$1 AND status='active' AND password_hash IS NULL
       AND EXISTS (SELECT 1 FROM user_identities i WHERE i.user_id=users.id)`,
      [actor.id, hash],
    );
    requireCondition(saved.rowCount, 'FORBIDDEN', 403);
    return methods(actor.id);
  });
}

import { readdir } from 'node:fs/promises';
import { outreachModule } from './modules/outreach.js';
import { customerRemindersModule } from './modules/customer-reminders.js';
import { ownerPreviewModule } from './modules/owner-preview.js';
import { platformTeamModule } from './modules/platform-team.js';
import { accountManagementModule } from './modules/account-management.js';
import { contractDocumentation, activationDataSchema } from './openapi.js';
import { scriptSources } from '../../../packages/domain/src/browser-policy.js';
import { liveEventsModule } from './live-events.js';
import { pushModule } from './modules/push.js';
import { experienceModule } from './modules/experience.js';
import { guidesModule } from './modules/guides.js';
import { customerIdentityModule } from './modules/customer-identity.js';
import { customerRecoveryModule } from './modules/customer-recovery.js';
import { customerPasskeysModule } from './modules/customer-passkeys.js';
import { customerWhatsAppModule } from './modules/customer-whatsapp.js';
import { customerPrivacyModule } from './modules/customer-privacy.js';
import { subscriptionsModule } from './modules/subscriptions.js';
import { billingModule } from './modules/billing.js';
import { ownerPlanModule } from './modules/owner-plan.js';
import { readOnlyGuard } from './read-only.js';
import { walletModule } from './modules/wallet.js';
import Fastify, { LogController, type FastifyBaseLogger } from 'fastify';
import cookie from '@fastify/cookie';
import rateLimit from '@fastify/rate-limit';
import helmet from '@fastify/helmet';
import swagger from '@fastify/swagger';
import { ZodError } from 'zod';
import { readConfig, trustedProxies, type Config } from './config.js';
import { createPools } from './db.js';
import { authModule } from './auth.js';
import { AppError } from './errors.js';
import { draftMenuModule } from './modules/draft-menu.js';
import { onboardingModule } from './modules/onboarding.js';
import { merchantOnboardingModule } from './modules/merchant-onboarding.js';
import { provisioningModule } from './modules/provisioning.js';
import { enrollmentModule } from './modules/enrollment.js';
import { loyaltyModule } from './modules/loyalty.js';
import { rewardsModule } from './modules/rewards.js';
import { cardCorrectionsModule } from './modules/card-corrections.js';
import { reportingModule } from './modules/reporting.js';
import { analyticsModule, analyticsPageModule } from './modules/analytics.js';
import { collectionModule } from './modules/collection.js';
import { requestsModule } from './modules/requests.js';
import { redeemRequestsModule } from './modules/redeem-requests.js';
import { customersModule } from './modules/customers.js';
import { merchantMenuModule } from './modules/merchant-menu.js';
import { menuOrdersModule } from './modules/menu-orders.js';
import { menuDeskModule } from './modules/menu-desk.js';
import { materialsModule } from './modules/materials.js';
import { platformModule } from './modules/platform.js';
import { administrationModule } from './modules/administration.js';
import { randomUUID } from 'node:crypto';
import { apiLogger, httpLog, failureLog } from './logging.js';
import { HttpMetrics } from '../../../packages/domain/src/monitoring.js';
import { monitoringModule, type MonitoringProbes } from './modules/monitoring.js';
export async function buildApp(
  overrides: Partial<Config> = {},
  options: {
    logStream?: { write: (line: string) => void };
    monitoringProbes?: MonitoringProbes;
    // Lets tests answer Google Maps short links without the network.
    mapsFetch?: typeof fetch;
    // Lets tests stand in for Google and Apple sign-in.
    socialFetch?: typeof fetch;
    // Lets tests answer push-service requests without the network.
    pushTransport?: typeof fetch;
    // The migrations this build requires; defaults to db/migrations under the working directory.
    migrationsDir?: string;
  } = {},
) {
  const c = readConfig(overrides),
    pools = createPools(c);
  const httpMetrics = new HttpMetrics();
  const logRoot: { logger?: FastifyBaseLogger } = {};
  const app = Fastify({
    logController: new LogController({ disableRequestLogging: true }),
    requestIdHeader: false,
    genReqId: () => randomUUID(),
    bodyLimit: 1_048_576,
    trustProxy: trustedProxies(c.TRUSTED_PROXIES),
    logger: c.LOG_LEVEL === 'silent' ? false : apiLogger(c.LOG_LEVEL, options.logStream, logRoot),
  });
  logRoot.logger = app.log;
  app.addHook('onResponse', async (req, reply) => {
    const route = req.routeOptions.url || '';
    if (req.url.startsWith('/api/'))
      httpMetrics.observe(reply.statusCode, route.endsWith('/events') ? null : reply.elapsedTime);
    req.log.info(httpLog(req, reply));
  });
  await app.register(cookie);
  await app.register(helmet, {
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: scriptSources,
        styleSrc: ["'self'", "'unsafe-inline'"],
        // The owner's branch map (web AreaMap); the same list as in deploy/Caddyfile.
        imgSrc: ["'self'", 'data:', 'https://tile.openstreetmap.org'],
        connectSrc: ["'self'"],
        frameAncestors: ["'none'"],
        // Safari upgrades loopback HTTP too; local QA uses HTTP, production requires HTTPS.
        upgradeInsecureRequests: ['development', 'test'].includes(c.APP_ENV) ? null : [],
      },
    },
  });
  await app.register(rateLimit, {
    max: 300,
    timeWindow: '1 minute',
    hook: 'preHandler',
    keyGenerator: (req) =>
      req.actor ? 'user:' + (req.actor.preview?.adminId || req.actor.id) : 'ip:' + req.ip,
    skipOnError: false,
  });
  app.addHook('onSend', async (req, reply, payload) => {
    // A route that answers with an ETag chose its own private revalidation policy; overwriting it
    // with no-store would stop the browser from ever sending If-None-Match back.
    if (reply.getHeader('etag')) return payload;
    if (
      (req.url.startsWith('/api/') &&
        req.routeOptions.url !== '/api/v1/public/merchants/:m/logos/:id' &&
        // Menu photos set their own day-long policy; a missing one must not be remembered.
        !(
          req.routeOptions.url === '/api/v1/public/menus/:code/images/:id' &&
          reply.statusCode === 200
        ) &&
        !req.url.startsWith('/api/v1/public/wallet/google/strips/') &&
        !req.url.startsWith('/api/v1/public/wallet/google/logos/')) ||
      req.url.startsWith('/health/')
    )
      reply.header('Cache-Control', 'no-store');
    return payload;
  });
  await app.register(swagger, {
    transform: contractDocumentation,
    openapi: {
      info: { title: 'Perks API', version: '0.1.0' },
      components: {
        schemas: { ProvisioningActivationData: activationDataSchema },
        securitySchemes: {
          session: {
            type: 'apiKey',
            in: 'cookie',
            name: c.COOKIE_SECURE === 'true' ? '__Host-nq_session' : 'nq_session',
          },
        },
      },
    },
  });
  app.setErrorHandler((error, req, reply) => {
    if (error instanceof ZodError) {
      reply.code(422).send({
        error: {
          code: 'VALIDATION_FAILED',
          requestId: req.id,
          retryable: false,
          fields: error.issues.map((i) => ({
            path: i.path.join('.'),
            code: i.code,
            // What is allowed, so the field can say it: the limit and what it counts.
            ...(i.code === 'too_small' ? { limit: Number(i.minimum), of: i.origin } : {}),
            ...(i.code === 'too_big' ? { limit: Number(i.maximum), of: i.origin } : {}),
            ...(i.code === 'invalid_format' ? { of: i.format } : {}),
          })),
        },
      });
      return;
    }
    if (error instanceof AppError) {
      reply.code(error.status).send({
        error: {
          ...error.details,
          code: error.code,
          requestId: req.id,
          retryable: error.retryable,
        },
      });
      return;
    }
    const status =
      typeof error === 'object' && error && 'statusCode' in error ? Number(error.statusCode) : 500;
    if (status >= 500) req.log.error(failureLog(req.id));
    reply.code(status >= 400 && status < 500 ? status : 500).send({
      error: {
        code:
          status === 429 ? 'RATE_LIMITED' : status === 400 ? 'INVALID_REQUEST' : 'INTERNAL_ERROR',
        requestId: req.id,
        retryable: status >= 500,
      },
    });
  });
  authModule(app, pools, c, options.socialFetch);
  readOnlyGuard(app, pools);
  ownerPreviewModule(app, pools);
  platformTeamModule(app, pools, c);
  provisioningModule(app, pools, c);
  accountManagementModule(app, pools, c);
  outreachModule(app, pools);
  customerRemindersModule(app, pools, c);
  onboardingModule(app, pools, c);
  draftMenuModule(app, pools, c);
  merchantOnboardingModule(app, pools, c);
  enrollmentModule(app, pools, c);
  loyaltyModule(app, pools);
  rewardsModule(app, pools, c);
  cardCorrectionsModule(app, pools);
  reportingModule(app, pools);
  analyticsModule(app, pools);
  analyticsPageModule(app, pools);
  requestsModule(app, pools, c);
  redeemRequestsModule(app, pools, c);
  collectionModule(app, pools, c, options.mapsFetch);
  liveEventsModule(app, pools, c);
  pushModule(app, pools, c, { transport: options.pushTransport });
  experienceModule(app, pools);
  customerIdentityModule(app, pools, c);
  customerRecoveryModule(app, pools, c);
  customerWhatsAppModule(app, pools, c);
  customerPasskeysModule(app, pools, c);
  customerPrivacyModule(app, pools, c);
  subscriptionsModule(app, pools);
  billingModule(app, pools);
  ownerPlanModule(app, pools, c);
  walletModule(app, pools, c);
  customersModule(app, pools, c);
  materialsModule(app, pools, c);
  merchantMenuModule(app, pools, c);
  menuOrdersModule(app, pools);
  menuDeskModule(app, pools);
  platformModule(app, pools, c);
  administrationModule(app, pools, options.mapsFetch);
  guidesModule(app, pools);
  monitoringModule(app, pools, c, httpMetrics, options.monitoringProbes);
  app.get('/health/live', async () => ({ status: 'ok' }));
  // The migrations shipped with this build (the image and the native checkout both carry
  // db/migrations next to the server). Unreadable means unknown, and readiness fails.
  const requiredMigrations = readdir(options.migrationsDir ?? 'db/migrations')
    .then((files) => files.filter((f) => f.endsWith('.sql')).sort())
    .catch(() => [] as string[]);
  app.get('/health/ready', async (_req, reply) => {
    try {
      for (const [pool, expectedRole] of [
        [pools.pool, 'nuqta_runtime'],
        [pools.authPool, 'nuqta_auth'],
      ] as const) {
        const r = (
          await pool.query(
            "SELECT current_user AS role,rolsuper,rolbypassrls,rolcreatedb,rolcreaterole,rolreplication,EXISTS(SELECT 1 FROM pg_auth_members WHERE member=pg_roles.oid) AS has_memberships,EXISTS(SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind IN ('r','p') AND c.relowner=pg_roles.oid) AS owns_tables,current_setting('row_security') AS row_security FROM pg_roles WHERE rolname=current_user",
          )
        ).rows[0];
        if (
          !r ||
          r.role !== expectedRole ||
          r.rolsuper ||
          r.rolbypassrls ||
          r.rolcreatedb ||
          r.rolcreaterole ||
          r.rolreplication ||
          r.has_memberships ||
          r.owns_tables ||
          r.row_security !== 'on'
        )
          throw new Error('Runtime role/schema is not ready');
      }
      // Every migration this release ships with must be applied: an API on an older schema
      // (a skipped or failed migration) is not ready, whatever older marker it still finds.
      const required = await requiredMigrations;
      if (
        !required.length ||
        (
          await pools.pool.query(
            'SELECT count(*)::int AS count FROM schema_migrations WHERE name=ANY($1::text[])',
            [required],
          )
        ).rows[0].count !== required.length
      )
        throw new Error('Schema is not ready');
      return { status: 'ready' };
    } catch {
      reply.code(503);
      return { status: 'not_ready' };
    }
  });
  app.get('/api/v1/openapi.json', async () => app.swagger());
  app.addHook('onClose', async () => {
    await Promise.all([pools.pool.end(), pools.authPool.end()]);
  });
  return { app, pools, config: c };
}

import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { buildApp } from '../../apps/api/src/server.js';
import { readConfig } from '../../apps/api/src/config.js';
import { ids, seed } from '../../db/seed.js';
import { enrollmentTerms, key, login } from '../helpers.js';

// The shop's enrollment terms on PATCH /branding: left out = unchanged, empty = cleared.
const db = new pg.Client({ connectionString: readConfig().DATABASE_MIGRATOR_URL });
const { app } = await buildApp({ APP_ENV: 'test', LOG_LEVEL: 'silent' });
const base = '/api/v1/merchants/' + ids.merchantA;
const program = '40000000-0000-4000-8000-000000000001';
const written = 'ختم لكل مشروب. المكافأة صالحة 30 يوم.';
let owner: Record<string, string>;

before(async () => {
  await db.connect();
  await seed(db);
  await app.ready();
  owner = await login(app, 'owner@bunn.test');
});
after(async () => {
  await db.query('UPDATE merchants SET terms=$2 WHERE id=$1', [ids.merchantA, written]);
  await app.close();
  await db.end();
});

const shop = async () => (await app.inject({ url: base, headers: owner })).json().merchant;
const save = async (payload: Record<string, unknown>) =>
  app.inject({
    method: 'PATCH',
    url: base + '/branding',
    headers: { ...owner, 'if-match': String((await shop()).revision) },
    payload,
  });
const setTerms = (terms: string) =>
  db.query('UPDATE merchants SET terms=$2 WHERE id=$1', [ids.merchantA, terms]);

test('card design saves only its own fields, with or without terms on the shop', async () => {
  for (const terms of ['', written]) {
    await setTerms(terms);
    const before = await shop();
    const saved = await save({ template: 'cafe', stampIcon: 'coffee' });
    assert.equal(saved.statusCode, 200, saved.body);
    const after = saved.json().merchant;
    assert.equal(after.template, 'cafe');
    assert.equal(after.terms, terms);
    for (const kept of ['name', 'primary_color', 'accent_color', 'surface_color', 'contact_phone'])
      assert.equal(after[kept], before[kept], kept);
  }
});

test('the owner can clear the terms; a too short text is refused by name', async () => {
  await setTerms(written);
  const short = await save({ terms: 'اب' });
  assert.equal(short.statusCode, 422);
  assert.deepEqual(
    short.json().error.fields.map((f: { path: string }) => f.path),
    ['terms'],
  );
  assert.equal((await shop()).terms, written);
  const cleared = await save({ terms: '  ' });
  assert.equal(cleared.statusCode, 200, cleared.body);
  assert.equal(cleared.json().merchant.terms, '');
});

test('clearing the terms never touches what earlier customers accepted', async () => {
  await setTerms(written);
  const join = async () => {
    const holder = await login(app, 'terms-' + randomUUID() + '@nuqta.test');
    const joined = await app.inject({
      method: 'POST',
      url: '/api/v1/me/memberships',
      headers: { ...holder, ...key() },
      payload: {
        merchantId: ids.merchantA,
        programId: program,
        programVersionId: '50000000-0000-4000-8000-000000000001',
        alias: 'Terms holder',
        acceptedTerms: true,
        acceptedTermsHash: await enrollmentTerms(app, program),
        branchId: ids.branchA,
      },
    });
    assert.equal(joined.statusCode, 200, joined.body);
    return joined.json().membershipId as string;
  };
  const accepted = async (id: string) =>
    JSON.stringify(
      (
        await db.query(
          'SELECT terms_text, terms_hash FROM terms_acceptances WHERE membership_id=$1',
          [id],
        )
      ).rows,
    );
  const early = await join();
  const before = await accepted(early);
  assert.ok(before.length > 2);
  assert.equal((await save({ terms: '' })).statusCode, 200);
  assert.equal(await accepted(early), before);
  // A shop without terms still takes new customers.
  await join();
});

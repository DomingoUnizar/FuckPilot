// Website side of RageCoding (functions/ of the DomingoUnizar/fuckpilot-site repository): OIDC auth for the
// analyze endpoint, submission validation, feed entries. Looks for the site at RAGERADAR_SITE_DIR or next to this
// checkout (../fuckpilot-site/site); skips when it is absent (CI). Also checks that the site's shared copies
// are in step with this repository (scripts/site-sync.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const SITE = [process.env.RAGERADAR_SITE_DIR, path.join(ROOT, '..', 'fuckpilot-site', 'site')].find((d) => d && fs.existsSync(path.join(d, 'functions', '_lib', 'oidc.js')));
const FN = SITE ? path.join(SITE, 'functions', '_lib') : path.join(ROOT, 'missing');
const skip = !fs.existsSync(path.join(FN, 'oidc.js')) && 'site/ is not part of this checkout';
const load = (file) => import(pathToFileURL(path.join(FN, file)).href);

const b64url = (buf) => Buffer.from(buf).toString('base64url');
function signer() {
  const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'k1', alg: 'RS256' };
  const sign = (claims, header = { alg: 'RS256', kid: 'k1', typ: 'JWT' }) => {
    const head = `${b64url(JSON.stringify(header))}.${b64url(JSON.stringify(claims))}`;
    return `${head}.${b64url(crypto.sign('RSA-SHA256', Buffer.from(head), privateKey))}`;
  };
  return { jwks: { keys: [jwk] }, sign };
}

test('analyze endpoint accepts only the RageRadar workflow on main', { skip }, async () => {
  const { verifyActionsToken, RULES, AUDIENCE } = await load('oidc.js');
  const { jwks, sign } = signer();
  const now = Date.parse('2026-12-14T12:00:00Z');
  const t = Math.floor(now / 1000);
  const good = { iss: 'https://token.actions.githubusercontent.com', aud: AUDIENCE, repository: RULES.repository, ref: RULES.ref, job_workflow_ref: RULES.workflow, iat: t - 10, nbf: t - 10, exp: t + 300 };
  assert.equal((await verifyActionsToken(sign(good), { jwks, now })).repository, RULES.repository);
  const bad = async (claims, re, token) => assert.rejects(verifyActionsToken(token || sign(claims), { jwks, now }), re);
  await bad({ ...good, repository: 'someone/fork' }, /RageRadar workflow/);
  await bad({ ...good, ref: 'refs/heads/feature' }, /RageRadar workflow/);
  await bad({ ...good, job_workflow_ref: 'DomingoUnizar/FuckPilot/.github/workflows/other.yml@refs/heads/main' }, /RageRadar workflow/);
  await bad({ ...good, aud: 'something-else' }, /audience/);
  await bad({ ...good, exp: t - 120 }, /expired/);
  const forged = sign(good).split('.');
  forged[1] = b64url(JSON.stringify({ ...good, repository: 'x/y' }));
  await bad(null, /signature/, forged.join('.'));
  await bad(null, /alg/, sign(good, { alg: 'HS256', kid: 'k1' }));
});

test('submissions: validation, honeypot, consent and redaction', { skip }, async () => {
  const { validate, safeLink } = await load('review.js');
  const base = { agent: 'cursor', category: 'overdesign', title: 'Asked for one button, got a new framework', story: 'I asked Cursor to rename one button label and it rewrote the whole settings module with a new state library.', consent: true, lang: 'en' };
  assert.equal(validate(base).ok, true);
  assert.equal(validate(null).reason, 'bad_request');
  assert.equal(validate([]).reason, 'bad_request');
  assert.equal(validate({ ...base, website: 'http://spam' }).reason, 'spam');
  assert.equal(validate({ ...base, consent: false }).reason, 'consent');
  assert.equal(validate({ ...base, agent: 'not-an-agent' }).reason, 'off_topic');
  assert.equal(validate({ ...base, story: 'too short' }).reason, 'too_short');
  assert.equal(validate({ ...base, link: 'http://insecure.example' }).reason, 'link');
  for (const link of ['https://127.0.0.1/a', 'https://10.0.0.8/a', 'https://localhost/a', 'https://x.nip.io/a', 'https://user:pass@example.com/a', 'https://example.com:8443/a', 'https://metadata.google.internal/a']) {
    assert.equal(validate({ ...base, link }).reason, 'link', link);
  }
  assert.equal(safeLink('https://example.com/a')?.href, 'https://example.com/a');
  const email = ['me', 'example.org'].join('@');
  const out = validate({ ...base, story: `${base.story} Contact ${email} for the repo.` });
  assert.equal(out.ok, true);
  assert.ok(!out.clean.story.includes(email));
});

test('maintenance and analyze endpoints reject missing or forged tokens without leaking details', { skip }, async () => {
  const handlers = [
    await import(pathToFileURL(path.join(SITE, 'functions', 'api', 'rage', 'maintain.js')).href),
    await import(pathToFileURL(path.join(SITE, 'functions', 'api', 'rage', 'analyze.js')).href),
  ];
  for (const { onRequestPost } of handlers) {
    for (const headers of [{}, { authorization: 'Bearer a.b.c' }]) {
      const res = await onRequestPost({ request: new Request('https://example.test/api/rage/x', { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: '{}' }), env: {} });
      assert.equal(res.status, 401);
      assert.deepEqual(await res.json(), { error: 'unauthorized' });
      assert.ok(res.headers.get('strict-transport-security'));
    }
  }
});

test('published user submissions become labelled feed entries', { skip }, async () => {
  const { toFeedEntry } = await load('rage.js');
  const row = { id: 'us-abc1234567', at: Date.parse('2026-12-14T10:00:00Z'), published_at: Date.parse('2026-12-14T10:01:00Z'), agent: 'cursor', category: 'overdesign', link: null, roast: 'Rename means rename.', score: 84, review: JSON.stringify({ title: { zh: '标题', en: 'Title', es: 'Título' }, summary: { zh: '摘要', en: 'Summary', es: 'Resumen' }, agentName: 'Cursor' }) };
  const entry = toFeedEntry(row, 'es');
  assert.deepEqual([entry.origin, entry.title, entry.summary, entry.roast, entry.agentName], ['user', 'Título', 'Resumen', 'Rename means rename.', 'Cursor']);
  assert.equal(toFeedEntry({ ...row, review: '{"title":{}}' }, 'zh'), null, 'untranslated stories are not shown');
});

test('the website copies of shared modules are in step with this repository', { skip }, async () => {
  const { execFileSync } = await import('node:child_process');
  execFileSync(process.execPath, [path.join(ROOT, 'scripts', 'site-sync.mjs'), SITE, '--check'], { stdio: 'pipe' });
});

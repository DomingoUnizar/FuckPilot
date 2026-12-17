// Optional integration test against a separate, built FuckPilot site checkout.
// Route the entire origin locally. Only the submission handler uses the SQLite D1 shim.
import assert from 'node:assert/strict';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import fs from 'node:fs';

export async function localSite(root) {
  const { DatabaseSync } = await import('node:sqlite');
  const sql = new DatabaseSync(':memory:');
  const { onRequestPost } = await import(pathToFileURL(path.resolve(root, 'functions/api/rage/submit.js')));
  const env = {
    RAGE_DB: {
      batch: (statements) => statements.map((s) => s.run()),
      prepare(query) {
        // D1 batches compile statements in order, after the previous DDL ran.
        let args = [];
        return {
          bind(...values) {
            args = values;
            return this;
          },
          first() {
            return sql.prepare(query).get(...args);
          },
          run() {
            return sql.prepare(query).run(...args);
          },
        };
      },
    },
  };
  const dir = path.resolve(root, 'dist');
  async function route(r) {
    const req = r.request(),
      url = new URL(req.url());
    if (url.pathname === '/api/rage/submit' && req.method() === 'POST') {
      const response = await onRequestPost({
        request: new Request(req.url(), {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: req.postData(),
        }),
        env,
      });
      return r.fulfill({ status: response.status, contentType: 'application/json', body: await response.text() });
    }
    if (req.method() !== 'GET' || url.pathname.startsWith('/api/')) return r.fulfill({ status: 404 });
    const file = path.resolve(dir, '.' + url.pathname + (url.pathname.endsWith('/') ? 'index.html' : ''));
    if (!file.startsWith(dir + path.sep) || !fs.existsSync(file)) return r.fulfill({ status: 404 });
    return r.fulfill({ path: file });
  }
  async function submit(page, story) {
    const form = page.locator('[data-rw-form]');
    await form.locator('[name=story]').fill(story);
    await form.locator('[name=title]').fill('测试全绿，命令却没跑');
    const btn = form.locator('button[type=submit]');
    assert.equal(await form.evaluate((f) => f.checkValidity()), false);
    await form.locator('[name=consent]').check();
    assert.equal(await form.evaluate((f) => f.checkValidity()), true);
    const sent = page.waitForResponse((r) => r.url().endsWith('/api/rage/submit'));
    await btn.click();
    const response = await sent;
    const body = await response.json();
    assert.equal(body.status, 'pending', body.reason);
    await page.locator('[data-rw-result].ok').waitFor();
    const row = sql.prepare('SELECT status,story FROM submissions WHERE id=?').get(body.id);
    assert.equal(row.status, 'pending');
    assert.ok(row.story.includes('#RageCoding'));
    assert.doesNotMatch(row.story, /dev@acme-corp|192\.168\.31\.77|sk-test-SECRET|Users\/alice/);
    assert.equal(await form.locator('[name=story]').inputValue(), '');
    console.log('Local site form, consent, submission and SQLite readback: pending');
    sql.close();
  }
  return { route, submit };
}

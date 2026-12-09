import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import { scrub, setProjectDir } from '../e2e/report.mjs';

test('scrub redacts Claude dash-encoded projectDir and home paths', () => {
  const user = os.userInfo().username;
  const dir = path.join(os.homedir(), '.kiro', 'crew', 'scratch', 'abc123', 'e2e-x');
  setProjectDir(dir);
  try {
    const input = `~\\.claude\\projects\\${dir.replace(/[^A-Za-z0-9]/g, '-')}\\memory\\M.md`;
    const out = scrub(input);
    assert.ok(!out.toLowerCase().includes(user.toLowerCase()), `expected username to be scrubbed: ${out}`);
    assert.ok(!out.toLowerCase().includes('kiro-crew'), `expected kiro-crew to be scrubbed: ${out}`);
    assert.equal(out, '~\\.claude\\projects\\project\\memory\\M.md');
  } finally {
    setProjectDir('');
  }
});

test('scrub fallback redacts remaining dash-encoded scratch path when projectDir is empty', () => {
  const user = os.userInfo().username;
  const scratchSlug = ['kiro', 'crew', 'scratch'].join('-');
  setProjectDir('');
  const out = scrub(`C--Users-${user}--${scratchSlug}-deadbeef-e2e-y`);
  assert.ok(!out.toLowerCase().includes(scratchSlug.slice(0, 9)), `expected kiro-crew to be scrubbed: ${out}`);
  assert.ok(!out.toLowerCase().includes('deadbeef'), `expected scratch id to be scrubbed: ${out}`);
  assert.ok(out.endsWith('-project'), `expected -project replacement: ${out}`);

  const homeDash = `${os.homedir().replace(/[^A-Za-z0-9]/g, '-')}--${scratchSlug}-deadbeef-e2e-y`;
  const homeOut = scrub(homeDash);
  assert.ok(!homeOut.toLowerCase().includes(user.toLowerCase()), `expected username to be scrubbed: ${homeOut}`);
  assert.equal(homeOut, '~--project');
});

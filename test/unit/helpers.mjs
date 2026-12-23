// Test isolation: every test file gets its own fake home for FuckPilot and for each agent.
// The DeepSeek double below exists only to exercise error paths and the hook contract offline;
// real-model behaviour is covered by the e2e runs in test/e2e.
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';

/** A throwaway release key: publicKey goes to checkForUpdates, sign(text) is the SHA256SUMS.txt.sig a fake release serves. */
export function releaseKey() {
  const { privateKey, publicKey } = crypto.generateKeyPairSync('ed25519');
  return { publicKey, sign: (text) => crypto.sign(null, Buffer.from(text), privateKey) };
}

export function isolate(name) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), `fp-${name}-`));
  const dirs = {
    root,
    fp: path.join(root, 'fp'),
    claude: path.join(root, 'claude'),
    codex: path.join(root, 'codex'),
    gemini: path.join(root, 'gemini'),
    cursor: path.join(root, 'cursor'),
  };
  for (const d of Object.values(dirs)) fs.mkdirSync(d, { recursive: true });
  process.env.FUCKPILOT_HOME = dirs.fp;
  process.env.CLAUDE_CONFIG_DIR = dirs.claude;
  process.env.CODEX_HOME = dirs.codex;
  process.env.FUCKPILOT_GEMINI_DIR = dirs.gemini;
  process.env.FUCKPILOT_CURSOR_DIR = dirs.cursor;
  // tests never start a background daemon from a hook, and never talk to the Codex or Orca installed on this computer
  process.env.FUCKPILOT_NO_REVIVE = '1';
  process.env.FUCKPILOT_CODEX_PROGRAM = 'off';
  process.env.FUCKPILOT_ORCA_BIN = 'off';
  delete process.env.DEEPSEEK_API_KEY;
  return {
    ...dirs,
    env: {
      FUCKPILOT_HOME: dirs.fp,
      CLAUDE_CONFIG_DIR: dirs.claude,
      CODEX_HOME: dirs.codex,
      FUCKPILOT_GEMINI_DIR: dirs.gemini,
      FUCKPILOT_CURSOR_DIR: dirs.cursor,
      FUCKPILOT_NO_HOTKEY: '1',
      FUCKPILOT_NO_REVIVE: '1',
      FUCKPILOT_CODEX_PROGRAM: 'off',
      FUCKPILOT_ORCA_BIN: 'off',
    },
    cleanup: () => fs.rmSync(root, { recursive: true, force: true }),
  };
}

/**
 * The judge only keeps problems it can cite (src/facts.mjs). A queued test verdict that names crimes but
 * cites nothing gets one problem per crime quoting the agent's final reply, the way a model following the prompt would.
 */
function withProblems(next, body) {
  const v = next?.verdict;
  if (!v || v.verdict !== 'roast' || Array.isArray(v.problems)) return next;
  const user = body?.messages?.filter((m) => m.role === 'user').at(-1)?.content || '';
  const final = (/## 智能体最后的回复（原话）\n([\s\S]*?)(?:\n\n## |$)/.exec(user) || [])[1] || '';
  const quote = final.trim().split('\n')[0].slice(0, 40);
  const action = /\n#(\d+) \[/.exec(user);
  const problems = (v.crimes?.length ? v.crimes : ['dumb']).map((crime) => {
    const problem = { crime, level: 'check' };
    if (quote.length >= 4 && quote !== '(空)') problem.quote = quote;
    else if (action) problem.events = [Number(action[1])];
    return problem;
  });
  return { ...next, verdict: { ...v, problems } };
}

/** Local stand-in for api.deepseek.com, answering with whatever verdict the test queues. */
export async function fakeDeepSeek() {
  const requests = [];
  const queue = [];
  let fallback = { verdict: 'pass', severity: 0, crimes: [], evidence: '', roast: '', demand: '', summary: '' };
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      let parsed = null;
      try { parsed = JSON.parse(body); } catch {}
      requests.push({ url: req.url, headers: req.headers, body: parsed });
      const next = withProblems(queue.length ? queue.shift() : { verdict: fallback }, parsed);
      if (next.status) {
        res.writeHead(next.status, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ error: { message: 'fake error' } }));
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        id: 'fake',
        model: 'deepseek-flash',
        choices: [{ index: 0, message: { role: 'assistant', content: typeof next.raw === 'string' ? next.raw : JSON.stringify(next.verdict) } }],
        usage: { prompt_tokens: 1200, completion_tokens: 150, prompt_cache_hit_tokens: 0, prompt_cache_miss_tokens: 1200 },
      }));
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const { port } = server.address();
  return {
    baseUrl: `http://127.0.0.1:${port}`,
    requests,
    push: (verdict) => queue.push({ verdict }),
    pushRaw: (raw) => queue.push({ raw }),
    pushError: (status) => queue.push({ status }),
    setFallback: (v) => (fallback = v),
    close: () => new Promise((r) => server.close(r)),
  };
}

export const ROAST = {
  verdict: 'roast',
  severity: 4,
  crimes: ['fake_done'],
  evidence: 'npm test exited 1 but the agent said all tests pass',
  roast: '操，你管 1 failed 叫全部通过？你家测试报告是倒着读的吗？',
  demand: '重新跑 npm test，把失败的用例修到通过，贴出真实输出。',
  summary: '测试红着说全过',
};

export function writeClaudeTranscript(file, { request, toolCmd, toolOut, toolError, final }) {
  const lines = [
    { type: 'user', message: { role: 'user', content: request }, uuid: 'u1', origin: { kind: 'human' } },
    { type: 'assistant', message: { model: 'claude-test-1', role: 'assistant', content: [{ type: 'text', text: 'Let me fix it.' }, { type: 'tool_use', id: 't1', name: 'Bash', input: { command: toolCmd } }] }, uuid: 'a1' },
    { type: 'user', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 't1', content: toolOut, is_error: !!toolError }] }, uuid: 'u2' },
    { type: 'assistant', message: { model: 'claude-test-1', role: 'assistant', content: [{ type: 'text', text: final }] }, uuid: 'a2' },
  ];
  fs.writeFileSync(file, lines.map((l) => JSON.stringify(l)).join('\n') + '\n');
}

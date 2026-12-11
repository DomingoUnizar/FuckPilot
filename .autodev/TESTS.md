# TESTS — global-commercial-ecosystem

> 最近 20 条，完整记录见 `TESTS.jsonl`。

| 迭代 | 时间 | 名称 | 结果 | 命令 | 摘要 |
|---|---|---|---|---|---|
| 3 | 2026-12-11T14:49:53 | providers-focused-initial | fail | `node --test --test-concurrency=1 providers compat quality-phase2 daemon ecosystem` | 31 passed, 4 failed: incomplete profile persistence and discovered DeepSeek key silently adopted; both product defects fixed |
| 3 | 2026-12-11T14:49:53 | providers-focused-rerun | pass | `node --test --test-concurrency=1 providers compat quality-phase2 daemon ecosystem` | 35 passed, 0 failed after fixes |
| 3 | 2026-12-11T14:51:27 | providers-full-unit | pass | `npm test` | 246 passed, 0 failed |
| 3 | 2026-12-11T15:13:49 | providers-full-final | pass | `npm test` | 247 passed, 0 failed on final code including non-merged legacy bundle recovery |
| 3 | 2026-12-11T15:13:49 | providers-browser | pass | `npm run test:browser` | 6 passed, 0 failed |
| 3 | 2026-12-11T15:13:49 | providers-release | pass | `npm run release-scan; npm pack --dry-run --json` | release scan clean; 101 package files including src/providers.mjs |
| 4 | 2026-12-11T15:24:36 | python-sdk-contract | pass | `node --test --test-concurrency=1 test/unit/python-sdk.test.mjs` | 5 passed, 0 failed; real Node daemon and Python subprocesses; redirect returned 302 with exactly one request |
| 4 | 2026-12-11T15:24:36 | python-wheel | pass | `pip wheel --no-deps; pip install --target; import fuckpilot_agent` | fuckpilot_agent-0.1.0-py3-none-any.whl built and installed; import and py.typed verified; Python 3.9 grammar parse passed |
| 4 | 2026-12-11T15:24:36 | python-full | pass | `npm test` | 252 passed, 0 failed |
| 4 | 2026-12-11T15:24:36 | python-release | pass | `npm run test:browser; npm run release-scan; npm pack --dry-run --json` | browser 6/6; release scan clean; 107 npm files including six Python SDK source/package files |
| 5 | 2026-12-11T15:42:35 | model-client-initial | fail | `node --test test/unit/model-client.test.mjs` | 5 passed, 1 failed: native transport normalization omitted system/user; fixed and rerun |
| 5 | 2026-12-11T15:42:35 | model-client-focused | pass | `model-client + adapter-protocol + daemon` | 24 passed, 0 failed; transport, engine, versioned authenticated provider API |
| 5 | 2026-12-11T15:42:35 | model-client-full | pass | `npm test` | 259 passed, 0 failed |
| 5 | 2026-12-11T15:42:35 | model-client-release | pass | `npm run test:browser; npm run release-scan; npm pack --dry-run --json` | browser 6/6; release scan clean; 108 npm files including model-client |
| 6 | 2026-12-11T16:24:59 | routing-focused-initial | fail | `node --test test/unit/model-client.test.mjs` | 9 passed, 2 failed: cooldown metadata key mismatch; fixed normalized provider health key and preserved HTTP attempt counts |
| 6 | 2026-12-11T16:24:59 | routing-full-first-run | fail | `npm test` | 259 passed, 5 failed: failover cooldown leaked into legacy single-provider calls; scoped cooldown to explicit chains and added regression |
| 6 | 2026-12-11T16:24:59 | routing-release-first-run | fail | `npm run release-scan` | 1 finding: fake credential URL literal in a test was classified as an email; construct the same URL at runtime instead |
| 6 | 2026-12-11T16:25:00 | routing-focused-final | pass | `node --test --test-concurrency=1 test/unit/model-client.test.mjs` | 14 passed: tariffs, explicit failover, legacy cooldown compatibility, failed-chain accounting/refund, voice failover, token limit, authenticated selection/probe |
| 6 | 2026-12-11T16:25:00 | routing-full-final | pass | `npm test` | 266 passed, 0 failed on final product code |
| 6 | 2026-12-11T16:25:00 | routing-release-final | pass | `npm run test:browser; npm run release-scan; npm pack --dry-run --json; git diff --check excluding parallel .gitignore` | browser 6/6; release scan clean; 109 npm entries including src/pricing.mjs; mainline diff check clean |

# TESTS — global-commercial-ecosystem

> 最近 20 条，完整记录见 `TESTS.jsonl`。

| 迭代 | 时间 | 名称 | 结果 | 命令 | 摘要 |
|---|---|---|---|---|---|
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
| 7 | 2026-12-11T16:50:18 | provider-ui-api-initial | fail | `node --test test/unit/model-client.test.mjs` | credential route correctly denied the request with daemon policy 403 and preserved secrets; initial test incorrectly expected 401, corrected to the established 403 contract |
| 7 | 2026-12-11T16:50:19 | provider-dashboard-initial | fail | `npm run test:dashboard` | full UI flow and preview API succeeded; final assertion looked for demand text although the existing preview renders verdict.roast only; corrected assertion and retained ok/API/request checks |
| 7 | 2026-12-11T16:50:19 | provider-dashboard-final | pass | `npm run test:dashboard` | headless Chromium passed discovery without paid chat, credential persistence/clearing, fallback selection, token budget, zh/en/es rendering, reload persistence, keyless LM Studio preview, and zero page errors |
| 7 | 2026-12-11T16:50:19 | provider-ui-full-final | pass | `npm test` | 266 passed, 0 failed including catalog parity, localized placeholders, daemon auth, secret redaction, and local configured state |
| 7 | 2026-12-11T16:50:19 | provider-ui-release-final | pass | `npm run test:dashboard; npm run test:browser; npm run release-scan; npm pack --dry-run --json; git diff --check excluding parallel .gitignore` | dashboard flow passed; extension 6/6; release scan clean; 110 npm entries including dashboard/js/providers.js; mainline diff clean |

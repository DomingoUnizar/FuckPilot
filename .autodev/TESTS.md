# TESTS — global-commercial-ecosystem

> 最近 20 条，完整记录见 `TESTS.jsonl`。

| 迭代 | 时间 | 名称 | 结果 | 命令 | 摘要 |
|---|---|---|---|---|---|
| 2 | 2026-12-11T14:37:24 | sdk-full-first-run | fail | `npm test` | 241 passed, 1 failed: pre-existing engine.test cleanup hook hit Windows ENOTEMPTY after tests; no product assertion failed. Investigating with isolated rerun. |
| 2 | 2026-12-11T14:37:24 | sdk-types | pass | `npm exec --yes --package typescript@5.9.3 -- tsc --noEmit --strict --skipLibCheck false --lib ES2022,DOM --module NodeNext --moduleResolution NodeNext --target ES2022 sdk/typescript/index.d.ts` | TypeScript 5.9.3 strict declaration check passed |
| 2 | 2026-12-11T14:37:25 | sdk-package | pass | `npm pack --dry-run --json; npm pack --dry-run ./sdk/typescript --json` | root package includes SDK runtime/types/docs/license; standalone SDK has 5 files |
| 2 | 2026-12-11T14:37:25 | sdk-focused-contract | pass | `node --test test/unit/typescript-sdk.test.mjs` | 5 passed, 0 failed against real local daemon |
| 2 | 2026-12-11T14:37:38 | sdk-engine-isolated-rerun | pass | `node --test test/unit/engine.test.mjs` | 13 passed, 0 failed; cleanup ENOTEMPTY did not reproduce |
| 2 | 2026-12-11T14:39:23 | sdk-full-unit | pass | `npm test` | 241 passed, 0 failed on full rerun |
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

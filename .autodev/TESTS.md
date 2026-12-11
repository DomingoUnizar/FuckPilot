# TESTS — global-commercial-ecosystem

> 最近 20 条，完整记录见 `TESTS.jsonl`。

| 迭代 | 时间 | 名称 | 结果 | 命令 | 摘要 |
|---|---|---|---|---|---|
| 1 | 2026-12-11T14:07:41 | baseline-unit | pass | `npm test` | 230 tests passed, 0 failed; Node 22.23.2 |
| 1 | 2026-12-11T14:07:41 | baseline-build | pass | `npm pack --dry-run` | 93 files, package dry-run succeeded |
| 1 | 2026-12-11T14:07:42 | baseline-release-scan | pass | `npm run release-scan` | release scan: clean |
| 1 | 2026-12-11T14:22:42 | protocol-first-run | fail | `node --test test/unit/adapter-protocol.test.mjs` | 4 passed, 2 failed: expected legacy reason/action names differed; corrected assertions to existing duplicate and objective_blocker contract. |
| 1 | 2026-12-11T14:22:43 | protocol-focused-regression | pass | `node --test --test-concurrency=1 test/unit/adapter-protocol.test.mjs test/unit/engine.test.mjs test/unit/daemon.test.mjs test/unit/hook-contract.test.mjs test/unit/blockers.test.mjs` | 56 passed, 0 failed; includes in-flight safe-stop race and legacy hook/daemon regressions. |
| 1 | 2026-12-11T14:27:04 | protocol-full-unit | pass | `npm test` | 236 passed, 0 failed |
| 1 | 2026-12-11T14:27:04 | protocol-browser | pass | `npm run test:browser` | 6/6 browser extension flows passed |
| 1 | 2026-12-11T14:27:04 | protocol-release | pass | `npm run release-scan; npm pack --dry-run --json` | release scan clean; 95 packaged entries including schema/adapter-v1.schema.json |

# 统一收尾与可发布候选验收报告（2026-12-17）

- 候选分支：`feat/user-override`（已推送提交至 `faa475d`，随后合并到 `main`；**未打标签、未正式发版**）
- 版本：`1.2.1`（`package.json` / 桌面产物版本，暂未升级版本号）
- 验收环境：Windows 11 x64，Node `v22.23.2`，Playwright 自带 Chromium，PowerShell 7.6.4
- 验收时间：2026-12-17 上午至中午（Europe/Madrid）

## 1. 集成范围与分支/会话处置

| 来源 | 内容 | 处置 |
|---|---|---|
| `feat/user-override` 上一轮候选 `18a3d31` | 2026-12-16 统一集成候选（670 项单测 + 10 组浏览器验收通过） | 保留并作为本轮基线 |
| `codex/fp-outcomes-reviewed`（`100de2a`，基于 `b4daa7b`） | 回合结果复核与证据身份后续修复：`src/judge.mjs` 仅 `basis === 'user'` 的欠账保留、缺文本段保护；`src/evidence.mjs`/`facts.mjs`/`heuristics.mjs`/`engine.mjs` 同步修复；补齐 `test/eval/judging-cases.mjs` 的 `basis:'user'`；3 个新断言合并进 `test/unit/outcome.test.mjs` | cherry-pick 为 `4825657`；`evidence/facts/heuristics` 以 `100de2a` 为准取代 `d78e304` 早期补丁；删除 `outcome.test.mjs` 重复追加的测试块，保持 `test.after` 清理 |
| `codex/fp-outcomes-core`（`013d492`，基于 `b2bc373`） | 与 `100de2a` 相同的 src 修复；额外有 `docs/experience/README.md` 经验条目与新建 `test/unit/turn-evidence.test.mjs` | 经验条目纳入 `0193905`；`turn-evidence.test.mjs` 的 5 项与 `outcome.test.mjs` 既有序/新断言完全重复，不重复建文件 |
| 开放 PR #13（`fix/issue-8`，`pr-13-local` `c01daf9`） | 小窗口 / 浅色主题可访问性修复（作者 flaviomartil，基于旧 `feat/user-override` 布局） | 合并为 `913c215`；保留当前新布局，把 PR 的对比度、实色底、换行与 540px/480px 适配移植到当前 `dashboard/style.css`，保留新增 `test/unit/dashboard-narrow-light.test.mjs`（3 项） |
| 本地文档/忽略规则/扫描修复 | `.gitignore` 登记本地档案目录；`CHANGELOG.md` 补可访问性与复核边界条目；`release-scan` 允许 PR #13 贡献者公开 sign-off 邮箱 | `78aeeb9`、`faa475d` |
| 官网仓库 `D:\KiroProjects\fuckpilot-site` | 本地 `main` 原落后 `origin/main` 4 个提交且带旧同步残留 `site/lib/rageradar/redaction.mjs`；本地分支 `codex/fp-compat-1216` 的 redaction 与候选一致 | 还原旧残留，`--ff-only` 到 `85b08d4`；在候选仓库运行 `site-sync` 同步 `redaction.mjs`，提交并推送 `b9517a2` 到 `origin/main`；`--check` 与 `build.mjs` 通过 |
| 远端未合并分支 | `origin/claude/cranky-hermann-d9cdf8`（`fe503d4`）、`origin/claude/pause-cancels-queue`（`e93aef0`）、`origin/cursor/fix-installer-schema-fdee`（`6a50c0c`）、`origin/rageradar-data`（`b526e6d`） | 前三者内容已核对均在 HEAD（`src/mute.mjs` chat 作用域恢复提示与 i18n、pause 队列取消等价补丁、stage-core/installer `schema` + `test/unit/stage-core.test.mjs` + `cursoragent@cursor.com` 允许）；均为已合入/等价/已覆盖，不重复合并；`origin/rageradar-data` 为自动数据分支，不并入代码 |
| 本地封存/实验/旧分支 | `codex/completion-verification`（`3bbe837`，实验默认关闭）；`efficacy-closure`（`116a610`）；`feat/fulfillment-tracking`（`6939e52`）；`claude/lucid-blackburn-f52d61`（`e3bc089`）；`merge/e3bc089-audit`（`bbff612`，勿合并）；`codex/restore-claude-ui`（`a16cf7e`，旧 0.1.0 布局实验）；`codex/fuckpilot-design-lab`（`84b016e`，被独立官网仓库取代）；`codex/fp-compat-1216`（`e902a8a`）与 `codex/fp-integration-1216`（`1f3f479`）（已由 `f35e843` 纳入，关键文件哈希一致）；`codex/fp-outcomes`（`b4daa7b`）、`codex/fp-outcomes-core`（`013d492`）、`codex/fp-outcomes-reviewed`（`100de2a`）、`pr-13-local`（`c01daf9`） | 均已逐项核对；已纳入的不重复提交，其余保持原分支/原 worktree 不删除、不合并；封存说明已写入 `docs/experience/README.md`「当前没做完」 |
| 本地封存标签 | `archive/efficacy-closure-fulfillment-2026-12-15`（`116a610`）、`archive/fulfillment-tracking-2026-12-15`（`7f03cc1`）、`archive/fulfillment-v3-2026-12-15`（`6939e52`）、`archive/special-case-detection-2026-12-15`（`e3bc089`） | 保留本地、不推送（推送会把 `6939e52` 中的 Windows 临时目录路径带进远端历史，触发 `release-scan` 历史路径告警） |
| worktree 未提交改动 | `fp-comic`（`codex/desktop-comic`）19 文件与 HEAD 一致（仅 `dashboard/art/Archivo-OFL.txt` 尾空格差异）；`health-balanced`/`health-fc36` 为 `959bdaf` 早期快照，已被 `b4daa7b` 取代；`fp-outcomes`/`fp-outcomes-core`/`fp-outcomes-reviewed` 干净；`D:/KiroProjects/fuckpilot-backups/rr-main-push` 为 `2fad311` detached | 均保持原样，不覆盖、不删除；确认无遗漏成果 |
| 本地未跟踪档案目录 | `showcase/`（68 文件 72.5 MB：`rage-moments/` 13 文件 14.6 MB + `rage-moments-styles/` 55 文件 58 MB，旧 6 模板 Canvas 样张）；`security-audit/`（31 文件 0.6 MB：`REPORT.md`、`after/`、`baseline/`、`scripts/`，含生产公网审计 57/57 证据与 Cloudflare Access 跳转 URL 中 JWT 形态字符串）；`site-preview/`、`site-v2/`、`site-v3/`（各 102 文件约 2.6–2.7 MB，官网历史快照；`site-v2`/`site-v3` 后台比对最接近 `c50443c`，diff 10、missing 0） | 全部原样保留本地，加入 `.gitignore`（`78aeeb9`），不提交、不删除、不进快照与发布包；台账登记用途与不外发原因 |

## 2. 兼容性与一致性结论（含修复项）

1. **结果复核边界（`4825657`）**：`src/judge.mjs` 的 `normalizeVerdict` 只在 `basis === 'user'` 时保留 `owed`；`outstanding()` 增加 `!ctx?.texts || !ctx.segmentTexts` 保护；`src/facts.mjs` 的 `attemptedAfterEdit`/`uncertain`/`done_without_verification` 与 `src/heuristics.mjs` 的未导出/未知测试计数判断与 `src/evidence.mjs` 的不透明外部工具提示一起生效。`mcp__*` 等未分类第三方工具不再被当作“已跑测试”“未跑测试”或“审查后仍未验证”。`d78e304` 早期补丁被完整取代，无双重逻辑。
2. **测试不重复**：`outcome.test.mjs` 合并后去除重复用例；`turn-evidence.test.mjs` 未引入（内容被 `outcome.test.mjs` 全量覆盖）；`judging-eval.test.mjs` 用例补齐 `basis:'user'` 与判定新契约一致。
3. **PR #13 与当前布局兼容**：保留当前 `dashboard/style.css` 新布局与深色配色，不采用 PR 的旧底色；三主题新增 `--red-solid:#c62f36` 用于白字/图标实色底；浅色主题 `--muted:#5c5c64`、`--faint:#6a6a74`、`--red-text:#c62f36`、`--green:#177245`、`--amber:#8a5200` 使文本在 card/page/soft/side/pill 表面均达到 4.5:1 以上；深色 `--faint:#8a8a94`、`--red-text:#ff8589`；`.stubborn-row`/`.link-btn`/`.slider-ends`/`.report-bar-name`/`.voice-tol-agent`/社区行在窄屏可换行且不再隐藏描述；新增 `@media (max-width:540px)` 紧凑顶栏与可换行 tabs，480px 保留/加强换行。`dashboard-narrow-light.test.mjs` 3/3 通过。
4. **官网共享模块**：`site/lib/rageradar/redaction.mjs` 以候选 `src/redaction.mjs` 为真源同步；`node scripts/site-sync.mjs D:\KiroProjects\fuckpilot-site\site --check` 输出 `website copies are up to date`；官网 `node build.mjs` 输出 `Built v1.2.0 for en, zh, es` 与 `Verified 24 pages, 3 localized 404s, release v1.2.0, downloads and social cards.`；本地其他官网 worktree（`fp-integration-1216`、`fp-seo-audit`）保持在原状态。
5. **发布扫描**：`security-audit/` 等本地档案被 `.gitignore` 忽略后不再进入 `git ls-files` 扫描；`scripts/release-scan.mjs` 允许公开的 PR #13 贡献者 sign-off 邮箱（`flaviomartil5@gmail.com`）。干净单分支克隆（`feat/user-override` `faa475d`）输出 `release scan: clean`（exit 0）；本地仓库仅余 1 条未推送封存标签 `6939e52` 的历史临时路径告警，不在远端。
6. **数据/配置/客户端兼容**：全量单测覆盖配置迁移、旧记录/snapshot 字段缺失、扩展 origin、拦截/取消/晚到回执、真人待办 hold、覆盖/否决记录、RageRadar 三语 feed/provenance、三语 i18n、SDK/适配器协议；未发现回归。
7. **桌面/CLI**：`build-assets.mjs` 重建后 tracked 工作树无变化；`stage-core.mjs` 与 `electron-builder --dir --win` 产出 `desktop/dist/win-unpacked/FuckPilot.exe`；`ci-smoke` 输出 `ci-smoke PASSED (win32, v1.2.1)`；隔离 `FUCKPILOT_HOME` 下 CLI `--version` 为 `1.2.1`、`--help`/`status` 正常。

## 3. 构建与测试证据

| 检查 | 命令 | 结果 |
|---|---|---|
| 固定快照导出 | `git archive HEAD`（`78aeeb9`）到 `D:\KiroProjects\fuckpilot-fixed-20261217-rc`，链接 `node_modules`/`desktop/node_modules` | **515 个源文件**（不含 `.git`、`node_modules`、档案目录与构建产物），清单 SHA-256 `593939f09df2f243c4ff18889474fad518b47e1236eb3d4a42c643fe2ab2c41c` |
| 固定快照全量单测（无 `.git`） | `node --test --test-concurrency=1 "test/unit/*.test.mjs"`（`RAGERADAR_SITE_DIR=D:\KiroProjects\fuckpilot-site\site`） | 675 项：674 通过、1 失败；唯一失败为 `erosion.test.mjs:579` 读取当前仓库分支（快照无 `.git`，`expected '' vs 'nogit'`），非代码回归 |
| 最终候选全量单测（主工作树，含 `.git`，`faa475d`） | 同上，`RAGERADAR_SITE_DIR=D:\KiroProjects\fuckpilot-site\site` | **675/675 通过**（0 失败 / 0 取消 / 0 跳过，264.9 秒）；测试后 `git status` 无 tracked 改动 |
| 浏览器端到端（10 组，`FUCKPILOT_QA_OUT` 指向临时目录） | 逐一运行 `test/browser/*.test.mjs` | **10/10 通过**：dashboard-desktop-lifecycle 8/8、dashboard-features 15/15、dashboard-meta-report 7/7、dashboard-providers 通过、dashboard-usability 7/7、extension 7/7、human-notes-notify 通过、human-notes 通过、override-ui 通过、rage-moments 12/12；测试后 `git status` 干净 |
| 源码语法检查 | 对 `src/`、`scripts/`、`rageradar/`、`dashboard/js/`、`extension/`、`desktop/src/`、`desktop/scripts/` 共 158 个 `.mjs/.js` 执行 `node --check` | **158/158 通过** |
| 桌面依赖素材重建 | `node desktop/scripts/build-assets.mjs` | 退出 0；重建后 `git status` 无 tracked 变化 |
| 桌面核心暂存 | `node desktop/scripts/stage-core.mjs` | `Staged core (1.2.1) -> D:\KiroProjects\fuckpilot\desktop\stage\core` |
| 桌面打包（dir） | `npx electron-builder --dir --win` | 退出 0，生成 `desktop/dist/win-unpacked/FuckPilot.exe`（electron 45.7.0） |
| 桌面打包烟雾 | `node desktop/test/ci-smoke.mjs --app-exec desktop/dist/win-unpacked/FuckPilot.exe --expected-version 1.2.1` | **`ci-smoke PASSED (win32, v1.2.1)`** |
| 官网同步与构建 | `node scripts/site-sync.mjs D:\KiroProjects\fuckpilot-site\site --check`；官网 `node build.mjs` | `website copies are up to date`；`Built v1.2.0 for en, zh, es`、`Verified 24 pages, 3 localized 404s, release v1.2.0, downloads and social cards.` |
| 发布扫描（本地仓库） | `node scripts/release-scan.mjs` | 1 条残留：本地未推送封存标签 `6939e52`（`feat/fulfillment-tracking`）中的 Windows 临时目录路径；候选 tracked 树与未跟踪档案不再命中 |
| 发布扫描（干净克隆） | `git clone --no-hardlinks --single-branch --branch feat/user-override`，更新 `scripts/release-scan.mjs` 后运行 `node scripts/release-scan.mjs` | **`release scan: clean`**（exit 0） |
| 远端 CI（推送 `feat/user-override` `faa475d`） | GitHub Actions `Build, Test & Release Installers` run `50036337357` | **success**（ubuntu-24.04 Node 24 单测 + release-scan，以及 win-x64/mac-x64/mac-arm64/linux-x64 构建作业全部成功，4m45s） |

## 4. 视觉与交互体验抽查

- 驾驶舱窄屏/浅色主题：`dashboard-narrow-light.test.mjs` 3/3 验证浅色对比度、`--red-solid` 实色底、540/480px 下顶栏紧凑、tabs 与长文本/社区行换行；浏览器 `dashboard-features`、`dashboard-usability`、`dashboard-meta-report`、`dashboard-desktop-lifecycle` 覆盖 390px 零横向溢出、明暗/浅色主题与 Snapshot 模式。
- 扩展与名场面：四个浏览器副本扩展 7/7；Rage Moments 7 模板 × 4 比例、自动推荐/随机/下一风格/换构图/下载/多语言 12/12，零控制台错误与失败请求。
- Human Notes / Override / Meta：通知、跳转详情、多智能体待办、会话聚焦、完成态、否决弹窗与扩展 popup、Meta 审核与受气报告浏览器组均通过；`human-notes`/`human-notes-notify` 配合 `FUCKPILOT_QA_OUT` 不再改写仓库内截图。

## 5. 未在本轮重跑 / 已知限制

1. 需要真实付费额度的在线 E2E（`test/e2e/claude-code.e2e.mjs`、`codex.e2e.mjs`、`human-notes-live.mjs`、`web-clients.e2e.mjs`、`sdk-live.mjs`）未重复付费执行；沿用已有真实验收记录（Codex 原生 OpenAI 与 DeepSeek Responses 各 35/35、Claude 真实验收，见 `docs/notes-for-my-human.md` 与 `docs/ACCEPTANCE.md`）。真实 Codex 主动求助 E2E 仍待额度恢复补跑，不写成已验证。
2. 本轮未在本机重跑 macOS DMG / Linux deb/AppImage 或完整 7 阶段 NSIS 安装升级 E2E；桌面代码/依赖与上一轮一致（版本仍 `1.2.1`），仅重跑 `build-assets`、`stage-core`、`electron-builder --dir --win` 与 `ci-smoke`；CI 的 win-x64/mac-x64/mac-arm64/linux-x64 构建作业已成功。
3. 版本号与发布说明仍停留在 `1.2.1` + `CHANGELOG.md`「Unreleased」，未打 `v*` 标签、未触发 GitHub release 上传、未正式发版。
4. 本地封存分支/标签保留不推送；其中 `archive/fulfillment-v3-2026-12-15` 指向的 `6939e52` 会让本地 `release-scan` 报 1 条历史临时路径，干净克隆扫描为 clean。
5. `showcase/`、`security-audit/`、`site-preview/`、`site-v2/`、`site-v3/` 为本地保留档案（含 72.5 MB 样张、生产审计与历史官网快照），已登记并加入 `.gitignore`，未纳入仓库与发布内容；`test-results/showcase-work/` 脚本仍位于被忽略目录。
6. PR #13 已本地合并为 `913c215` 并随 `main` 推送；GitHub 已自动识别为 `MERGED`（`mergedAt` 2026-12-17T11:11:23Z，`mergeCommit` `913c215`），保留作者署名。

## 6. 最终复跑记录

- 最终候选 `feat/user-override` 提交：`18a3d31`（上一轮基线）→ `4825657`（结果复核修复）→ `0193905`（经验条目）→ `913c215`（合并 PR #13）→ `78aeeb9`（忽略档案与 CHANGELOG）→ `faa475d`（release-scan 公开 sign-off 允许）→ 本文档与台账提交。
- 全量单测：`# tests 675 / # pass 675 / # fail 0 / # cancelled 0 / # skipped 0 / # todo 0`，`duration_ms 264935.6481`。
- 浏览器 10/10，桌面 `ci-smoke PASSED (win32, v1.2.1)`，官网 `--check` 与构建通过，干净克隆 `release scan: clean`，远端 CI run `50036337357` success。
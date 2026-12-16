# 下一版本开发成果清单与集成台账

- 维护角色：统一集成负责人
- 最近核对：2026-12-16 13:59（Europe/Madrid）
- 原则：保留当前稳定检查点；不干扰正在进行的开发；不删减功能；不创建 PR；不合并 main；不发版。每次合并、验收或确认新会话成果后更新本文件。

## 当前稳定检查点

| 项目 | 状态 |
|---|---|
| 分支 | `feat/user-override`（跟踪 `origin/feat/user-override`） |
| 上一已验证并推送检查点 | `b6924f2` |
| 本轮检查点提交 | `188f8f2`（`feat: integrate human notes, moment style templates and wire persistence`，49 文件 +7230/−48）；前置提交 `9bff93b`（生命周期优化） |
| 已包含提交 | `d2c0ec1`（User Override、Meta-Supervision、受气报告、名场面、犯罪档案、桌面/驾驶舱生命周期）+ `288fdc8`（合并 `origin/main`：审计/读证据/RageRadar 修复）+ `b6924f2`（Override 验收夹具对齐严格扩展 Origin 校验）+ `9bff93b`（生命周期优化：自动接入开关与用户断开记忆，21 文件 +385/−33） |
| 固定验收快照 | `D:\KiroProjects\fuckpilot-fixed-20261216-integrated-v2` |
| 快照文件清单 | 452 个源文件（430 个 tracked + 22 个新增源码/测试/文档；不含 `.git`、`node_modules`、`showcase/`、`security-audit/`、`site-preview/`、`site-v2/`、`site-v3/`、desktop 构建产物）。清单 SHA-256 `8e4f694c4ce000e098e579a2143e208a56937824649641b2ca95af9c469b7b68`；单测与 10 组浏览器验收前后清单一致（唯一变化为 `human-notes-notify` 测试重写了 `docs/notes-for-my-human/02-notification-jump-detail.png`，已从主工作树还原并复核哈希回到 `8e4f…`）；验收时主工作树与快照 452 个源文件逐一哈希一致，之后主工作树仅追加 CHANGELOG 与台账文档更新（不涉及代码/测试） |
| 已通过验收 | 单测 **638/638**（67 个 unit 测试文件，0 失败 0 跳过）；浏览器 **10 组全部通过**：dashboard-features 15/15、dashboard-providers 通过、dashboard-meta-report 7/7、dashboard-usability 7/7、dashboard-desktop-lifecycle 8/8、override-ui 通过、rage-moments 12/12、extension 7/7、human-notes 通过、human-notes-notify 通过；`node scripts/site-sync.mjs D:\KiroProjects\fuckpilot-site\site --check` 输出 `website copies are up to date` |
| 发布状态 | 未创建 PR，未合并 main，未发版；`feat/user-override` 已推送至 `b513134`（含本轮检查点 `9bff93b` → `188f8f2` → `b513134`） |

## 并行开发成果清单

| # | 工作流 / 功能 | 提交与分支 | 关键文件与依赖 | 素材 | 测试 | 文档 | 集成状态 |
|---|---|---|---|---|---|---|---|
| 1 | 已验收基线：User Override、Meta-Supervision、受气报告、名场面、犯罪档案、共享脱敏/审计/读证据、RageRadar 扩展 | `b6924f2` / `288fdc8` / `d2c0ec1`，已推送 `origin/feat/user-override`；合并自 `origin/main`（含 `3bb2651`、`d6a46e6`、`8b61f7b`、`7e22beb`、`2fad311` 等） | 已全部纳入固定快照；`src/redaction.mjs` 为共享脱敏真源 | 已纳入 docs/ 既有素材与截图 | 614 项单测（固定检查点基线）+ 8 组浏览器 | `docs/protocol/delivery.md`、`docs/acceptance-efficacy.md`、`docs/ACCEPTANCE.md`、`docs/meta-supervision.md`、`docs/rage-moments.md`、`docs/dossier.md`、`docs/rageradar.md`、`CHANGELOG.md` 等 | **已集成并验收，已推送；保持不动** |
| 2 | Human Notes（“Notes for my human”）+ MCP | 已集成提交 `188f8f2`（工作树自 11:49 起写入，13:12 后稳定） | 新增 `src/notes.mjs`、`src/mcp.mjs`、`dashboard/js/notes.js`；改 `bin/fuckpilot.mjs`、`src/config.mjs`、`src/adapters/{index,common,claude-code,codex}.mjs`、`src/engine.mjs`、`src/hooks.mjs`、`src/blockers.mjs`、`src/daemon/{routes,snapshot}.mjs`、`src/i18n/cli.mjs`、`dashboard/{app.js,index.html,style.css,i18n/*}`、`desktop/src/{main.mjs,preload.cjs}`；依赖 store/privacy/adapter 配置；新增 `fuckpilot mcp --agent <id>` 与 MCP 工具 `request_human` / `resolve_human_note`；新增防滥用（每会话 1 条 open、每小时最多 6 条新求助）与 `fp:notify-note` 桌面通知桥 | `docs/notes-for-my-human/` 5 张验收截图（通知、跳转展开详情、多智能体待办页、会话聚焦、完成后状态） | `test/unit/human-notes.test.mjs` 14 项；`test/browser/human-notes.test.mjs` 通过；`test/browser/human-notes-notify.test.mjs` 通过；`test/e2e/human-notes-live.mjs` 真实 Claude 主动求助 14/14、自动升级 9/9（真实 Codex 仍被额度阻断，未运行）；固定快照全量单测 638/638 中包含本流 14 项 | `docs/notes-for-my-human.md`；`README.md` / `README.zh-CN.md` / `README.es.md` 已写功能介绍与 `fuckpilot mcp` 命令；`CHANGELOG.md` 已补条目 | **已集成（`188f8f2`）并验收，已推送 `origin/feat/user-override`**；真实 Codex E2E 仍待额度恢复补跑，不写成已验证 |
| 3 | 最新生命周期优化（自动接入开关与用户断开记忆） | **已由该会话提交 `9bff93b`**（`fix: respect explicit auto-wire choices and record Linux lifecycle acceptance`，21 文件 +385/−33；基于 `b6924f2`）；提交时只纳入本流改动，Notes/名场面改动仍留在工作树，后经本轮统一验收 | `src/config.mjs`（`autoWire`、`unwiredAdapters`）、`src/adapters/index.mjs`（`isAdapterOptedOut` / `shouldAutoWireAdapter` / `recordAdapterWired` / `recordAdapterUnwired`）、`src/installer.mjs`、`src/setup.mjs`、`src/doctor.mjs`、`desktop/src/{main.mjs,preload.cjs}`、`src/daemon/routes.mjs`、`dashboard/{index.html,app.js,style.css,i18n/*}`；依赖基线中已提交的 NSIS `/RELAUNCH` 与 Cursor 隔离改动 | 无新增独立素材 | `test/unit/lifecycle.test.mjs` 5 项（含 NSIS `/RELAUNCH`、无 `ExecShellAsUser`、Cursor 隔离静态断言）；`test/unit/auto-wire-preference.test.mjs` 5 项；`test/browser/dashboard-desktop-lifecycle.test.mjs` 8/8 通过（+27 行断言）；固定快照单测 638/638 覆盖 | `docs/experience/README.md` 新增两条经验（NSIS `ExecShellAsUser` 丢环境 + Cursor 隔离；自动接入记住主动撤下）；`README{,.zh-CN,.es}.md` 生命周期段落随 `9bff93b` 提交 | **已提交（`9bff93b`）并纳入固定快照验收，已推送 `origin/feat/user-override`（经 `188f8f2`/`b513134`）** |
| 4 | Rage Moments 新海报模板（Arcade / Newspaper / Wanted / Manga / Minimal + 风格/比例/随机切换） | 已集成提交 `188f8f2`（工作树 12:52–13:38 写入，之后稳定） | 新增 `dashboard/js/moment-kit.js`、`dashboard/js/moment-styles.js`、`dashboard/js/moment-tpl-{arcade,newspaper,wanted,manga,minimal}.js`；改 `dashboard/js/moment-poster.js`、`dashboard/js/cards.js`、`dashboard/js/canvas.js`、`dashboard/index.html`（风格单选组：自动/红蓝对决/街机格斗/新闻头版/AI 通缉令/多格漫画/极简暴言；比例单选组：自动/4:5/1:1/9:16/16:9；随机风格、换个构图按钮）、`dashboard/style.css`、`dashboard/i18n/{zh,en,es}.js`；依赖名场面分享卡与 `moment-poster.js` 导出原语；全部 Canvas 2D 系统字体，无新 API | 新生成 `showcase/rage-moments-styles/`（55 文件，约 58 MB，含根目录 PNG + `manifest.json` + `preview/` JPG，覆盖 6 模板 × 4 比例、同记录多模板、多语言、三主题、手机端与社区投稿预览）；既有 `showcase/rage-moments/` 保留 | 新增 `test/unit/rage-moments-styles.test.mjs` 5 项（风格目录/比例/i18n、auto 推荐优先级、手动与自动解析、随机不重复、variant 确定性）；`test/browser/rage-moments.test.mjs` 新增 1 个 step（+171 行；固定快照 12/12 通过）；固定快照单测 638/638 中包含本流 5 项 | `docs/rage-moments.md` 已补风格面板、多模板生成系统、比例与导出文件名、自动推荐与构图变体说明及测试条目；`CHANGELOG.md` 已补条目 | **已集成（`188f8f2`）并验收，已推送 `origin/feat/user-override`**；`showcase/rage-moments-styles/` 仍为本地未跟踪素材，待所有者决定归档 |
| 5 | 官网共享模块同步 | `D:\KiroProjects\fuckpilot-site`（独立仓库）`main` 基于 `2db50e6`，当前工作树有 1 个未提交修改 `site/lib/rageradar/redaction.mjs`（由本轮同步写入） | 同步源：`dashboard/js/community-data.js`、`rageradar/config.mjs`、`rageradar/score.mjs`、`src/redaction.mjs`；映射见 `scripts/site-sync.mjs` | 无 | `test/unit/rageradar-site.test.mjs` 5 项在固定快照通过（依赖本地相邻 `fuckpilot-site/site`）；`--check` 复跑输出 `website copies are up to date` | `scripts/site-sync.mjs` 注释、`docs/rageradar.md` | **本地已同步且 `--check` 通过**；官网仓库修改未提交、未推送；共享模块后续变更需重新运行同步并复测 |
| 6 | 本地素材与审计资料（不在检查点/快照内） | 未跟踪，未提交 | `showcase/rage-moments/`（13 文件，约 14.6 MB，12 张 PNG + `manifest.json`，生成时间 2026-12-16T09:36:06Z）；`showcase/rage-moments-styles/`（55 文件，约 58 MB，新模板展示素材）；`security-audit/`（31 文件，约 0.6 MB，含 `REPORT.md`、after/baseline 证据、脚本，其中 23 个为非忽略未跟踪文件，报告记录线上验收 57/57）；`site-preview/`、`site-v2/`、`site-v3/`（各 102 文件约 2.6–2.7 MB，官网独立预览副本，含被忽略的 dist） | 上述目录本身即素材/证据 | 未被固定快照验收覆盖；仓库测试/文档未引用（`docs/rage-moments.md` 提及 `test-results/showcase-work/capture-showcase-v2.mjs`，该脚本位于被忽略目录） | 无新增文档 | **本地保留、未提交**；需所有者决定归档/纳入仓库/清理；切勿删除 |

## 638 项单测构成与验收记录（已闭合）

- 基线：固定检查点 `b6924f2` 为 614 项（64 个 unit 文件，0 失败）。
- 本轮增量：`test/unit/human-notes.test.mjs` **14** 项 + `test/unit/auto-wire-preference.test.mjs` **5** 项 + `test/unit/rage-moments-styles.test.mjs` **5** 项 = **24** 项；合计 **638** 项（67 个 unit 文件）。固定快照 `npm test` 实测 `tests 638 / pass 638 / fail 0 / cancelled 0 / skipped 0 / todo 0`（约 251.5 秒）。
- 浏览器端：10 个 `test/browser/*.test.mjs` 全部在固定快照逐一运行并通过（结果见上表「已通过验收」）；相比上一检查点新增 `human-notes`、`human-notes-notify` 两组，`rage-moments` 由 11 步增至 12 步，`dashboard-desktop-lifecycle` 由 6 步增至 8 步。
- 固定快照前后一致性：测试前清单 SHA-256 `8e4f694c…`；测试后仅 `docs/notes-for-my-human/02-notification-jump-detail.png` 被 `human-notes-notify` 测试重写（74401 → 73589 字节），已从主工作树还原后清单回到 `8e4f694c…`；主工作树与快照 452 个源文件逐一哈希一致。
- `release-scan`：现有扫描输出 23 条既有误报（测试夹具里的 `sk-…` 假密钥与示例邮箱、git 历史中的临时目录路径），非本轮引入，不作为本轮验收通过项；发版前需单独分诊。

## 已知问题与风险（不阻塞本轮集成，留待后续）

1. **Codex 真实 E2E 未完成**：`node test/e2e/human-notes-live.mjs --only codex` 因 OpenAI/Codex 额度不足被阻断；额度恢复后补跑「真实 Codex 主动求助 → MCP 待办 → hold → 真人回复自动解决」，通过前不得写成已验证。
2. **浏览器测试会写仓库内文档截图**：`test/browser/human-notes.test.mjs` 与 `test/browser/human-notes-notify.test.mjs` 每次运行都无条件覆盖 `docs/notes-for-my-human/` 下 5 张 PNG，且像素字节可能有轻微差异（本轮 02 截图差 812 字节）；会弄脏工作树/固定快照，建议后续改为仅在 QA 输出环境变量开启时写盘或写到临时目录。
3. **样张脚本与样张素材位置**：`docs/rage-moments.md` 引用了 `test-results/showcase-work/capture-showcase-v2.mjs`（被 `.gitignore` 忽略，不会进仓库）；`showcase/rage-moments-styles/`（55 文件约 58 MB）仍在本地未跟踪，需所有者决定是否把脚本纳入 `scripts/`/样张纳入仓库或改用外部存储。
4. **本地未跟踪大型资料**：`showcase/`（两个目录约 72.5 MB）、`security-audit/`（约 0.6 MB）、`site-preview/`、`site-v2/`、`site-v3/`（各约 2.6–2.7 MB）均保持原样未提交，等待所有者处置；不得擅自清理。
5. **未创建 PR、未合并 main、未发版**；远端只推送开发分支 `feat/user-override`。

## 集成注意事项与下一步

1. 本轮检查点已在固定快照通过单测 638/638 与 10 组浏览器验收，提交并推送 `origin/feat/user-override`（不创建 PR、不发版）。
2. 推送后保持 `feat/user-override` 与 `origin/feat/user-override` 同步；后续若有新会话或补跑，先核对 `git status`/`git log` 再入下一快照。
3. 若 Codex 额度恢复，先补真实 Codex E2E，再决定是否更新台账中的验证状态。
4. 若共享模块（`dashboard/js/community-data.js`、`rageradar/{config,score}.mjs`、`src/redaction.mjs`）变更，重新运行 `node scripts/site-sync.mjs D:\KiroProjects\fuckpilot-site\site --check`（必要时同步）并复跑 `test/unit/rageradar-site.test.mjs`。
5. 不创建 PR、不合并 main、不发版；不清理任何未跟踪本地素材。

## Human Notes 开发会话检查点（保留）

- 来源：Human Notes 收尾会话，2026-12-16；面向统一集成负责人。
- 新增/变更：`src/notes.mjs`、`src/mcp.mjs` 的轻量防滥用；`dashboard/js/notes.js`、`dashboard/index.html`、`dashboard/style.css`、`dashboard/i18n/{zh,en,es}.js` 的真人待办通知（同屏聚合、应用内通知、系统通知开关与深链）；`desktop/src/{main.mjs,preload.cjs}` 的 `fp:notify-note` 原生通知桥；新增 `docs/notes-for-my-human.md` 与 `docs/notes-for-my-human/` 五张验收截图。
- 已通过：`test/unit/human-notes.test.mjs` 14/14；`test/browser/human-notes.test.mjs` 通过；`test/browser/human-notes-notify.test.mjs` 通过；`test/unit/dashboard-i18n.test.mjs` 3/3；`test/browser/dashboard-features.test.mjs` 15/15；`test/browser/dashboard-desktop-lifecycle.test.mjs` 8/8；`test/unit/lifecycle.test.mjs` + `test/unit/auto-wire-preference.test.mjs` 10/10；当前工作树全量单测 633/633 通过（随后 Rage Moments 模板流再增 5 项至 638，固定快照复验 638/638）；真实 Claude Code 主动求助 14/14；真实 Claude Code 自动升级 9/9（真实 Claude Code + 钩子/引擎 + 确定性本地裁判桩）。
- 待办：
  - [ ] **待 OpenAI/Codex 额度恢复后**执行 `node test/e2e/human-notes-live.mjs --only codex`，补齐真实 Codex 主动求助 → MCP 待办 → hold → 真人回复自动解决的端到端验收；未通过前不得写成已验证。
  - [x] 入固定快照前核对 `desktop/src/main.mjs`、`desktop/src/preload.cjs` 与生命周期优化的并行改动，并回归 `test/browser/dashboard-desktop-lifecycle.test.mjs`、`test/unit/lifecycle.test.mjs`、`test/unit/auto-wire-preference.test.mjs`（固定快照已通过）。
  - [x] 全量单测与全部浏览器端到端通过后再纳入下一版本检查点（固定快照 638/638 + 10 组浏览器通过）。

## 集成提交记录

- `b513134` docs: record next-version integration checkpoint（本台账；已推送 `origin/feat/user-override`）
- `188f8f2` feat: integrate human notes, moment style templates and wire persistence（49 文件 +7230/−48；含 CHANGELOG、docs/notes-for-my-human.md + 5 截图、docs/rage-moments.md、本台账；不含本地未跟踪的 showcase/security-audit/site-preview/v2/v3）
- `9bff93b` fix: respect explicit auto-wire choices and record Linux lifecycle acceptance（21 文件 +385/−33，生命周期会话提交）
- `b6924f2` test: align override fixtures with strict extension-origin auth（上一已验证并推送检查点）
- 验收依据：固定快照 `D:\KiroProjects\fuckpilot-fixed-20261216-integrated-v2`，452 文件，清单 SHA-256 `8e4f694c4ce000e098e579a2143e208a56937824649641b2ca95af9c469b7b68`；单测 638/638；浏览器 10 组全部通过。
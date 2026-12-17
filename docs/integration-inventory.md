# 下一版本开发成果清单与集成台账

- 维护角色：统一集成负责人
- 最近核对：2026-12-17 12:20（Europe/Madrid）
- 原则：保留当前稳定检查点；不干扰正在进行的开发；不删减功能；本轮按所有者指示允许提交、推送、合并 `main`，但仍不发版、不打 `v*` 标签、不创建 release。每次合并、验收或确认新会话成果后更新本文件。

## 当前统一可发布候选（2026-12-17 中午）

- 本轮对全部开发会话、本地/远端分支、worktree、未提交改动、PR、官网仓库、测试、文档与素材做了统一收尾，详见 [`docs/acceptance-rc-2026-12-17.md`](acceptance-rc-2026-12-17.md)。

| 项目 | 状态 |
|---|---|
| 分支 | `feat/user-override`（提交至 `faa475d` + 本台账与验收报告提交；已推送 `origin/feat/user-override`，并合并到 `main` 后推送；未打标签、未正式发版） |
| 本轮新增提交 | `4825657`（`codex/fp-outcomes-reviewed` `100de2a`：结果复核与不透明外部工具边界，`src/judge.mjs` 仅 `basis==='user'` 保留 `owed`、缺失文本段保护；`evidence/facts/heuristics/engine` 同步）、`0193905`（`codex/fp-outcomes-core` `013d492` 的经验条目）、`913c215`（合并 PR #13：窄屏与浅色主题可访问性修复，适配当前布局）、`78aeeb9`（忽略本地档案目录 + CHANGELOG 条目）、`faa475d`（release-scan 允许 PR #13 贡献者公开 sign-off） |
| 已集成并验收 | 全量单测 **675/675**（0 失败/0 跳过，264.9 秒）；浏览器 **10 组全部通过**（10/10）；桌面 `build-assets`/`stage-core`/`electron-builder --dir --win`/`ci-smoke PASSED (win32, v1.2.1)`；158 个源码模块语法检查通过；干净克隆 `release scan: clean`；远端 CI run `50036337357` success；详见验收报告 |
| 官网仓库 | `D:\KiroProjects\fuckpilot-site` `main` `b9517a2` 已推送 `origin/main`；共享 `redaction.mjs` 与候选一致，`site-sync --check` 与 `build.mjs`（24 页/3 语言/3 404）通过 |
| 保留未合并/封存 | `codex/completion-verification`（实验默认关闭）；`efficacy-closure`、`feat/fulfillment-tracking`、`claude/lucid-blackburn-f52d61`、`merge/e3bc089-audit`、`codex/restore-claude-ui`、`codex/fuckpilot-design-lab` 等旧/封存分支与 4 个本地 `archive/*` 标签（不推送）；已纳入的 `fp-compat`/`fp-outcomes*`/`pr-13-local` 保留原分支不删；`origin/rageradar-data` 自动数据分支不并入 |
| 本地未跟踪档案 | `showcase/`（68 文件 72.5 MB）、`security-audit/`（31 文件 0.6 MB，含生产审计与 JWT 形态证据）、`site-preview/`/`site-v2/`/`site-v3/`（各 102 文件约 2.6–2.7 MB 官网历史快照）全部原样保留本地，加入 `.gitignore`（`78aeeb9`），不提交、不删除、不进发布包 |
| 发布状态 | 未打 `v*` 标签、未触发 release 上传、未正式发版；版本保持 `1.2.1`，发布说明在 `CHANGELOG.md`「Unreleased」 |

### 上一轮统一集成候选记录（2026-12-16 晚，保留为历史）

- 本轮对全部开发会话、分支、PR、worktree 与未提交改动做了统一集成与整体兼容性验收，详见 [`docs/acceptance-rc-2026-12-16.md`](acceptance-rc-2026-12-16.md)。

| 项目 | 状态 |
|---|---|
| 分支 | `feat/user-override`（本地候选；未推送、未合并 `main`、未创建 PR、未发版） |
| 候选代码提交 | `a459c34`（Codex 真实验收补强）→ `d46e775`（并入 `origin/feat/user-override` `9ad6261` 台账）→ `5ccd387`（并入 `origin/main` `9507672`：RageRadar 9 提交）→ `c678ae8`（并入 `codex/rage-brand-1216` `94ab19b` 插画版 7 模板）→ `f35e843`（并入 `codex/fp-compat-1216` `e902a8a` 跨功能防护/品牌素材/桌面图标/集成测试）→ `56b2992`、`5943456`、`bebb8d8`、`6463735`（`codex/fp-outcomes` `b4daa7b` 4 提交）→ `d78e304`（`fp-outcomes-reviewed` 未提交的第三方 MCP 工具补丁）→ `7f0410d`（release-scan 夹具清理误报修复）；随后文档提交含 `CHANGELOG.md`、`docs/ACCEPTANCE.md`、`docs/experience/README.md`、本台账与验收报告 |
| 已集成并验收 | 全量单测、10 组浏览器、官网共享模块 8/8、桌面构建与 `ci-smoke` 均见验收报告；结果摘要见文末「统一集成与整体兼容性验收登记」 |
| 保留未合并 | `codex/completion-verification`（实验分支，按 `docs/ACCEPTANCE.md` 默认关闭保留）；`archive/*` 封存分支/标签；旧设计/官网分支；`origin/rageradar-data` 数据分支；未跟踪 `showcase/`、`security-audit/`、`site-preview/`、`site-v2/`、`site-v3/` 原样保留 |
| 发布状态 | 未创建 PR、未合并 main、未推送、未发版；旧检查点 `188f8f2`/`b513134` 仍在 `origin/feat/user-override` |

### 上一已推送检查点记录（2026-12-16 13:59，保留为历史）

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

| 7 | RageRadar 生产稳定性与内容扩充（历史来源复核、B 站新版回填、看门狗调度、X 公开嵌入核验、官网实际部署、凭据接入流程） | 已推送 `origin/main`：`e241979`、`565be50`、`a13874d`、`fc36fea`、`516ccf4`、`3561d7f`、`9507672`；**尚未合并** `feat/user-override` | 见下节「RageRadar 生产稳定性会话登记」；未改共享脱敏/评分模块，无需 site-sync | 无新增本地素材；未清理任何未跟踪资料 | `RAGERADAR_SITE_DIR` 指向官网工作树时 RageRadar 单测 **68/68**；真实生产复核与 B 站回填结果见下节 | `docs/rageradar.md`、`scripts/rageradar-preflight.mjs`、`.github/workflows/rageradar-preflight.yml` | **已在候选版合并 `origin/main`（`5ccd387`），见文末「统一集成与整体兼容性验收登记」；未合并 main、未创建 PR** |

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

## RageRadar 生产稳定性会话登记（2026-12-16 17:55，保留）

- 来源：RageRadar 生产稳定性验收、历史复核、B 站回填与凭据接入准备会话；面向下一版本统一集成负责人。**本登记只追加台账；未合并 main、未改动下方既有工作流，亦未清理 `showcase/`、`security-audit/`、`site-preview/`、`site-v2/`、`site-v3/`。**
- 生产代码已推送 `origin/main`（当前 `9507672`），`feat/user-override` 目前只到旧合并 `288fdc8`，尚未包含以下提交：
  - `e241979`：来源复核与自动撤回加固（429/5xx/Discourse 403/空 live 响应不撤回、不误清已验证状态；URL/作者/时间/原文冲突隐藏，连续两次冲突才 `gone`；空标题/文本不误判 `content_mismatch`）。
  - `565be50`、`a13874d`、`fc36fea`：B 站新版搜索策略与相关性筛选、60 条聚焦查询、`scanned/filtered` 可观测性、Reddit/YouTube/X/知乎/小红书凭据接入步骤、`scripts/rageradar-preflight.mjs`。
  - `516ccf4`：看门狗 cron 从每小时 `:47` 提升为 `:07/:27/:47` 三次/小时（沿用槽位去重，不增加运行或模型调用）；X `check()` 在无 `X_BEARER_TOKEN` 时调用 X 官方公开嵌入端点核验已知原帖 URL（作者、原文、UTC 时间；不能搜索，未使用 Grok 摘要或搜索结果页）；文档补全外部心跳步骤。
  - `3561d7f`：新增只读凭据预检工作流 `.github/workflows/rageradar-preflight.yml`（`youtube` / `reddit`，输出仅数量与样本 URL/日期/布尔字段）。
  - `9507672`：收紧 B 站账户/登录/渠道推广等广告噪声过滤（如“拒绝封号…推荐渠道”“接码容易翻车…登录验证避坑”）。
- 本轮真实生产结果：
  - **剩余历史 published 来源复核完成**：通过只采集、不调用模型的维护运行（`sources=none`、`analyze=0`，生产运行 `49846524348`、`49846565203`、`49847256198` 以及后续回填运行 `49847780033`、`49850058023`），数据分支 `7515e22` 显示 published **159 / verified 159 / unverified 0**，无缺少 author/url/postedAt 的已发布条目；线上 `GET /api/rage/feed?lang=zh` 已返回 **159 条全部 verified 且有作者、原帖 URL、原始发布时间**。三语文 feed 均为 159。
  - **B 站新版回填完成**：`backfill=true, sources=bilibili` 生产运行 `49847780033`（成功，422s）与续跑 `49850058023`（成功，1m）完成 457 项计划（其中 B 站 60 条查询 35 项本轮待跑，34 项完成、1 项因原视频已删除 `code -404` 失败记录后继续）；`state.backfill.active=false`、`done=457`、`failed=1`、`stopReason=completed`。B 站本轮 `scanned=1428`、`filtered=321`、`fetched=12`、`fresh=5`、`prefiltered=1`、`analyzed=1`、`rejected=1`、`published=0`。真实抽检搜索结果多为教程、广告、产品新闻、账号/防封教程、泛评论和搬运，且 B 站只有标题/简介可核验，没有逐字口播证据；模型拒绝符合现有证据标准，**没有为了数量降低标准**，B 站有效收录仍为 0（不写成已扩大内容规模）。
  - **调度真实状态（未完成无人值守验收）**：`49730675851`（2026-12-16T05:57Z）之后，12:17Z 与 15:17Z 两个真实 `schedule` 槽位均未出现 `schedule` 运行（15:17Z 槽位由 16:34Z 手动回填运行填上）；13:45Z 看门狗自身 `schedule` 延迟触发，以 `trigger=watchdog` 兜底失败槽位并更新 issue #21（仍 OPEN）；`516ccf4` 的 push 触发看门狗运行 `49848533080`、`49848825490` 成功。**没有把手动或 watchdog 运行当作真实定时验收**；下一真实槽位 18:17Z 仍待确认。外部心跳（cron-job.org 或 Cloudflare Worker cron 调用 `workflow_dispatch`）需要 owner 提供 fine-grained PAT（Actions: write），步骤已写入 `docs/rageradar.md`，未擅自配置。
  - **官网实际部署完成**：官网仓库 `origin/main` 为 `85b08d4`（包含 `31bc6f6` 认证 Release 检查修复）；本轮在 Windows 用本机有效 Wrangler OAuth 执行 `npm run deploy`（非交互 token 未落盘），部署 `https://18da92ce.fuckpilot-site.pages.dev`，`verify-online` 24 页面/12 crawler/422 项检查通过；线上 `/rage/` 200，feed API 159 条全部核验且有原帖入口。本地 `D:\KiroProjects\fuckpilot-site` 仍有未提交的 `site/lib/rageradar/redaction.mjs`，本轮**未改动/未清理**。
- 测试：独立工作树 `rageradar-main` 设置 `RAGERADAR_SITE_DIR` 指向官网工作树 `site/` 后，`node --test --test-concurrency=1 test/unit/rageradar*.test.mjs` 结果 **68/68 pass、0 fail、0 skipped**；新增 X 公开嵌入核验与 B 站广告噪声回归用例。
- 凭据与平台状态：Reddit/YouTube 适配器已就绪、预检脚本与手动预检工作流已准备，尚未收到用户 Secrets；用户按 `docs/rageradar.md` 添加后，可运行 `RageRadar Credential Preflight` 验证，再开启对应 source/回填。X 无免费关键词搜索，已记录 Public Utility 申请与公开嵌入单帖核验备选；知乎/小红书无合规匿名搜索，继续不使用个人 Cookie、不采购付费服务。
- 待统一集成负责人处理：
  1. 将 `origin/main` 最新 RageRadar 提交（至少 `e241979` 至 `9507672`）纳入下一版本整合，勿覆盖 `feat/user-override` 现有并行会话改动；如需合并，`docs/rageradar.md` 为唯一说明。
  2. 真实 `schedule` 槽位 18:17Z 及后续兜底/告警状态继续观察；当前 issue #21 未关闭。
  3. 官网共享模块本轮未改；若后续同步，按既有流程运行 `node scripts/site-sync.mjs D:\KiroProjects\fuckpilot-site\site --check`。
  4. 用户提供 YouTube/Reddit Secrets 后再启用平台；X 获批 full-archive token 后启用 X 回填。

## 集成提交记录

- `b513134` docs: record next-version integration checkpoint（本台账；已推送 `origin/feat/user-override`）
- `188f8f2` feat: integrate human notes, moment style templates and wire persistence（49 文件 +7230/−48；含 CHANGELOG、docs/notes-for-my-human.md + 5 截图、docs/rage-moments.md、本台账；不含本地未跟踪的 showcase/security-audit/site-preview/v2/v3）
- `9bff93b` fix: respect explicit auto-wire choices and record Linux lifecycle acceptance（21 文件 +385/−33，生命周期会话提交）
- `b6924f2` test: align override fixtures with strict extension-origin auth（上一已验证并推送检查点）
- 验收依据（上一已推送检查点）：固定快照 `D:\KiroProjects\fuckpilot-fixed-20261216-integrated-v2`，452 文件，清单 SHA-256 `8e4f694c4ce000e098e579a2143e208a56937824649641b2ca95af9c469b7b68`；单测 638/638；浏览器 10 组全部通过。

## 统一集成与整体兼容性验收登记（2026-12-16 晚）

- 验收对象：`feat/user-override` 本地候选（代码提交至 `7f0410d` + 本文档提交）；主工作树未跟踪目录保持原样：`showcase/`（68 文件 72.5 MB）、`security-audit/`（31 文件 0.6 MB）、`site-preview/`/`site-v2/`/`site-v3/`（各 102 文件约 2.6–2.7 MB）。
- 成果合并与取舍：
  - `origin/main` `9507672`（9 个 RageRadar 提交）已合入（`5ccd387`），并修正 `docs/rageradar.md` 合并冲突中的缩进回退。
  - `codex/rage-brand-1216`（`54a0d18`、`e8558ad`、`94ab19b`）已合入（`c678ae8`）：7 模板（新增翻车小票 receipt）、FuckPilot 美术包本地 SVG/WebP/字体、内容驱动排版、短句脱敏、本地投稿检查与扩充测试；旧 6 模板 Canvas 方案保留在提交 `188f8f2` 与 `showcase/rage-moments-styles/` 未跟踪素材中，不重复维护两套界面。
  - `codex/fp-compat-1216`（`e902a8a`）的跨功能防护、桌面品牌图标、release-scan 夹具处理、截图输出重定向与 `integrated-workflows.test.mjs` 已纳入（`f35e843`），并与插画版名场面三方合并：`src/share.mjs` 保留本地/文件链接、相对路径与字面值脱敏并调用共享 `redactPublic`；`src/moments.mjs` 与文档统一使用 `recordKey`（adapter + sessionId）；`dashboard/art/` 素材保留。
  - `codex/fp-outcomes`（`959bdaf`→`b4daa7b`）与 `fp-outcomes-reviewed` 未提交补丁（`d78e304`）已纳入；`health-balanced`、`health-fc36` 工作树未提交内容逐文件比对为 `959bdaf` 早期快照，已被 `b4daa7b` 取代；`codex/desktop-comic` 工作树未提交素材与 `f35e843` 完全一致；上述工作树均保持原样。
  - Codex 真实验收补强已提交 `a459c34`（真实 Codex 原生 OpenAI 与 DeepSeek Responses 各 35/35 的既有证据见 `docs/notes-for-my-human.md`，含 06–08 截图）。
  - 未纳入：`codex/completion-verification`（实验分支，`docs/ACCEPTANCE.md` 明确默认关闭/保留）；`archive/*` 封存项；`codex/restore-claude-ui`、`codex/fuckpilot-design-lab` 等旧分支；既有开放 PR #13（`fix/issue-8`，2026-12-13，CONFLICTING，与本轮无关）；`origin/rageradar-data` 数据分支。
- 修复的集成问题：`docs/rageradar.md` 缩进冲突；`src/share.mjs` 本地/文件链接与相对路径脱敏、证据先脱敏后截断、字面值传递与共享 `redactPublic` 合并；`docs/rage-moments.md` 后续时间线按 `recordKey` 描述；`scripts/release-scan.mjs` 对已知夹具删除行与 `example.org`（RFC 2606）的误报。
- 验收摘要（完整证据见 [`docs/acceptance-rc-2026-12-16.md`](acceptance-rc-2026-12-16.md)）：
  - 全量单测：670 项，首轮 667 通过、3 项失败（仅因本地相邻 `D:\KiroProjects\fuckpilot-site` 落后 `origin/main` 4 个提交）；对官网 `origin/main` 临时导出目录同步共享模块后 `rageradar-site.test.mjs` 8/8 通过；固定快照设置 `RAGERADAR_SITE_DIR` 复跑 **670/670 通过**（0 失败 / 0 跳过，314.2 秒；期间一次偶发 `desktop.test.mjs` 回环桩 `fetch failed` 已做 700 次以上压力与复跑未复现，详见验收报告）。
  - 浏览器端：10 组 `test/browser/*.test.mjs` 全部通过（dashboard-desktop-lifecycle 8/8、dashboard-features 15/15、dashboard-meta-report 7/7、dashboard-providers、dashboard-usability 7/7、extension 7/7、human-notes、human-notes-notify、override-ui、rage-moments 12/12）；使用 `FUCKPILOT_QA_OUT` 输出截图，测试前后工作树无 tracked 变化。
  - 桌面：`build-assets.mjs` 重建与提交一致；`stage-core.mjs` 成功；`electron-builder --dir --win` 与 `--win nsis --x64` 生成 `desktop/dist/FuckPilot-Setup-1.2.1-x64.exe`（147,989,737 字节，未签名）；`ci-smoke` 输出 `ci-smoke PASSED (win32, v1.2.1)`。
  - 语法与 CLI：127 个源码模块 `node --check` 0 失败；隔离 `FUCKPILOT_HOME` 下 `fuckpilot --version/--help/status` 正常。
  - 发布扫描：本地 `node scripts/release-scan.mjs` 余 4 条（3 条为未跟踪 `security-audit/after/` 本地验收证据中的 JWT 形态字符串；1 条为本地封存分支 `feat/fulfillment-tracking` 提交 `6939e52` 中的 Windows 临时目录路径）；候选单分支干净克隆（移除未推送的本地 `archive/*` 标签）输出 `release scan: clean`。
  - 官网：未改动本地 `D:\KiroProjects\fuckpilot-site`；对 `origin/main` 导出副本同步后 `site-sync --check` 通过、`rageradar-site.test.mjs` 8/8 通过。
- 未做/边界：未重跑需要真实付费额度的在线 E2E；未实测 macOS DMG / Linux 安装包；未重跑 7 阶段 NSIS 安装升级 E2E；所有者更新本地官网仓库后需重跑 `node scripts/site-sync.mjs D:\KiroProjects\fuckpilot-site\site`。

## 可发布候选收尾登记（2026-12-17）

- 验收对象：`feat/user-override` `faa475d` + 本台账与验收报告提交；完整证据见 [`docs/acceptance-rc-2026-12-17.md`](acceptance-rc-2026-12-17.md)。
- 新成果整合与去重：
  - `codex/fp-outcomes-reviewed` `100de2a`（基于 `b4daa7b`）cherry-pick 为 `4825657`。`src/evidence.mjs`、`src/facts.mjs`、`src/heuristics.mjs` 与 `d78e304` 早期补丁的冲突直接采用 `100de2a` 版本（`src/engine.mjs` 自动合并）；`src/judge.mjs` 增加 `owed` 仅 `d.basis === 'user'` 才保留与 `outstanding()` 的 `!ctx?.texts || !ctx.segmentTexts` 保护；`test/eval/judging-cases.mjs` 补 `basis:'user'`；`outcome.test.mjs` 合并 3 个新断言后删除重复追加的测试块，保留 `test.after(() => env.cleanup())`。聚焦测试 `outcome.test.mjs` + `judging-eval.test.mjs` 11/11 通过。
  - `codex/fp-outcomes-core` `013d492` 的 src 改动与 `100de2a` 一致；其 `docs/experience/README.md` 经验条目（「不能凭 shell 命令计数否定外部验证」）纳入 `0193905`，命令指向 `node --test test/unit/outcome.test.mjs`；`test/unit/turn-evidence.test.mjs` 的 5 项均已被 `outcome.test.mjs` 覆盖（2 项既有 + 3 项 `100de2a` 新增完全重复），未重复引入。
  - PR #13（`fix/issue-8`，`pr-13-local` `c01daf9`，作者 flaviomartil，基于 `076045b`）通过 `git merge --no-ff --no-commit pr-13-local` 合入为 `913c215`，仅 `dashboard/style.css` 冲突。适配结果：保留当前新布局与深色底色；三主题加 `--red-solid:#c62f36` 供白字/白图标实色底（`.btn.top-roast-btn`、`.btn.danger`、`.moment-aftermath-line.is-relapse .moment-aftermath-dot`、`.community-avatar`、`.nav-badge`、`.notes-notify-open`）；浅色 `--muted:#5c5c64`、`--faint:#6a6a74`、`--red-text:#c62f36`、`--green:#177245`、`--amber:#8a5200`（`--faint` 由 PR 的 #73737d 调整，保证 card/page/soft/side/pill 全部 ≥4.5:1）；深色 `--faint:#8a8a94`、`--red-text:#ff8589`；`.provider-status.warn` 用 `--red-text`；`.stubborn-row` 第三列 84px、长名/hits `overflow-wrap:anywhere`；新增 `@media (max-width:540px)` 收紧侧栏与顶栏（隐藏 `.top-anger-pill`、tabs 换行）并保留 480px 的换行/社区行完整描述（删除 480px 隐藏 `community-row small` 的旧规则）。新增 `test/unit/dashboard-narrow-light.test.mjs` 3/3 通过。
- 官网仓库 `D:\KiroProjects\fuckpilot-site`：本地 `main` 原在 `2db50e6`、带旧同步残留 `site/lib/rageradar/redaction.mjs`（与旧提交 `9507672/9ad6261` 的 `src/redaction.mjs` 加同步头一致）；还原残留后 `--ff-only` 到 `85b08d4`，在 FuckPilot 目录同步得到 `b9517a2` 并推送 `origin/main`。`site-sync --check` 输出 `website copies are up to date`；官网 `node build.mjs` 输出 `Built v1.2.0 for en, zh, es`、`Verified 24 pages, 3 localized 404s, release v1.2.0, downloads and social cards.`；工作区干净。其他 worktree（`fp-integration-1216` 的 `codex/fp-compat-1216` `d5818dc`、`fp-seo-audit/old-wt` detached `0d8f31a`、`site-wt` `seo/search-visibility-audit` `85b08d4`）及本地分支 `rageradar`/`seo/search-visibility-audit` 均保留；前者已被 `b9517a2` 取代。
- 分支/worktree/封存登记：
  - `git fetch origin --prune` 后 `git branch -r --no-merged HEAD` 仅剩 4 个远端分支：`origin/claude/cranky-hermann-d9cdf8`（`fe503d4`，PR #12 squash `4d5e74f` 及后续内容已在 HEAD：`src/mute.mjs` `chat` 作用域恢复提示、`src/i18n/control.mjs` 使用 `{chat}`）、`origin/claude/pause-cancels-queue`（`e93aef0`，`git cherry` 为等价补丁，已由 `fa778e0`/PR #15 合入）、`origin/cursor/fix-installer-schema-fdee`（`6a50c0c`，已覆盖：`desktop/scripts/stage-core.mjs` CORE_ENTRIES 含 `schema`、`src/installer.mjs` APP_ENTRIES 含 `schema` 与 `docs/protocol`、有 `test/unit/stage-core.test.mjs`、`release-scan` OK_EMAIL 含 `cursoragent@cursor.com`）、`origin/rageradar-data`（`b526e6d`，自动数据分支，不并入）。
  - 本地封存/旧分支保留不删：`codex/completion-verification` `3bbe837`（按 `docs/ACCEPTANCE.md` 实验默认关闭）；`efficacy-closure` `116a610`；`feat/fulfillment-tracking` `6939e52`；`claude/lucid-blackburn-f52d61` `e3bc089`；`merge/e3bc089-audit` `bbff612`（勿合并）；`codex/restore-claude-ui` `a16cf7e`（旧 0.1.0 布局实验）；`codex/fuckpilot-design-lab` `84b016e`（被独立官网仓库取代）；`codex/fp-compat-1216` `e902a8a` 与 `codex/fp-integration-1216` `1f3f479`（已由 `f35e843` 纳入，`e902a8a` 100 个文件在 HEAD 均存在且关键哈希一致）；`codex/fp-outcomes` `b4daa7b`、`codex/fp-outcomes-core` `013d492`、`codex/fp-outcomes-reviewed` `100de2a`、`pr-13-local` `c01daf9` 均已纳入、保留原分支。
  - 本地封存标签不推送：`archive/efficacy-closure-fulfillment-2026-12-15`（`116a610`）、`archive/fulfillment-tracking-2026-12-15`（`7f03cc1`）、`archive/fulfillment-v3-2026-12-15`（`6939e52`）、`archive/special-case-detection-2026-12-15`（`e3bc089`）。
  - 未提交 worktree：`fp-comic`（`codex/desktop-comic`）19 文件与 HEAD 一致（仅 `dashboard/art/Archivo-OFL.txt` 尾空格差异），`build-assets.mjs`/`tray.mjs` 同 HEAD，已被 `f35e843` 覆盖；`health-balanced`/`health-fc36` 未提交改动为 `959bdaf` 早期快照，已被 `b4daa7b`/HEAD 取代；`fp-outcomes`、`fp-outcomes-core`、`fp-outcomes-reviewed` 干净；`D:/KiroProjects/fuckpilot-backups/rr-main-push`（detached `2fad311`）与 AppData/Local/Temp 下临时 worktree（`feat/rageradar` `dea4a80` 等）保持原样。
- 本地素材/档案处置：
  - `showcase/`（68 文件 72.5 MB：`rage-moments/` 13 文件 14.6 MB + `rage-moments-styles/` 55 文件 58 MB，旧 6 模板 Canvas 样张）、`security-audit/`（31 文件 0.6 MB：`REPORT.md`、`after/`、`baseline/`、`scripts/local-functions.test.mjs`，记录生产公网审计 57/57；`after/acceptance-raw.json` 等 3 文件含 Cloudflare Access 跳转 URL 的 JWT 形态 `meta=eyJ0eX…`）、`site-preview/`、`site-v2/`、`site-v3/`（各 102 文件约 2.6–2.7 MB 官网历史快照；`site-v2`/`site-v3` 与官网历史最佳匹配 `c50443c`，diff 10、missing 0，`site-preview` 最接近 `1614a15`/`c50443c`）全部原样保留本地；`78aeeb9` 将 `showcase/`、`security-audit/`、`site-preview/`、`site-v2/`、`site-v3/` 加入 `.gitignore`，不再出现在 `git status`，不提交、不删除、不进发布包；`test-results/showcase-work/` 脚本仍在被忽略目录。
  - `docs/rage-moments.md` 只引用 `test/browser/rage-gallery.mjs` 与 `test/browser/rage-system.mjs`，不引用 `capture-showcase*`；台账保留样张脚本位置说明。
- 验收摘要（详见 [`docs/acceptance-rc-2026-12-17.md`](acceptance-rc-2026-12-17.md)）：
  - 全量单测 **675/675** 通过（主工作树含 `.git`，`faa475d`，`RAGERADAR_SITE_DIR=D:\KiroProjects\fuckpilot-site\site`，0 失败/0 跳过，264.9 秒）；固定快照 `D:\KiroProjects\fuckpilot-fixed-20261217-rc`（515 文件，清单 SHA-256 `593939f09df2f243c4ff18889474fad518b47e1236eb3d4a42c643fe2ab2c41c`）首轮 674/675，唯一失败因快照无 `.git` 使 `erosion.test.mjs` 仓库分支断言为 `'nogit'`，非代码回归。
  - 浏览器 **10/10 全部通过**（`FUCKPILOT_QA_OUT` 输出到临时目录，测试后 `git status` 干净）：dashboard-desktop-lifecycle 8/8、dashboard-features 15/15、dashboard-meta-report 7/7、dashboard-providers 通过、dashboard-usability 7/7、extension 7/7、human-notes-notify 通过、human-notes 通过、override-ui 通过、rage-moments 12/12。
  - 语法 158/158；桌面 `build-assets.mjs`（tracked 无变化）、`stage-core.mjs`、`electron-builder --dir --win`、`ci-smoke PASSED (win32, v1.2.1)`；CLI 隔离 `FUCKPILOT_HOME` 下 `--version` = `1.2.1`。
  - 发布扫描：本地仓库余 1 条（未推送封存标签 `6939e52` 的历史临时路径）；干净单分支克隆 `feat/user-override` `faa475d` 输出 `release scan: clean`（exit 0）。
  - 远端 CI：`Build, Test & Release Installers` run `50036337357`（`faa475d`）**success**（ubuntu-24.04 Node 24 全量单测 + release-scan，以及 win-x64/mac-x64/mac-arm64/linux-x64 构建均成功）。前一轮 run `50036025546` 仅因 PR #13 贡献者 sign-off 邮箱被 release-scan 拦截，已由 `faa475d` 修复。
  - PR #13：本地合并为 `913c215` 并随 `main` 推送，GitHub 自动标记为 `MERGED`（`mergeCommit` `913c215`）；PR #12/#15 此前已 merged，无其他开放 PR。
- 边界：未打 `v*` 标签、未触发 release 工作流上传安装包、未升级版本号；未重复付费在线 E2E；本轮未重跑 macOS/Linux 本机安装包与完整 7 阶段 NSIS 安装升级 E2E（桌面源码未变，CI 构建作业成功）。
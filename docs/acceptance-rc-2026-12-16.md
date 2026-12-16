# 统一集成候选版本验收报告（2026-12-16）

- 候选分支：`feat/user-override`（本地候选；未推送、未合并 `main`、未创建 PR、未发版）
- 版本：`1.2.1`（`package.json` / 桌面产物版本）
- 验收环境：Windows 11 x64，Node `v22.23.2`，Playwright 自带 Chromium，PowerShell 7.6.4
- 验收时间：2026-12-16 晚（Europe/Madrid）

## 1. 集成范围与分支/会话处置

| 来源 | 内容 | 处置 |
|---|---|---|
| `feat/user-override` 工作树原有未提交改动 | Codex 真实验收补强：MCP 工具 annotations、`approval_mode`、Windows sandbox spawn 失败不计 blocker、PowerShell 调用符、测试、文档与 06–08 截图 | 提交 `a459c34` |
| `origin/feat/user-override` `9ad6261` | RageRadar 生产稳定性会话台账登记 | 合并 `d46e775` |
| `origin/main` `9507672`（9 个提交：`e241979`…`9507672`） | RageRadar 来源复核、B 站回填/过滤、X 公开嵌入核验、看门狗调度、凭据预检工作流、官网共享脱敏更新 | 合并 `5ccd387`；解决 `docs/rageradar.md` 合并冲突并恢复缩进 |
| `codex/rage-art-1216`（`54a0d18`）+ `codex/rage-brand-1216`（`e8558ad`、`94ab19b`） | Rage Moments 插画版重构：7 模板（新增翻车小票 receipt）、FuckPilot 美术包本地 SVG/WebP/字体、内容驱动排版、短句脱敏、本地投稿检查、扩充的单元/浏览器/视觉 QA 脚本 | 合并 `c678ae8`；作为名场面唯一界面实现；旧 6 模板 Canvas 版保留在 `188f8f2` 与未跟踪 `showcase/rage-moments-styles/` |
| `codex/fp-compat-1216`（`e902a8a`） | 跨功能防护（适配器作用域会话身份、队列取消保留晚回执、共享脱敏、修订/计数守卫）、桌面品牌图标与托盘资产、`dashboard/art/`、release-scan 夹具处理、截图输出重定向、集成流程测试 | 仅提取相对 `38decd0` 的路径增量三方合并为 `f35e843`，不覆盖 `origin/main` 的 RageRadar 更新 |
| `codex/fp-outcomes`（`959bdaf`→`b4daa7b`，4 提交） | 观察到的回合结果与证据身份共享、已验证测试证据状态、未完成工作与技术方向绑定当前证据、内联方向与单行人格一致性 | cherry-pick 为 `56b2992`、`5943456`、`bebb8d8`、`6463735`（`docs/experience/README.md` 冲突保留双方条目） |
| `codex/fp-outcomes-reviewed` 工作树未提交补丁 | 第三方不透明 MCP 工具（`mcp__*`）保持“未知覆盖”，不判为没跑或已通过，补 `outcome.test.mjs` 断言 | 纳入 `d78e304`；原工作树保持原样 |
| `codex/desktop-comic` 工作树未提交改动 | 新 logo/favicon/托盘与图标素材 | 经逐文件核对与 `f35e843` 完全一致，已覆盖；工作树保持原样 |
| `codex/health-balanced`、`codex/health-fc36` 工作树未提交改动 | 早期监督/测试计数评估改动与未跟踪测试 | 经逐文件比对为 `959bdaf` 早期快照，已被 `b4daa7b` 取代；工作树保持原样 |
| `codex/fp-integration-1216`（`1f3f479`） | 早期集成尝试 | 已被 `codex/fp-compat-1216`/`e902a8a` 取代，保留分支不合并 |
| `codex/completion-verification`（`3bbe837`） | 完成度补证实验分支，默认关闭 | 其自身验收记录明确“保留实验分支，暂不默认开启”，不并入默认界面；保留分支 |
| `codex/restore-claude-ui`、`codex/fuckpilot-design-lab`、`archive/*`、`feat/fulfillment-tracking`、`efficacy-closure`、`claude/*` 等旧分支/封存标签 | 旧布局实验、官网设计实验、封存研究、已归档/已合入历史 | 均保留不删；不在本轮候选默认实现中重复引入 |
| 开放 PR #13（`fix/issue-8`，2026-12-13，CONFLICTING） | 旧的小窗口/浅色主题设计审查 | 早于本轮且与 `main` 冲突，未处理、未新建 PR |
| `origin/rageradar-data` | RageRadar 机器人数据分支 | 非代码分支，不合并 |
| `D:\KiroProjects\fuckpilot-site` | 独立官网仓库：本地 `main` 落后 `origin/main` 4 个提交，含前序会话未提交的 `site/lib/rageradar/redaction.mjs` | 未修改该仓库；用 `origin/main` 临时导出目录完成共享模块同步与测试验证 |
| 未跟踪本地资料 | `showcase/`（68 文件 72.5 MB）、`security-audit/`（31 文件 0.6 MB）、`site-preview/`、`site-v2/`、`site-v3/`（各 102 文件约 2.6–2.7 MB） | 原样保留、未提交、未删除 |

## 2. 兼容性与一致性结论（含修复项）

1. **Rage Moments 两套方案的取舍**：`188f8f2` 的 6 模板 Canvas 方案与 `94ab19b` 的插画版方案接口重叠、互斥；插画版更新（17:45–19:54）、新增第 7 模板（receipt）、使用本地 FuckPilot 美术包与离线字体、增加内容驱动布局/短句脱敏/本地投稿检查与 3 个视觉/系统 QA 脚本，已是同一功能的后续完整实现。候选采用插画版，避免两套模板与两套 i18n/排版代码长期并存；旧方案保留在 git 历史与 `showcase/rage-moments-styles/`，未删除。
2. **共享脱敏与名场面分享合并**：`src/share.mjs` 同时保留插画版的本地/文件链接（`#local_`、`file://`）、相对路径、字面值脱敏、证据先脱敏后截断，以及 `f35e843` 引入的共享 `redactPublic` 与 `secretLiterals`；报告、Meta 审核、导出快照共用同一脱敏真源。
3. **会话身份与投递一致**：`recordKey = adapter:sessionId`，名场面后续时间线、报告 rework 回收、取消队列、晚到 ACK 确认、真人待办 hold 与手动队列项均按适配器隔离；`docs/rage-moments.md` 与代码一致。
4. **监督结果与证据绑定**：`src/engine.mjs`、`evidence.mjs`、`facts.mjs`、`heuristics.mjs`、`judge.mjs`、`prompt.mjs`、`supervisor.mjs` 的 `fp-outcomes` 改动与 `f35e843` 的队列/取消/人工 hold 逻辑兼容；`mcp__*` 不透明工具不会被误判为“未跑测试”“测试已通过”或触发 `verifiedAndPassed`。
5. **Codex 适配器**：MCP 工具带非破坏性 annotations 与 `approval_mode`，Windows sandbox 启动失败不再写入人类阻塞，PowerShell 调用符正确转义；真实 Codex 原生 OpenAI 与 DeepSeek Responses 两套 provider 均 35/35（见 `docs/notes-for-my-human.md` 已记录证据，本轮未重复付费调用）。
6. **RageRadar 与官网**：`origin/main` 9 个提交完整并入，`scripts/site-sync.mjs` 新增 `rageradar/provenance.mjs` 映射；在 `origin/main` 官网导出副本上同步后 `--check` 通过。
7. **发布扫描**：修复了清理夹具字面量提交被历史扫描误报的问题（仅允许已知夹具值出现在原始提交或后续删除行），并将 RFC 2606 `example.org` 与 `example.com` 同等视为文档域名。
8. **配置/历史数据升级**：全量单测覆盖配置 v1→v2 迁移、旧记录/旧 snapshot 字段缺失（`dashboard-features` 的 Snapshot mode）、供应商配置迁移、旧扩展 origin 校验、override/veto 数据与 `data/overrides.jsonl` 兼容；未发现回归。
9. **客户端/CLI/Hook/扩展/API/SDK/多语言/安装程序**：127 个源码模块语法检查通过；CLI `--version/--help/status` 正常（隔离 `FUCKPILOT_HOME`）；扩展 7/7；三语 i18n 键集合与占位符单测通过；SDK/适配器协议单测通过；桌面打包与 `ci-smoke` 通过。

## 3. 构建与测试证据

| 检查 | 命令 | 结果 |
|---|---|---|
| 全量单元测试（首轮，本地相邻官网工作树旧版） | `node --test --test-concurrency=1 "test/unit/*.test.mjs"` | **670 项：667 通过、3 失败**；3 项均位于 `test/unit/rageradar-site.test.mjs`，原因仅为本地 `fuckpilot-site` 落后 `origin/main` 4 个提交（缺 `provenance.mjs` 与新分享页按钮） |
| 官网测试（指向 `origin/main` 临时导出并同步共享模块） | `RAGERADAR_SITE_DIR=<tmp>/site node --test --test-concurrency=1 test/unit/rageradar-site.test.mjs` | **8/8 通过**（含共享模块 `--check`、分享页、feed provenance） |
| 全量单元测试（固定快照复跑） | `RAGERADAR_SITE_DIR=<官网 origin/main 导出>/site node --test --test-concurrency=1 "test/unit/*.test.mjs"` | **670/670 通过**（0 失败 / 0 跳过，314.2 秒）。此前一次同命令复跑曾有一次 `desktop.test.mjs` updater 回环桩 `fetch failed`（服务端未收到请求，约 8ms 返回 error）；随后针对性复跑 15 次、整文件 `desktop.test.mjs` 10 次及独立回环压力共 700 次均通过，未复现为确定性产品缺陷；本次全量 670 项全部通过 |
| 浏览器端到端（10 组，设置 `FUCKPILOT_QA_OUT` 到临时目录） | 逐一运行 `test/browser/*.test.mjs` | **10/10 通过**：dashboard-desktop-lifecycle 8/8、dashboard-features 15/15、dashboard-meta-report 7/7、dashboard-providers 通过、dashboard-usability 7/7、extension 7/7、human-notes 通过、human-notes-notify 通过、override-ui 通过、rage-moments 12/12；测试期间工作树无 tracked 改动 |
| 源码语法检查 | 对 `src/`、`scripts/`、`desktop/{src,scripts}`、`dashboard/js/`、`extension/` 共 127 个 `.mjs/.js` 执行 `node --check` | **127/127 通过** |
| 桌面依赖素材重建 | `node desktop/scripts/build-assets.mjs` | 退出 0；重建后 `git status` 无 tracked 变化（可复现） |
| 桌面核心暂存 | `node desktop/scripts/stage-core.mjs` | `Staged core (1.2.1) -> desktop/stage/core` |
| 桌面打包（dir） | `npx electron-builder --dir --win` | 退出 0，生成 `desktop/dist/win-unpacked/FuckPilot.exe` |
| Windows 安装包构建 | `npx electron-builder --win nsis --x64` | 退出 0，生成 `desktop/dist/FuckPilot-Setup-1.2.1-x64.exe`（147,989,737 字节，未签名） |
| 桌面打包烟雾 | `node desktop/test/ci-smoke.mjs --app-exec desktop/dist/win-unpacked/FuckPilot.exe --expected-version 1.2.1` | **`ci-smoke PASSED (win32, v1.2.1)`**（在 NSIS 重建后复跑仍通过） |
| CLI 烟雾 | `node bin/fuckpilot.mjs --version/--help/status`（隔离 `FUCKPILOT_HOME`） | 版本 `1.2.1`，帮助与状态正常 |
| 发布扫描（本地全引用） | `node scripts/release-scan.mjs` | 4 条残留：3 条是未跟踪本地验收资料 `security-audit/after/` 中的 Cloudflare Access JWT 形态字符串；1 条是本地归档提交 `6939e52`（`feat/fulfillment-tracking`）中的 Windows 临时目录路径；候选自身提交与工作树干净 |
| 发布扫描（候选单分支干净克隆） | 见文末「干净克隆发布扫描」 | **`release scan: clean`**（exit 0；移除未推送的本地 `archive/*` 标签后；保留这些本地标签时会额外命中归档提交 `6939e52`） |

## 4. 视觉与交互体验抽查

- Rage Moments：7 模板 × 4 比例、自动推荐、随机/下一风格/换构图、下载与多语言由浏览器测试 `rage-moments.test.mjs` 12/12 覆盖（含零控制台错误、失败请求为 0）；此前分支视觉 QA 产出对比图（`test-results/rage-gallery/compare-*.png`、系统截图）显示插画版在各模板具备统一美术包字标/角色/网点语言，证据行与小票版式可读。
- 驾驶舱：390px 移动端零横向溢出（dashboard-features、dashboard-usability、dashboard-meta-report、dashboard-desktop-lifecycle 均含断言）；明暗主题、浅色主题、Snapshot 模式正常；notes 通知、override 弹窗/扩展 popup、human notes 分组与深链、meta/wrapped 报告均通过。
- 扩展：ChatGPT / Claude / Gemini / DeepSeek 四个副本真实未打包扩展 7/7，包括不覆盖用户正在输入的草稿与 user-only 提示不重复发 prompt。

## 5. 未在本轮重跑 / 已知限制

1. 需要真实付费额度的在线 E2E（`test/e2e/claude-code.e2e.mjs`、`codex.e2e.mjs`、`human-notes-live.mjs`、`web-clients.e2e.mjs`、`sdk-live.mjs`）不在本轮重复付费执行；沿用仓库已有真实验收记录（Codex 原生 OpenAI 与 DeepSeek Responses 各 35/35，Claude 真实验收与回归证据见 `docs/notes-for-my-human.md` 与 `docs/ACCEPTANCE.md`）。
2. macOS DMG / Linux deb/AppImage 未在本机重跑（沿用 CI 与前序 Ubuntu 实测记录）；本轮新改动为跨平台 JS/资源层，Windows NSIS 新产物已构建并通过 `ci-smoke`。
3. 完整 7 阶段 Windows 安装/升级 E2E（`desktop/test/e2e-win-installer.mjs`）本轮未重跑，仅构建新安装包并运行打包烟雾；发版前若在 CI 或真机执行，可进一步覆盖自升级。
4. 本地 `D:\KiroProjects\fuckpilot-site` 落后 `origin/main` 4 个提交且含前序未提交的 `redaction.mjs`，因此不设置 `RAGERADAR_SITE_DIR` 时 `rageradar-site.test.mjs` 3 项会在本机失败。所有者更新本地官网仓库后执行 `node scripts/site-sync.mjs D:\KiroProjects\fuckpilot-site\site` 即可消除。
5. 本地 `node scripts/release-scan.mjs` 的 3 条 JWT 命中来自未跟踪的 `security-audit/` 本地验收截取（不是发布内容，未删除）；1 条路径命中来自未推送的本地封存分支 `feat/fulfillment-tracking` 的历史提交 `6939e52`。单分支干净克隆扫描见下。
6. 旧检查点 `188f8f2` 的 6 模板 Canvas 实现仍保留在 git 历史与未跟踪 `showcase/rage-moments-styles/`，当前界面只保留插画版一套实现。
7. `codex/completion-verification` 实验分支按自身文档保持默认关闭、不合并；`archive/*` 封存内容保持原样。
8. 环境观察项：一次全量复跑中 `desktop.test.mjs` 的本地回环 updater 桩出现 1 次 `fetch failed`（服务端未收到连接），后续 15 次针对性、10 次整文件、700 次独立压力以及完整全量 670/670 均未复现。未修改测试断言或跳过任何测试，保留为本地环境偶发观察项。

## 6. 最终复跑记录

- 固定快照复跑（`21d6d85`，设置 `RAGERADAR_SITE_DIR=<官网 origin/main 临时导出>/site`）：`node --test --test-concurrency=1 "test/unit/*.test.mjs"` → `# tests 670 / # pass 670 / # fail 0 / # cancelled 0 / # skipped 0 / # todo 0`，`duration_ms 314242.4765`。
- 干净克隆发布扫描：`git clone --no-hardlinks --single-branch --branch feat/user-override` 后删除未推送的本地 `archive/*` 标签，执行 `node scripts/release-scan.mjs` → `release scan: clean`（exit 0）。保留本地封存标签时会额外命中 `6939e52` 的 Windows 临时目录路径；该提交与标签均不在 `origin`。
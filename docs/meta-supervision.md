# Meta-Supervision 与 AI 受气报告

两个功能都只在仪表盘里由用户主动触发或切换，独立于实时监督链路：不挂 hook、不跑守护进程定时任务、不改生产规则。所有新数据都落在本机 `~/.fuckpilot/data/`。

## Meta-Supervision（AI 监督 AI 监督 AI）

用户点一下，让另一个独立模型去点评 FuckPilot 自己的监督裁决（roast）：可以吐槽、可以判 FuckPilot 翻车，但不许凭空捏造问题。

- **入口**：仪表盘 `AI 监督 AI` 标签页；或在「名场面与战绩」的名场面分享卡上点「送去 AI 二审」，会自动跳到该标签页并选中对应名场面。键盘 `7` 直达，`8` 变成「全部」。
- **目标范围**：只列出已送达的 roast（`delivered === true`，且没有 `deliveryError` / `deliveryStatus === 'failed'`，也未被用户否决或撤回）。失败投递的草稿不会出现在选择器、快照或审计请求里。已确认的名场面排在最前，确保名场面上的「送去 AI 二审」总能在前 30 个目标里选到；它们的编号 `#NNNN` 与分享卡一致。旧版 hook 历史记录仍可被二审，但在界面标为「未确认送达」且不占用名场面编号。
- **审计官选择**：
  - 「自动」：优先挑与原判不同的 provider，其次同 provider 不同模型；选谁都记进 `auditor.independent`（`provider` / `model` / `none`）。
  - 手动：仪表盘可选择已配置 key 的 provider 和模型（`GET /api/meta/models` 支持模型列表，失败时回退到配置模型）；选择保存到 `config.metaAuditor`，不会自动被实时监督使用。
- **案卷脱敏**：`buildAuditFields` 会在发送前用 `scrub()` 去掉密钥、令牌、本机路径、邮箱等；`redactMetaReview` 再对历史记录做一层兜底。`recordSent` 把实际发给审计 API 的请求体写到 `~/.fuckpilot/data/last-sent.txt`（不含系统提示）方便核对。
- **不许编造（Grounding）**：系统提示明确要求每条 `problems[].quote` 必须逐字摘自案卷。`normalizeMetaReview` 用 `quotableCorpus` + `quoteInCorpus` 校验，引用不在案卷里的问题被丢弃并计入 `droppedProblems`；问题全被丢掉时裁决自动降回 `upheld`，分数被压到维护区间（`upheld` ≤ 20、`partial` 20–85、`overturned` ≥ 60）。
- **问题类型**：`misjudgment`（误判）、`insufficient_evidence`（证据不足）、`over_intervention`（过度干预）、`wasted_rework`（无效返工）、`rule_conflict`（规则冲突）；每条带 1–5 严重度。
- **判决**：`upheld`（维持原判）、`partial`（部分改判）、`overturned`（彻底翻车）和 0–100 的离谱指数。
- **成本与边界**：计入手动调用日额度（`modelBudget`），不会在后台自动调用模型，也不会写回任何监督规则/提示。
- **历史**：`~/.fuckpilot/data/meta-reviews.json` 最多保留 50 条，仪表盘快照只暴露最近 20 条，可删除单条。每条历史都附带构建好的脱敏分享卡（`shareCard`）。
- **分享卡片**：`buildMetaShareCard(review)` 产出 `kind: 'meta'`、标签 `M-0001` 的卡片，支持 `dark` / `terminal` / `poster` 主题，2x PNG 保存/复制（文件名 `fuckpilot-meta-verdict-M-0001.png`），以及 zh/en/es 三语文案复制。脱敏沿用 `redactForSocial`，会统计 `redactedCount`。
- **API**：
  - `GET /api/meta/models?provider=deepseek` → `{ ok, models, configuredModel }`
  - `POST /api/meta/review { recordId, provider?, model? }` → `{ ok, review, shareCard }` 或 `{ ok: false, code, detail }`
  - `POST /api/meta/delete { id }` → `{ deleted }`
  - `GET /api/state` 的 `meta` 块：`{ auditor, targets, history }`

## AI 受气报告（FUCKPILOT WRAPPED）

把原来的每日受气报告扩成 day / week / month / year 四个周期的自动个人总结，默认仍是日报，保持旧字段兼容。

- **周期切换**：报告卡顶部按钮（`[data-report-period]`）与日期/周期选择器（`#report-date`）；周末/月末按自然周（周一起）和自然月切分，年度按自然年。`GET /api/report?period=day|week|month|year&date=YYYY-MM-DD`，非法周期返回 400 `invalid_period`，非法日期返回 400 `invalid_date`。
- **四个大数字**：有效开骂（已确认且未被否决/撤回的 roast 数）、假完成被抓（同一批有效 roast 中含 `fake_done` 的次数）、返工后通过率（`rework.passRate`，没有样本显示 `—`）、祖安段位（`Lv.xx`，0–99：`round(roasts*0.7 + severitySum*0.5 + fakeDone*2)` 截断）。
- **口径一致**：被用户否决（`vetoedAt`）或被撤回（`retractedAt`）的裁决，不计入报告、名场面、分享卡、Meta 目标、统计、反弹统计或犯罪档案；被否决的 `pass` 也不再算作返工通过。历史旧版 hook 记录仍按投递确认规则不计入报告与名场面（犯罪档案的长期记录是既有例外）。
- **最让你血压升高的 AI**：按 `roasts*10 + severity*6 + fakeDone*5 + chase*4` 聚合，取最高者，带 👑、一句基于最高频罪名的 quip、代表原话与占全部火力比例（`topAgent.quote / quipKey / sharePct`）。
- **最精彩的一次返工**：`rework` 统计明确 `level === 'rework'` 或旧记录（缺 `level`）但同 session 之后出现 `pass` 的回合；后续出现 `pass` 记为 `recovered`，`turnsToPass` 数后续判定事件数；没有通过样本时退化为最高严重度那条。
- **自动总结文案**：`reportSummaryLines` 生成 2–4 条大白话要点（开骂次数、最血压 AI、返工率、最精彩返工），空周期也会生成一条兜底。
- **分享**：
  - 保存 PNG：日报保持 `fuckpilot-daily-report-<date>.png`；周报 `fuckpilot-week-report-<2026-W51>.png`；月报 `fuckpilot-month-report-<2026-12>.png`；年报 `fuckpilot-wrapped-<2026>.png`。2x 画布、Wrapped 深色样式（参考概念图：红色 kicker、大标题、2x2 大数字、👑、quip、页脚 `fuckpilot.todomingo.company`）。
  - 复制图片、复制文案（`#report-copy-text`，含三语模板）。
  - 主题切换（dark/terminal/poster）会同时刷新名场面、Meta 分享卡与报告预览。
- **隐私**：报告只统计已确认送达的 roast；快照导出（`exportSnapshot(dir, {redact:true})`）会清洗 `dailyReport.topAgent.quote`、`bestRework.roast` 以及 `meta.targets / history / shareCard`。
- **旧字段兼容**：日报输出仍保留 `computeDailyReport` 的全部字段，`state.dailyReport` 现在就是 `buildReport(records, {period:'day'})`。

## 验收与测试

- 单元测试：`test/unit/meta-report.test.mjs`（报告周期/返工/段位、Meta 校验与引用接地、独立性选择、预算/错误路径、历史与删除、分享脱敏、API + 快照导出脱敏）与 `test/unit/cross-feature.test.mjs`（否决后的报告/名场面/Meta/档案/统计联动、假完成口径、编号对齐）。
- 浏览器端到端：`node test/browser/dashboard-meta-report.test.mjs`（Wrapped 周期切换与 PNG、Meta 真实调用 fake endpoint、分享预览、历史删除、390px 零横向溢出）。
- 真实 API 端到端：`node test/e2e/meta-live.mjs`。它会在临时 `FUCKPILOT_HOME` 里复制本机 `config.json` / `secrets.json`（不碰真实 `roasts.jsonl` 和 `meta-reviews.json`），写入两条已送达 roast + 一条 pass，启动真实服务并调用真实 DeepSeek，校验引用接地、历史落盘、分享卡与脱敏快照，最后删除临时数据。2026-12-16 实测通过（约 2–3 秒一次，真实模型输出随次变化：一次 `partial` 68 分并保留 1 条有原文引用的硬伤、丢掉 2 条编造指控；一次 `upheld` 20 分），证据保存在 `test-results/meta-live-2026-12-16.json`。
- 回归：`node --test test/unit/*.test.mjs` 全量单元测试；`node test/browser/dashboard-meta-report.test.mjs`。既有 `test/browser/dashboard-features.test.mjs` 回归（15/15 通过，含分享入口与索引断言）。
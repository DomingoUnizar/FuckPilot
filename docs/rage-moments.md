# AI 名场面（Rage Moments）

驾驶舱「名场面与战绩」标签页（`moments`）把本机真实翻车记录做成可收藏、可生成、可分享的漫画海报。数据全部来自 `share.mjs` 的 `buildCard`，不调用模型，不新增常驻 API 消耗，也不编造对话。

## 分类与判定（`src/moments.mjs`）

- 违规类型由记录本身推出：`fake_done`（假装完成）、`stubborn`（嘴硬 / 推责）、`facepalm`（犯蠢翻车）；`verdict: roast` 才算违规记录。
- 后续由同一 `sessionId` 的按时间线推导（`buildSessionTimelines` / `aftermathFor`）：被骂后同一会话出现 `pass` 且文本承认错误（`admitsFault`）记为 `admitted`；违规之后再次 `pass` 记为 `recovered` 并给出 `turnsToPass`；`pass` 之后又出现 `roast` 记为 `relapse`。没有会话证据就不写后续。
- 筛选：`all` / `pinned` / `stubborn` / `fake_done` / `facepalm` / `admit` / `rework`，对应 `MOMENT_FILTERS` 与 `momentMatchesFilter`。
- `dramaScore` 只根据真实字段（严重度、类型、后续、嘴硬次数）计算，结果写入 `card.drama`，供排序与海报展示。
- 标题 `headline`、后续文案 `aftermathText` 提供 zh / en / es / es-ES / es-419；原始对话与点评保留原文（真实证据不做机器改写），只做脱敏。

## 分享卡片与接口

- `src/share.mjs` 的 `buildCard` 新增 `kind: 'moment'`、`momentType`、`types`、`headline`、`evidence`、`localized`（各 locale 的脱敏后 `agentQuote` / `roast` / `evidence` / `admitQuote`）、`aftermath`、`drama`、`redaction`（`total` 与 `breakdown`，键名 `secrets`、`url`、`email`、`ip`、`phone`、`path`、`project`、`handle`）、`stats`、`ragePost`。
- 只有已确认的记录（`isConfirmed`）进入分享列表；纯空白 `roast` 不编号，分享卡与 Meta 目标使用同一套按时间升序（同时间按原始顺序）的 `#NNNN` 编号，展示排序在时间、严重度相同时再按编号与 `id` 确定性打破平局。同一份脱敏结果同时用于预览、海报、文案、投稿和导出。
- `GET /api/share-cards?id=&limit=&filter=` 返回 `{ ok, cards, counts }`，`limit` 默认 20、上限 100，并传入 `contextRecords` 以推导后续。
- `GET /api/share-cards/export?format=md&filter=&limit=&lang=` 导出 Markdown 合集。
- `POST /api/share-cards/pin` 收藏 / 取消收藏，状态写入 `state.pinnedMoments`。
- `state.shareCards`（`snapshot.mjs`）仍只带最近 12 条；进入名场面页时前端再拉一次 `limit=60` 补全。`exportSnapshot({ redact: true })` 会额外 scrub 卡片的 `agentQuote`、`roast`、`localized`、`evidence`、`aftermath.quote`、`headline`、`shareText`、`ragePost`。

## 驾驶舱界面

- `dashboard/index.html` 的 `#share-card`：7 个筛选按钮、三套海报主题（暗黑 / 终端 / 海报）、名场面墙 `#moment-wall`、预览 `#share-preview`、隐私检查 `#moment-privacy`、案件事实 `#moment-casefile`、操作栏。
- 名场面墙按本地列表筛选与切换，点卡片、键盘 Enter / 空格即可预览；★ 直接在墙上收藏，不改变当前选中。
- 操作栏：保存分享卡片（2× PNG，文件名 `fuckpilot-moment-<序号>.png`）、复制图片、复制文案、一键分享（`navigator.share` 带 PNG 文件，不可用时退回复制文案）、发到破防墙（复制 `ragePost` 并打开 RageCoding `#submit` 投稿页）、收藏、送去 AI 二审、导出合集。
- 海报由 `dashboard/js/moment-poster.js` 的 `renderRageMomentCanvas` 绘制：逻辑宽 1040、2× 输出 2080 宽，蓝红分屏半调网点 + VS 徽章 + 机器人 / 火焰吉祥物 + 实锤票 + 后续条 + 三格数据 + 页脚。`canvas.js` 的 `renderShareCardCanvas` 委托给它，按「卡片 + 主题 + 语言 + 脱敏状态」签名缓存，未变化时复用同一 canvas。
- 文案与链接走 `dashboard/i18n/{zh,en,es}.js`；`siteRageUrl`（`community-data.js`）生成对应语言的破防墙地址。

## 隐私

- 敏感信息在服务端由 `redactForSocial` 脱敏（密钥、URL、邮箱、IP、电话、路径、项目名、handle），界面隐私检查面板逐项展示脱敏数量；没有敏感信息时显示「未发现敏感信息」，并注明只基于真实记录。
- 复制、系统分享、投稿、海报和导出拿到的都是已脱敏版本；测试会检查原始路径、邮箱、密钥、IP 不得出现在剪贴板或接口返回里。

## 测试

- 单测：`test/unit/rage-moments.test.mjs`（分类、后续推导、脱敏 breakdown、筛选计数、接口与 pin）。
- 浏览器端到端：`test/browser/rage-moments.test.mjs`（16 条 confirmed 种子 + 新增记录：名场面墙、隐私、后续、筛选与键盘导航、收藏、三主题 2× PNG、复制 / 原生分享 / 破防墙联动、zh / en / es-ES / es-419 多语言、刷新补全、移动端 390px 溢出检查、零控制台错误，可用 `FUCKPILOT_QA_OUT` 输出截图）。
- 既有回归：`test/browser/dashboard-features.test.mjs` 的分享入口与索引断言。
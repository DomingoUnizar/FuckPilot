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

- `dashboard/index.html` 的 `#share-card`：7 个筛选按钮、名场面墙 `#moment-wall`、预览 `#share-preview`、风格与比例面板 `.share-style-panel`、隐私检查 `#moment-privacy`、案件事实 `#moment-casefile`、操作栏。
- 风格面板两行按钮：风格（自动 / 红蓝对决 / 街机格斗 / 讽刺新闻头版 / AI 通缉令 / 多格漫画 / 极简暴言）、比例（自动 / 4:5 竖图 / 1:1 方图 / 9:16 故事 / 16:9 横图），以及「随机风格」「换个构图」和一行提示 `#share-style-hint`（显示当前选择、自动推荐及推荐理由）。
- 不选时沿用红蓝对决（保留原有暗黑 / 终端 / 漫画海报三套配色）；切到其他模板时隐藏只有对决模板使用的主题按钮，「换个构图」按记录的确定性哈希在模板内部切换变体（3 套）。
- 名场面墙按本地列表筛选与切换，点卡片、键盘 Enter / 空格即可预览；★ 直接在墙上收藏，不改变当前选中。
- 操作栏：保存分享卡片（2× PNG；红蓝对决默认名为 `fuckpilot-moment-<序号>.png`，其余解析为 `fuckpilot-moment-<序号>-<模板>-<比例>.png`）、复制图片、复制文案、一键分享（`navigator.share` 带 PNG 文件，不可用时退回复制文案）、发到破防墙（复制 `ragePost` 并打开 RageCoding `#submit` 投稿页）、收藏、送去 AI 二审、导出合集。
- 海报由 `dashboard/js/canvas.js` 的 `renderShareCardCanvas` 委托给 `dashboard/js/moment-styles.js` 的 `renderMomentCanvas`；按「卡片 + 主题 + 模板 + 比例 + 构图变体 + 语言 + 脱敏状态」签名缓存，未变化时复用同一 canvas。

## 多模板视觉生成系统

- 模板目录与调度在 `dashboard/js/moment-styles.js`，共享原语（字体、比例表、`wrapFitBox`、`templateVariant`、脱敏内容提取）在 `dashboard/js/moment-kit.js`；使用 Canvas 2D、本地字体及系统字体回退，不接入付费生图或新 API。
- 六个版式沿用 FuckPilot 美术包的字标、飞行员、终端和印刷网点。红蓝对决以扩音器回击，街机格斗用回车键对战，讽刺头版用点评做头条，通缉令用终端嫌犯照，多格漫画按证据和后续增减分镜，极简暴言以大字和情绪贴纸为主。共享排版在 `moment-press.js`，本地 SVG、WebP 及 Barlow Condensed、DM Mono 字体在 `dashboard/moment-art/`，由 `moment-ink.js` 解码。原始 WebP 插画为位图，导出的 PNG 为 2× 画布。
- 「复制短文案」提取双方原话，复用海报的脱敏与遮罩设置。原有「复制文案」、系统分享和社区投稿保留长版。摘录省略处用 … 标记，长文仍可在案件事实中查看。来自 hook 的循环提醒和没有原话时的证据摘要按记录标注。后续只指同一会话之后的判定，不能由此推出那次修改已验证。原话和点评保留原语言。
- 比例：`4:5`（1040×1300 逻辑，2× 输出 2080×2600）、`1:1`（2080×2080）、`9:16`（1800×3200）、`16:9`（3200×1800）。四种比例均按目标画布直接构图，对决模板也固定为所选比例。
- 自动推荐 `recommendMomentStyle(card)` 只用卡片已有真实字段（后续、类型、严重度、证据与对话长度、暴言长度），优先级：认错/返工 → 多格漫画 4:5；再翻车 → 街机格斗 16:9；嘴硬 → 新闻头版 4:5；严重度高且有证据 → AI 通缉令 4:5；短暴言犯蠢 → 极简暴言 9:16；假装完成或兜底 → 街机格斗 16:9。没有的后续/证据/统计不会补写。
- 模板内部变体由 `templateVariant(card, template, variantSeed, 3)` 按记录 id/时间戳/模板哈希决定；同一条记录在同一模板稳定，不同记录在配色、分栏、角色位置、版面顺序等上有差异，「换个构图」递增 `variantSeed`。
- 界面新增文案在 `dashboard/i18n/{zh,en,es}.js`；模板内所有标题、标签、后续与页脚均按当前语言取词，原文对话/证据保持脱敏后的真实内容。

## 隐私

- 敏感信息在服务端由 `redactForSocial` 脱敏（密钥、URL、邮箱、IP、电话、路径、项目名、handle），界面隐私检查面板逐项展示脱敏数量；没有敏感信息时显示「未发现敏感信息」，并注明只基于真实记录。
- 复制、系统分享、投稿、海报和导出拿到的都是已脱敏版本；测试会检查原始路径、邮箱、密钥、IP 不得出现在剪贴板或接口返回里。

## 测试

- 单测：`test/unit/rage-moments.test.mjs`（分类、后续推导、脱敏 breakdown、筛选计数、接口与 pin）；`test/unit/rage-moments-styles.test.mjs`（模板与比例目录、自动推荐优先级、手动/非法选择回退、随机风格、模板内变体确定性）；`test/unit/dashboard-i18n.test.mjs`（三种语言键集合与占位符一致）。
- 浏览器端到端：`test/browser/rage-moments.test.mjs`（16 条 confirmed 种子 + 新增记录：名场面墙、隐私、后续、筛选与键盘导航、收藏、三主题 2× PNG、复制 / 原生分享 / 破防墙联动、zh / en / es-ES / es-419 多语言、刷新补全、移动端 390px 溢出检查、风格面板自动推荐/手动模板与比例/随机/换构图/下载文件名/多语言、零控制台错误，可用 `FUCKPILOT_QA_OUT` 输出截图）。
- 运行 `node test/browser/rage-gallery.mjs` 可在 `test-results/rage-gallery/` 生成 7 条合成记录 × 4 种比例及同一事件的六版对照。脚本额外验证 72 种长文组合的尺寸、遮罩和省略，不读取用户会话，不投稿。
- 既有回归：`test/browser/dashboard-features.test.mjs` 的分享入口与索引断言。

- 可选社区集成检查。将 `FUCKPILOT_QA_SITE` 设为包含 `dist/` 和 `functions/` 的本地官网目录，再运行 `node test/browser/rage-moments.test.mjs`。以合成数据走页面、同意校验、官网提交函数和 SQLite 内存库回读。仅模拟 D1 接口，未启用线上审核和发布。

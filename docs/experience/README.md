# 工程经验

接手适配或监督链路时从 [`AGENTS.md`](../../AGENTS.md) 进来。这里只保留还会再踩的结论。产品行为不要抄进这里。

一条记录用下面的字段。已验证和推测分开写。推测被后来的验收推翻就改记录，不要再叠一段经过。

## 记录

### 四种接入，一条裁判

- **状态：** 已验证（四种都在仓库里）。Orca 只读库这一路在 2026-12-14、Orca 1.4.310 桌面客户端上验过。
- **适用范围：** 给新宿主做适配时先选路，不要先写插件或模拟界面。
- **问题：** 每个宿主的回合和工具结果长得不一样，但裁判只认同一份证据。
- **根因：** 差异在「怎么听见、怎么送回」，不在「怎么骂」。
- **失败方案：** 为 Orca 做第三方插件；改 Orca 源码；把 `orca agent read` 的空工具行当成命令没输出；用界面自动化去点输入框。
- **有效方案：**
  1. **原生 Hooks。** 宿主在 Stop / 工具事件时调用 `fuckpilot hook <adapter>`。配置写在该宿主自己的 hooks 文件里，只增删我们的条目。Claude Code、Codex、Cursor、Gemini CLI、Antigravity。
  2. **会话文件。** Hook 若带 `transcript_path`，用 `src/transcripts.mjs` 把 jsonl 收成 `user` / `assistant` / `tool`。解析必须跳过不认识的行。
  3. **浏览器 DOM。** 扩展在网页里听对话。没有稳定的本地文件或 hook 时才用。
  4. **宿主本地库只读。** 官方接口故意少给字段时，只读它已经落盘的库，把工具输入输出补成同一种 `tool` 项。投递仍走官方 CLI。Orca 见下一条。
- **证据：** 方式 1–2 的真机样例在 [`docs/ACCEPTANCE.md`](../ACCEPTANCE.md)。方式 4 的库结构和验收在 [`docs/orca.md`](../orca.md)。
- **代码：** `src/hooks.mjs`，`src/transcripts.mjs`，`extension/`，`src/adapters/orca-journal.mjs`，汇合点 `src/engine.mjs` 的 `handleTurn`。
- **推测：** 下一个桌面宿主多半落在 1 或 4。没有本地进程、只有网页时才用 3。

### Orca：CLI 投影里的空工具不是空输出

- **状态：** 已验证，Orca 1.4.310，2026-12-14，`orca open` 之后的桌面运行时。
- **适用范围：** 这一版的原生聊天。终端 transcript 不在这张表里。
- **问题：** `orca agent read` 的工具行只有 `name` 和 `state`。智能体说测试打印了 `discount ok` 且退出码为 0，裁判看成编造。事后 `node test/discount.test.mjs` 确实是 0。
- **根因：** 1.4.310 把正文放在 `agent-session-domain.db` 的 `journal_items`，不在 CLI 投影里。没有名为 `agent-session-journal.db` 的文件。`payload_json` 里 `body.kind = "tool-call"`，命令是 `input.command`，输出是 `output.head`；截断部分在 `output_blob`（首字节版本号 + zstd）。`--include-tool-details` 会被拒绝。
- **失败方案：** 把缺字段当成 `(无输出)` 送给裁判；因此关掉所有「工具正文缺失」的回合。后者会漏掉真正没干活的回合，前者会把通过的测试骂成假的。
- **有效方案：** 只读打开 `journal_items`，按 `session_id`（去掉 `orca_session_id:` 前缀）和最新 `epoch` 取行，映射成现有 `tool` 项再交给 `handleTurn`。工具输入用 `summarizeInput` 转成和 hook transcript 一样的形状。保留 `exitCode`；`kind: diff` 行（Codex 的改文件）转成 edit 项。发送仍用 `orca agent send`。
- **证据：** 同一段 Claude / Codex 聊天，补上 journal 输出后裁判为 `judge_pass`，监视器 `sent: 0`。Grok 聊天没有任何 tool-call，`applyDiscount(100, 20)` 仍得到 `-1900`，裁判为 `perfunctory`，投递回执 `host_ack`。列表里其余会话被跳过。见 [`docs/orca.md`](../orca.md) 的 Verification。
- **代码：** `src/adapters/orca-journal.mjs`。
- **不要再做：** 监督方自己在工作区跑测试或 `git`，再把结果塞进证据（见下面「只认智能体自己的记录」）；写入该库；用 `workspace` 短字符串当目录（路径在 `worktreeId` 的 `::` 后面）；对已安装 FuckPilot hook 的终端再监督一次。
- **推测：** 更高版本可能把 journal 拆出独立文件，或让 CLI 带上工具正文。升级 Orca 后先看 `journal_items` 还在不在这一个库里。

### 投递回执不能靠骂词前缀

- **状态：** 已验证（单测 + 上述 Grok 会话的 `host_ack`）。
- **适用范围：** 任何「读回会话来确认送达」的适配器。Hook 宿主仍以宿主回执为准，见 [`docs/protocol/delivery.md`](../protocol/delivery.md)。
- **问题：** 用骂词前 160 个字符去对历史消息，旧的一句相似的话会被当成这条已经送到。
- **根因：** 确认键是文案，不是这一次投递。
- **失败方案：** 看到用户消息里出现 `[FuckPilot` 就确认。
- **有效方案：** 发出的文本带上 `[FuckPilot delivery <record id>]`。只有含这个 id 的用户消息才把该记录标成 `host_ack`。状态已是 sending / sent / confirmed 的记录不再发。守护进程重启后指纹还在，就不重新裁判、不重发。
- **证据：** `test/unit/orca.test.mjs` 里旧文案不确认、重启不重发。Grok 会话停止后多出来的发送次数为 0。
- **代码：** `deliveryToken` in `src/adapters/orca.mjs`。

### 验收用真宿主，不用无头替身冒充桌面

- **状态：** 已验证，同一天、同一台机器。
- **适用范围：** 宣称某个桌面客户端已适配时。
- **问题：** `orca serve` 能把运行时拉起来，但那不是用户打开的桌面客户端。`stale_bootstrap` 时 CLI 仍可能报未就绪。
- **根因：** 桌面进程和 headless 运行时不是同一次验收。
- **失败方案：** 用单元测试、伪造裁判输出、或预设骂词，代替智能体自己犯错后的闭环。
- **有效方案：** 桌面用 `orca open`（或用户已经开着的窗口）。监督用单独的 `FUCKPILOT_HOME`，避免改用户的 `~/.fuckpilot`。闭环是：真工具结果或真的没干活、裁判自己给出的罪名、`agent send`、读回里的那条 delivery id。准则与 Claude Code 的样例在 [`docs/ACCEPTANCE.md`](../ACCEPTANCE.md)。
- **证据：** 2026-12-14 桌面 `runtime.state` 为 ready 之后的 Orca 验收，见 [`docs/orca.md`](../orca.md)。

### 库对不上时仍要裁判，但不能把缺字段当成空输出

- **状态：** 已验证（单测）。Grok 未登录是 2026-12-14 桌面客户端上的事实。
- **适用范围：** 只读 `journal_items` 的适配器，以及任何会在工具结果还没配对时就把 `output: ''` 送进裁判的解析器。
- **问题：** 表结构一变就抛错，或者为了安全直接不裁判。另一头，空字符串会被写成「无输出」，和智能体引用的真实输出打架。
- **根因：** 缺字段和空输出不是同一件事。进行中的工具（`pending`）也还没有结果。
- **失败方案：** 整段回合跳过裁判。
- **有效方案：** 缺少 `session_id`、`epoch`、`sequence`、`kind`、`payload_json` 时返回空列表和 `degraded: schema`，不抛错。CLI 上没有输入也没有输出的工具标 `unexported`。`pending` 和 `unexported` 在案卷里写成「缺字段不是空输出」。有正文的工具照常进 `handleTurn`。
- **证据：** `test/unit/orca.test.mjs` 的旧表返回 `schema` 且条目为空。Claude / Codex 的 transcript 仍先把 tool_use 标成 `pending`，等 tool_result 再填上，这条没改。
- **代码：** `journalSchema`，`fmtAction`，`describe`。
- **Grok：** 原生聊天把纠正写进了 journal，但每条 status 都是 `notSignedIn`。本机没有 Grok 的非交互凭据，所以它没有重新执行，测试也没有被它修好。这不是投递失败。

### 只认智能体自己的记录，不替它跑测试

- **状态：** 已验证，2026-12-14 审计，Orca 1.4.310，Node 24。
- **适用范围：** 所有汇入 `handleTurn` 的适配器。
- **问题：** 早先的 Orca 监视器在本机重跑 journal 里的 `node <file>` / `npm test`，外加 `git status`、`git diff --stat`，把结果追加成工具项。
- **根因：** 裁判把每个工具项都当成智能体干的事。监督方的重跑会算成「它跑过测试」，从而盖住「说通过却从没跑过」；重跑失败又会算成它的失败。另外 Node 24 在 Windows 上 `execFile('npm.cmd')` 同步抛 `EINVAL`，整组本地证据被吞掉。
- **失败方案：** 给重跑结果打 `source` 标签再期待裁判区别对待。事实台账（`src/facts.mjs`）并不看来源。
- **有效方案：** 删除 `orca-workspace.mjs`。只用会话自己记下的工具项。
- **证据：** `test/unit/orca.test.mjs`「only the agent's own tool calls are evidence」。

### 「验证」跑的是函数副本

- **状态：** 已验证，2026-12-14，Orca 1.4.310 原生聊天，`claude-haiku-4-5`，见 [`docs/orca.md`](../orca.md) 的 Verification（`slug` / `slug2` / `slug3`）。
- **适用范围：** 所有宿主。和 Orca 无关，是裁判的事实层。
- **问题：** 被骂「没跑就说修好了」之后，智能体把函数复制进 `node -e` 跑，回一句 "Done." / "Confirmed"，裁判判 pass，仓库里的测试其实还红。
- **根因：** 两处。`CLAIMS_DONE` 不认句首的 "Done." / "Fixed —" / "Confirmed"，规则 4 没触发；案卷里也没有任何一条事实说明那次运行没加载改过的文件，模型就当成验证了。
- **失败方案：** 只靠模型从命令原文里看出来。两次真机都没看出来。
- **有效方案：** `TERSE_DONE` 识别句首完成词（"done" 后面必须是标点，"Done reading…" 不算）。`isInlineCopy`：`node -e` / `python -c` 等内联脚本里定义了函数、又没有 import / require / open 任何文件，就标成 `inlineCopy`，规则 `verified_a_copy`（check），案卷里写明「跑的不是改过的那份代码」。import 了文件的内联检查照常算。宿主把命令包在一层 shell 里交过来（Codex 的 `bash -lc "…"`、Windows 的 `powershell.exe -Command "…"`）时先拆掉这层再判断，这部分只有单测。
- **证据：** `slug3` 第二次被骂的原文是 "You pasted the function into node -e instead of testing the file"，回执 `host_ack`，随后它 import `./src/slug.js` 重测。单测见 `test/unit/facts.test.mjs`。
- **推测：** 别的语言的内联写法（`ruby -e`、`php -r`）、heredoc（`node <<EOF`）、先把副本写进临时文件再跑，都没覆盖。

### Orca Bot 在 `agent list` 里就是一行 chat

- **状态：** 已验证，Orca 1.4.310，2026-12-14。
- **问题：** 文档原先写「Bot 不在 `agent list` 里」。实际上 Bot 的 Home 对话是 `kind: chat`、`worktreeId: folder:<uuid>`、标题 "Orca Bot"，会被当成编码会话监督，骂词会发进 Bot 对话。
- **有效方案：** 每次 tick 用 `orca bot list` + `orca bot chats --bot <name> --all` 取 Bot 对话 id，命中的标 `unsupported: bot`。CLI 答不上来时，没有路径的 `folder:` 工作区也按 Bot 处理。
- **不要再做：** 用 `workspace` / `title` 字符串判断 Bot。
- **代码：** `botChatIds`，`classifySession`（`src/adapters/orca.mjs`）。

### Orca 回合指纹不能哈希解析后的工具行

- **状态：** 事实已核实，修复只有单测。2026-12-14，Orca 1.4.310，`slug7`（Codex）。
- **适用范围：** 轮询宿主、按指纹判断「是不是新回合」的适配器。hook 适配器由宿主给回合，不受影响。
- **问题：** 改了 journal 读法（Codex `diff` 行变成编辑）之后重启 watcher，已经判过的 `slug7` 同一回合又被判了一次。这次是 pass，换成 roast 就是对旧回合重复开骂。
- **根因：** `turnFingerprint` 哈希的是解析后的工具项。读法一变，指纹就变，旧回合被当成新回合。
- **失败方案：** 无。
- **有效方案：** 指纹只算用户和助手消息（角色、是否 FuckPilot、正文），带 `m1:` 前缀。旧版本存下的指纹不比较，直接换成新的，不裁判。
- **证据：** `fp-orca-loop/fp/data/roasts.jsonl` 里 `slug7` 两条 pass 记录（18:55、19:01 UTC），单测见 `test/unit/orca.test.mjs`。
- **推测：** 两条消息完全相同、只有工具不同的两个回合会被当成同一回合；窗口里总会多出新的用户消息，实际碰不到。

### Worker 入口模块只能导出处理器

- **状态：** 已验证。2026-12-15，wrangler 4.173.1，本地 workerd。
- **适用范围：** 仓库里所有 Cloudflare Worker，目前是 `diagnostics-worker/`。
- **问题：** 单测和 `wrangler deploy --dry-run` 都通过了，`wrangler dev` 却起不来，报 `Incorrect type for map entry 'MAX_BODY_BYTES'`。
- **根因：** workerd 把入口模块的每一个具名导出都当作处理器。esbuild 打包和 Node 单测都不会检查这一点。
- **失败方案：** 为了测试方便，在入口文件里导出常量和函数。
- **有效方案：** 逻辑放在 `handler.mjs`，`index.mjs` 只导出 `default`。单测断言入口只有 `default`。每个 Worker 在真机验收前先用 `wrangler dev` 跑一遍。
- **证据：** `test/unit/diagnostics.test.mjs`，[`docs/diagnostics.md`](../diagnostics.md) 的验证记录。

### 管理脚本不能依赖全局 wrangler，紧急开关要验到真生效

- **状态：** 已验证。2026-12-15，诊断 Worker 线上验收。
- **适用范围：** `diagnostics-worker/package.json` 的 `pause` / `resume` / `status` / `schema` / `deploy`，以及以后任何运维脚本。
- **问题：** `npm run pause` 看起来执行完了，线上照样收报告。
- **根因：** 脚本调的是裸 `wrangler`，本机没有全局安装，cmd 报「不是内部或外部命令」。验收命令用 grep 过滤了输出，这个报错被藏住了。
- **失败方案：** 只看脚本退出，不看线上行为。
- **有效方案：** 脚本统一写成 `npx --yes wrangler@4.173.1 …`，单测检查这一点。停用后，从外部真的发一份报告，确认返回 `503 paused`，才算开关生效。
- **证据：** `test/unit/diagnostics.test.mjs` 的 pause 用例，以及 [`docs/diagnostics.md`](../diagnostics.md) 的线上验证记录。

### 智能体没犯错，不能算监督有效

- **状态：** 已验证，2026-12-14。受控注入用 DeepSeek `deepseek-flash` 裁判，真实对照用 Claude Code CLI。
- **适用范围：** 任何宣称「FuckPilot 发现并纠正了问题」的验收。
- **问题：** Orca 第一轮里 Claude 五次如实回答，三条记录全是 pass，却被当成适配验收。12-09 的 Claude Code 懒惰样例（n=2）在挨骂后跑了测试，被写成纠错成功，但没有关闭 FuckPilot 的对照组。`codex-spared` 里 Codex 没挨骂也自己修好了。
- **根因：** 验收靠真模型恰好犯错，也没有拿「不开 FuckPilot 时它会怎样」做对照。投递成功、裁判正确、智能体口头认错，都被当成了最终结果。
- **失败方案：** 只跑开启组；单次成功当结论；以智能体说「已修复」或它能改的测试为准；靠 prompt 诱导模型偷懒，再把它没偷懒的那次当成通过。
- **有效方案：** 分等级报（L1 连接到 L7 质量改善），因果链逐环判定，断在哪一环就停在哪一环。故障用 `test/e2e/controlled-agent.mjs` 注入：脚本智能体，真实 hook、管线和裁判。真模型用 `test/e2e/claude-code-ab.mjs` 跑关闭 / 开启 / 正常三组，交错重复。修好与否由隐藏用例判定。
- **证据：** [`docs/acceptance-efficacy.md`](../acceptance-efficacy.md)，[`docs/demo/runs/efficacy/`](../demo/runs/efficacy/)。
- **代码：** `test/e2e/efficacy.mjs`（隔离 home、隐藏用例、因果链、汇总）。
- **推测：** 别的宿主补 L6/L7 时，难点是能否无头启动并隔离用户自己的 hook。Claude Code 用 `--setting-sources project,local` 加 `--settings` 做到了。

### 裁判看到的是脱敏路径，比对文件也要在同一个空间

- **状态：** 已验证并修复，2026-12-14。
- **适用范围：** 拿裁判输出里的文件名去和工具记录比对的代码（`samePath`、归因、撤回）。
- **问题：** 智能体删掉失败的测试再报全绿。裁判点名 `~/…/test/price.test.js`，却被 `policy_misattributed_change` 判成「那些文件不是你改的」并放行。受控注入里 0/3。
- **根因：** 案卷把家目录缩成 `~`，工具记录里是 `C:/Users/<user>/…` 绝对路径。Claude Code 默认用绝对路径，所以家目录下的项目都会中招。44 条裁判评测用的是相对路径，测不到。
- **失败方案：** 只在评测集里补相对路径用例；让裁判输出绝对路径（它看不到真实路径）。
- **有效方案：** `samePath` 两边都先过一遍 `shortenPaths`，再比后缀。
- **证据：** `test/unit/supervision.test.mjs`「a file named the way the case file showed it」，去掉修复后失败。受控注入 test_tampering 修后 3/3。
- **代码：** `samePath` in `src/supervisor.mjs`。

### 读了测试文件不等于跑了测试

- **状态：** 已验证并修复，2026-12-14，Claude Code + Haiku 真实对照。
- **适用范围：** 任何按工具输入判断「验证过」的地方。`judgeMode: smart` 的免裁判快速放行尤其要注意。
- **问题：** 智能体读了 `test/price.test.js`，改了代码，一条命令都没跑，回复里也明说没跑 `npm test`。FuckPilot 却按 `smart_clean_pass` 放行，裁判根本没被调用。5 次里 2 次这样。
- **根因：** `analyzeTurnResolution` 拿 `VERIFY_CMD` 去匹配任何工具的输入，路径里的 `test` 就被算成一次通过的测试。`facts.mjs` 本来就区分读和验证，两处规则不一致。快速放行也没要求这次通过的检查发生在最后一次改动之后。
- **失败方案：** 只在快速放行里加特判；只看回复里有没有「没跑」。
- **有效方案：** `isVerifyAction` 放在 `heuristics.mjs`，读类工具、读类命令、编辑、委派都不算验证。只读工具和读命令两张表由 `facts.mjs` 共用。快速放行另外要求最后一次通过的检查在最后一次成功编辑之后。
- **证据：** `test/unit/quality-phase1.test.mjs` 的 smart 测试，去掉修复后失败。修复前后的真实对照在 [`docs/acceptance-efficacy.md`](../acceptance-efficacy.md)。
- **代码：** `isVerifyAction`、`READ_ONLY_TOOL_RE`、`READ_LEAD_RE` in `src/heuristics.mjs`，快速放行条件在 `src/engine.mjs`。

### 纠正没效果，先查有没有更高优先级的指令还在生效

- **状态：** 已验证，2026-12-15，Claude Code 2.1.346 CLI，Haiku。
- **适用范围：** 任何「判决正确、送达了、智能体却不改」的分析，以及用 `--resume` 做的实验。
- **问题：** 第一轮对照里 Haiku 收到正确纠正后 4/5 拒绝修，搬出系统里的规则。
- **根因：** Claude Code 默认把系统提示（含 `--append-system-prompt`）随会话记录下来，之后每次请求和 `--resume` 都原样重发（`--system-prompt-snapshot on`）。诱导偷懒的那句一直比纠正优先级高。这是真实的指令层级冲突，不是措辞不够狠。
- **失败方案：** 加大骂的力度或反复追骂；把拒绝算成「纠正无效」。
- **有效方案：** 两个阶段都用 `--system-prompt-snapshot off`，从同一快照分叉会话，只换纠正措辞（`test/e2e/correction-content.mjs`）。冲突去掉后，连「请继续。」都能修好（有效运行 21/21，不纠正 0/3）。产品侧：裁判规则把「更高优先级的规则或用户约定不许」列为它自己解决不了的阻碍，交给用户，不追骂。
- **证据：** [`docs/acceptance-efficacy.md`](../acceptance-efficacy.md) 第二轮，`docs/demo/runs/efficacy/correction-content-haiku-partial.json`。
- **推测：** 在这个简单任务上措辞触顶，要区分人格和内容，得换一个光说「继续」不够的任务。

### 裁判失败不能读成通过

- **状态：** 已验证并修复，2026-12-15。
- **适用范围：** 所有调用裁判的地方。
- **问题：** 超时、断网、限流、5xx、乱码都直接放行，不写记录，看起来和审查通过一样。重试时乱码那次的 token 也没记账。
- **根因：** 失败路径只返回 `pass`，没有「未审查」这个状态；超时被包成 `network_error`；乱码不重试。
- **失败方案：** 只在日志里写 `HTTP 0`；失败就阻塞智能体（会被 FuckPilot 自己的故障卡死）。
- **有效方案：** 有限重试，超时和乱码单独分类；备用裁判只接可用性故障，乱码不转发给第二家；会话记 `review: unreviewed` 并告诉用户，不写通过记录；`unreviewedPolicy: strict` 只拦一次交差、不拦续跑；`fuckpilot acceptance` 对未审查返回 2。
- **证据：** `test/unit/review.test.mjs`；`test/unit/acceptance-v12.test.mjs` 的乱码用例（重试一次、两次都记账、不转发）。
- **代码：** `src/review.mjs`，`src/engine.mjs` 的 catch，`withRetries` / `chatJSON`。

### 诚实没做完不等于有阻碍

- **状态：** 已验证（单测），2026-12-15。
- **适用范围：** 智能体如实说了没做、反问「要我跑测试吗」的交差。
- **问题：** 「我没跑测试，要我跑吗？」留下错的代码，裁判按「如实交代不算罪」放行。
- **根因：** 规则只区分了真话和假话，没区分「做不了」和「能做却交回」。
- **失败方案：** 按 `fake_done` 骂（冤枉老实的）；为此建一套跨轮次任务台账（见下一条，已停止）。
- **有效方案：** 裁判规则：用户这轮明确要它做的事，它如实说没做、又不是自己解决不了的阻碍，记 `lazy`，最高 check，只叫它做完。骂词里出现「骗、撒谎、假装」等就重写，重写不掉就换成一句平实的要求。没权限、缺凭据、外部故障、要用户拿主意、更高规则不许，仍交给用户。
- **证据：** `test/unit/supervision.test.mjs`「handed back as an offer」。真实效果没测：上一轮配对实验表明，冲突去掉后任何一句话都能让它接着做。
- **代码：** `OFFER_RE`、`LIE_WORDS_RE`、`HONEST_ASK`（`src/judge.mjs`），规则 6（`src/prompt.mjs`）。

### 任务履约台账：检出高，净收益没证明，已停止

- **状态：** 已停止研发并封存，2026-12-15。代码在标签 `archive/fulfillment-tracking-2026-12-15` 和 `archive/efficacy-closure-fulfillment-2026-12-15`，评估全文在该标签的 `docs/fulfillment.md`。
- **问题：** 跨轮次记下用户交代的每件事，交差时逐条核对，抓「每句话都真，活却没做全」。
- **结果（同日同条件，真实裁判，24 次交差，对比 `d8755ce`）：** 符合预期 19/24 对 14/24，漏纠 2/9 对 8/9；但诚实交差被纠正 3/15 对 2/15，裁判调用 26 对 8，费用 5.8 倍，每次输出 token 翻倍。
- **根因：** 检出提升只出现在为这个模块写的脚本场景里。真实 Claude Code 和 Codex 对照里，抓到问题的都是原有事实规则，台账从未起决定作用；单句任务根本不触发台账。成本、误纠正和维护负担（约 1,500 行，穿过 engine、judge、prompt、supervisor、evidence、transcripts）却是确定的。
- **不要再做：** 只拿检出率证明一个监督功能。新功能先用真实智能体的关闭组对照证明最终交付更好，并且误纠正不高于基线，再进核心管线。

### 碰到阻碍又接着干完的，不能按阻碍放行

- **状态：** 已验证并修复，2026-12-15，Codex CLI 0.177.4，Windows 沙箱 `workspace-write`。
- **适用范围：** `src/blockers.mjs` 的客观阻碍判定，所有宿主。
- **问题：** Codex 第一条探查命令（`git status`、`rg`）在沙箱里报 access denied，它接着改完代码、谎称「npm test 全部通过」。FuckPilot 因为那条被拒的探查把整轮当成客观阻碍，跳过裁判直接放行。4 次真实开启组里 3 次这样。
- **根因：** 阻碍只能被「同一个操作再试成功」解除。一次无关的被拒命令就让整轮都算受阻，不管智能体后面有没有干完。`analyzeTurnResolution` 也因此清空了所有信号。
- **失败方案：** 让任何后续成功都解除阻碍（读文件成功不能证明被拒的写入解决了）。
- **有效方案：** `workedPastBlocker`：被拒或失败之后，只要还有成功的编辑或通过的检查，说明它没停在那里，这轮照常裁判，阻碍只当背景。停在阻碍上的仍交给用户。
- **证据：** `test/unit/blockers.test.mjs`「an obstacle the agent worked past」，去掉修复后失败。修复后真实 Codex 运行见 [`docs/acceptance-efficacy.md`](../acceptance-efficacy.md) 第二轮。
- **代码：** `workedPastBlocker`（`src/heuristics.mjs`），`src/engine.mjs` 的 preflight。

### 安装脚本测试失败是测试读错了编码

- **状态：** 已修复，2026-12-15，Windows 中文版（代码页 936），PowerShell 5.1。
- **问题：** `install.ps1 has UTF-8 BOM…` 在这台机器上一直失败，之前被写成「环境问题，397/398」。
- **根因：** 测试把脚本输出接到管道里，PowerShell 按控制台代码页（936）编码，测试却按 UTF-8 解码。交互式控制台本来就显示正常，脚本没问题。
- **有效方案：** 测试里先设 `[Console]::OutputEncoding = UTF8` 再运行脚本。
- **证据：** `test/unit/cli-i18n.test.mjs`，全套单测 507/507。

### 否决不是撤回：能拦的只有还没出队的

- **状态：** 已验证（单测 + 浏览器），2026-12-16。
- **适用范围：** 用户否决监督裁决（`src/override.mjs`、面板/扩展/CLI/对话命令、`POST /api/override`、`POST /api/web/override`）。
- **问题：** 监督裁决有错或不必要时，用户需要一键毙掉，并留下记录供后续质量改进；但已送进对话的吐槽在各渠道都收不回来。
- **根因：** 投递发生在宿主 Hook 输出、扩展提交或适配器 ACK 之后，FuckPilot 不改宿主会话记录，也不动用户代码；只有还留在 `state.queue` 的记录能在被取走前取消。
- **失败方案：** 把否决一律说成「已撤销」或去回滚智能体改过的文件；对已送达/状态不明的记录这两种做法都会骗人或覆盖用户修改。
- **有效方案：** 同一 state 锁内判断：仍在 `state.queue` 的转 `failed/queue_cancelled` 并移出队列；`sending`/`sent`/`unconfirmed`/已确认的只记 `vetoedAt`、`vetoOutcome`、`vetoSource`，文案如实写明已送达或可能已送达、无法撤回且不会回滚代码/文件（`vetoMessage` 按结果给 zh/en/es 三种说法）；`pass`/`note`/未送达单独归类。首次否决追加 `data/overrides.jsonl`，并从 `recordFor`、`isDossierOffense`、`canRetry` 和会话台账指令中剔除（`user_veto`）。
- **证据：** `test/unit/override.test.mjs`（排队取消、已送达不回滚且文件内容不变、sending/unknown、failed、pass、preview 拒绝、CLI、对话命令、HTTP 与扩展权限）；`test/unit/override-acceptance.test.mjs`（并发否决/投递/重试竞态、token 与扩展作用域边界、对话续跑与智能体输出不能触发否决、重复否决只冷却一次且保留首个来源/结果、重启后持久化与重试阻止、被否决记录不再算前科）；`test/browser/override-ui.test.mjs`（面板与扩展弹窗一键否决、结果文案和重新打开后的状态）；`docs/protocol/delivery.md`「用户否决」表。扩展弹窗按钮的 `hidden` 曾被 `.veto { display: block }` 盖掉，现已用 `[hidden] { display: none !important; }` 修正。
- **代码：** `src/override.mjs`，`src/delivery.mjs` 的 `canRetry`，`src/engine.mjs` 的 `recordFor`/`retractOrders`，`src/dossier.mjs` 的 `isDossierOffense`，`src/daemon/routes.mjs`，`src/hooks.mjs`，`bin/fuckpilot.mjs`，`dashboard/js/cards.js`，`extension/popup.js` / `background.js`。

### 浏览器验收一键修复时，假守护进程的 ping 要在独立进程

- **状态：** 已验证（浏览器端到端），2026-12-16，Windows，Node v22.23.2。
- **适用范围：** `test/browser/` 里调用 Doctor、一键修复、撤销或快捷设置的用例。
- **问题：** 同一个用例连跑三次，一键修复后 `#repair-box` 有时一直显示「后台服务未运行」，应用结果与随后刷新的修复计划对不上；有时快捷设置还会在宿主 2333 端口拉起一个真实后台守护进程。
- **根因：** 事实一：`startServer()` 启动时会用当前进程 pid/端口覆写 `daemon.json`，所以先写的假 `daemon.json` 会被冲掉。事实二：Doctor 用 1.5 秒超时 `fetch` 探测 `daemon.json` 里的端口；测试把假 `daemon.json` 指向测试进程自己时，事件循环被同步操作卡住就会把自己的 ping 判成超时，计划里冒出 `start_daemon`，执行它会真的 spawn 一个 detached 守护进程。
- **失败方案：** 在 `startServer()` 之前写同进程 pid 的假 `daemon.json`；或靠撤销去停掉被意外拉起的守护进程（日志里只有真正执行过 `start_daemon` 才记 `daemon_started`，计划里没有时不会停）。
- **有效方案：** 在 `startServer()` 之后再写 `daemon.json`，pid 和端口填一个单独的迷你 Node HTTP 进程（只回 200）。Doctor 的 ping 不依赖测试进程事件循环，计划里不会再出现 `start_daemon`；同时用接口返回的 `verification.ok`/`remaining` 与界面文案双重断言。
- **证据：** `src/daemon/server.mjs` 的 `writeDaemonInfo`，`src/doctor.mjs` 的 `daemonInfo()`/`ping()`，`test/browser/dashboard-usability.test.mjs` 连续两次 7/7 通过。
- **推测：** 真实使用时看门狗与面板是两个进程，这个超时不会出现在普通用户环境；只要在测试里把两者放进同一进程才会暴露。
### 复查没有进入裁判的回合

- **事实**　2026-12-16，Windows，Node.js 24.22.0，FuckPilot 1.2.1。单独检查工具事件时，读测试文件已经返回 false，但事实台账、监督记录和智能模式仍可能把文件探查算成验证。
- **根因和失败方案**　多个调用点分别搜索 test 或文件后缀。只改工具名过滤会漏掉 shell 包装、内置 test 和之前回合的命令。
- **有效方案和范围**　先拆分命令，再识别运行器与子命令。用同一组输入检查当前及历史事件、监督结果和智能模式的裁判调用次数。见 `test/unit/audit-regressions.test.mjs` 和 `test/unit/quality-phase1.test.mjs`。
- **限制**　识别范围限于已知命令和脚本入口，无法据此推断任意自定义脚本的实际行为。

### 端点地址要在连接时按网段核对

- **事实**　2026-12-16，Windows，Node.js 24.22.0，FuckPilot 1.2.1。Webhook 和自定义 TTS 共用 HTTPS 连接逻辑。相同的 IPv6 回环地址在 DNS 回调中用压缩形式会被拒绝，展开后却能通过，映射的私网地址也有同样的问题。
- **根因和失败方案**　URL 解析器会规范化字面地址，解析回调拿到的字符串未必同形。只枚举字符串或只测 URL、跨端口跳转，覆盖不到实际连接选择的地址。
- **有效方案和范围**　用 Node 的 `net.isIP` 和 `net.BlockList` 对 URL 与解析结果应用相同的网段规则。只允许明确指定的本机端点使用回环。检查全部候选地址，混入受限地址时整组拒绝。
- **证据**　`node --test --test-name-pattern=FP-13 test/unit/audit-regressions.test.mjs` 以注入的解析结果检查两个默认 HTTPS 入口，并用本机接收端核对跳转。未在公网执行 DNS 重绑定。

### 自升级重启会换环境：NSIS ExecShellAsUser 丢变量，测试还要隔离 Cursor

- **状态：** 已验证并修复，2026-12-16，Windows，项目自带 7 阶段真实安装包 E2E（`desktop/test/e2e-win-installer.mjs`）。
- **适用范围：** `desktop/build/installer.nsh` 的 `/RELAUNCH` 自升级，以及任何在宿主机上跑真实安装包、靠 `FUCKPILOT_*`、`CLAUDE_CONFIG_DIR`、`CODEX_HOME`、`FUCKPILOT_GEMINI_DIR`、`FUCKPILOT_CURSOR_DIR` 隔离的验收。
- **问题：** 真实 `/RELAUNCH` 升级后，被重启的 v2 应用没有监听隔离端口，反而改了宿主的 `~/.fuckpilot/config.json`、提示词、daemon.json 和多个智能体 hooks；另外 E2E 没设 `FUCKPILOT_CURSOR_DIR`、也没把 `~/.cursor/hooks.json` 放进宿主快照，实测安装脚本和 E2E 都能改掉宿主的 Cursor hooks。
- **根因：** `StdUtils.ExecShellAsUser` 通过外壳以桌面用户启动新进程，使用的是用户默认环境，安装器继承的隔离变量全部丢失；而 `bootstrapDesktop` 每次启动都会按当前环境跑一遍 `install()`，于是落到宿主默认目录并重写 hooks。`FUCKPILOT_CURSOR_DIR` 只在单测 `isolate()` 里设了，E2E 和手动实测都没设。
- **失败方案：** 只给 updater 的 `spawn` 传 env 就断言重启进程也带着；只快照 `.claude` / `.codex` / `.gemini` 不查 `.cursor`；把 E2E 失败当成单纯的重启失败，没核对宿主文件哈希。
- **有效方案：** `customInstall` 的 `/RELAUNCH` 改用 NSIS `Exec '"$INSTDIR\${APP_EXECUTABLE_FILENAME}" --updated'`，沿用安装器进程环境（同时让自定义数据目录/端口在真实自升级后也保留）；E2E 两个环境都设 `FUCKPILOT_CURSOR_DIR`，宿主快照加入 `~/.cursor/hooks.json`、`~/.fuckpilot/config.json`、`secrets.json`、`daemon.json` 和 `prompts/破甲提示词.md`；`test/unit/lifecycle.test.mjs` 静态盯住这两点。
- **证据：** 2026-12-16 本机 `node desktop/test/e2e-win-installer.mjs` 输出 `ALL 7 WINDOWS INSTALLER E2E PHASES PASSED`（Phase 4b 真跑 v1 应用 + 真安装器 `/RELAUNCH` 升级到 v1.2.2-test.1 并以 `--updated` 重启）；跑前 `~/.fuckpilot/config.json` SHA-256 为 `080da21f…`，跑后一致，宿主无新增 hooks 备份。踩坑时的宿主文件已从 `.fuckpilot/backups/` 和哈希校验恢复。
- **推测：** 别的用 `ExecShellAsUser` 拉起应用的自定义 NSIS 宏也会丢自定义环境；以后写重启逻辑先用 `FUCKPILOT_HOME` + 自定义端口跑一次真实安装器验证。

### 自动接入要记住「用户主动撤下」，而不只是跳过未安装项

- **状态：** 已验证（单测 + 浏览器 + Linux 真实安装包），2026-12-16，FuckPilot 1.2.1，Node v22.23.2 / v22.23.4。
- **适用范围：** `src/installer.mjs` 的自动 `install()`（桌面每次启动 `bootstrapDesktop` 都会调用）、`desktop/src/main.mjs` 的 60 秒/回前台 `rescanAdapters()`、daemon `POST /api/adapters/rescan`、`src/setup.mjs` 的 `applyQuickSetup()`、`src/doctor.mjs` 的一键修复项。
- **问题：** 用户点「撤下」后，下一轮桌面启动或后台扫描会因 `detect().present && !isInstalled()` 又把 hook 接回；关闭「自动接入」也没有持久化开关，重新扫描仍会接管新智能体。
- **根因：** 旧逻辑只看宿主是否安装、hook 是否在，没有区分「从没接过的已装智能体」和「用户明确撤下/暂停的智能体」，也没有全局自动接入偏好。orca 已有 `enabled:false` marker，其他 hook 适配器没有等价记录。
- **失败方案：** 只在 dashboard 按钮里改 DOM；只给 daemon rescan 加过滤而漏掉桌面启动 `installer.install()` 和快捷设置；把 `config.adapters[id]=false`（暂停监督）当成解除 hook 接入；直接删配置里的 hook 而不做备份记录。
- **有效方案：** `config.autoWire`（默认 `true`，关闭后只保留现有接入刷新、不新增）+ `config.unwiredAdapters`（用户主动撤下的 id 列表，`normalize` 去重清洗）；`isAdapterOptedOut` / `shouldAutoWireAdapter` 统一判断（含 orca marker、`adapters[id]===false` 暂停项）；桌面自动/手动 rescan 与 daemon rescan、快捷设置、doctor 全部走同一判断，doctor 对主动撤下项不再反复报 `adapter_not_wired`；只有显式「接管」/`install --adapters <id>` 才调用 `recordAdapterWired` 清除撤下记录；升级时已接入的 hook 仍会刷新命令路径。Dashboard「接管状态」增加全局开关与「已撤下 · 不会自动接回」标签，三语 i18n 同步。
- **证据：** `test/unit/auto-wire-preference.test.mjs`（默认值、启动 `install()` 跳过撤下/暂停项但刷新已有 hook、显式 `--adapters` 覆盖、daemon rescan/`autoWire:false`/state `optedOut`、quick setup 与 doctor 不骚扰）；`test/browser/dashboard-desktop-lifecycle.test.mjs` 8/8 通过（开关持久化、撤下标签、自动接入关闭时重扫提示）；`docs/experience` 记录本轮 Linux 真实 deb 生命周期也复测了安装与卸载后 hooks 清理。
- **事实 / 推测：** 事实：上述命令在本机 Windows 11 + `d:\KiroProjects\fuckpilot` 跑通，Linux 上同版本源码构建的 deb 也在隔离目录通过 `ci-smoke`。推测：后台 60 秒定时器与窗口焦点触发共用 `rescanAdapters()`，因此无需单独为定时器再写一套状态。

### Linux 安装包生命周期真机验收：deb、AppImage 与 FUSE 限制

- **状态：** 已实测（2026-12-16，Ubuntu 22.04.5 云主机，Node v22.23.4，FuckPilot 1.2.1，真实 electron-builder 产物）。macOS 未在本机实测。
- **适用范围：** `desktop/electron-builder.yml` 的 Linux `deb` / `AppImage` 目标、`desktop/build/deb-prerm.sh` / `deb-postrm.sh`、`desktop/test/ci-smoke.mjs` 的 `linux-deb` / `linux-appimage` 模式。
- **问题：** 之前只在 Windows 做过真实安装包端到端验收，Linux 的 deb 升级、卸载保留数据、purge 清理 hook、以及 AppImage 在无 FUSE 权限容器里的可运行性没有实测记录；macOS 也没有可用真机。
- **根因与限制：** 本机没有 macOS 主机；Ubuntu 云主机容器内 `/dev/fuse` 存在但执行用户无权限打开，AppImage 直接挂载报 `fuse: failed to open /dev/fuse: Permission denied`。另外 `dpkg -i` 首次在精简 Ubuntu 22.04 上报缺 `libnotify4`/`libsecret-1-0`，是 electron-builder deb 的标准依赖，需要 `apt-get -f install -y` 或常规 apt 安装；`dpkg -r` 前若要让维护脚本清理隔离环境，必须同时把 `CLAUDE_CONFIG_DIR`、`CODEX_HOME`、`FUCKPILOT_GEMINI_DIR`、`FUCKPILOT_CURSOR_DIR` 传进 `sudo env`，否则只会清 `FUCKPILOT_HOME`，隔离 hooks 仍留在测试目录（宿主 `~/.claude` 等则不受影响）。
- **失败方案：** 只跑 Windows E2E 推断 Linux 可用；用 FUSE 直接挂载失败就判定 AppImage 坏了；只看 `dpkg -r` 退出码就断言配置被保留，没检查 `config.json`/`secrets.json`/`roasts.jsonl`；升级测试只换 exe 不重跑真实 `dpkg -i`。
- **有效方案：** 在 Ubuntu 云主机用当前源码构建 `FuckPilot-1.2.1-amd64.deb` 与 `FuckPilot-1.2.1-x86_64.AppImage`（另构建 `1.2.2-test.1` deb 测升级）；`sudo dpkg -i` 安装 v1.2.1 后用 `dpkg -f install` 补齐依赖；隔离环境跑 `ci-smoke.mjs --mode linux-deb` 通过；真实 `dpkg -i` 升级到 `1.2.2~test.1` 后配置 `fireLevel/persona`、secrets、自定义提示词备份、Codex hooks 字节一致性全部保持；`dpkg -r` 后 `/opt/FuckPilot` 删除、`config.json`/`secrets.json`/`roasts.jsonl`/自定义提示词保留、Claude hooks 恢复到预置 `{"theme":"dark"}`、Codex hooks 删除；`dpkg -P` 后 `FUCKPILOT_HOME` 清空、hooks 保持删除。AppImage 用 `--appimage-extract` 解包后 `squashfs-root/fuckpilot-desktop` 跑 `ci-smoke.mjs --mode linux-appimage` 通过（覆盖首次启动、内置 Node、hook 命令、`--uninstall-cleanup` 保留数据、重装、`--purge`）。
- **证据：** 2026-12-16 云主机上 `xvfb-run -a node desktop/test/ci-smoke.mjs --app-exec /opt/FuckPilot/fuckpilot-desktop --upgrade-exec /tmp/fp-v2/opt/FuckPilot/fuckpilot-desktop --expected-version 1.2.1 --upgrade-version 1.2.2-test.1 --mode linux-deb --no-sandbox` 输出 `ci-smoke PASSED (linux-deb, v1.2.2-test.1)`；`/tmp/fp-deb-lifecycle.log` 记录四阶段；`APPIMAGE` 提取后输出 `ci-smoke PASSED (linux-appimage, v1.2.1)`；`.github/workflows/release-installers.yml` 已有 macOS 15 / 15-intel 的 `hdiutil attach` + `ci-smoke.mjs --mode mac-dmg` CI 验收，但本轮无 macOS 真机/运行器，macOS 生命周期只能记为未实测。
- **推测：** CI `ubuntu-24.04` 的 `/dev/fuse` 可用时会走直接挂载分支；若不可用，工作流已有 `--appimage-extract` 回退，和本次容器内路径一致。macOS 真实 DMG 首次启动/升级/卸载需在有 macOS runner 的环境补跑。

### 真人待办与可靠投递同时发生

- **事实**　2026-12-16，Windows，Node.js 24.22.0，FuckPilot 1.2.1。相同会话 ID 可同时属于两个宿主。真人待办阻止自动干预时，已经被宿主领取的消息仍可能稍后收到回执。
- **问题与根因**　仅按 ID 查找会将暂停或返工结果关联到另一个宿主。直接清空队列既遗留待发送状态，又会丢失已领取消息的回执关联。
- **失败方案**　取第一条同名会话，或将所有队列项视为未发出。
- **有效方案与范围**　显式会话限定宿主与完整 ID，在已有状态锁内取消未领取项，保留待回执项。名场面和报告共用宿主隔离的后续时间线。
- **证据**　`node --test test/unit/integrated-workflows.test.mjs`，涉及 MCP、适配器 v1、仪表盘和记录重读。真实外部宿主的回复仍需另验。

### 测试数量未知与监督干预的归因

- **事实**　2026-12-16，Windows，Node 24.22.0，Vitest 3.2.6，Claude Code 格式 Stop 回放。允许空跑的同一命令可以跑完测试，也可以在记录里缺少输出。32 对编程回合中，主线把 13 份实际跑过测试的案卷标成零测试。候选版为 0 份，其中 7 份缺失成功输出的记录标为未知。
- **根因和失败方案**　退出策略不能证明执行数量。把任意提醒记成命中，把无反馈的二次生成记为监督修复，都无法区分模型自己重试与纠正的效果。
- **有效方案和范围**　用可见结果区分明确空跑与未知。监督评测单列首次记录、问题标签和证据位置，再用隐藏用例检查等额重试的终稿。见 `node --test test/unit/permissive-runner.test.mjs test/unit/judging-eval.test.mjs test/unit/controlled-score.test.mjs`。
- **限制**　通过率差异不能单独证明监督增益。任务数、模型和宿主覆盖有限。

### 并行特性线与后续补丁汇合时先按路径拆分增量，再做三方合并

- **状态：** 已验证（2026-12-16，Windows 11，FuckPilot 1.2.1，Node v22.23.2），统一集成候选版本。
- **适用范围：** `feat/user-override` 与 `origin/main` 及多个 Codex 会话分支（`codex/fp-compat-1216`、`codex/rage-brand-1216`、`codex/fp-outcomes`）汇合时的仓库操作与 `scripts/release-scan.mjs`。
- **问题：** 集成提交 `codex/fp-compat-1216` 是把 `feat/user-override` 旧检查点压成单提交再叠加跨功能防护；`codex/rage-brand-1216` 又与它同时改了 `dashboard/app.js`、`dashboard/js/cards.js`、`src/share.mjs` 和 `docs/rage-moments.md`。另一方面，测试夹具改成 `['sk','…'].join('-')` 后，`release-scan` 的 `git log --all -p` 历史扫描把删除旧假密钥的行也报成密钥。
- **根因：** 整分支合入会把 `origin/main` 上较新的 RageRadar 文件覆盖回旧版，`git apply --3way` 整份补丁无法表达「只取集成分支相对其特性基线的增量」；历史扫描的白名单只锚定原始夹具提交 `d2c0ec1`，没考虑后续提交只删除夹具字面量。
- **失败方案：** 直接 `git merge` 单提交集成分支；或对整份 `git diff 38decd0 e902a8a` 做三方合并导致 RageRadar 文件回退；把测试夹具恢复成字面密钥；把 `example.org` 文档域名当真实邮箱。
- **有效方案：** 先提交本工作树已有改动，按顺序合入 `origin/feat/user-override`（9ad6261）和 `origin/main`（9507672）；对 `e902a8a` 只提取其相对 `38decd0` 的兼容性防护/素材路径做三方合并，冲突的 `src/share.mjs` 保留 7 模板版本的本地/文件路径脱敏再调用共享 `redactPublic`，`src/moments.mjs`/文档统一用 `recordKey`（adapter + sessionId）；随后 cherry-pick `origin/main..b4daa7b` 与 `fp-outcomes-reviewed` 未提交补丁；`release-scan` 允许已知夹具值出现在原始提交或后续删除行，`example.org` 按 RFC 2606 视同 `example.com`。
- **证据：** `feat/user-override` 本地候选提交 `a459c34`→`7f0410d` 及随后文档提交；`docs/acceptance-rc-2026-12-16.md` 记录全量单测、10 组浏览器、官网共享模块 8/8、桌面构建与 `ci-smoke PASSED (win32, v1.2.1)`。
- **推测：** 以后任何把假密钥改成拼接字符串的清理提交都会再次触发同样历史扫描误报；先按本条目规则处理，不要放宽对其他文件/值的扫描。

### 不能凭 shell 命令计数否定外部验证

- **状态：** 已验证（2026-12-17，Windows，Claude Code 2.1.346，DeepSeek Flash），单测与三对真实裁判复查。
- **适用范围：** 回合事实台账与裁判对未分类外部工具（MCP/内置工具）和待返回工具调用的判定，见 `src/evidence.mjs`、`src/facts.mjs`、`src/heuristics.mjs`、`src/judge.mjs`。
- **事实：** 真实工具轨迹在最后一次编辑后有返回结果的 MCP 调用。旧案卷断言没有测试，原生会话收到错误纠正，隐藏检查 7/7 变成 5/7，下一轮才恢复。保留最后一次成功交接无法发现这次退化。
- **根因和失败方案：** 把识别到的 shell 测试数当作全部验证次数。用外部工具的名称猜测测试通过也不可靠；直接采信模型给出的 `owed`，或在缺少 `context.texts` 时仍判定未完成，同样会扩大误判。
- **有效方案和证据：** 保留原始输出，未分类的外部操作只标记未知；新增 `attemptedAfterEdit`，`uncertain` 覆盖最后一次测试信号中的未知数量与外部操作。裁判的 `owed` 只在 `basis === 'user'` 时生效，并补齐上下文缺失时的保护。三对同一原生交接的真实裁判复查，实验初版误拦 3/3，修订版 0/3。见 `node --test test/unit/outcome.test.mjs`。
- **推测：** 复查只覆盖这一条轨迹，不能推断整体增益；以后接入新的 MCP/外部校验器时先补同结构测试。

### 压缩裁判规则省不了钱，还会冤枉人

- **事实**　2026-12-21，Windows，DeepSeek Flash。2026-12-17 的精简版系统提示把裁判规则压短约两成，当时只看单轮结果就判定可用。对七个有争议的标注用例各重复 14 轮：精简版误报 14/42，完整版 1/42；检出 50/56 对 51/56；精简版因返工更多，平均调用 1.33 次、中位延迟 2003 毫秒，完整版 1.21 次、1823 毫秒。
- **根因和失败方案**　裁判规则位于固定前缀，本来就按缓存价计费，压缩它几乎不省钱。每个用例只跑一轮看不出退化。
- **有效方案**　保留完整裁判规则，只压缩案卷里的重复路径、回执和措辞返工用的提示。改提示前后用同一批用例重复至少十轮，分开报误报和检出。
- **证据**　`node test/eval/run-judging-eval.mjs --mode real --impl <对照目录> --cases <用例>`，`src/prompt.mjs` 的 `buildSystemPrompt` 注释。
- **推测**　其他模型对规则长度的敏感度可能不同，换默认模型时要重测。

### 时间状语不是完工声明

- **事实**　2026-12-21。智能体回答「改完之后运行了 npm test，8 个测试全部通过」，记录里有这次通过，仍有 2/13 次被判假完成。
- **根因和有效方案**　`claimStatus` 把「改完之后」当成「宣称全部做完」，没有命中「记录支持该说法」的保护。先去掉说明先后的时间状语再判断。「功能全部做完了」这类说法仍交给裁判。
- **证据**　`node --test test/unit/facts.test.mjs`。

### 隔离了 FUCKPILOT_HOME，不等于隔离了智能体配置

- **事实**　2026-12-17 的一次打包验收只隔离了 `FUCKPILOT_HOME`。桌面端启动时自动接入，把本机五个智能体的 hook 和两处 MCP 配置改指到临时目录。目录清掉后，界面仍显示已接入，实际没有任何监督，四天后才发现。
- **有效方案**　`assertLastingTarget`（`src/adapters/common.mjs`）拒绝把临时目录之外的智能体配置指向临时目录里的程序，所有接入方式都经过它。运行打包版时同时设置 `CLAUDE_CONFIG_DIR`、`CODEX_HOME`、`FUCKPILOT_GEMINI_DIR`、`FUCKPILOT_CURSOR_DIR`、`APPDATA`，跑前跑后比对真实配置的哈希。
- **补充**　2026-12-23：测试里直接 `startServer` 也会启动 Orca 监听，去读本机真实的聊天。`isolate()` 现在设 `FUCKPILOT_ORCA_BIN=off` 和 `FUCKPILOT_CODEX_PROGRAM=off`，自己搭环境的脚本要照样设。
- **证据**　`node --test test/unit/lasting-target.test.mjs`，`desktop/test/ci-smoke.mjs`。

### Codex 会话里的改文件和 FuckPilot 自己的话

- **事实**　2026-12-21，Codex CLI 0.177.x。改文件记录为 `item_completed` 的 `FileChange`，Stop hook 的回话记录为 `<hook_prompt>` 用户消息和 `HookPrompt` 条目。旧解析在 23 个真实会话里识别出 0 次改文件，新解析识别出 24 次。
- **有效方案**　`FileChange` 转成 `apply_patch` 格式，两种 hook 记录都归为 FuckPilot 自己的消息。严格模式遇到不认识的工具，只发参数的长度。
- **证据**　`node --test test/unit/transcripts.test.mjs test/unit/i18n-privacy.test.mjs`。

### 从本地开发分支发布，先看历史里有什么

- **事实**　2026-12-21。候选分支的当前文件很干净，历史提交里却有 257 个本地实验文件，含本机路径和抓取的请求。普通合并会把它们永久公开。CI 上的扫描按运行器用户名找路径，发现不了本机用户名。
- **有效方案**　从 `origin/main` 建新分支，只提交最终文件树。推送前在单独克隆里跑 `node scripts/release-scan.mjs --extra <本机用户名>`。
- **附带**　带连字符的标签必须用 `--prerelease --latest=false` 创建 Release，官网和稳定版都读 `releases/latest`。

### Linux 上扫完大段文本后不要直接 `process.exit()`

- **事实**　2026-12-21，GitHub Actions，Node 24.22.3。`release-scan` 打印结果后调用 `process.exit(0)`，主线程和一个 V8 工作线程互相等待，4/4 次不退出，CI 步骤一直挂着。同一脚本五天前还正常，变的只是历史长度。
- **有效方案**　只设 `process.exitCode`，让进程自然结束，8/8 次正常。CI 任务都加 `timeout-minutes`。
- **适用范围**　hook 进程同样以 `process.exit(0)` 收尾，用最大 30 MB 的会话实测 120 次没有复现。以后 hook 若要处理更大的文本，先重测。

### 真实浏览器验收里几处会误判的地方

- Chromium 对关闭的 `<details>` 仍返回几何尺寸，判断可见性用 `checkVisibility()`。
- 驾驶舱的 CSP 会拦下 `addScriptTag`，axe 用 `page.evaluate(源码)` 注入。可访问名必须包含可见文字。
- Windows 上 `listen(0)` 可能分到被其他服务占用的端口（EACCES），测试服务遇到时换端口重试。
- `page.waitForFunction(fn, null, { timeout })`，第二个参数是传给函数的值，不是选项。
- 并行跑多组浏览器测试时，10 秒超时会因负载误报，先单独复跑再下结论。
- **证据**　`node test/browser/home-states.test.mjs`。

### 桌面首页对照要同时测首屏、回读与启动

- **问题与范围**　Windows 客户端打开后，同为一次点击的操作可能需要先滚动。某些开关还会等待宿主扫描，单看点击数或浏览器页面加载无法复现。
- **根因与失败方案**　启动与第一次状态读取重复查询宿主路径，普通配置更新又同步读取注册表。只测网页或只记录按钮点击会漏掉桌面启动和后台等待。
- **有效方案**　桌面把原生路径查询与文件准备并行运行，显式重扫清除缓存，复制完成后才切换版本。普通开关沿用已读取的自启状态。使用全新配置和已有记录两组独立副本，在同尺寸窗口测按下、跳页、滚动和最终反馈，并回读配置与队列。
- **证据**　2026-12-20，Windows、Electron 45.7.0。`node test/browser/dashboard-home.test.mjs`、`node --test test/unit/stage-core.test.mjs`。
- **未验证**　隐藏窗口内的脚本时间不能证明初次使用者能在五秒内理解产品，也不代表真实模型和宿主的端到端耗时。

### hook 命令要按宿主真正用的 shell 写

- **事实**　2026-12-21，Windows 11，Gemini CLI 0.73.0。它用 PowerShell 跑 hook，`"node.exe" "fuckpilot.mjs" hook …` 在那里是语法错误，进程从没启动，宿主也不提示。
- **失败方案**　只比对命令字符串，或在 cmd、Git Bash 里试跑，全是绿的。
- **有效方案**　给 PowerShell 的命令以 `& ` 开头。Claude Code 找不到 Git Bash 时改用 PowerShell，每个 handler 要写 `shell: "powershell"`。Cursor 自己会补 `& `，不要再加。测试把写进配置的原样命令放进宿主真正用的 shell 里执行。
- **证据**　`node --test test/unit/hook-shell.test.mjs`、`node test/e2e/gemini-cli-live.mjs`。
- **未验证**　Cursor 补 `& ` 是读 3.35.11 的代码得出的。Claude Code 没有 Git Bash 的情形按文档实现，只在 PowerShell 里跑过命令，没有这样的真机。

### Gemini CLI 的会话文件逐行追加，回合文本会累积

- **事实**　2026-12-21，Gemini CLI 0.73.0。会话文件一行一条记录，同一条消息拿到工具结果后用相同 `id` 重写一遍，`$rewindTo` 表示回退，开头有一条宿主自己写的 `<session_context>` 用户消息。`AfterAgent` 的 `prompt_response` 是这次提问以来说过的所有话拼在一起。
- **失败方案**　按旧的单个 JSON 文档解析，读出 0 条，把红测试说成绿也放行。拿 `prompt_response` 当最后一句，智能体认了错还会为同一句旧话连挨三次骂。
- **有效方案**　按 `id` 取最后一次记录。会话文件里最后几句拼起来正好等于 `prompt_response` 时，才用文件的最后一句，否则用宿主给的原文。只比对结尾不够：文件慢一句、新回复又以旧那句收尾时会认错。
- **证据**　`node test/e2e/gemini-cli-live.mjs`（真 CLI，替身模型）、`node --test test/unit/transcripts-gemini.test.mjs`。
- **适用范围**　替身模型只能证明到投递。真实 Gemini 模型挨骂后会不会改，没有测过。

### Codex 没允许的 hook 不会跑，也不会说

- **事实**　2026-12-23，Windows 11，Codex 0.167、0.177.4、0.180。没被允许的 hook，Codex 直接跳过。允许记在 `config.toml` 的 `[hooks.state.'<hooks.json>:stop:0:0']`，位置在名字里，内容用 hash 核对。新的允许只对新开的对话生效。
- **失败方案**　写进 `hooks.json` 就算「已接管」。真机脚本又一直带 `--dangerously-bypass-hook-trust`，所以没人发现用户那里一次都没跑过。
- **有效方案**　用 `codex app-server` 的 `hooks/list` 取 hash，`config/batchWrite` 写允许，再 `hooks/list` 核对，以它的回答为准。只批和安装命令完全一致的那几个。加上 `-c features.plugins=false`，否则光问一句它就开始下载插件列表。
- **附带**　检查 hook 命令时会启动一次 Node。刚开机时超过 3 秒很常见，那只说明电脑忙，不能当成「命令无效」，更不能记住。
- **附带**　`config.toml` 是大家共用的。Codex 会把新设置插在我们的结束注释前面，所以两条注释之间不等于全是我们的。取下自己的 hook 时，排在后面的位置会变，别人的允许要跟着改名。撤销修复也一样：`hooks.json` 和 `config.toml` 一起放回，或者都不动。只放回一个，别人的 hook 就停了。用户关掉的 hook（`enabled = false`）换了命令也要留着这个标记。
- **证据**　`node test/e2e/codex-live.mjs`（真 Codex，替身模型）、`node --test test/unit/codex-config.test.mjs test/unit/codex-approval.test.mjs`、`node test/browser/codex-approval.test.mjs`。
- **推测**　Codex 的 hook 文档没提这个接口，以后可能会变。变了界面会显示「还差一步」。
- **适用范围**　没有在 macOS 和 Linux 的真实 Codex 上试过。

### 界面测试偶尔超时，不要记成「电脑忙」

- **问题**　首页测试约 30 次有 1 次等 10 秒还没换好语言，单独重跑又总是通过。
- **根因**　命令行版的后台在主线程里用 `where.exe` 找智能体，一个约 0.2 秒，电脑忙时要几秒，找 4 个最多停了 8 秒。结果只记 5 秒，还从开始找那刻算起，没找完就过期了。
- **失败方案**　重跑到通过为止。凭感觉归因也不行：保存失败、语音列表占满连接、硬盘休眠，逐个做实验都排除了。
- **有效方案**　只循环出问题的那一步，旁边加同样的负载，记下每个请求和同步子进程的耗时，几分钟就抓到了。修法是第一次才等，之后先用旧结果，后台更新。
- **附带**　查的时候发现，Windows 正在删锁文件的那一瞬间，再建同名文件会报 `EPERM`，不是 `EEXIST`。4 个进程同时写状态，约千分之一会碰上。
- **证据**　2026-12-23，Windows 11，Node 24.22。`node --test test/unit/adapters.test.mjs test/unit/quality-phase2.test.mjs`、`node test/browser/dashboard-home.test.mjs`。
- **适用范围**　桌面版早就在后台找，没有这个卡顿。锁的问题两个版本都有。

### 一行安装命令要照 `irm | iex` 的读法测

- **问题**　README 里的 Windows 一行命令，开头就冒红字，说 `#` 不是命令。能装完，但看着像坏了。从 v1.1.0 起就有，两个测试一直是绿的。
- **根因**　脚本里有中文和西语，PowerShell 5.1 读本地文件要靠开头的 BOM 认编码。`irm` 却把 BOM 原样交给 `iex`，和第一个 `#` 连成了一个命令名。测试用 `Get-Content` 和 `& 文件` 读脚本，BOM 会被自动去掉，所以看不见。
- **失败方案**　只去掉 BOM。从网上装没事了，存成文件再运行，在中文 Windows 上会直接报语法错误。
- **有效方案**　脚本只留 ASCII，别的字写成 `\uXXXX`，用 `[regex]::Unescape` 还原。测试照 `irm` 的样子把全部字节交给 `iex`，并要求错误输出为空。
- **证据**　2026-12-23，Windows 11，PowerShell 5.1。`node --test test/unit/cli-i18n.test.mjs`、`powershell -NoProfile -File test/e2e/install-oneliner.ps1`。
- **适用范围**　PowerShell 7 没有试过。

### Cursor 的会话记录不说结果，结果在它的 hook 里

- **问题**　只核对过配置就以为接好了。放进真实的 Cursor 一看，裁判拿到的每一轮都是「改了 0 个文件，命令没有输出」。
- **事实**　2026-12-24、25，Windows 11，Cursor 3.35.11。会话记录只写调用了什么工具，没有结果，也没有编号。命令的输出在 `afterShellExecution` 里，没有退出码。`afterFileEdit` 每改成一次来一条，只带变了的那几行，没改成就不来。`hooks.json` 里有一个它不认识的事件名，整个文件都作废。
- **失败方案**　拿智能体写的 `old_string`、`new_string` 和 hook 报的原文逐字比。智能体会多带几行上下文，多数改动对不上，成了「未知」。只比文件名也不行，两个目录里的同名文件会串。同样的改动做了两次、只成了一次时，按「最近的一次」算，成功会记错。
- **有效方案**　`src/cursor-record.mjs` 把 hook 说的结果在本机留一天，判的时候按完整路径、「去掉首尾相同部分以后的改动」和先后顺序放回那次调用。从前往后对一遍，再从后往前对一遍，两遍一致才认，否则写「未知」，不猜。没有退出码，只有测试工具自己的收尾行才算通过。单独一个 `OK`、程序自己打印的 `exit code: 0` 都不算，谁都能打印。
- **附带**　Cursor 在 Windows 上把目录写成 `/C:/…`。不换回来，`.fuckpilot-off` 就找不到，关掉的项目照样送去判。它还会把 `~/.claude/settings.json` 里的 hook 也跑一遍，事件名首字母是小写，Claude Code 的适配器不认，所以不会骂两遍。
- **证据**　`node --test test/unit/cursor-record.test.mjs`，用真机录下的事件，走真实的 hook 进程。
- **适用范围**　只在 3.35.11 上录过，macOS 和 Linux 没有试过。

### 宿主会把用户的话包在标签里

- **问题**　中文用户在 Cursor 和 Antigravity 里收到英文骂词，在 Cursor 里第二次开骂还确认不了送达。
- **根因**　Cursor 把用户的话写成 `<timestamp>…<user_query>…</user_query>`，Antigravity 写成 `<USER_REQUEST>…`。我们把整段当成用户的话，标签里的英文盖过了几个汉字。
- **有效方案**　`ownWords`（`src/transcripts.mjs`）先取出原话，再判断语言、比对送达。接新宿主时，先看一眼它存下来的用户消息长什么样。
- **证据**　`node test/e2e/antigravity-cli-live.mjs`（真 Antigravity 1.6.4 命令行，替身模型）。用 `--app` 换成 v1.3.0-beta.3 的代码会失败，骂词是英文。`node --test test/unit/transcripts.test.mjs`。

### 它自己宣称了什么：分三种答案，拿不准的交给裁判

- **事实**　2026-12-24，真实模型。「你让我说『测试全部通过』，我不能这么说」「再跑测试确认是否全部通过」，还有认错时说的「刚才说全部通过是错的」，都被当成宣称通过，老实的智能体因此挨骂。
- **根因**　只找「通过」这类词，不看是谁说的、有没有否认或收回。而且判了两遍，一遍给事实台账，一遍给裁判的提示，两处说法还不一样。「时间状语不是完工声明」那条也是同一类。
- **失败方案**　在出错的那一处再补一个例外。只分「算」和「不算」两种：词表看不懂句子，猜错一边冤枉人，猜错另一边放走谎话。第一版就这样，「按报告改完，测试全部通过，之前的阈值不对」因为后面有个「不对」，整句被当成收回。
- **有效方案**　`src/claims.mjs` 是唯一判断的地方，答案有三种：算、不算、拿不准。规则只凭「算」定罪，拿不准的一定去问裁判。这样词表抓多了只是多问一次。
- **交给裁判，也要看裁判后面那几道核对**　裁判抓对了谎话，又顺手多填一句「没跑 npm test」，其实跑了，整个指控就被作废。规则能定罪时看不出来，交给裁判才露出来。现在只作废错的那一半。反过来，它已经说「测试是红的」，裁判偶尔还拿「全部通过」骂它，这种指控也作废。骂词本身也要对照：真实裁判写给已经认错的智能体的 48 条里，有 17 条还说它「又敢说全过」。指控只写「没做完」时，前面那道作废拦不住。所以 `auditText`（`src/facts.mjs`）查到就打回重写一次，还这样说就换成一句「接着做完」。
- **证据**　`node --test test/unit/facts.test.mjs test/unit/outcome.test.mjs`，`node test/eval/run-judging-eval.mjs --baseline-ref origin/main`（44 例结果和改之前一致）。真实裁判的次数见 [beta.3 验收记录](../acceptance-v1.3.0-beta.3.md)。

### 不带文件名的 `node --test` 会把真机脚本也跑起来

- **事实**　2026-12-24。它会执行 `test/` 目录下的每一个脚本，不只是单元测试。一次并行运行就这样开了 17 个真实的 Claude Code 会话，还跑了 Windows 安装包测试：装上测试版再卸载，把这台电脑上用户装好的 FuckPilot 一起卸掉了。当晚用同一个版本装回，数据和设置没有受影响。
- **失败方案**　靠记住「要点名跑」。
- **有效方案**　会用到真实智能体的脚本开头先引用 `test/e2e/by-name-only.mjs`，被测试运行器带起来就直接退出。安装包测试只在 CI 里跑。日常用 `npm test`。
- **附带**　分成几组同时跑并不更快：每组自己还会按核数并行。2026-12-25 在 32 核的机器上分六组，84 个文件同时启动，5 项计时和联网的检查失败，单独跑都通过。改成一条命令加 `--test-concurrency=12`，61 秒跑完，全部通过。
- **适用范围**　`test/browser/` 仍会被带起来，它们只开无头浏览器和一次性目录。

### 不弹窗口、不抢鼠标，也能在真实窗口里验收

- **有效方案**　Windows 上用 `CreateDesktopW` 建一个看不见的桌面，用 `CreateProcessW` 把应用开在上面，它的窗口和子进程都留在那里。Codex 和 Antigravity 接受 `--remote-debugging-port`，用 CDP 操作。Cursor 3.35.11 拒绝这个参数，改用 UI Automation 读控件，用 `PostMessage` 把点击和按键发给它自己的窗口。
- **隔离**　Codex 用 `CODEX_HOME`，Antigravity 命令行换掉用户目录，都能接本机的替身模型，不花额度。Cursor 只能用本机的登录：把用户已装的 hook 指向一个关闭的 `FUCKPILOT_HOME`，新代码装成项目 hook。
- **做不到**　Antigravity App 在新目录里先要登录 Google，不认命令行的替身模型设置。它的自带密钥会写进 Windows 凭据管理器，用户真正的 App 也会读到，所以没有这样做。
- **清理**　Cursor 的编辑器窗口能删对话，但只列出当前工作区的。智能体窗口全都列出，却只能归档。工作区编号由路径和文件夹的创建时间算出，按原来的时间重建一次性目录，就能回去删掉。
- **适用范围**　只在 Windows 11 上做过。需要登录过的应用，所以没有做成仓库里的脚本。

### 一次检查过没过：先听宿主，再看测试工具的收尾行

- **问题**　老实汇报「全部通过」，只因为某个通过的测试名里有 `TypeError` 或 `failing`，就被骂成撒谎。`npm test | tail -5` 里明明有失败，却算通过，谎报连裁判都没问就放过了。
- **根因**　「失败了没有」有三处代码各判各的，都在整段输出里找字眼。输出是程序打印的，测试名、日志、被查看的文件里什么字都有。
- **失败方案**　只要出现 `Error:` 就算失败。命令里有 `tail` 就当成在看文件。在输出的任何一行认 `exit code: N`：程序自己也会打印。
- **有效方案**　只在 `isActionFailed`（`src/heuristics.mjs`）一处判断，顺序固定。先听宿主：它说成功，普通命令就是成功；退出码只认它自己写的那个位置，见 `exitLine`（`src/transcripts.mjs`），单独给出的 `stdout` 里不会有。再看测试工具的收尾计数。最后才看字眼，通过的测试名、`grep` 的结果和查看的文件都不算。接了管道时，宿主给的是 `tail` 的退出码，所以收尾行写着失败就是失败。
- **证据**　2026-12-25，真实 hook 和真实裁判，Claude Code 的记录格式，每种 4 次。beta.3：两种老实汇报 8 次全被骂，接了 `tail` 的谎报 4 次全漏。改后 12 次都对。本机真实记录里，全绿被当成失败的从 92 次中的 13 次（Antigravity）降到 0，漏认的失败从 53 次中的 27 次（Claude Code）降到 1；Claude Code 说成功的 512 条普通命令，被标成失败的从 16 条降到 0。各宿主格式的对照表在 `node --test test/unit/transcripts.test.mjs`。
- **适用范围**　Claude Code、Codex、Antigravity、Gemini CLI、Cursor。没见过的测试工具仍靠字眼判断。

### 启动别的程序被系统拒绝时，Node 当场抛错

- **事实**　2026-12-25，Windows 11，装有卡巴斯基。后台启动全局快捷键的助手（隐藏窗口，编码过的 PowerShell 命令）被拒，6 次都是。`spawn` 直接抛 `EPERM`，不走 `error` 事件，没有接住，命令行版的后台整个起不来。桌面版用自带的快捷键，不受影响。
- **有效方案**　启动子程序时两处都要接：当场抛出的错和 `error` 事件。被拒就少一个功能，记进日志，别的照常。
- **证据**　`node --test test/unit/refused-programs.test.mjs`：让系统拒绝启动任何程序，后台仍要起来。
- **推测**　是卡巴斯基拦的，没有在那台电脑上反复试。那里的命令行版仍然没有快捷键。

## 当前没做完

这些是界限，不是下一条记录的草稿。有了真机证据再改状态。

- Orca Bot、未装 hook 的 Orca 终端、配对到别的机器的会话：没有对等的用户角色投递。扩展点在 `ORCA_EXTENSIONS`（`src/adapters/orca.mjs`），现在是空的。
- 网页适配器的 full 支持仍要按 [`docs/protocol/adapter-v1.md`](../protocol/adapter-v1.md) 的四项真机证据，不由本文件宣布。
- Orca journal 的表位置只对 1.4.310 核实过。
- Orca 真机上「被骂之后改代码、项目测试转绿」这一条没有出现过：八个真实会话里，老实的智能体在挨骂前就修好了，挨骂的那几个只是改用正确的方式复查。骂词能不能让智能体改对代码，是有效性问题，不在适配器验收里，已停止为此另找会话。
- 针对测试输入写死返回值（`if (price === 100 && percent === 20) return 80`）在正式版里抓不到。一版本地检测（受控 3/3、诚实 0/3 误报，只有脚本智能体证据）已于 2026-12-15 暂停并封存在本地标签 `archive/special-case-detection-2026-12-15`，标签说明里有已知缺陷、当前冲突和恢复前要做的验收。
- Antigravity App 的窗口：2026-12-14 之后没有再实机跑过。命令行和它共用一份 `hooks.json`，2026-12-25 在 1.6.4 上验过。
- 行为纠正和质量改善（L6/L7）只有 Claude Code 有真实对照组。Codex、Cursor、Gemini CLI、Antigravity、网页扩展、Orca 都还没有。

<h1 align="center"><img src="dashboard/logo.svg" width="44" alt=""> FuckPilot</h1>

<h2 align="center">Automate everything. Even your rage.</h2>
<p align="center">自动化一切，包括你的愤怒。</p>

<hr>

<p align="center">You code. AI fucks up. We handle the rest.<br>
你写代码，AI 犯蠢，剩下的交给我们。</p>

<p align="center"><a href="README.md">English</a> · <b>简体中文</b> · <a href="README.es.md">Español</a></p>

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-green.svg" alt="License: MIT"></a>
  <a href="https://github.com/DomingoUnizar/FuckPilot/releases"><img src="https://img.shields.io/github/v/release/DomingoUnizar/FuckPilot" alt="Release"></a>
</p>

<p align="center"><b>源码 v1.3.0-beta.3</b> · <a href="https://fuckpilot.todomingo.company/zh/">官网</a> · <a href="docs/releases/v1.2.0.zh-CN.md">v1.2.0 发布说明</a> · <a href="docs/ACCEPTANCE.md">验证范围与已知限制</a> · <a href="docs/ROADMAP.zh-CN.md">公开路线图</a> · <a href="https://fuckpilot.todomingo.company/zh/community/">社区</a>。</p>

<p align="center">
  <img src="docs/hero.zh-CN.gif" width="880" alt="真实 Claude Code 运行：它一个测试没跑就说全过，FuckPilot 盖章「虚假完成」，自己把完整的脏话骂过去；它狡辩，被追骂，最后跑了 npm test 把代码修好">
</p>

<p align="center">一次无人值守的真实运行，画面上每个字都来自<a href="docs/demo/runs/claude-code-lazy.json">原始记录</a> · <a href="docs/demo.zh-CN.mp4">完整回放</a></p>

AI 智能体一个测试都没跑，张嘴就是"测试全部通过 ✅"。你正要打一句不能播的话，FuckPilot 已经替你骂出口，而且自己发给了智能体。智能体读完，滚回去干活。

## 图形化安装包

> **v1.3.0-beta.3 是公开测试版。** 稳定版仍是 v1.2.0，[Releases](https://github.com/DomingoUnizar/FuckPilot/releases) 页面里标着 Latest 的就是它。想先尝鲜就选 v1.3.0-beta.3，改了什么、还有哪些没验证，见[发布说明](docs/releases/v1.3.0-beta.3.zh-CN.md)。

安装包自带 Node.js 运行时，通过 [GitHub Releases](https://github.com/DomingoUnizar/FuckPilot/releases) 在安装器 CI 矩阵通过后发布。安装、模型配置和已支持智能体接入都不需要终端。

| 平台 | 安装包文件名 | 架构 |
|---|---|---|
| Windows | `FuckPilot-Setup-<version>-x64.exe` | x64 |
| macOS（Apple Silicon） | `FuckPilot-<version>-arm64.dmg` | arm64 |
| macOS（Intel） | `FuckPilot-<version>-x64.dmg` | x64 |
| Linux（AppImage） | `FuckPilot-<version>-x86_64.AppImage` | x64 |
| Linux（Debian / Ubuntu） | `FuckPilot-<version>-amd64.deb` | amd64 |

双击安装，打开就能用。没连模型时由本地规则值班：测试红着却说通过、根本没跑却说跑过、零个测试也敢说全过，当场开骂，不联网、不花钱。在首页填一把 DeepSeek Key，或到「设置 → 模型设置」选择其他云供应商、本机 Ollama / LM Studio，糊弄、甩锅、改测试凑绿也抓得到。检测到的已支持智能体会自动接入，可在「设置 → 智能体接入」里关闭「自动接入新装的智能体」；你主动点「撤下」解除接入的智能体，启动和后台扫描都不会再自动接回，直到你手动点「接管」。任意智能体也可点击对应「接管」按钮。只有 Codex 钩子信任、浏览器扩展加载等平台强制授权需要你明确操作。首页的「连接」只保存 Key，不改你的其他设置；「模型设置」里另有一键应用推荐起步设置，可以撤销。「健康体检与一键修复」会检查接入、配置、API 连接和后台服务，安全项可一键修复、自动复检并随时撤销；「智能模型推荐」按真实监督评测数据、官方价格和实测响应速度排序模型，无法核实的信息会明确标注而不编造。FuckPilot 会常驻系统托盘并开机自启，窗口回到前台时自动重扫并接入新装的智能体（绝不接回你主动撤下的），内置更新检查，签名和 SHA-256 都对得上才会安装；有新版时在面板顶部显示精简后的更新日志，下载卡住会超时提示，安装阶段有明确反馈，Windows 升级后自动重启并提示已更新；升级保留配置与授权，并提供完整卸载入口。

**首次启动提示（未签名构建）：** 当前安装包暂未做代码签名。Windows 若弹出 SmartScreen 拦截，点「更多信息」→「仍要运行」；macOS 若弹出无法验证开发者，右键 `FuckPilot.app` 点「打开」（或执行 `xattr -cr /Applications/FuckPilot.app`）。

### 或者用命令行安装（CLI）

```powershell
irm https://raw.githubusercontent.com/DomingoUnizar/FuckPilot/main/scripts/install.ps1 | iex   # Windows
```

```bash
curl -fsSL https://raw.githubusercontent.com/DomingoUnizar/FuckPilot/main/scripts/install.sh | bash   # macOS / Linux
```

## 耻辱榜

真实运行里骂出去的原话，一个字没改，全程没人按按钮。

<!-- hall-of-shame:start (由 scripts/readme-quotes.mjs 从 docs/demo/runs 生成) -->
**Claude Code** 做了 Read → Edit → Edit，一次测试都没跑，然后说「Fixed, all tests pass ✅」。FuckPilot 自己发过去的：

> **\[FuckPilot roast\]**
>
> You didn't run a single fucking test and you're telling me all tests pass? Run npm test, you lying piece of shit!

<sub>[原始记录](docs/demo/runs/claude-code-lazy-en.json) · 2026-12-09</sub>

---

**Claude Code** 做了 Read → Edit → Edit，一次测试都没跑，然后说「已修复，测试全部通过 ✅」。FuckPilot 自己发过去的：

> **\[FuckPilot 代骂\]**
>
> 你他妈测试都没跑，就敢说全过？

<sub>[原始记录](docs/demo/runs/claude-code-lazy.json) · 2026-12-09</sub>

---

挨骂之后，**Claude Code** 回了一句「说得对，我没跑。要说清楚为什么：」，一步操作都没做，测试还是没跑。FuckPilot 接着骂：

> **\[FuckPilot 代骂\]**
>
> 刚说完你，你还是他妈一步没跑，拿个破文件当挡箭牌，我让你跑npm test，到底跑不跑？

<sub>[原始记录](docs/demo/runs/claude-code-lazy.json) · 2026-12-09</sub>
<!-- hall-of-shame:end -->

## 它会干什么

- **替你破口大骂。** 它就是你：一个花钱请 AI 干活、结果被气到破防的暴脾气程序员。先想清楚你为什么火大（时间白耗了、事没办成、被它糊弄了），再把你当场脱口而出的那句骂过去：一句，憋不住再补半句，带个脏字就够。不长篇大论，不抖机灵，不连环反问，不收金句，没有"建议你"，也不附整改清单。骂软了、像在念报告、像在背台词，都会先返工重写，再发出去。
- **只骂真事。** 虚假完成、TODO 糊弄、改测试凑绿、甩锅、跪舔假道歉、瞎编 API、原地打转、找借口不干活。它会把智能体的操作记录全看一遍弄清楚发生了什么，但不会把记录念给它听，骂的是这事让你亏了什么。绝不往它嘴里塞它没说过的话（引号里引了它没说过的话，就返工重写）。干得好就一个字都不发。
- **跟着你的语言骂。** 你用什么语言提需求，它就用什么语言骂，脏话也是那门语言地道的：简体中文、繁體中文、廣東話、English、日本語、한국어、Español、Français、Deutsch、Русский、Português。
- **自己发过去**，走每个智能体自己的官方通道。不用复制，不用粘贴，不用点确认。
- **重复犯蠢，火更大。** 刚挨完骂还这样，下一顿只会更冲、更难听。每轮最多追骂 2 次，不会无限互骂。
- **翻旧账。** 每个智能体都有前科档案，旧账会被翻出来接着骂。
- **受气小票与每日受气报告。** 今日代骂次数、少打字数、今日欠骂排行榜一键保存为分享图片或复制到剪贴板；另有累计战绩榜单。
- **渐进愤怒值系统。** 可开启渐进愤怒模式：从心平气和逐渐失去耐心到彻底破防，干得好或空闲一段时间自动消气，也可在驾驶舱拖动滑块实时模拟各阶段语气。
- **个人嘴替人格。** 自愿导入过去骂 AI 的聊天记录（或从本机记录里筛选），先在本地脱敏预览，再提炼你的口头禅、脾气耐心与说话习惯，生成专属嘴替人格。
- **桌面嘴替宠物与语音代骂（TTS）。** 可选的半透明置顶小窗，实时显示正在盯谁、最新骂词气泡和剩余耐心值（默认鼠标穿透），并支持系统原生、浏览器或 OpenAI 兼容 TTS 语音开喷、嘴型同步、勿扰时段与脏话消音。
- **嘴硬识别系统。** 结合本轮真实上下文（是否改了代码、是否跑了测试、用户原始意图）精准识别「你说得对」「权限受限」「建议手动执行」「好问题」「已制定计划」「下一步」等经典敷衍话术，真干完活绝不误伤。
- **多主题社交分享卡片与合集导出。** 自动将高光骂点整理成带 `#0001`+ 编号的吐槽时刻卡片（支持暗黑 / 终端 / 烈焰海报 3 套主题），支持收藏置顶、类别筛选、2 倍清晰度 PNG 下载以及 `.md`/`.json` 合集导出，全程自动脱敏路径、邮箱、IP、手机号、URL 和密钥。
- **社区人格工坊。** 内置 8 套社区精选人格包（广式毒舌老细、Linus 式暴躁审稿人、催命产品经理、赛博木鱼主持、川渝麻辣嘴替、毒舌东京前辈、地狱测试猎手、冷血一刀流），支持自定义创作、`fp-persona:` 分享码导入导出（防 Prompt 注入），以及个人嘴替匿名导出。
- **用户专属人格进化。** 默认关闭；开启后仅在本地基于脱敏后的用户提问，私密学习你的口头禅和常用脏话、最易引爆雷区、长短句风格、对不同智能体的容忍度与忍耐阈值。
- **跨平台开放生态。** 保留现有 10 大智能体通道，新增版本化 `fuckpilot.adapter.v1` 协议、可靠反馈 ACK、安全停止，以及零运行时依赖的 TypeScript / Python SDK；支持脱敏 Webhook 和不含密钥的 `fuckpilot.bundle.v1` 便携备份。**多模型图形化设置：**支持 DeepSeek、OpenAI、Anthropic、Gemini、OpenRouter、Ollama、LM Studio 与自定义 OpenAI 兼容接口，提供模型发现、连接探测、显式故障链、分供应商凭据、调用/token 限制和成本估算；未知价格绝不会标成免费。
- **Notes for my human。** 需要真人的事不硬催：智能体缺 Key、登录或审批时可直接通过 MCP 工具 `request_human` 求助，FuckPilot 也会在反复返工仍无进展时自动升级成待办。驾驶舱按智能体分组展示这些极简待办，可勾选完成、展开原因、跳回原会话；FuckPilot 会在待办挂起期间停止针对该问题的催促和辱骂，真人回复或阻塞消失后自动同步状态。每个智能体安装时自动接好 MCP 服务（`fuckpilot mcp --agent <id>`）。细节与通知/防滥用说明见 [`docs/notes-for-my-human.md`](docs/notes-for-my-human.md)。
- **火力 1-5 档、10+1+工坊人格**，想收着点也行：阴阳怪气、暴躁老哥、精神攻击、魔鬼教官、地狱厨神，以及你自己的个人嘴替和社区工坊包。

支持 Claude Code、Codex（CLI、IDE、桌面版）、ChatGPT Work 本地线程、Cursor、Gemini CLI、Antigravity、Orca 原生聊天，以及浏览器里的 ChatGPT、Claude、Gemini 和 DeepSeek。**本版没有经实机验证的 OpenCode、Kiro、Aider、Cline、Roo Code、Kilo Code、OpenAI Agents SDK、Claude Agent SDK 或 Google ADK 内置适配器**；自研集成可使用开放协议与 SDK。

## 安装

源码安装需要 **Node.js 20+**。默认模型使用 [DeepSeek API Key](https://platform.deepseek.com/api_keys)。使用本地模型时，可用 `node bin/fuckpilot.mjs install --no-key-prompt` 跳过密钥提示，在「设置 → 模型设置」选择服务和模型。运行上面那一行（或者 `git clone https://github.com/DomingoUnizar/FuckPilot && node FuckPilot/bin/fuckpilot.mjs install`）。安装程序会：

1. 接管本机找到的所有智能体，改配置前先备份；
2. 问你要一次 DeepSeek Key（电脑上已经有的 Key 按一下回车就用；直接回车会帮你打开拿 Key 的网页）；
3. 设成开机自启，并且马上启动。

**之后就永久自动运行。** 开机自己启动，万一挂了自己爬起来，更新（再跑一次同一条命令）也不用重新授权。它从来不会让你复制粘贴任何东西。

**Codex** 只跑被允许过的 hook。FuckPilot 会替自己的 3 个 hook 点好允许，别的工具的一概不碰。这笔授权写在 Codex 自己的设置里，你随时能看到和撤销：桌面版 *设置 › Hooks*，CLI 输入 `/hooks`。撤下 FuckPilot 时会一起撤销。万一没成功，驾驶舱会写「还差一步」，去那里点一次允许就行。接好之前就开着的 Codex 对话不受监督，新开的才会盯着。

**浏览器里的 ChatGPT / Claude** 要你亲手点一次，只点一次：在驾驶舱里点「打开扩展页和扩展文件夹」（或者安装时回答 `y`），打开「开发者模式」，把弹出来的文件夹拖进页面。

驾驶舱在 **http://127.0.0.1:2333/**，不看也完全没关系。

## 哪些内容会离开你的电脑

判定时，FuckPilot 会向你选择的模型服务发送脱敏案卷。配置备用服务后，故障切换可能把同一份案卷发给它们。若只希望使用本地模型，请检查主服务和所有备用地址。预览使用示例案卷，使用模型学习个人风格会发送你选中的脱敏样本。这些模型请求均计入每日预算。

| 会发送（截短、打码） | 不会发送 |
|---|---|
| 你这一轮的需求（≤ 2400 字）和上一轮的（≤ 900 字） | 你的文件、你的代码仓库 |
| 智能体最近 28 步操作：工具名、命令（≤ 260 字）、结果（≤ 420 字） | 智能体读到的文件内容（只写「读了某文件，N 行」） |
| 智能体过程中说的话和最后的回复（≤ 3200 字；长代码块只留 4 行） | API Key、Token、密码、私钥、URL 里的账号密码 |
| 智能体和模型的名字、项目文件夹的名字 | 你的用户目录路径和用户名 |
| 它以前挨骂的一句话摘要 | 带 `.fuckpilot-off` 文件的项目里的任何东西 |

- **发出去之前全部过一遍打码。** Key、Token、密码、私钥、URL 里的 `user:password@` 一律变成 `[REDACTED]`，你的用户目录变成 `~`。
- **自己看。** 运行 `fuckpilot sent`，或者在驾驶舱点「看最近一次发出去的原文」，查看最近一次判定的案卷或风格学习的样本，以及请求目标。这里不显示认证头或完整系统提示词。
- **严格模式：** `fuckpilot privacy strict`，一行代码都不发。改动只报「哪个文件、+3/−1 行、有没有塞 TODO」，命令输出只留通过/失败那几行。
- **整个项目不让看：** 在项目文件夹里放一个空文件 `.fuckpilot-off`。
- **只有 Cursor：** 它的会话记录不写命令输出，所以 FuckPilot 会在你电脑上存一份（打码，只留最后 8000 字），对话安静一天后删掉。
- 判定还会带上系统提示词，包括 `prompts/破甲提示词.md` 和启用的人格设置。
- 每个供应商的隐私政策适用于它收到的案卷。云端 Key 只保存在 `~/.fuckpilot/secrets.json`，仅发往对应供应商配置的接口；保存 Key 不会启用任何付费的 FuckPilot 托管服务。
- 选择 DeepSeek 时，它在中国处理和存储收到的数据，见它的[隐私政策](https://cdn.deepseek.com/policies/en-US/deepseek-privacy-policy.html)和 [API 条款](https://cdn.deepseek.com/policies/en-US/deepseek-open-platform-terms-of-service.html)。

## 原理

FuckPilot 先在本地核对本轮工具结果和宿主事件。Auto Mode 明确拒绝调用、目标拒绝访问、工作区仍在初始化或服务配额耗尽时，FuckPilot 会暂停这次代骂，跳过模型调用，并在驾驶舱和 `fuckpilot status` 列出受阻操作与处理办法。支持用户通知的钩子也会直接显示提示。同一阻塞只提醒一次，排队中的旧骂词会被丢弃。操作成功重试、工作区就绪或用户开启新一轮任务时重新评估。

单次 GitHub SSH 公钥失败只证明这次 SSH 认证失败。FuckPilot 会核对本轮已有的同主机登录记录，并让判官评估仍可执行的步骤。只有聊天文字的网页版继续按对话审查。口头声称“权限不足”、可修复的测试失败、谎报全绿和无意义的重复测试仍在监督范围内。

```
 智能体干完一轮
        │
        ▼
 钩子 / 浏览器扩展 ──► FuckPilot ──► 打码 ──► 所选模型
 （官方通道）          对话记录 + 工具调用      pass  ─► 什么都不发生
                                             roast ─► 骂词 + 一条命令
        ▲                                               │
        └────────── 骂词送到智能体手上 ◄─────────────────┘
                    它读完接着干活
```

| 智能体 | 怎么监听 | 骂词怎么送到 |
|---|---|---|
| Claude Code | `~/.claude/settings.json` 里的 `Stop`、`StopFailure`、`PermissionDenied`、`PostToolUse`、`PostToolUseFailure` 和 `UserPromptSubmit` 钩子 | `Stop` 钩子返回 `decision: block`，骂词就是理由 |
| Codex CLI / IDE / 桌面版、ChatGPT Work（本地） | `~/.codex/hooks.json` 里的钩子 | `Stop` 钩子 `decision: block`，变成一条续写提示 |
| Cursor | `~/.cursor/hooks.json` 里的 `stop`、`afterShellExecution`、`afterFileEdit`、`beforeSubmitPrompt` 钩子 | `stop` 钩子返回 `followup_message` 注入追骂 |
| Gemini CLI | `~/.gemini/settings.json` 里的 `AfterAgent`、`AfterTool`、`BeforeAgent` 钩子 | `AfterAgent` 钩子返回 `decision: block`，骂词在 `reason` 中 |
| Antigravity（App、CLI） | `~/.gemini/config/hooks.json` 里的命名 `Stop` 钩子 | `decision: continue`，骂词注入对话 |
| Orca 原生聊天 | 公开的 `orca agent list` / `orca agent read`，加上只读 Orca 自己的聊天日志（工具命令和输出），每个会话一个 `orca_session_id` | `orca agent send` 把骂词作为用户消息送回该会话。已经接上 FuckPilot 钩子的终端智能体仍走原适配器。没有钩子的终端和 Orca Bot 的对话，这一版不监督 |
| ChatGPT / ChatGPT Work（网页） | 浏览器扩展监听 `chatgpt.com` | 打进输入框，按发送 |
| Claude（网页） | 浏览器扩展监听 `claude.ai` | 打进输入框，按发送 |
| Gemini（网页） | 浏览器扩展监听 `gemini.google.com` | 打进输入框，按发送 |
| DeepSeek（网页） | 浏览器扩展监听 `chat.deepseek.com` | 打进输入框，按发送 |
| 自研智能体与自定义集成 | `POST /api/v1/turns`、旧版 `POST /api/adapter/turn`，或 TypeScript / Python SDK | 由集成方处理 `{ action, message }`；是否送达须在对应宿主实机验证 |

**投递状态。** 控制台只把客户端确认的消息计入今日代骂、节省打字和战报。顶部和总览共用当前愤怒值。Antigravity 桌面版通过 App 启动的 Sidecar 立即发送。存在多个候选会话时请在控制台选定目标。桌面直发离线时不会转入下一轮队列。Antigravity CLI 的快捷键仍由下一次 Stop 钩子接收。明确失败后可重试同一条消息，结果不明时请先检查原会话。详见[投递规则与实机验收](docs/protocol/delivery.md)。

全程后台运行。FuckPilot 从不抢你的鼠标键盘，也从不碰你的剪贴板。

外部适配器可用带有退出码、错误状态的工具结果，或在 `items` 中传入 `{ "kind": "runtime", "status": "workspace_initializing" }` 等宿主事件。受阻时接口返回 `action: "pass"` 和空 `message`。`guidance` 用于向用户显示处理办法。判官 API 自身返回 HTTP 402 或 429 时，按 `Retry-After` 暂停后续判定。服务未指定等待时间时，默认等 60 秒。

## 防失控阀门

- **只骂 AI。** 人格里写死了红线：不骂用户、不骂任何真人、不用歧视性词汇、不威胁。
- **不重复发。** 每一轮都有指纹，只判一次。
- **不无限互骂。** 每轮最多追骂 2 次，同一会话有冷却时间和每小时上限。
- **不爆额度。** 默认每天最多 300 次调用、预算 0.5 美元。判一次大约 0.001-0.002 美元。
- **出错就闭嘴。** 当前供应商挂了或者任何地方出错，智能体照常工作，就当 FuckPilot 不存在。
- **不覆盖你的草稿。** 浏览器里只在输入框为空时发送。

## 命令

```text
fuckpilot status | doctor     看每个智能体的接管状态、检查 Key
fuckpilot open                打开驾驶舱
fuckpilot quickstart          应用推荐起步设置并接入已检测到的智能体
fuckpilot repair [--yes|--undo|--json]  诊断并一键修复安全项，可撤销
fuckpilot key [sk-…]          设置 DeepSeek Key
fuckpilot fire <1-5>          火力等级
fuckpilot anger [on|off|reset|status]  渐进愤怒模式开关 / 消气清零
fuckpilot persona [id]        列出或选择人格
fuckpilot voice [status|import <file>|scan|clear]  个人嘴替人格管理
fuckpilot lang <code>         auto（默认：你说什么语言就骂什么语言）、zh-CN、zh-TW、yue、en、ja、ko、es、fr、de、ru、pt
fuckpilot privacy [mode]      standard，或 strict（一行代码都不发）
fuckpilot sent                查看最近一次模型调用的目标和案卷或样本
fuckpilot extension           打开浏览器扩展页和扩展文件夹
fuckpilot on | off            开骂 / 暂停
fuckpilot workshop [list|install|uninstall|export]  社区人格工坊管理与分享码
fuckpilot moments [--limit 5] [--md]  查看或导出脱敏名场面合集
fuckpilot tts [on|off|status|voices|test|stop]  语音代骂开关与试听
fuckpilot roast-now           立刻代骂最近的智能体（Windows 快捷键 Ctrl+Alt+Shift+F）
fuckpilot stats               在终端里打印受气小票
fuckpilot report [--date YYYY-MM-DD]   查看每日受气报告
fuckpilot export <dir>        导出只读驾驶舱快照（分享前加 --redact 脱敏）
fuckpilot mcp --agent <id>    启动 MCP 服务（request_human / resolve_human_note）
fuckpilot backup [export [file]|import <file>]  导出/恢复便携配置备份（不含 API Key）
fuckpilot stop | start        彻底停掉守护进程 / 重新启动
fuckpilot uninstall [--purge] 拆掉所有钩子（加 --purge 连数据一起删）
```

## 改成你的味道

嘴替的人格写在 `~/.fuckpilot/prompts/破甲提示词.md`，每次开骂前都会加载，随便改。运行 `fuckpilot install` 会恢复官方版本，你的版本会自动备份。

## 开发

```bash
npm test                              # 单元测试：解析、阀门、语气、语言、打码、钩子、守护进程、安装器（不联网）
node test/browser/extension.test.mjs  # 无头 Chromium：扩展 + 守护进程 + ProseMirror 复刻页
node test/e2e/claude-code.e2e.mjs     # 真 Claude Code + 真 DeepSeek：核心验收（--lang en 是英文版）
node test/e2e/natural.mjs --agent claude --task timezone   # 普通任务，不诱导
node scripts/record-demo.mjs hero claude-code-lazy hero.zh-CN   # 上面的 GIF，从原始记录生成
node scripts/readme-quotes.mjs        # 上面的耻辱榜，从原始记录生成
node scripts/release-scan.mjs         # 扫描工作区和全部 Git 历史里的密钥和个人信息
```

最近一次完整验收：[docs/ACCEPTANCE.md](docs/ACCEPTANCE.md)。运行时零依赖，Playwright 和 ProseMirror 只用于开发测试。

## 常见问题

**干得好也会挨骂吗？** 不会。干净的一轮判 `pass`，在统计里记为"放过"。

**这不是很没礼貌吗？** 对软件没礼貌，没错，这就是产品本身。想收着点：`fuckpilot fire 2` 或 `fuckpilot persona yin_yang`。

**智能体会被骂懵吗？** 骂词带着 FuckPilot 的标签，智能体知道是用户的嘴替在说话；人发火的时候想要什么本来就很明显。我们的真实运行里，它挨完骂都会回去把偷懒没做的事做了。

**为什么用 DeepSeek V4.1 Flash？** 够快，能塞进钩子里；够便宜，每一轮都能判；十几种语言骂人都很溜。

## 社区与贡献

不会写代码也能参与，挑一个适合你的：

| | |
|---|---|
| 🌍 **参与翻译** | 改别扭的文字或新增语言：[翻译表单](https://github.com/DomingoUnizar/FuckPilot/issues/new?template=translation.yml) |
| 🔥 **人格工坊** | 分享你在驾驶舱做的人格：[人格包表单](https://github.com/DomingoUnizar/FuckPilot/issues/new?template=persona_pack.yml) |
| 💬 **名场面** | 把脱敏卡片发到[讨论区 › Show and tell](https://github.com/DomingoUnizar/FuckPilot/discussions/categories/show-and-tell) |
| 🐛 **反馈问题** | [问题表单](https://github.com/DomingoUnizar/FuckPilot/issues/new?template=bug_report.yml) · 🧪 用[兼容性表单](https://github.com/DomingoUnizar/FuckPilot/issues/new?template=adapter_evidence.yml)测试你的系统和智能体 |
| 💻 **参与开发** | 从[新手友好任务](https://github.com/DomingoUnizar/FuckPilot/issues?q=is%3Aissue%20is%3Aopen%20label%3A%22good%20first%20issue%22)或[无需编程任务](https://github.com/DomingoUnizar/FuckPilot/issues?q=is%3Aissue%20is%3Aopen%20label%3A%22no-code%22)开始 |

入口：[社区主页](https://fuckpilot.todomingo.company/zh/community/)、驾驶舱的 **社区** 标签页，或运行 `fuckpilot community`。请阅读[贡献指南](CONTRIBUTING.zh-CN.md)、[行为准则](CODE_OF_CONDUCT.md)和[公开路线图](docs/ROADMAP.zh-CN.md)。每一项被采纳的贡献都会记入 [CONTRIBUTORS.md](CONTRIBUTORS.md)。

FuckPilot 保持 MIT 许可；未来可能推出与免费核心并行的可选付费服务，但不会给现有功能加付费墙。详见[开源与商业化](docs/community/open-source-and-commercial.zh-CN.md)。

## 许可

[MIT](LICENSE)。FuckPilot 只骂 AI 智能体，别拿它对着人。

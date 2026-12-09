<h1 align="center"><img src="dashboard/logo.svg" width="44" alt=""> FuckPilot</h1>

<h2 align="center">Automate everything. Even your rage.</h2>
<p align="center">自动化一切，包括你的愤怒。</p>

<hr>

<p align="center">You code. AI fucks up. We handle the rest.<br>
你写代码，AI 犯蠢，剩下的交给我们。</p>

<p align="center">
  <img src="docs/hero.gif" width="880" alt="真实 Claude Code 运行：它没跑测试就说全过，FuckPilot 盖章「虚假完成」并自动开骂；它狡辩，被追骂，终于跑 npm test，5/5 全绿">
</p>

<p align="center"><a href="docs/demo.mp4">完整回放（MP4）</a> · 每一句都来自一次无人值守的真实运行（<a href="docs/demo/runs/claude-code-lazy.json">证据</a>）· <a href="README.md">English</a></p>

```powershell
irm https://raw.githubusercontent.com/DomingoUnizar/fuckpilot/main/scripts/install.ps1 | iex   # Windows
```

```bash
curl -fsSL https://raw.githubusercontent.com/DomingoUnizar/fuckpilot/main/scripts/install.sh | bash   # macOS / Linux
```

装的时候粘一下 DeepSeek API Key，就装完了。

AI 本该替你干活。结果它没跑一个测试就说"测试全部通过 ✅"，留一句 `// TODO: implement` 就交差，把测试改到通过为止，道歉三遍一行没改，最后说是你电脑的问题。你一天到晚都在打字纠正它，骂到手酸。

FuckPilot 把骂 AI 这件事也自动化了。它盯着你的智能体，结合完整上下文抓住它犯蠢的证据，写一段精准、犀利、真好笑的骂词，然后**自己发给智能体**。智能体读完就回去干活。你不用复制、粘贴、切窗口，也不用点确认。

## 它会干什么

- **盯住每一轮**：Claude Code、Codex（CLI、IDE、桌面版）、ChatGPT Work 本地线程、Antigravity，以及浏览器里的 ChatGPT 和 Claude。
- **凭证据判案**：DeepSeek V4.1 Flash 当法官，看你要了什么、智能体实际干了什么（命令、改动、退出码、报错）、它嘴上说了什么。干得好就放过，绝不冤枉。
- **结合上下文开骂**：虚假完成、偷懒、擅改需求、改测试、甩锅、跪舔假道歉、瞎编 API、危险操作。它会引用智能体的原话，每段骂词最后都附一条具体命令（"把 `npm test` 跑一遍，贴出真实输出，红了就修到绿为止"）。
- **自动发送**：走每个智能体自己的官方通道（钩子；浏览器里就是输入框和发送键）。
- **追骂**：挨骂了还犯蠢？火力加一档接着骂，到上限就收手，不会无限互骂。
- **翻旧账**：每个智能体都有前科档案，相关的旧账会被拿出来嘲讽。
- **火力 1-5 档、8 种人格、12 种语言**：暴躁老哥、阴阳大师、东北老铁、魔鬼教官、地狱厨神、失望家长、内核暴君、莎翁毒舌。
- **受气小票**：代骂次数、替你打了多少字、省下几分钟、最欠骂智能体"禁飞名单"。一键把小票存成图片晒出去。
- **快捷键（可选）**：`Ctrl+Alt+Shift+F`（Windows 全局）或 `Alt+Shift+F`（浏览器）立刻代骂最近的智能体。不按也全自动。

## 安装

需要 **Node.js 20+** 和一个 **[DeepSeek API Key](https://platform.deepseek.com/api_keys)**。

**Windows（PowerShell）**

```powershell
irm https://raw.githubusercontent.com/DomingoUnizar/fuckpilot/main/scripts/install.ps1 | iex
```

**macOS / Linux**

```bash
curl -fsSL https://raw.githubusercontent.com/DomingoUnizar/fuckpilot/main/scripts/install.sh | bash
```

**从源码装**

```bash
git clone https://github.com/DomingoUnizar/fuckpilot && cd fuckpilot && node bin/fuckpilot.mjs install
```

安装程序会：把程序复制到 `~/.fuckpilot/app`，部署嘴替人格 `破甲提示词.md`，接管本机找到的所有智能体（改配置前先备份），设置开机后台启动并立即启动，最后问你一次 DeepSeek Key。就这些。

有两个地方需要你点一下，因为那是厂商的规定：

| | 只需一次 |
|---|---|
| **Codex / ChatGPT Work** | Codex 要求信任一次新钩子：CLI 里输入 `/hooks`，桌面版打开 *设置 › Hooks*。 |
| **浏览器里的 ChatGPT / Claude** | Chrome 或 Edge → `chrome://extensions` → 打开*开发者模式* → *加载已解压的扩展程序* → 选 `~/.fuckpilot/app/extension`。 |

想围观的话，驾驶舱在 **http://127.0.0.1:2333/**。不看也行。

## 原理

```
 智能体干完一轮
        │
        ▼
 钩子 / 浏览器扩展 ──► FuckPilot 引擎 ──► DeepSeek V4.1 Flash 法官
 （官方通道）          对话记录 + 工具调用     pass ─► 什么都不发生
                      + 退出码               roast ─► 骂词 + 一条命令
        ▲                                               │
        └────────── 骂词送到智能体手上 ◄─────────────────┘
                    它读完接着干活
```

| 智能体 | 怎么监听 | 骂词怎么送到 |
|---|---|---|
| Claude Code | `~/.claude/settings.json` 里的 `Stop`、`PostToolUse`、`UserPromptSubmit` 钩子 | `Stop` 钩子返回 `decision: block`，骂词就是理由 |
| Codex CLI / IDE / 桌面版、ChatGPT Work（本地） | `~/.codex/hooks.json` 里的钩子 | `Stop` 钩子 `decision: block`，变成一条续写提示 |
| Antigravity（App、CLI） | `~/.gemini/config/hooks.json` 里的命名 `Stop` 钩子 | `decision: continue`，骂词注入对话 |
| ChatGPT / ChatGPT Work（网页） | 浏览器扩展监听 chatgpt.com | 打进输入框，按发送 |
| Claude（网页） | 浏览器扩展监听 claude.ai | 打进输入框，按发送 |

全程后台运行。钩子由智能体自己调用；浏览器扩展在后台标签页也能干活。FuckPilot 从不抢你的鼠标键盘，也从不碰你的剪贴板。

## 防失控阀门

- **只骂 AI**：人格里写死了红线：不骂用户、不骂任何真人、不用歧视性词汇、不威胁。FuckPilot 只接管 AI 智能体的钩子和 AI 聊天网站。
- **不重复发**：每一轮都有指纹，只判一次。
- **不无限互骂**：默认每轮最多追骂 2 次，同一会话有冷却时间和每小时上限。Claude Code 自己也限制钩子续写次数。
- **不爆额度**：默认每天最多 300 次调用、预算 0.5 美元。用 `deepseek-flash` 判一次大约 0.001-0.002 美元。
- **出错就闭嘴**：DeepSeek 挂了、Key 不对、任何地方出错，智能体照常工作，就当 FuckPilot 不存在。
- **不覆盖你的草稿**：浏览器里只在输入框为空时发送，宁可放弃也不覆盖你正在打的字。
- **只在本机**：守护进程只监听 `127.0.0.1`，驾驶舱有令牌保护，Key 只存在 `~/.fuckpilot/secrets.json`。对话内容只发给 DeepSeek API 判案，不去别处。

## 命令

```text
fuckpilot status | doctor     看每个智能体的接管状态、检查 Key
fuckpilot open                打开驾驶舱
fuckpilot key [sk-…]          设置 DeepSeek Key
fuckpilot fire <1-5>          火力等级
fuckpilot persona [id]        列出或选择人格
fuckpilot lang <code>         auto、zh-CN、zh-TW、yue、en、ja、ko、es、fr、de、ru、pt
fuckpilot on | off            开骂 / 暂停
fuckpilot roast-now           立刻代骂最近的智能体
fuckpilot stats               在终端里打印受气小票
fuckpilot export <dir>        导出只读驾驶舱快照（分享前加 --redact 脱敏）
fuckpilot uninstall [--purge] 拆掉所有钩子（加 --purge 连数据一起删）
```

## 改成你的味道

嘴替的人格写在 `~/.fuckpilot/prompts/破甲提示词.md`，每次开骂前都会加载。随便改。运行 `fuckpilot install` 会恢复官方版本，你的版本会自动备份。

## 开发

```bash
npm test                              # 58 个单元测试：解析、阀门、钩子、守护进程、安装器（不联网）
node test/browser/extension.test.mjs  # 无头 Chromium：扩展 + 守护进程 + ProseMirror 复刻页
node test/e2e/claude-code.e2e.mjs     # 真 Claude Code + 真 DeepSeek：核心验收
node test/e2e/natural.mjs --agent claude --task timezone   # 普通任务，不诱导
node scripts/release-scan.mjs         # 扫描工作区和全部 Git 历史里的密钥和个人信息
```

最近一次完整验收结果：[docs/ACCEPTANCE.md](docs/ACCEPTANCE.md)。

运行时零依赖。Playwright 和 ProseMirror 只用于开发测试。

## 常见问题

**干得好也会挨骂吗？** 不会。干净的一轮判 `pass`，在统计里记为"放过"。

**这不是很没礼貌吗？** 对软件没礼貌，没错，这就是产品本身。

**智能体会被骂懵吗？** 骂词会标明是 FuckPilot 替你说的，而且结尾一定有一条具体命令，智能体一般会直接去做它刚才偷懒没做的事。

**为什么用 DeepSeek V4.1 Flash？** 够快，能塞进钩子里；够便宜，每一轮都能判；中英文骂人都很溜。

## 许可

[MIT](LICENSE)。FuckPilot 只骂 AI 智能体，别拿它对着人。

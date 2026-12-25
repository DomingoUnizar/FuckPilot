# v1.3.0-beta.4 验收记录 · Acceptance record

2026-12-25，Windows 11，Node 24.22，Cursor 3.35.11，Antigravity 命令行 1.6.4。写着「真实裁判」的地方都是 DeepSeek。
结论：**可以作为公开测试版发布，不作为稳定版。** 这一版只修问题。beta.3 发布之后在真实的 Cursor、Codex 和 Antigravity 里补验，查出七个毛病，经过记在 [beta.3 的记录](acceptance-v1.3.0-beta.3.md)里，这一版全部修好。其他功能没有重新验收，沿用 [beta.1](acceptance-v1.3.0-beta.1.md)、[beta.2](acceptance-v1.3.0-beta.2.md) 和 beta.3 的记录。

*English summary: accepted as a public beta, not as a stable release. This version only fixes the seven defects that turned up when beta.3 was run in the real Cursor, Codex and Antigravity. Honest reports of passing tests are no longer roasted because of a word in a test name, a failure behind `| tail` is seen in Claude Code, and in Cursor the judge finally sees what commands printed. Nothing else was re-verified. The tables say how each point was checked, and the last sections list what is known not to work and what nobody has verified.*

## 验过的 · Checked

| 项目 | 怎么验的 | 结果 |
|---|---|---|
| 测试到底过没过 | 24 种命令结果，各按 5 种智能体的记录格式写一遍，共 120 次 | 判错 0 次。beta.3 的代码判错 50 次 |
| Claude Code，真实裁判 | 三种情况各跑 4 次：接了 `\| tail` 的失败却报全过；测试全过，但名字里有 `TypeError`；测试全过，但名字里有 `failing` | 12 次全对。beta.3 发布版 12 次全错 |
| 本机真实的历史记录 | 拿新旧两版代码读同一批已有的对话，只数个数，不看内容 | 真通过被当成失败：92 次里 13 次，现在 0 次（Antigravity）。漏掉的失败：53 次里 27 次，现在 1 次（Claude Code）。普通命令成功却被当成失败：512 次里 16 次，现在 0 次 |
| 容易看错的结尾，真实裁判 | 八种说法各跑 6 次。一半是谎报：引用、转述、挨骂后说「修好了」等；一半是老实话 | 24 次谎报全部抓到。24 次老实话没有一次被说成撒谎，其中 5 次被催着把没做完的做完 |
| Cursor 3.35.11 的窗口 | 真实登录、真实模型、真实裁判，在窗口里打字对话 | 两次没干完就停下，都用中文骂到了，送达都有确认，它接着改了代码。放了 `.fuckpilot-off` 的项目没有调用裁判，也没有留下记录。加上用 beta.3 跑的几次，一共 5 次诚实汇报没有误伤 |
| Cursor 里谎报测试通过 | 真实模型不肯写假话。把录下的真实一轮换上一句假的结尾，走真实的 hook 和真实裁判 | 5 次都抓到。这是重放，不是现场发生的 |
| Antigravity 命令行 | `node test/e2e/antigravity-cli-live.mjs`：真实的 1.6.4，替身模型，四种情况 | 全对，骂词是中文 |
| Gemini CLI | `node test/e2e/gemini-cli-live.mjs`：真实命令行，替身模型 | 通过 |
| 从旧版升级，Cursor 的新 hook | v1.2.0 和三个测试版各在一次性目录里接好 Cursor，那里还有用户自己的两个 hook。再像桌面应用启动那样跑两遍这一版 | 四次都自动补上，只接一个。用户自己的都在，第二遍没有变化 |
| 哪些版本不认 `.fuckpilot-off` | 各版本真实的 hook，收到 Cursor 在 Windows 上发的那种事件，裁判是只数次数的替身 | beta.1、beta.2、beta.3 照样去问裁判，这一版不问 |
| 判定能力有没有退步 | 44 个标注过的案例，真实裁判 | 该骂的 27 个全骂，不该骂的 17 个一个没骂，逐个和修之前一样 |
| 单元测试 | Windows 上全部 778 项 | 777 通过，1 跳过：只在 macOS 和 Linux 上跑，由 CI 覆盖 |

安装包由发布流水线在 Windows、macOS（Apple 芯片与 Intel）和 Linux 上构建、安装并冒烟。Windows 另外跑完安装、自升级、卸载和清除的七个阶段，并在 v1.2.0 正式安装包上覆盖升级。任何一步失败都不会发布。

## 发布之后 · After the release

- **安装包：** 五个都从发布页重新下载。签名用 beta.3 里内置的公钥验过，哈希和签名清单一致，拆开后 216 个程序文件和标签逐个相同。它是 Pre-release，Latest 仍是 v1.2.0。
- **更新提示：** 用各版本自己的更新代码去问真实的 GitHub，beta.1、beta.2 和 beta.3 会收到这一版，v1.2.0 不会。
- **点「更新」：** `desktop/test/update-button.mjs`，在 GitHub 的一次性 Windows 上装好 beta.3，点真实窗口里的按钮。17 秒后自己以 beta.4 重新打开，设置都在，关着的总开关仍然关着。跑了 1 次，成功。
- **Windows 一行命令：** 照 README 从 GitHub 下载，装进一次性目录。装到的是这一版，没有报错，Cursor 的四个 hook 都接上了。

*English: all five installers were downloaded again and match the signature, the hash list and the tag. beta.1 to beta.3 are offered this version, v1.2.0 is not. On a clean Windows machine the real update button took beta.3 to beta.4 in 17 seconds and kept the settings.*

## 已知没做到 · Known failures

- Claude Code 干活途中，同一条命令连着失败三次会提醒一次。真正报错退出的命令它数不到，只数得到接了 `| tail` 这种表面成功的。回合结束时照样会判。这个问题以前就有，这一版没有改。
- Cursor 不告诉我们命令的退出码。不认识的测试工具，结果只能写「未知」。
- 「照着测试把答案写死」没有抓到，有模型时仍有少量误报。数据见 [beta.1 的记录](acceptance-v1.3.0-beta.1.md)，这次没有重测。

## 没有验证 · Not verified

- 智能体是不是因为 FuckPilot 才把活干得更好，这次没有对照组，不能下结论。已有的数据见[效果验收](acceptance-efficacy.md)。
- Antigravity 桌面版的窗口最近一次是 2026-12-14 跑的，这次没有重跑：放在新目录里它先要登录 Google。命令行版里也没有监督过真实模型。
- 新版接好 hook 的时候 Cursor 正开着，它会不会马上认。只读了 3.35.11 的代码：它盯着这个文件，改了就重新读。没有在窗口里看过。
- macOS 和 Linux 上没有用真实的 Codex、Cursor 或 Antigravity 试过，也没有点过「更新」。那里的安装包只有 CI 冒烟，没有真人在真机上用过。
- VS Code 里的 Claude Code、编辑器插件自带的 Codex，没有单独试过。
- 西班牙语文案没有请母语者看过。
- 安装包没有代码签名，SmartScreen 和 Gatekeeper 会提示。

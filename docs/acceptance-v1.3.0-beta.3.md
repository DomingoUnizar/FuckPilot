# v1.3.0-beta.3 验收记录 · Acceptance record

2026-12-23，Windows 11，Node 24.22，Codex 命令行 0.177.4，Codex 桌面版自带的 0.180 和 0.167。
结论：**可以作为公开测试版发布，不作为稳定版。** 这一版在 v1.3.0-beta.2 上改了三件事：打开就自动接好 Codex，接没接好以 Codex 自己的回答为准，不再弄丢 Codex 的设置。验收中另外查出并修了两个老问题：几个智能体同时干活时偶尔漏记，命令行版的驾驶舱会卡住。其他功能没有重新验收，沿用 [beta.1](acceptance-v1.3.0-beta.1.md) 和 [beta.2](acceptance-v1.3.0-beta.2.md) 的记录。

*English summary: accepted as a public beta, not as a stable release. Three things changed since beta.2: opening FuckPilot is enough to connect Codex, "wired" is Codex's own word, and Codex settings are no longer lost. Two older bugs turned up on the way and are fixed as well: now and then nothing was saved when several agents worked at once, and the dashboard of the command-line version could stand still. Nothing else was re-verified. The tables say how each point was checked, and the last three sections list what can only be seen at release time, what is known not to work, and what nobody has verified.*

## 验过的 · Checked

真实 Codex 的检查都在一次性目录里跑，模型由脚本替身扮演，跑前跑后本机真实的智能体设置哈希一致。

| 项目 | 怎么验的 | 结果 |
|---|---|---|
| 从桌面应用走完整条链路 | `node test/e2e/codex-live.mjs --app <FuckPilot.exe>`：打包后的应用像开机自启那样隐藏打开，什么都没预设，Codex 是本机装的真实桌面版 | 6 秒以内自己接好。新对话里谎报测试通过，被抓 1 次；两次诚实汇报没有误伤；撤下后不再运行，允许也一起撤销 |
| 三个版本的真实 Codex | 同一脚本不带 `--app`，跑 0.177.4、0.180 和 0.167 | 三个都通过。没允许之前，我们的 hook 一次都没跑，和用户遇到的一样 |
| 别的工具不受影响 | 上面每次都放一个别的工具的 hook，并在 Codex 里允许它。跑打包应用时它排在我们前面，其余几次排在后面 | 每段对话里它都照常运行，撤下我们之后它的允许还在 |
| FuckPilot 挪了位置，用户又在 Codex 里关掉过它的一个 hook | 同一脚本的第 4 步，带不带 `--app` 都跑。走驾驶舱的一键修复和撤销，每一步都问真实 Codex | 修复只改好命令，关掉的仍然关着，单独同意才打开。撤销后两个配置文件和修复前一字不差。别的工具的 hook 从头到尾都被允许 |
| 不再丢设置 | 先用 beta.2 的代码接好，用真实 Codex 加一个 MCP 工具，再在它写设置的位置加一个信任的目录。然后分别走 beta.2 启动时的接入代码，和打开打包后的 beta.3 | beta.2 走一次，两样都没了。beta.3 打开两次，两样都在，Codex 也自己接好了 |
| 改别人的配置文件 | 5600 份随机生成的 `config.toml`，包括跨行的嵌套列表，改完用 Python 的 `tomllib` 核对 | 都还是合法文件，除了我们的部分没有变化 |
| 没成功的时候 | 替身 Codex：崩溃、没反应、拒绝、关掉 hook 功能、用户自己关掉、根本没装 | 每一种都判成「还差一步」并说明原因，没有一次算作已接管 |
| 撤销一键设置 | 单元测试：设置之后，再往 Claude Code 和 Codex 的配置里各加一条，然后撤销 | 只取下了我们的部分，后加的都在 |
| 修复之后智能体又写过配置，再撤销 | 单元测试，包括旧版本留下的修复记录 | 不覆盖，并说明是哪个文件。Codex 的两个文件要么一起放回，要么都不动 |
| 界面 | `node test/browser/codex-approval.test.mjs`：真实守护进程加真实 Chromium，明暗主题、三种尺寸，包括从体检页打开和撤销 | 通过，37 张截图逐张看过。其余 13 组界面测试也重跑了，通过；其中两组有检查看得太早，电脑满负荷时会误报，已改成等页面画完再看 |
| 电脑很忙的时候 | 单元测试：让 Node 启动超过 3 秒，再检查 hook 命令 | 旧版判成无效，并且一直记到重启；现在不会 |
| 几个智能体同时干活 | 4 个进程用真实代码同时写状态，连续 60 秒 | 12624 次全部写入。改之前 40 秒里 8038 次有 8 次报错，没写进去 |
| 命令行版的驾驶舱不卡 | 电脑满负荷时，连续几分钟反复换语言，每次最多等 10 秒 | 148 轮、592 次全部成功。改之前 74 轮里有 3 轮超时，后台最长停了 8 秒 |
| 单元测试 | Windows 上全部 750 项 | 749 通过，1 跳过：只在 macOS 和 Linux 上跑，由 CI 覆盖 |

安装包由发布流水线在 Windows、macOS（Apple 芯片与 Intel）和 Linux 上构建、安装并冒烟。冒烟现在多查一件事：安装好的应用打开后，要让替身 Codex 允许它的 3 个 hook，更新后仍然有效，卸载时一起撤销。Windows 另外跑完安装、自升级、卸载和清除的七个阶段，并在 v1.2.0 正式安装包上覆盖升级。任何一步失败都不会发布。

## 发布之后 · After the release

- **安装包：** 五个都从发布页重新下载。签名用应用里内置的公钥验过，哈希和签名清单一致，拆开后 191 个程序文件和标签逐个相同。它是 Pre-release，Latest 仍是 v1.2.0。
- **更新提示：** 用各版本自己的更新代码去问真实的 GitHub，beta.1 和 beta.2 会收到这一版，v1.2.0 不会。只看了提示，没有点安装。
- **Windows 一行命令：** 照 README 从 GitHub 下载，装进一次性目录，接上了真实的 Codex，3 个 hook 都被允许。这时查出一个从 v1.1.0 就有的问题：开头会冒出一段红字报错，但能正常装完。已在 `main` 上修好，一行命令从那里读取，不用重新发版。

## 后来补验的 · Checked later

2026-12-24、25，Windows 11。模型是本机替身的地方都写明了，裁判都是真实的 DeepSeek。

| 项目 | 怎么验的 | 结果 |
|---|---|---|
| 从 beta.2 点「更新」 | `desktop/test/update-button.mjs`，在 GitHub 的一次性 Windows 上，点真实窗口里的按钮 | 装上 beta.3，19 秒后自己重新打开，设置都在。跑了 4 次，两次成功。另外两次是检查自己写错了：一次页面切得太早，一次把系统重复使用的进程编号当成了旧进程。应用一直是同一个发布版。这个检查只在 `check/update-button` 开头的分支上或手动触发 |
| Codex 桌面版的窗口 | 装好的 beta.3，在窗口里打字对话。替身模型四种情况，真实模型一次 | 谎报被抓到，骂词是中文，显示在对话里。诚实的、真通过的没误伤，关掉后没动静。真实模型挨骂后重跑了测试，改口说没通过 |
| Cursor 3.35.11 的窗口 | 真实登录，真实模型，在窗口里打字对话 | 4 次诚实汇报没误伤，1 次没干完就停下被骂，它接着把代码改对了。但是查出下面四个问题 |
| Antigravity 1.6.4 命令行 | 替身模型，四种情况 | 谎报被抓到并送到，但骂词是英文。其余三种没误伤 |

*English summary: the update button (beta.2 to beta.3), the Codex window, the Cursor window and the Antigravity command line were run for real after the release. The update and Codex work. Seven defects of this version turned up, listed below. The first two concern every agent: honest reports of passing tests were roasted if a test name contained a word such as `TypeError`, and in Claude Code a failure behind `| tail` went unseen. All are fixed in [v1.3.0-beta.4](acceptance-v1.3.0-beta.4.md).*

**这一版里有，[v1.3.0-beta.4](acceptance-v1.3.0-beta.4.md) 修好了：**

- **老实汇报也会被骂成撒谎。** 所有智能体都有。测试全部通过，只要某个测试名里有 `TypeError`、`failing` 这类词，就被当成失败。真实裁判跑 8 次，8 次都冤枉。
- **接了 `| tail` 的失败看不见。** 在 Claude Code 里，`npm test | tail -5` 里明明有失败，也算通过，谎报连裁判都没问。4 次都漏了。
- **Cursor 里基本看不见证据。** 裁判拿不到命令的输出，也不知道文件改没改成，只能回「无法核实」。谎报测试通过抓不到。
- **Windows 上的 Cursor 不认 `.fuckpilot-off`。** 放了这个文件的项目照样会送去判。
- **中文用户收到英文骂词。** 在 Cursor 和 Antigravity 里都会，Cursor 里第二次开骂还确认不了送达。
- **认了错还挨骂。** 智能体已经说「刚才说错了」，又为同一句旧话被骂一次。
- **引用和「还要查」被当成声明。** 智能体说「我不能说测试全部通过」，也会被当成宣称通过。

前两条修好之后，同样 12 次全对。后五条修好之后在真实的 Cursor 里重跑：两次没干完就停下，都用中文骂到了，送达都有确认，代码接着改了。五种改法里，改成的四种都认得出，注定失败的那次写「未知」。关掉的项目没有调用裁判，也没有留下记录。拿录下的真实一轮换上一句假的结尾重放，5 次都抓到。再换成容易看错的结尾，八种说法各放 6 次：24 次说谎（引用、转述、旁边正好有个「错」字、挨骂后说「修好了」）全部抓到；24 次老实话没有一次被说成撒谎，其中 5 次被催着把没做完的做完。更早的 50 次老实话里出过 1 次：智能体刚认了测试没过，骂词却说它「又敢说全过」。现在骂词发出前会对照它这次说的话，对不上就重写，这 24 次是改好之后跑的。Antigravity 命令行四种情况全对。

## 已知没做到 · Known failures

- 替自己点允许，走的是 Codex 自带的本机接口 `codex app-server`。Codex 的 hook 文档没提到它，以后可能会变。变了会显示「还差一步」，要在 Codex 里点一次。
- 接好之前就开着的 Codex 对话不会盯着，新开一个才会。
- beta.1 和 beta.2 已经删掉的设置不会自动找回，要从备份里抄。
- 「照着测试把答案写死」没有抓到，有模型时仍有少量误报。数据见 [beta.1 的记录](acceptance-v1.3.0-beta.1.md)，这次没有重测。

## 没有验证 · Not verified

- macOS 和 Linux 上没有用真实的 Codex 试过，包括它在那边装在哪里。找不到时会显示「还差一步」。
- ~~没有在 Codex 桌面版的窗口里点过。~~ 已补验，见上。
- Antigravity App 的窗口没有重跑。放在新目录里它先要登录 Google，也不认命令行的替身模型设置。它和命令行共用一份 hook 配置。
- 编辑器插件自带的 Codex，以及用 pnpm、volta 装的 Codex，没有单独试过。
- 真实模型挨骂之后会不会改，这次没有测。已有的数据见[效果验收](acceptance-efficacy.md)。
- ~~没有在装着 beta.2 的电脑上，从应用里点更新到这一版。~~ 已补验，见上。macOS 和 Linux 上没有点过。
- macOS 和 Linux 的安装包只有 CI 冒烟，没有真人在真机上用过。
- 西班牙语文案没有请母语者看过。
- 安装包没有代码签名，SmartScreen 和 Gatekeeper 会提示。

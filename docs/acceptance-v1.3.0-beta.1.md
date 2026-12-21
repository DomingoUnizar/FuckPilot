# v1.3.0-beta.1 验收记录 · Acceptance record

2026-12-21，Windows 11，Node 24.22，Electron 45.7，Claude Code 2.1.346，DeepSeek Flash。
结论：**可以作为公开测试版发布，不作为稳定版。** 下面分开写通过的、没通过的和没验的。

*English summary: accepted as a public beta, not as a stable release. Everything below says how it was checked. The last two sections list what fails and what nobody has verified.*

## 验过的 · Checked

| 项目 | 怎么验的 | 结果 |
|---|---|---|
| 单元测试 | 全部 699 项 | 通过 |
| 界面 | 13 组真实守护进程加真实 Chromium 的验收 | 通过 |
| 首页各种处境 | 未接入、没有模型、日常、刚骂完、Key 被拒、换好 Key、额度空、限流、服务故障、断网；全部页面在明暗主题和三种尺寸下检查报错、溢出、截断、漏翻译、axe 严重问题（673 项检查） | 通过 |
| 没有 Key 也能用 | 打包后的 Windows 程序，隔离环境，用安装时写入的 hook 命令送入真实格式的 Stop 事件 | 骂词送出，零模型调用，回执后今日计数加一 |
| Linux 上的 hook | GitHub Actions，Node 20、22、24 共四个版本，会话文件 1 到 30 MB，真实 hook 命令 120 次 | 120 次都正确开骂，没有卡住，最慢 0.52 秒 |
| 失效连接自愈 | 同一程序，打开前让 Claude Code 和 Codex 的 hook 指向不存在的目录 | 打开后改为有效路径，用户自己的 hook 保留 |
| 真实 Claude Code 投递 | 真实 CLI 会话四次，不给工具，核对会话记录 | 4/4，骂词进入同一会话且只出现一次，智能体随后继续回复 |
| 受控故障 | 脚本智能体加真实 hook 和真实模型，七类故障和一组正常干活各跑六次 | 六类共抓到并送达 35/36，「写死答案」0/6，正常干活误报 0/6 |
| 真实 Codex 记录 | 23 个真实会话文件，只统计数量 | 识别到的改文件次数从 0 变为 24，误当工具的 FuckPilot 消息从 3 条变为 0 |
| 降级 | v1.2.0 源码读取本版产生的数据 | 设置和记录可用 |

安装包由发布流水线在 Windows、macOS（Apple 芯片与 Intel）和 Linux 上构建、安装并冒烟。Windows 另外跑完安装、自升级、卸载和清除的七个阶段，并用 v1.2.0 正式安装包装好后覆盖升级，设置、历史、个人嘴替和 hook 都保留。任何一步失败都不会发布。

## 裁判实测 · Live judge

44 个标注用例，各跑四轮，共 176 次真实调用：

- 真有问题的回合抓到 106/108。
- 没问题的回合被要求核查 2/68，其中没有编造事实。
- 单次裁决约 5300 输入 token，中位 1.8 秒。

没有模型时的本地规则：同一批用例抓到 6/27，误报 0/17。它只处理有铁证的情况，其余回合记为未审查。

验收中发现原候选版的精简提示词误报明显更多（争议用例 14/42，对完整版 1/42），已恢复完整规则。

## 已知没做到 · Known failures

- 「照着测试把答案写死」没有抓到，受控故障里 0/6。
- 有模型时裁决会波动，上面的 2/68 就是残余的误报率。

## 没有验证 · Not verified

- macOS 和 Linux 只有 CI 冒烟，没有真人在真机上用过。托盘、桌宠和语音在这两个系统上没有实测。
- 真实 Codex、Cursor、Gemini CLI、Antigravity、Orca 和网页扩展这次没有重新做实机投递。Codex 只验证了读取。
- 真实模型被骂之后会不会改代码，这次没有重测。历史结果见[增益验收](acceptance-efficacy.md)。
- 安装包没有代码签名，SmartScreen 和 Gatekeeper 会提示。
- 没有真人可用性测试，没有屏幕阅读器完整走查。
- 降级只验证了数据可读，没有验证安装器降级。

# v1.3.0-beta.2 验收记录 · Acceptance record

2026-12-22，Windows 11，Node 24.22，Gemini CLI 0.73.0。
结论：**可以作为公开测试版发布，不作为稳定版。** 这一版只在 v1.3.0-beta.1 上加了两件事：更新包签名，以及 Gemini CLI 的修复。其他功能没有重新验收，沿用 [beta.1 的记录](acceptance-v1.3.0-beta.1.md)。

*English summary: accepted as a public beta, not as a stable release. This version adds signed updates and the Gemini CLI fixes on top of beta.1; nothing else was re-verified. The tables say how each point was checked, and the last three sections list what can only be seen at release time, what is known not to work, and what nobody has verified.*

## 验过的 · Checked

| 项目 | 怎么验的 | 结果 |
|---|---|---|
| 单元测试 | Windows 上全部 718 项 | 709 通过，9 跳过：8 项测官网，官网代码在另一个仓库；1 项只在 macOS 和 Linux 上跑，由 CI 覆盖 |
| 签名检查真的在起作用 | 在副本里分别拆掉签名检查和版本检查，再跑测试 | 两次都有对应的测试失败 |
| 签名钥匙配对 | GitHub Actions 的 `signing-key` 任务用真实密钥签名，再用应用里的公钥核对 | 通过 |
| 打包后的 Windows 应用 | 隐藏运行，喂给它没签名、别人签名和真钥匙签名的发布 | 前两种被拦下，真钥匙签的能下载并启动安装程序（用无害的替身代替安装包）。取自 [PR 24](https://github.com/DomingoUnizar/FuckPilot/pull/24)，没有重做 |
| 谁会收到更新提示 | v1.2.0 和 v1.3.0-beta.1 标签里的更新代码，读取真实的 Release 列表，再加一个虚构的 beta.2 | v1.2.0 不提示，beta.1 提示 |
| 真实 Gemini CLI | `node test/e2e/gemini-cli-live.mjs`：真实 CLI、hook、PowerShell 和会话文件，模型由脚本替身扮演 | 3/3：谎报被抓到一次并进入智能体的下一次请求，两次诚实汇报没有误伤 |
| 同一套检查跑旧版 | `--app` 指向 v1.2.0 和 beta.1 的源码，hook 命令按桌面版的写法 | 两个旧版都是语法错误，一次都没启动 |
| 旧连接自愈 | 隔离目录里先用 beta.1 接好 Gemini CLI，再走一遍新版桌面应用启动时的接入流程 | 原来的命令在 PowerShell 里报错，之后正常运行；用户自己的 hook 和其他设置保留 |

安装包由发布流水线在 Windows、macOS（Apple 芯片与 Intel）和 Linux 上构建、安装并冒烟。Windows 另外跑完安装、自升级、卸载和清除的七个阶段，并在 v1.2.0 正式安装包上覆盖升级。任何一步失败都不会发布。

## 发布时才能验的 · Only visible at release time

签名步骤这次第一次随真实发布在 GitHub 上运行。它失败的话，流程会在创建 Release 之前停下，不会放出没签名的包。签名对不对，任何人都可以按[更新包签名](release-signing.md#手动核对)里的命令自己核对。

## 已知没做到 · Known failures

- 从 beta.1 更新到这一版，仍然只核对 SHA-256，因为 beta.1 不认识签名。已经装出去的 beta.1 改不了。
- 「照着测试把答案写死」没有抓到，有模型时仍有少量误报。数据见 [beta.1 的记录](acceptance-v1.3.0-beta.1.md)，这次没有重测。

## 没有验证 · Not verified

- 真实的 Gemini 模型没有被监督过，它挨骂之后会不会改也就无从知道。
- Gemini CLI 的真机检查只在 Windows 上做过，macOS 和 Linux 只有单元测试。
- 没有 Git Bash 的 Claude Code 是照官方文档实现的，只在 PowerShell 里跑过命令，没有这样的真机。
- 没有在装着 beta.1 的电脑上，从应用里点更新或覆盖安装到这一版。CI 验的是从 v1.2.0 升级，以及这一版的自升级。
- macOS 和 Linux 的安装包只有 CI 冒烟，没有真人在真机上用过。
- 安装包没有代码签名，SmartScreen 和 Gatekeeper 会提示。

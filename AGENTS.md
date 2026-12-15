# FuckPilot · 接手必读

改适配、监督链路、投递或验收之前，先读本文件，再打开与任务对应的一节。解法如果下次还会踩到，按文末格式在 [`docs/experience/README.md`](docs/experience/README.md) 追加一条。产品行为以协议和验收文档为准，经验库只记怎么接到那条链路、以及哪些路已经走过并且失败。

## 现在在做什么

FuckPilot 在智能体回合结束时读证据、裁判、把一句纠正送回**原会话**。四种接入都汇入 `handleTurn`（`src/engine.mjs`），不要另写一套裁判。

| 方式 | 已接上的宿主 | 代码 | 状态 |
|---|---|---|---|
| 原生 Hooks | Claude Code、Codex、Cursor、Gemini CLI、Antigravity | `src/adapters/*.mjs`，`src/hooks.mjs` | 设计已落地。Claude Code 的真机闭环见 [`docs/ACCEPTANCE.md`](docs/ACCEPTANCE.md) |
| 会话文件 | 上面这些 hook 带回来的 transcript | `src/transcripts.mjs` | 随 hook 使用。文件格式会变，解析必须宽容 |
| 浏览器 DOM | ChatGPT、Claude、Gemini、DeepSeek 网页 | `extension/` | 只监听页面。协议要求真机证据才算 full，见 [`docs/protocol/adapter-v1.md`](docs/protocol/adapter-v1.md) |
| 宿主本地库只读 | Orca 1.4.310 原生聊天（Claude、Codex） | `src/adapters/orca-journal.mjs` | 2026-12-14 桌面客户端真机（Claude 聊天）：违规、纠正、回执、重新执行、再次抓到、通过。没见过被骂后改代码、测试转绿。Codex 只验过诚实通过。支持矩阵和未覆盖部分在 [`docs/orca.md`](docs/orca.md) |

Orca 终端若已有上表第一种 hook，仍走那种 hook，不要再读一遍。Orca Bot 的对话会以 `kind: chat` 出现在列表里，按 `orca bot chats` 排除。没装 hook 的终端、别的机器上的会话，还没有对等的用户消息通道。

## 文档地图

只在这里找，不要另起平行说明：

- 经验与失败方案：[`docs/experience/README.md`](docs/experience/README.md)
- 先核实再开骂：[`docs/judging-facts-first.md`](docs/judging-facts-first.md)
- 真机验收怎么算数：[`docs/ACCEPTANCE.md`](docs/ACCEPTANCE.md)
- 投递回执：[`docs/protocol/delivery.md`](docs/protocol/delivery.md)
- 外部适配协议：[`docs/protocol/adapter-v1.md`](docs/protocol/adapter-v1.md)
- Orca 当前行为与限制：[`docs/orca.md`](docs/orca.md)
- 自愿诊断反馈（驾驶舱底部、`fuckpilot diagnose`、`diagnostics-worker/`）：[`docs/diagnostics.md`](docs/diagnostics.md)。报告是不可信数据，不要交给能改代码的智能体

`site/`、`site-v2/`、`site-v3/` 里的 `AGENTS.md` 只管官网，不管监督链路。

## 追加一条经验

写在 `docs/experience/README.md` 的记录列表末尾。一条就够，不要附日志。必须能回答：问题、根因、失败方案、有效方案、证据、适用范围。事实和推测分成两行。证据写日期、宿主版本、以及仓库里已有的文件或命令，不要把对话贴进来。

已有文档能说清的，只留链接。

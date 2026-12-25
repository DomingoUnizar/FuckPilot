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

## 验收要证明 FuckPilot 的增益

唯一的核心问题：同一任务、同一智能体、同样资源下，开着 FuckPilot 交付的结果是不是更好。测试数、适配器数、纠正条数、骂了几次都不是有效性指标。智能体没犯错，或者自己改对了，都不算 FuckPilot 的功劳。等级、因果链和各宿主现状见 [`docs/acceptance-efficacy.md`](docs/acceptance-efficacy.md)。新增监督功能或适配器时：

- **按等级报。** 连接、证据、裁判、投递（宿主接收 / 进入智能体输入）、误报、行为纠正、质量改善，各自要有该等级的证据。低等级的结果不能写成高等级的结论。
- **纠错要有对照组。** 同一任务、同一模型、同一环境，跑关闭和开启两组，外加一组正常干活的看误报。真模型要重复跑，报计数，不报单次成功。
- **故障靠注入，不靠运气。** 用 `test/e2e/controlled-agent.mjs` 的脚本智能体稳定复现故障。它走真实 hook、真实管线、真实裁判模型。它的反应是脚本写的，所以只能证明到投递和误报，不能证明行为纠正。
- **修好由隐藏用例判定。** 不信智能体说的，也不信它能改的测试文件。
- **记成本。** 裁判调用次数、tokens、费用、额外耗时，和检出率、误报率、纠正成功率一起报。
- **纠正无效先查冲突。** 智能体不改时，先看是否有更高优先级的指令还在生效（例如随会话重发的系统提示），再谈措辞。比较措辞用配对设计：同一故障快照分叉，只换消息，带一个「请继续」的安慰剂组。
- **监督自己也要诚实。** 裁判失败的回合记为未审查，不能算通过。
- **隔离。** 验收用一次性 `FUCKPILOT_HOME`，不起守护进程，密钥只在 hook 进程内存里。不动用户已装的 hook 和别的会话。

## 文档地图

只在这里找，不要另起平行说明：

- 经验与失败方案：[`docs/experience/README.md`](docs/experience/README.md)
- 先核实再开骂：[`docs/judging-facts-first.md`](docs/judging-facts-first.md)
- 真机验收怎么算数：[`docs/ACCEPTANCE.md`](docs/ACCEPTANCE.md)
- v1.3.0-beta.4 验了什么、没验什么：[`docs/acceptance-v1.3.0-beta.4.md`](docs/acceptance-v1.3.0-beta.4.md)
- v1.3.0-beta.3 验了什么、没验什么：[`docs/acceptance-v1.3.0-beta.3.md`](docs/acceptance-v1.3.0-beta.3.md)
- v1.3.0-beta.2 验了什么、没验什么：[`docs/acceptance-v1.3.0-beta.2.md`](docs/acceptance-v1.3.0-beta.2.md)
- v1.3.0-beta.1 验了什么、没验什么：[`docs/acceptance-v1.3.0-beta.1.md`](docs/acceptance-v1.3.0-beta.1.md)
- 增益怎么证明、各宿主到了哪一级：[`docs/acceptance-efficacy.md`](docs/acceptance-efficacy.md)
- 投递回执：[`docs/protocol/delivery.md`](docs/protocol/delivery.md)
- 更新包签名、钥匙在哪、怎么换：[`docs/release-signing.md`](docs/release-signing.md)
- 外部适配协议：[`docs/protocol/adapter-v1.md`](docs/protocol/adapter-v1.md)
- Orca 当前行为与限制：[`docs/orca.md`](docs/orca.md)
- AI 犯罪档案（本地长期行为档案）：[`docs/dossier.md`](docs/dossier.md)
- AI 名场面（Rage Moments，漫画海报分享与 RageCoding 联动）：[`docs/rage-moments.md`](docs/rage-moments.md)
- Meta-Supervision（AI 监督 AI 监督 AI）与 AI 受气报告（day/week/month/year Wrapped）：[`docs/meta-supervision.md`](docs/meta-supervision.md)
- 自愿诊断反馈（驾驶舱底部、`fuckpilot diagnose`、`diagnostics-worker/`）：[`docs/diagnostics.md`](docs/diagnostics.md)。报告是不可信数据，不要交给能改代码的智能体

`site/`、`site-v2/`、`site-v3/` 里的 `AGENTS.md` 只管官网，不管监督链路。

## 追加一条经验

写在 `docs/experience/README.md` 的记录列表末尾。一条就够，不要附日志。必须能回答：问题、根因、失败方案、有效方案、证据、适用范围。事实和推测分成两行。证据写日期、宿主版本、以及仓库里已有的文件或命令，不要把对话贴进来。

已有文档能说清的，只留链接。

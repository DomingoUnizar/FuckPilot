# 消息投递与实机验收

## 如何判断是否送达

控制台分别记录生成、排队、发送中、已提交、已确认、失败和未确认。判官调用花费按实际调用记账。今日代骂、节省打字、战报、榜单、托盘、宠物和名场面只统计客户端确认的消息，日期按本地确认时间计算。语音和 Webhook 也只对新确认的记录触发。当前愤怒值反映最近活跃会话中最高的实时情绪，随时间衰减，独立于发送次数。

旧版 Hook 和 agentapi 的成功标记无法证明客户端接收，显示为未确认。升级不改写历史文件，因而统计可能降低。旧版无明确回执的生成记录也不计入成功。

- **消息发送失败**时，可重试的记录带有“点击重试”。重试复用原消息、原适配器和原会话，不再次调用模型。重复点击、会话停止、项目退出、已关闭的适配器、存在执行阻碍或消息超过六小时都会拦截重试。
- **已提交**表示已向宿主写出。两分钟仍无回执则显示未确认。网页等待新对话回合的上限为 30 秒。结果不明时先查看原会话，程序不会自动把原文再发一遍。原生适配器可在后续 Hook 或守护进程检查中补认迟到的回执。
- **连续失败**时按适配器和会话隔离。只有宿主或通道明确报告的失败才计数；未确认、用户暂停或取消、队列满以及判官调用失败都不计入。相邻失败间隔短于十分钟，累计三次后暂停 60 秒，暂停期间阻止自动判定、快捷键、出队和手动重试。冷却后允许下次尝试，已确认送达会清除失败计数。送达失败不会改动追问计数。未送达的要求不再作为监督依据，重试时恢复。模型限流和权限阻碍另有独立的保护。
- **诊断日志**默认折叠。只显示通道、受限错误类别、尝试次数和可用的退出码。用户可见提示、投递诊断和事件推送都不携带命令行、会话标识、令牌或失败原文。未送达的内容只留在本地记录和待投递队列中供重试使用。

## 逐通道检查

| 通道 | 提交路径 | 确认证据 | 2026-12-12 Windows 实测 |
| --- | --- | --- | --- |
| Antigravity CLI | 同一会话正常空闲时的 Stop 钩子，返回 `decision: continue` | 会话新增匹配全文的系统输入，随后客户端继续回答 | 通过。含真实生成、断管失败、重复重试、三次失败熔断及冷却后恢复 |
| Antigravity App | 控制台选择目标，点击后通过 App 启动的 Sidecar 直发 | 指定会话新增全文一致的 USER_EXPLICIT 输入，随后有助手回答 | 2.39.0 实测两次点击，对应两条完整用户消息、两次回复，对照会话零投递。初次验收使用分时加载的接收端与发送端，分段核对版本 |
| Antigravity IDE | 正常结束时由 Stop 钩子处理自动反馈 | 会话新增匹配输入 | 未验证独立 IDE，桌面 App 的结果不适用 |
| Codex CLI | Stop 或 UserPromptSubmit 钩子 | 新增的 developer 或 user 输入完整匹配 | 通过。使用真实 Codex CLI 和已配置的 DeepSeek 提供商。桌面版、IDE 和 ChatGPT Work 本地线程未验证 |
| Claude Code | Stop 或支持追加上下文的事件 | 新增的元消息或钩子上下文中完整匹配 | Claude Code 2.1.341 通过官方 DeepSeek 兼容接口实测送达一次，接着收到回复。默认 Claude 请求返回 HTTP 403 |
| Gemini CLI | AfterAgent、BeforeAgent 或 AfterTool | 会话文件中的新增用户或系统输入 | 0.73.0 退出码 41。缺少可用认证，未验证送达 |
| Cursor | stop 事件返回 `followup_message` | 会话记录中的新增用户输入 | 3.34.8 提供 Grok Build 终端，与桌面窗口使用不同 Hook。未验证桌面投递 |
| ChatGPT / Work、Claude、Gemini、DeepSeek 网页 | 扩展检查会话、编辑框和草稿后提交 | 同一页面出现完整匹配的新用户消息，后面有非空助手回复，再按投递尝试发送回执 | 已逐站加载真实扩展。ChatGPT、Claude、DeepSeek 返回 403。Gemini 可开始一次对话，后续要求登录，拦截后未计入成功。登录态投递及 Work 页面未验证 |
| 外部适配器及 TypeScript / Python SDK | 同步消息或轮询队列 | 适配器、会话及反馈 ID 一致的显式 ACK | TypeScript 与 Python SDK 各在真实 Codex CLI 中完成手动队列反馈，明确回执后各计一次。自动回调及其他宿主未验证 |

原生回执按提交前后完整消息的出现次数比较。仅有进程退出码、钩子摘要、模型复述、工具输出、旧消息或继续执行标志都不足以确认。某些客户端不公开完整输入，此时会保持未确认。网页证据止于客户端对话，无法证明远端存储的永久性。

## 用户否决（User Override）

用户认为某条监督裁决错误或不必要时，可以一键否决。入口：面板日志里的「否决」按钮、浏览器扩展弹窗的「否决最近一条裁决」、`fuckpilot veto [id]`、`fuckpilot veto --list [--json]`，以及对话内 `fuckpilot veto` / `/fp 否决 [id]`（只认用户本人的 `UserPromptSubmit` 输入；Claude Code、Codex、Gemini CLI、Antigravity 与 Cursor 按各自提交前协议拦截并反馈，指定记录 ID 时也只允许当前会话）。HTTP 接口为 `POST /api/override`（面板，需 token）和 `POST /api/web/override`（扩展，只能否决网页记录）。

否决不假装所有渠道都有相同的撤回能力，结果按否决时的真实投递状态记录：

| 否决时状态 | 实际处理 | 对用户的说明 |
| --- | --- | --- |
| 仍在 `state.queue`（`generated` / `queued`，如等待下次 prompt 或工具调用的 Hook 排队、尚未被扩展或协议客户端取走的队列） | 在同一 state 锁内转为 `failed`（`queue_cancelled`）并移除队列项，之后不会被取走 | 还没送到智能体，已取消，不会再发出去 |
| `sending` / `sent` / `unconfirmed`，或旧版 Hook 已交出但无回执 | 只记录否决；不改回执，不动宿主会话和项目文件 | 已提交或可能已送达，无法撤回 |
| `confirmed` | 只记录否决；不改回执，不动宿主会话和项目文件 | 已送达，无法撤回；FuckPilot 不会回滚或改动代码和文件 |
| `failed`（未送达）或 `pass` / `note` 裁决 | 只记录否决 | 没有需要撤回的消息 |

每一份首次否决同时写入记录字段（`vetoedAt`、`vetoOutcome`、`vetoSource`，可选 `vetoNote`）并追加到 `data/overrides.jsonl`（不随 `roasts.jsonl` 压缩消失），`publicState().overrides` 提供计数与最近条目，供后续监督质量分析。被否决的裁决不再算作该智能体的前科（`recordFor`），不再计入 AI 犯罪档案（`isDossierOffense`），也不允许重试（`canRetry`）；会话监督台账中的对应指令以 `user_veto` 撤回，防止继续追着用户已否决的要求。否决只改 FuckPilot 自己的监督状态，从不修改宿主会话记录、项目文件或 git 历史。实现与单测见 `src/override.mjs`、`test/unit/override.test.mjs`。

## Antigravity App 即时发送

安装或更新 FuckPilot 时，若已检测到 Antigravity App 的 agentapi，安装器会备份必要配置并注册 `fuckpilot-delivery`。安装器保留其他 Sidecar，尊重已禁用的配置，遇到同名非托管文件时不会覆盖。安装后重启 Antigravity，让它加载新版本。可在 `~/.gemini/config/config.json` 中关闭 `sidecars.fuckpilot-delivery.enabled`。卸载只移除受管条目。

[Google Sidecar 文档](https://antigravity.google/docs/sidecars/)介绍了宿主管理机制。用户点击“立即代骂”时，控制台把一次性请求绑定到选定会话。只有 App 启动的接收进程可以用 `--as-user` 提交。确认以同一会话中新增的完整输入为准。命名管道用于通知，本地记录用于核对结果。接收进程离线时会提示检查连接，不会在下一轮补发。

如果有多个近期会话且包含桌面版，控制台要求按客户端和活动时间选择目标。App 没有向此适配器提供可靠的前台焦点事件，不能根据最后一次 Stop 猜测当前标签页。选择后，目标不会因其他会话刚有响应而改变。自动反馈与 Antigravity CLI 仍使用 [Stop 钩子](https://antigravity.google/docs/hooks/)。

## 实机复验

在源码根目录运行。需要已登录的对应客户端和已配置的官方 DeepSeek 判官，将产生真实模型调用。测试创建独立项目和临时 FuckPilot 目录，不覆盖已有会话或全局 Hook。Codex 用独立配置目录中的受控 Hook 和 `CODEX_DEEPSEEK_OFFICIAL_API_KEY` 环境变量。测试不会打印密钥。

```powershell
npm run e2e:delivery -- antigravity --breaker
npm run e2e:delivery -- codex
npm run e2e:delivery -- claude-code
npm run e2e:delivery -- claude-code --deepseek-client
npm run e2e:delivery -- cursor
npm run e2e:sdk-live
npm run e2e:web-live
npm run e2e:delivery -- gemini-cli
```

`--broken-pipe` 在一次真实 Hook 输出时关闭管道读端。使用 `--breaker` 则连续关闭三次，等待真实冷却时间，再重试同一条消息。测试以客户端提供的会话文件核对全文、后续助手回答及各处计数。客户端缺失、登录失败、判官放行、没有触发 Hook 或回执不完整均不会记为通过。每次结果保存在 `test-results` 下的独立验收目录，同目录的原始客户端文件可能含私密数据，请勿上传。

控制台复验使用上述运行导出的 `failed-snapshot` 和 `snapshot` 两个只读目录。分别把 `$dir` 指向目标目录并运行下列命令。

```powershell
$scenario = node test/browser/delivery-scenario.mjs "$dir"
node "$env:USERPROFILE\.codex\web-qa\run.mjs" --dir "$dir" --scenario "$scenario" --require-interaction
```

静态检查涵盖桌面和手机的愤怒值、计数、节省打字、诊断展开和文案。在线网页脚本只允许使用新建的无头浏览器配置，遇到登录或验证关卡时保留失败记录。在线重试按钮、托盘和安装升级流程仍需独立验收。使用外部 SDK 时请参阅[回执协议](adapter-v1.md)，投递回调须在宿主确认后显式返回布尔真值。

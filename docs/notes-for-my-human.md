# Notes for my human（真人待办）

FuckPilot 的另一半职责：**需要真人出手的事，不再让 AI 硬撑或挨骂**。驾驶舱的「待办」页按智能体分组展示这些极简待办，支持勾选完成、展开原因和跳转原会话。

![待办页面与多智能体同时求助通知](notes-for-my-human/01-notes-notification.png)

## 什么时候会出现

- **AI 主动求助**：智能体缺 API Key、登录、权限、审批或需要真人做决定时，通过 MCP 工具 `request_human` 创建待办。FuckPilot 记录后让该会话进入 hold，不再催促或辱骂它。
- **FuckPilot 自动升级**：反复返工耗尽预算（`rework_budget`）、重复抱怨没有新证据（`no_new_evidence`），或监督断路器认为继续催促已无价值（`awaiting_human`）时，自动创建升级待办并暂停继续干预。
- **客观阻塞**：权限不足、未登录等明确阻塞会进入待办，阻塞消失后自动解决。

## 真人待办通知

- 新的 open 待办出现时，驾驶舱右下角弹出应用内通知，显示智能体与待办标题，按钮「查看待办」直接跳到待办页。
- 多个智能体同时求助时合并成**一条**通知（`N 条新待办 · 智能体列表`），不会每个智能体各弹一条；待办页仍按智能体分组。
- 待办页标题右侧的「提醒我 / 提醒已开启」用来开关系统通知：
  - 桌面端走原生通知（`fuckpilotDesktop.notifyNote`），默认开启；点击通知回到应用并打开待办页。
  - 浏览器端走 Web Notification：已授权时默认开启，未授权时点「提醒我」申请权限；被拒绝或环境不支持时只显示应用内通知，不影响使用。
  - 关闭系统通知后，应用内通知仍会出现；该偏好仅存 `localStorage`（`fp-notes-alerts`），不新增服务端配置，不改现有 Webhook 等高级能力。
- 通知只针对**本次新出现**的待办；打开页面时已有的待办不会重新弹窗。仅有一条新待办时点击「查看待办」会自动展开该条详情；多个新待办则进入分组列表。

![点击通知后进入待办并展开详情](notes-for-my-human/02-notification-jump-detail.png)

## AI 滥用主动求助的防护

保持轻量，只加两条刹车，不判断求助内容的语义：

1. **同一会话只保留一条 open 求助**：已有 open 求助时，换个标题再调用 `request_human` 不会叠加新待办，也不会替换人类正在看的那条，只返回 `limited: true / reason: open_request_exists`，沿用原待办和原 hold。同一个 key 重复调用仍然幂等更新原待办。
2. **每会话每小时最多 6 条新求助**（`MAX_AGENT_NOTES_PER_HOUR`）：超过后返回 `limited: true / reason: rate_limited`、`accepted: false`、`noteId: null`，**不创建待办、不设置 hold**，正常监督继续。这样智能体不能靠反复换标题把 hold 当成免骂开关。

另外：
- `resolve_human_note` 只能解决**本会话**的**智能体主动求助**待办；不能解决其他会话的待办，也不能解决自动升级待办。
- 已完成/已解决的同一 key 不会自动重开。

## humanHold 的作用范围

- hold 存在会话状态里，键是 `sessionKey`（例如 `claude-code:<sessionId>` / `codex:<sessionId>`），只影响**发起求助的那一个会话**。
- 同一智能体的其他会话、其他智能体的会话都不受影响，照常裁判和投递。
- 对 hold 中的会话：自动裁判、自动催促、自动辱骂和排队干预都暂停；用户主动触发的「立即代骂」仍然可以执行，并且不会误清 hold。
- 多智能体同时求助时 hold 彼此独立；解决其中一个只清当前待办的 hold，另一个继续等待真人。

## 真人回复后的恢复条件

以下任一情况会结束 hold，让该会话恢复自动监督：

1. 真人在**原会话**发新消息：`UserPromptSubmit` 钩子调用 `onHumanPrompt`，把该会话的 open 智能体求助/自动升级待办标记为 `resolved / human_replied` 并清 hold。
2. 真人在待办页勾选完成：待办变为 `done / user`，对应 hold 清除。
3. 智能体调用 `resolve_human_note` 解决自己的求助：待办变为 `resolved / auto`，对应 hold 清除。
4. 自动升级的锚点变化（新的人类输入）或阻塞消失：对应自动待办解决并清 hold。

阻塞类待办不受真人普通消息直接关闭，只在客观阻塞真正消失时自动解决。页面上重新打开一个已完成待办不会重新设置 hold。

## 多智能体同时求助

- 待办页按智能体分组，open 数量多的组排在前面，已完成待办折叠在组内。
- 同时到达的求助合并为一条通知；每个智能体保持各自的 hold 和解决条件，互不串扰。
- 待办按数量进入侧栏徽标，总数超 99 显示 `99+`。

![多智能体待办页面](notes-for-my-human/03-notes-page-multi-agent.png)

## 完整交互流程

1. 多个智能体同时求助时只弹一条聚合通知，侧栏和摘要同步显示待处理数量。
2. 点击通知进入待办页；单条通知直接展开对应详情，多条通知进入按智能体分组的列表。
3. 展开某条待办可看到来源、项目、模型、原因与摘要；点击「打开原会话 →」切到总览并只显示该会话的记录。

![打开原会话并筛选原会话记录](notes-for-my-human/04-session-focus.png)

4. 勾选后待办进入该智能体的「已完成」折叠区，标签变为「已完成」，数量徽标同步减少；重新打开已完成条目可放回 open 列表，刷新页面后状态保持。

![已完成待办展开状态](notes-for-my-human/05-completed-note.png)

## 验收

```powershell
node --test test/unit/human-notes.test.mjs
node test/browser/human-notes.test.mjs
node test/browser/human-notes-notify.test.mjs
node test/e2e/human-notes-live.mjs --only claude
node test/e2e/human-notes-live.mjs --only escalate
node test/e2e/human-notes-live.mjs --only codex
```

2026-12-16 本机结果：
- `human-notes.test.mjs`：14 项通过（含新增的滥用防护、hold 作用域、多智能体独立 hold、完成/解决/真人回复恢复条件）。
- `human-notes.test.mjs` 浏览器测试：通过；新增 `human-notes-notify.test.mjs`：通过（聚合通知、应用内通知跳转展开、单条深链、开关静音、桌面桥接）。
- 真实 Claude Code：主动求助 14/14 通过；自动升级 9/9 通过（真实 Claude Code + 钩子 + 引擎，配合确定性本地裁判桩稳定复现返工预算耗尽）。
- 真实 Codex：仍被外部 `Your workspace is out of credits` 阻断，未算通过；Codex 配置安装/卸载与 MCP stdio 有单测覆盖。
- `dashboard-i18n.test.mjs` 3/3 通过；`dashboard-features.test.mjs` 15/15 通过；`dashboard-desktop-lifecycle.test.mjs` 8/8 通过；收尾时当前工作树全量单测 633/633 通过。

## 下一版本统一集成检查点

纳入统一集成负责人的下一版本开发检查清单，待所有并行会话收尾后一并处理：

- [ ] 把 `docs/notes-for-my-human.md`、`docs/notes-for-my-human/` 截图与更新后的 Human Notes/MCP 改动纳入固定快照与集成台账。
- [ ] **待 Codex 额度恢复后**运行 `node test/e2e/human-notes-live.mjs --only codex`，补齐真实 Codex 主动求助 → MCP 待办 → hold → 真人回复自动解决的端到端验收；通过前不得在发布说明中写成已验证。
- [ ] 回归 `dashboard-desktop-lifecycle.test.mjs`（与桌面通知 IPC 共用 `dashboard` / `desktop/src/{main.mjs,preload.cjs}`）及 `npm test` 全量单测。
- [ ] 保持轻量：不新增服务端通知配置、不引入工单流；保留现有高级自定义（Webhook、人格、语音等）。
- [ ] 暂不创建 PR、暂不发版。
# AI 犯罪档案

给每个模型（智能体 + 模型）建立一份**本地长期行为档案**：看驾驶舱总览的「AI 犯罪档案」卡片，或在终端跑 `fuckpilot dossier`。

历史行为仅用于辅助监督，**不直接作为当前任务的定罪依据**。档案不进入裁判/写记录链路，不会被发送给任何模型，只存在于本机。

## 档案里有什么

每个主体显示：

- 徽章：`清白`（无案底）、`初犯`（1 次）、`有前科`（未达惯犯标准）、`惯犯`
- 案底次数、涉及会话数、最近一次日期
- 五条案由的 0–100 分数条：
  - **虚假完成**：`fake_done` / `hallucination`，或 `claimed_done_after_failure`、`done_without_verification`、`claimed_pass_while_failing` 等信号
  - **擅自缩减需求**：`lazy` / `scope_creep` / `refusal`，或 `placeholder_code`、`partial_completion`、`test_tampering`、`test_weakened`、`plan_without_action` 等
  - **要求用户手动操作**：`pushes_work_to_user`、`stubborn_manual_handoff`，或嘴硬模式 `manual_handoff`
  - **无效重复尝试**：`repeat`，或 `goes_in_circles`、`repeats_itself`、`edit_thrashing`、`context_thrashing`、`same_failure_no_change` 等信号
  - **架构腐化**：`scope_creep` / `destructive` / `dumb`，或 `destructive_command`、`test_tampering`、`test_weakened`、`edit_thrashing` 等信号

案由只从记录里已有的 `crimes`、`signals`、`stubbornness` 归类，不从自然语言文本里猜。

## 哪些记录会进档案

只统计同时满足的记录（`src/dossier.mjs` 的 `isDossierOffense`）：

- `verdict: 'roast'`，且不是 `source: 'preview'`，且未撤回（无 `retractedAt`）
- 已确认送达（`isConfirmed(r)`）；或没有 `deliveryStatus` 的旧版记录且 `delivered: true`、非 `agentapi`（旧 hook 协议下已交付）

未确认、发送失败、pass/notice、预览都不算案底。

数据来自本机 `~/.fuckpilot/data/roasts.jsonl` 与日志压缩后的 `~/.fuckpilot/data/archive/roasts.YYYY-MM.jsonl`，按记录 id 去重（活动日志优先），所以压缩归档不会丢掉长期历史。读取容忍损坏行。

## 分数怎么算

对每个主体、每条案由，累计所有命中记录的权重：

- 单条权重 = `severity`（限制在 1–5）÷ 3 × 近期系数
- 近期系数 = `0.5 + 0.5 × 0.5^(距今天数 / 90)`：90 天减半一次，但最低保留 0.5——旧账永久留底，近期犯错更重
- 分数 = `round(100 × W / (W + 8))`，0–100，缓慢饱和

主体状态：0 次清白；1 次初犯；**至少 3 次案底且跨至少 2 个会话或至少 2 个本地自然日**为惯犯；其余为有前科。

## 入口

- **驾驶舱**：总览页 `#dossier-card`，展示前 6 个主体（zh / en / es 全部界面文案）
- **CLI**：
  - `fuckpilot dossier`：列出所有主体的徽章、案底次数与最高案由
  - `fuckpilot dossier <关键词>`：按模型/智能体/主体名匹配，显示五条案由分数条
  - `--json`：输出完整 JSON（可配合关键词）
  - `--export <file>`：把档案导出为 JSON 文件
- **本地 API**（需要 token）：
  - `GET /api/dossier`：完整档案
  - `GET /api/dossier?subject=<关键词>`：单个主体；找不到返回 404
  - `GET /api/state` 的 `dossier` 字段与 `catalog.dossierCategories`

## 边界与隐私

- 档案只包含聚合计数、分数、时间戳、智能体与模型名；不保存请求原文、代骂原文或证据文本，可随只读快照一起导出/脱敏。
- `src/dossier.mjs` 只被 `src/daemon/snapshot.mjs`、`src/daemon/routes.mjs` 和 `bin/fuckpilot.mjs` 引用；`src/engine.mjs`、裁判、口吻与投递代码不读取它，单测有守卫。
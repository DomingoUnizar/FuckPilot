# DECISIONS — global-commercial-ecosystem

> 决策记录（ADR-lite）：为什么这么做、否决了什么。
## AD1 版本化开放协议采用显式反馈确认和会话级安全停止 — 2026-12-11T14:09:31

- 背景：现有 /api/adapter/turn 仅同步返回，热键队列读取即删除，无法满足 SDK 的可靠确认与停止语义。
- 选择：保留旧 API；新增 /api/v1 协议，schema 文件随 npm 包发布；反馈轮询不删除，ACK 后删除；停止仅作用于目标会话并使在途判定失效。
- 理由：向后兼容现有扩展，同时让 TypeScript/Python SDK 共享幂等、可靠投递和安全停止契约。

# TASKS — global-commercial-ecosystem

> 由 `ad_state.py` 于 2026-12-11T16:50:20+01:00 生成；状态以 `state.json` 为准。

| ID | 状态 | 优先级 | 任务 | DoD | 依赖 | 验收 | 证据 |
|---|---|---|---|---|---|---|---|
| T1 | 完成 | P0 | 建立多模型目录、配置迁移与分供应商密钥存储 | D1, D5 | - | 3 条 | Focused migration/key/snapshot/backup regression 35/35 plus  |
| T2 | 完成 | P0 | 实现统一模型传输、连接探测与模型列表 | D1 | T1 | 3 条 | Controlled HTTP contracts cover OpenAI-compatible, Anthropic |
| T3 | 完成 | P0 | 接入模型选择、故障切换与供应商感知成本控制 | D1 | T2 | 3 条 | npm test -> 266 passed; model-client focused -> 14 passed; b |
| T4 | 完成 | P1 | 提供免命令行的模型供应商设置与自动检测界面 | D1, D4 | T3 | 3 条 | npm test -> 266 passed; test:dashboard -> full provider flow |
| T5 | 完成 | P0 | 定义版本化统一适配器协议与能力/验证等级 | D2, D3 | - | 3 条 | npm test -> 236 passed; focused contract regression -> 56 pa |
| T6 | 完成 | P0 | 发布零依赖 TypeScript SDK 与契约测试 | D2 | T5 | 3 条 | SDK real-daemon contract -> 5 passed; TypeScript 5.9.3 stric |
| T7 | 完成 | P0 | 发布标准库 Python SDK 与契约测试 | D2 | T5 | 3 条 | Python real-daemon contract 5/5 including retry/no-ACK and s |
| T8 | 待办 | P1 | 接入 OpenCode、Kiro 与 Aider 并实机分级 | D2, D3 | T5, T6 | 3 条 |  |
| T9 | 待办 | P1 | 接入 Cline、Roo Code 与 Kilo Code 并实机分级 | D2, D3 | T5, T6 | 3 条 |  |
| T10 | 待办 | P1 | 提供 OpenAI Agents SDK 自动反馈桥接 | D2, D3 | T6 | 3 条 |  |
| T11 | 待办 | P1 | 提供 Claude Agent SDK 与 Google ADK 自动反馈桥接 | D2, D3 | T7 | 3 条 |  |
| T12 | 待办 | P2 | 接入自动化平台与多智能体框架的 P1 通用桥接 | D2, D3 | T6, T7 | 3 条 |  |
| T13 | 待办 | P1 | 完成一键启用、诊断与异常自愈的桌面引导 | D4 | T4, T8, T9 | 3 条 |  |
| T14 | 待办 | P2 | 建立 Community/Pro 商业扩展边界且不加锁免费功能 | D5 | T1 | 3 条 |  |
| T15 | 待办 | P2 | 完成支持矩阵、三语文档与全链路发布验收 | D3, D4, D5, D6 | T3, T4, T8, T9, T10, T11, T12, T13, T14 | 3 条 |  |

## 验收判据明细

### T1 建立多模型目录、配置迁移与分供应商密钥存储（done）

- [x] 供应商目录包含 DeepSeek/OpenAI/Anthropic/Gemini/OpenRouter/Ollama/LM Studio/custom，默认仍为 DeepSeek Flash。
- [x] 旧 model/baseUrl/deepseekApiKey 配置无丢失迁移，新密钥按供应商保存且快照只显示掩码。
- [x] 新增配置单测通过，现有配置迁移测试不回归。

### T2 实现统一模型传输、连接探测与模型列表（done）

- [x] OpenAI 兼容、Anthropic Messages、Gemini generateContent 三类传输均由本地伪服务验证真实 HTTP 请求与响应。
- [x] 连接检测和模型列表对八类供应商返回统一结果，超时、401、429 与非 JSON 响应可观察且不泄露密钥。
- [x] DeepSeek 现有请求格式和成本结果保持兼容。

### T3 接入模型选择、故障切换与供应商感知成本控制（done）

- [x] 判定与人格学习统一通过模型路由层，主模型可配置，故障切换只针对网络/限流/服务错误。
- [x] 切换顺序、每模型成本和用量可复核，4xx 配置/鉴权错误不盲目重试。
- [x] 全量引擎与人格学习测试通过，无密钥进入 last-sent 或错误日志。

### T4 提供免命令行的模型供应商设置与自动检测界面（done）

- [x] 驾驶舱可选择供应商与模型、测试连接、保存凭据并配置本地服务，无需用户手改 JSON。
- [x] 连接状态、当前模型、故障切换与成本信息以中英西完整显示。
- [x] 相关 API、浏览器交互和配置安全测试通过。

### T5 定义版本化统一适配器协议与能力/验证等级（done）

- [x] 协议文档和机器可读 schema 描述 turn/tool/runtime 事件、判定响应、反馈拉取/确认与安全停止。
- [x] full/listen-only/experimental 为明确枚举，完整支持声明需四类能力证据。
- [x] 开放 REST 端点通过有效/无效版本、鉴权、幂等和停止语义契约测试。

### T6 发布零依赖 TypeScript SDK 与契约测试（done）

- [x] sdk/typescript 提供类型化客户端、提交回合、拉取反馈、确认与安全停止 API。
- [x] SDK 可在 Node>=20 无构建直接运行，并声明浏览器/ bundler 使用方式。
- [x] 本地真实 daemon 契约测试覆盖成功、鉴权失败、超时与服务端 blocker。

### T7 发布标准库 Python SDK 与契约测试（done）

- [x] sdk/python 提供类型化客户端、上下文管理器、提交回合、反馈确认与安全停止 API。
- [x] 支持 Python 3.10+ 且运行时不依赖第三方包。
- [x] 本地真实 daemon 契约测试覆盖成功、鉴权失败、超时与服务端 blocker。

### T8 接入 OpenCode、Kiro 与 Aider 并实机分级（pending）

- [ ] 自动发现配置与日志路径，只安装宿主公开支持的监听机制。
- [ ] 每个宿主分别记录监听、代骂、反馈、停止的真实验证证据；未实机项目保持 experimental。
- [ ] 安装/卸载保留用户配置，安全停止和异常路径有自动化测试。

### T9 接入 Cline、Roo Code 与 Kilo Code 并实机分级（pending）

- [ ] 复用 VS Code 扩展宿主能力但不假设三个扩展配置完全相同。
- [ ] 每个扩展分别记录监听、代骂、反馈、停止的真实验证证据；未实机项目保持 experimental。
- [ ] 安装/卸载保留用户配置，安全停止和异常路径有自动化测试。

### T10 提供 OpenAI Agents SDK 自动反馈桥接（pending）

- [ ] 通过公开 Agents SDK 生命周期接口提交真实 run/tool 事件并回传 roast，不修改宿主全局配置。
- [ ] 框架未安装时给出可选依赖提示，核心 FuckPilot 不受影响。
- [ ] 契约测试与可运行的最小示例验证停止和异常路径。

### T11 提供 Claude Agent SDK 与 Google ADK 自动反馈桥接（pending）

- [ ] 分别使用公开生命周期接口接入，事件字段与支持等级独立验证。
- [ ] 框架未安装时给出可选依赖提示，核心 FuckPilot 不受影响。
- [ ] 契约测试与最小示例覆盖反馈、安全停止和异常路径。

### T12 接入自动化平台与多智能体框架的 P1 通用桥接（pending）

- [ ] n8n/Dify/Flowise 与 LangGraph/CrewAI/AutoGen 均有明确接入点和独立支持矩阵。
- [ ] 不能自动反馈的平台只标 listen-only，不通过手工复制冒充自动闭环。
- [ ] 最小示例与契约测试覆盖幂等、停止和错误处理。

### T13 完成一键启用、诊断与异常自愈的桌面引导（pending）

- [ ] 首次启动显示真实检测结果并一键启用可用适配器，不显示未检测项为已检测。
- [ ] 自动修复仅重放安全安装操作，平台授权清晰转交用户，不操作鼠标键盘。
- [ ] 桌面 E2E 覆盖首次配置、部分失败、自愈、更新与安全停止。

### T14 建立 Community/Pro 商业扩展边界且不加锁免费功能（pending）

- [ ] 文档和类型化接口定义可选云模型、账号、额度、订阅与同步边界，不包含真实支付实现。
- [ ] 无云端配置时全部现有本地功能可用，客户端与示例不存在服务端密钥。
- [ ] 许可、备份导出和安全扫描验证核心仍 MIT 且密钥不外发。

### T15 完成支持矩阵、三语文档与全链路发布验收（pending）

- [ ] 支持矩阵逐项链接真实验证记录，不将 mock 结果标为实机完整支持。
- [ ] README 中英西、SDK 文档、协议文档和升级指南与最终实现一致。
- [ ] npm test、浏览器测试、桌面可用范围测试、release-scan、npm pack --dry-run 全通过并完成阶段提交。

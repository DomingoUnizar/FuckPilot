# 参与 FuckPilot 贡献

[English](CONTRIBUTING.md) · **简体中文** · [Español](CONTRIBUTING.es.md)

感谢你愿意帮忙。FuckPilot 只骂 **AI 编程智能体**，从不骂人；不会写代码也完全可以参与。贡献按 [MIT 许可证](LICENSE) 接收，每一项被采纳的贡献（无论是否写代码）都会记入 [CONTRIBUTORS.md](CONTRIBUTORS.md)。请先阅读[行为准则](CODE_OF_CONDUCT.md)，以及我们如何兼顾[开源与商业化](docs/community/open-source-and-commercial.zh-CN.md)。

不知道从哪开始？访问[社区主页](https://fuckpilot.todomingo.company/zh/community/)，打开 FuckPilot 驾驶舱里的 **社区** 标签页，或者到[讨论区](https://github.com/DomingoUnizar/FuckPilot/discussions)提问。

## 无需编程

| 我想… | 这样做 |
|---|---|
| 修改翻译或新增语言 | 打开[翻译表单](https://github.com/DomingoUnizar/FuckPilot/issues/new?template=translation.yml)，写明位置、原文和你的改法。 |
| 分享我做的人格 | 在驾驶舱 **嘴替与工坊** 创建人格，导出分享码，用[人格包表单](https://github.com/DomingoUnizar/FuckPilot/issues/new?template=persona_pack.yml)投稿。 |
| 分享名场面 | 在 **名场面与战绩** 导出脱敏卡片，发到[讨论区 › Show and tell](https://github.com/DomingoUnizar/FuckPilot/discussions/categories/show-and-tell)。 |
| 反馈 Bug | 用[问题表单](https://github.com/DomingoUnizar/FuckPilot/issues/new?template=bug_report.yml)写明版本、步骤、预期和实际结果。 |
| 测试我的系统或智能体 | 用[兼容性表单](https://github.com/DomingoUnizar/FuckPilot/issues/new?template=adapter_evidence.yml)提交，只验证到一步也有价值。 |
| 改进界面设计 | 用[设计反馈表单](https://github.com/DomingoUnizar/FuckPilot/issues/new?template=design_feedback.yml)附截图或草图。 |
| 提功能建议 | 到[讨论区 › Ideas](https://github.com/DomingoUnizar/FuckPilot/discussions/categories/ideas)讨论，或用[功能建议表单](https://github.com/DomingoUnizar/FuckPilot/issues/new?template=feature_request.yml)。 |

新手任务带有 [`good first issue`](https://github.com/DomingoUnizar/FuckPilot/issues?q=is%3Aissue%20is%3Aopen%20label%3A%22good%20first%20issue%22) 和 [`no-code`](https://github.com/DomingoUnizar/FuckPilot/issues?q=is%3Aissue%20is%3Aopen%20label%3A%22no-code%22) 标签。在 Issue 下留言即可认领，维护者会把它分配给你。

## 需要编程

- **修复或开发功能。** 从 [`good first issue`](https://github.com/DomingoUnizar/FuckPilot/issues?q=is%3Aissue%20is%3Aopen%20label%3A%22good%20first%20issue%22) 开始；较大的改动请先查看[路线图](docs/ROADMAP.zh-CN.md)。
- **直接改翻译文件。** 驾驶舱文案在 `dashboard/i18n/{zh,en,es}.js`，命令行在 `src/i18n/cli.mjs`，扩展在 `extension/_locales/*/messages.json`，官网在 `site/lib/copy.mjs`，社区文案在 `dashboard/js/community-data.js`。各语言的键名保持一致。
- **接入新智能体。** 使用[开放 Adapter 协议](docs/protocol/adapter-v1.md)和 `sdk/` 中的 TypeScript / Python SDK，并用[兼容性表单](https://github.com/DomingoUnizar/FuckPilot/issues/new?template=adapter_evidence.yml)记录真实宿主证据。
- **社区数据。** 参与方式、路线图、标签和贡献者名单都来自 `dashboard/js/community-data.js`。修改后运行 `node scripts/community-sync.mjs` 重新生成 `CONTRIBUTORS.md`、`docs/ROADMAP*.md` 和 `.github/labels.yml`。

本地检查：

```sh
npm ci
npm test
npm run release-scan
npm pack --dry-run
```

各类改动需要的验证（供应商、协议与 SDK、驾驶舱与扩展、安装器、浏览器验收、演示与语气）详见[英文指南](CONTRIBUTING.md#run-relevant-checks)。

使用虚构输入并隔离测试目录。分享证据前删除模型 Key、令牌、私有地址、账号标识、个人路径和用户对话。安全问题不要公开发布，私下报告方式见 [SUPPORT.md](SUPPORT.md)。

## Issue 与 PR 流程

1. **提 Issue。** 每个表单都会自动加上类型标签和 `needs-triage`。维护者会在几天内分拣，视情况加上 `good first issue`、`help wanted` 或 `roadmap` 并回复。
2. **认领。** 留言“我想做这个”。认领后 14 天无进展，任务会重新开放。
3. **提交 PR。** 保持改动聚焦，按 [PR 模板](.github/pull_request_template.md)填写。首次贡献者会收到附带这些链接的欢迎消息。
4. **评审。** 维护者独立复现关键路径、核对证据，然后合并或请你修改。翻译和人格尽量由母语或熟练使用者评审。
5. **署名。** 合并代码或采纳非代码贡献后，维护者会把你加入 `CONTRIBUTORS` 并运行同步脚本。

修改人格或语气时，请提供多个真实案例的前后对照。代骂只针对智能体。

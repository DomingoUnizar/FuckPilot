# HANDOFF — global-commercial-ecosystem

- 更新时间：2026-12-11T17:13:36+01:00
- 模式：stopped
- 已完成迭代：7 / 40
- 当前任务：无
- 最近完成：T4 提供免命令行的模型供应商设置与自动检测界面
- 下一步：v1.2.0 发布收尾；只验证受修改影响的安装包、CI 和三语文档，不恢复 T8–T15 扩展。
- 阻塞：远程四平台 CI 未通过前不得发布；未验证适配不得标为正式支持。

## 版本收尾记录
- T8 仅完成宿主调查和隔离探测，无适配器产品代码；T8–T15 已归档到 `docs/ROADMAP.md`。
- 已修复桌面资源与安装后 app 的 schema 遗漏、Cursor 自动化身份扫描误报。
- 受影响回归 19/19；真实 Windows NSIS `1.2.0` 安装与 ci-smoke 通过；发布扫描、npm dry-run 110 条目通过。

## 最近一次测试
- [pass] provider-ui-release-final — dashboard flow passed; extension 6/6; release scan clean; 110 npm entries including dashboard/js/providers.js; mainline diff clean（2026-12-11T16:50:19）

## 恢复步骤
1. `ad_state.py status` 掌握全局
2. 只读当前任务涉及的代码与本文档
3. `ad_state.py guard`，按判定继续

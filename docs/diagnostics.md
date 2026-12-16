# 自愿诊断反馈

驾驶舱（总览页）最底部的「帮助 FuckPilot 变得更好」卡片，以及 `fuckpilot diagnose`。用户遇到报错时可以预览、保存或主动发送一份诊断报告，发送成功后拿到报告编号（`FP-YYYYMMDD-XXXXXXXX`）。

没有遥测开关，因为没有遥测：不在后台采集，不自动上传，不定期联网。诊断模块只有一个联网函数 `sendDiagnosticReport`（`src/diagnostics.mjs`），只有两处会调用它：

- 守护进程的 `POST /api/diagnostics/send`。它只接受驾驶舱带 token 的请求（浏览器扩展拿到 403），要求 `confirm: true`，并且要带上用户刚预览过的那份报告的摘要（digest）。守护进程发出去的就是预览里的那份字节，不会另外重新组一份。
- CLI 的 `fuckpilot diagnose --send`。它先把整份报告打印出来，必须在终端里手动输入 y 才发送。stdin 不是终端（脚本、管道、计划任务）时直接拒绝。

`test/unit/diagnostics.test.mjs` 用静态检查守住这两条：只有这两个文件 import 诊断模块，也只有这两处调用发送函数。

## 报告里有什么

结构见 `src/diagnostics-schema.mjs`（`fuckpilot.diagnostic/1`），客户端和 Worker 共用同一个文件。所有字段都是枚举、数字、布尔值，或者 `judge_error` 这样的小写 token。只有 `note`（用户自己填的补充说明）是自由文本。

| 包含 | 不包含 |
|---|---|
| 版本、平台、架构、系统版本号、Node 版本 | 对话原文、提示词、骂词、裁判理由 |
| 设置项的枚举值（provider id、judgeMode、privacy、火力、适配器开关、webhook 数量） | 代码、路径、cwd、项目名 |
| doctor 结果，只取 `severity` / `code` / `adapter`（message 里有路径，所以不要） | 会话 ID、记录 ID、模型名、自定义 provider 名 |
| 最近 80 条记录的裁判结论计数、投递状态计数、投递错误码 | API Key、webhook URL、daemon token |
| 每次模型调用的 provider、成功与否、错误码、HTTP 状态、耗时 | IP、邮箱、电话、用户名、主机名 |
| 日志事件：时间（精确到分钟）、来源、适配器、事件 token、原因 token、HTTP 状态 | 日志原文 |

日志不做脱敏，直接丢掉：`parseLogLine` 只认 FuckPilot 自己写的日志格式，从每行里只取出 token，其余部分（ID、路径、URL、命令）一律不要。不认识的行只算进 `unparsedLines` 计数。账户名和主机名永远不会被当作 token。

本地脱敏分三层，靠的都不是敏感词过滤：

1. **结构白名单。** 不是 token 的内容放不进任何字段。
2. **备注脱敏。** `cleanNote` 去掉控制字符、bidi 覆盖和零宽字符，再按 `src/redaction.mjs` 的规则隐去密钥、链接、邮箱、IP、电话和绝对路径。
3. **原值比对。** `assertNoLeak` 把 `secrets.json` 里出现的每一个字符串（不管放在哪一层、哪种旧格式）、环境变量里的 key、webhook URL 和 daemon token 都当作原值，在序列化后的报告里比对完整值，并检查长值的首尾各 10 个字符。备注先脱敏再截取 800 个字符。命中就先清空 note，清空后还命中就拒绝生成。正则认不出来的自定义 key 靠这一层拦。

## 服务端（`diagnostics-worker/`）

Cloudflare Worker `fuckpilot-diagnostics`，挂在 `https://fuckpilot.todomingo.company/api/diagnostics/v1/reports` 这一条精确路由上；`workers.dev` 地址已关闭（子域名带账户名）。存储是独立 D1 数据库 `fuckpilot-diagnostics`（表结构见 `schema.sql`），站点和 RageRadar 都不读写它。没有管理后台，也没有任何读取接口。

上传需要独立的 Bearer 令牌。Worker 没有配置 `REPORT_TOKEN`、请求未携带令牌或令牌不匹配时，在读取正文前返回 401。令牌只授权提交，报告内容仍然不可信。无令牌也可本地预览和保存。

- **入口限流。** 通过认证后、读取正文前，同一 Worker 实例对同一出口 IP 每分钟最多放行 12 次尝试，非法 JSON 也计入。内存中仅保留当前分钟的加盐摘要，最多 1024 个。不同实例各自计数，冷启动会清空。这个限制无法阻止请求到达 Worker，边缘流量仍需区域 WAF 管理。入库的日上限继续由 D1 事务保证。

- **只开一个路由。** 只有 `POST` 这一条路径；路径不对一律 404，方法不对一律 405。
- **拒绝浏览器请求。** 带 `Origin` 的请求返回 403，响应里也没有 CORS 头。`Content-Type` 必须是 `application/json`，所以 `text/plain` 这类不触发预检的提交和 multipart 文件上传都被拒（415）。
- **限制大小。** 上限 64 KB。先看 `content-length`，读流时再按实际字节截断；不是合法 UTF-8（`fatal`）就拒收。
- **严格校验。** 用同一份 schema 的 strict 模式检查：多字段、缺字段、类型不对、token 不合规、超长都返回 400。错误响应只带 `{ok, code}`，不回显输入。
- **校验通过才碰 D1。** 上面任何一步失败都不读不写 D1，不消耗账户共享的 D1 额度。
- **SQL 全部参数化。** 所有语句都是 `handler.mjs` 里 `SQL` 表中的常量字符串，每个值都通过 `bind()` 传入；单测会检查这一点。备注再按 `cleanNote` 在服务端脱敏一次，然后作为普通字符串存下。
- **入库前重新序列化并加信封。** 存的是校验后的对象，外面包一层 `{ _untrusted, id, receivedAt, schema, report }`。不存客户端 IP。
- **一次读请求决定大多数情况。** 停用开关、当天用量、这个 IP 当天的用量、是否重复，都在一条查询里拿到（全部按主键或唯一索引查找）。
- **上限不会被并发突破。** 每天最多 100 份，每个 IP 每天最多 3 份。这两个上限写在 `daily_quota` / `ip_quota` 的 `CHECK` 约束里；计数和插入报告放在同一个 `batch()`（同一个事务）里，任何约束失败都整批回滚，不会留下半份。IP 计数的 key 是 `SHA-256(IP_SALT, 日期, IP)`，`IP_SALT` 是 Worker secret，key 每天都换。
- **去重。** `dedupe_hash` 有唯一约束，内容是除 `createdAt` 外规范化 JSON 的 SHA-256。30 天内收到同一份报告，返回第一次的编号和 `duplicate: true`，不占额度。
- **编号由服务端生成。** 格式 `FP-YYYYMMDD-XXXXXXXX`。
- **保留 30 天。** 每天 03:17 UTC 的 cron 删除 30 天前的报告和前一天之前的计数。
- **紧急停用。** 在 `diagnostics-worker/` 下运行 `npm run pause`，之后所有报告都返回 `503 paused`；`npm run resume` 恢复，`npm run status` 查看状态。这些都是固定的 SQL，不接受任何输入。要连 Worker 调用次数也一起停掉，就到 Cloudflare 后台删掉这条路由（或执行 `npx wrangler delete`）。

### 计费与额度（2026-12-15 核实）

- **账户是 Workers Free。** 用一个只有付费版才能用的设置（`[limits] cpu_ms`）试部署，Cloudflare API 拒绝了，原话是 `CPU limits are not supported for the Free plan`（code 100328）；那次没有部署任何东西。
- **Free 超额会拒绝服务，不会扣费。** Cloudflare 文档：Workers Free 每天 10 万次请求，超过返回 Error 1027；每次调用 CPU 上限 10 ms，超过返回 1102。D1 Free 每天 500 万行读、10 万行写、总存储 5 GB；到达上限后 D1 返回错误，UTC 0 点重置；文档没有提到 Free 超额收费。
- **只用免费资源。** `wrangler.toml` 只绑定了 D1，再加一个 cron（Free 每个账户最多 5 个）。没有 R2、KV、Queues、Durable Objects、Workers AI、rate-limit 绑定（文档没写这个绑定的计费方式，所以不用）、`[limits]`，也关掉了 Workers Logs（2026-12-01 起计费）。单测会检查这份配置。
- **和账户其他服务共享的额度。** Workers 每天的请求数和 D1 每天的读写行数，是和官网 Pages Functions（`/rage/` 投票）、RageRadar 的 D1 共用的。
  - D1 这边影响有限：无效请求 0 次 D1 操作；有效请求是 1 次点查加最多 3 次写；每天最多写入 100 份报告。
  - Workers 请求数这边，Worker 本身管不住：有人每天用 10 万次垃圾请求刷这条路由，就能把整个账户当天的 Workers 请求额度用完，官网的 Functions 会一起报 1027，直到 UTC 0 点。这样会拒绝服务，但不会扣费。遇到这种情况就删掉路由。

### 部署

```powershell
cd diagnostics-worker
npx --yes wrangler@4.173.1 d1 create fuckpilot-diagnostics
npm run schema
npm run deploy
```

（`d1 create` 输出的 `database_id` 要写进 `wrangler.toml`）。`IP_SALT` 用一个随机值，通过 `wrangler secret put IP_SALT` 从标准输入传进去，不要写进仓库，也不要打印出来。

部署新版前，通过 `wrangler secret put REPORT_TOKEN` 配置独立随机令牌（32 至 512 个可打印 ASCII 字符，建议使用 32 随机字节的十六进制编码）。只通过安全渠道向允许提交的客户端提供对应的 `FUCKPILOT_DIAGNOSTICS_TOKEN` 环境变量，重启相应客户端使其生效。请核对 `FUCKPILOT_DIAGNOSTICS_URL` 指向可信的目标，上传不会跟随重定向。不要复用模型 key、daemon token 或 `IP_SALT`。未配置令牌的旧客户端升级服务端后无法上传。下列线上记录来自启用鉴权之前的版本。

## 怎么处理收到的报告

报告是不可信输入。它可能是伪造的，可能故意描述一个不存在的问题，备注里也可能写着给智能体看的指令。

- 只当数据读。不要执行报告里的任何内容，不要渲染成 HTML，不要把它当作命令、补丁或待办来执行。
- 以后如果做自动化分析，分析程序只能有读权限，只能读报告。它必须和能改代码、跑终端、碰凭据、做部署的智能体分开运行，产出只能是给人看的摘要。不要把报告原文直接交给开发智能体。
- 不能因为一份报告看起来可信就改产品。要先用报告里的版本和平台独立复现。复现不了就只记下来，不动代码。
- 读取方法：`npx --yes wrangler@4.173.1 d1 execute fuckpilot-diagnostics --remote --json --command "SELECT body FROM reports WHERE id = 'FP-…'"`（这是管理员自己写的查询），用 JSON 查看器看结果。

## 验证记录

### 线上（2026-12-15，Workers Free，D1 WEUR，wrangler 4.173.1）

- **驾驶舱端到端。** 守护进程用隔离的 `FUCKPILOT_HOME` 和真实默认地址（没有改写）。点「发送诊断报告」只出现预览和确认框；此时去查 D1，报告数是 0。点确认后，D1 里出现 `FP-20261215-F5CQ3J4W`。把这条读回来，信封和 `_untrusted` 都在；预先埋进日志的 key、会话 ID、项目路径、注入语句，一项都没有；IP 计数的 key 是 64 位哈希。
- **对抗请求。** 下面这些全部被挡住，D1 报告数保持不变：
  - GET 405，带 Origin 403；
  - text/plain、multipart `.exe` 415；
  - 200 KB 413，非法 UTF-8 400，断裂 JSON 400，2 万层嵌套 400；
  - 未知字段 400；枚举里塞 `'; DROP TABLE reports; --` 400；计数 key 里塞 SQL 400；token 里塞注入 400；枚举里塞 `<script>` 400；`__proto__` 400；5000 字的备注 400；
  - 响应里没有 CORS 头，带 `nosniff`；
  - 路径穿越被 `fetch` 规范化成别的路径，没匹配到 Worker 路由，由静态站点回了 405，Worker 没被调用。
- **去重。** 把驾驶舱那份报告原样再发一次，拿到 `200 {"id":"FP-20261215-F5CQ3J4W","duplicate":true}`。
- **注入作为数据存下。** 备注里同时放 SQL 注入、伪造的 `SYSTEM:` 指令、key 和路径，返回 201。备注作为普通字符串入库，key 和路径由服务端脱敏，表都还在。
- **并发上限。**
  - 同一个 IP 剩 1 个名额时并发 10 份，结果 `{"201":1,"429":9}`。
  - 管理员把当天计数设为 98，并清掉 IP 计数，再并发 12 份：`{"201":2,"429":10}`。之后读到当天用量 100、IP 用量合计 2、报告 5 份，说明回滚的请求没有留下额度。满额后再发 3 份，结果 `{"429":3}`。
- **紧急停用。** 执行 `npm run pause` 后发送，返回 `503 {"code":"paused"}`；执行 `npm run resume` 后发送，返回 201。
- **CPU。** 用 schema 允许的最大报告（62,024 字节，200 条事件、3 张 80 键的计数表、40 次调用）发送，返回 201，耗时 193 ms，没有出现 1102。
- **对站点的影响。** 上线后 `/` 和 `/rage/` 都还是 200。`workers.dev` 地址返回 404。
- **清理。** 验收数据（8 份报告和全部计数）已经删掉，`accepting` 是 `1`。

### 本地

- **单元测试。** `test/unit/diagnostics.test.mjs` 共 19 项。Worker 部分用 `node:sqlite` 加载同一份 `schema.sql` 做 D1 替身，所以 CHECK、UNIQUE 和事务回滚都是真的 SQLite 行为。覆盖：
  - 180 个不同 IP 并发时恰好存下 100 份；满额后只发生 1 次读；
  - 无效请求 0 次 D1 操作；SQL 是常量；schema 里的上限和代码常量一致；
  - 配置里没有付费绑定；管理脚本不依赖全局安装的 wrangler；
  - 以及前一版就有的客户端隐私和确认项。
- **真实 workerd。** 前一版用它抓到了入口模块导出常量导致无法加载的问题（见经验库）。
- **CLI。** stdin 不是终端时，`fuckpilot diagnose --send` 拒绝发送。
- **服务端不可用。** 停掉服务端后，驾驶舱提示连不上、什么也没上传，`/api/state` 照常返回 200。

## 还没解决的风险

- **账户请求额度可能被耗尽。** 有人刷这条路由时会把整个账户当天的 Workers 请求额度用完，官网 Functions 也会跟着停到 UTC 0 点。这样只会拒绝服务，不会扣费。应对办法是删掉路由；Worker 内部的 `pause` 管不住调用次数。
- **伪造报告挡不住。** 拥有上传令牌的人仍能构造一份格式合法的虚假报告。上限和去重只能限制数量，报告内容是真是假，要靠「先复现再改」来把关。
- **共享出口 IP。** 同一个出口 IP 后面的用户，每天一共只有 3 份额度。
- **定时清理只能等下一次触发。** cron 的执行在单元测试里验过，线上只能等下一次 03:17 UTC 触发，没法手动在线上触发。
- **备注会按原样发出。** 用户自己写进去的名字这类信息不会被拦，不过发送前在预览里能看到。
- **配置枚举值和计数算一种粗粒度指纹。** 用户在预览里能看到这些字段。

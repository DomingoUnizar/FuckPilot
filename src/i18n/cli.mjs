import { createT } from './index.mjs';
import { CONTROL_CATALOG } from './control.mjs';

const zh = {
  crimeLangCode: 'zh-CN',
  ttsLangCode: 'zh-CN',
  ttsSampleText: '不是吧，测试都没跑就敢跟我说全过了？长点记性行不行！',
  momentsMarkdownLang: 'zh',

  installHeader: '🔥 FuckPilot — 让 AI 去骂 AI。\n   安装中…\n',
  adapterWired: '已接管',
  adapterAlmostWired: '还差一步',
  adapterNotFound: '没装',
  dashboardLabel: '驾驶舱',
  installFoundKey: '\n这台电脑上已经有一把 DeepSeek Key：{source}（{masked}）。就用它？[Y/n] ',
  installNeedKey: '\n可选：填一把 DeepSeek API Key，糊弄和甩锅也抓得到。不填也行，本地规则已经在值班。',
  installPasteOrOpen: '粘贴 Key 回车；直接回车，我帮你打开 DeepSeek 拿 Key 的网页：',
  installPasteAfterOpen: '拿到了就粘贴到这里（回车跳过，之后在驾驶舱里填也行）：',
  installBrowserPrompt: '\n也在浏览器里骂 ChatGPT / Claude 网页版吗？[y/N] ',
  installNoKeyYet: '\n  🔥 没连模型也在值班：测试红着说过了、没跑说跑了，当场开骂。想抓得更细，在驾驶舱里连上模型：{target}',
  installDone:
    '\n🔥 搞定。从现在起全自动：开机自己启动，挂了自己爬起来，更新也不用重新授权。\n   去干活吧，骂人的事交给我。',

  extensionMissing: '❌ 没找到扩展文件，先运行 fuckpilot install',
  extensionHelpOpened:
    '\n  🧩 扩展页和扩展文件夹已经打开了。\n     1. 打开页面右上角的「开发者模式」\n     2. 把扩展文件夹拖进页面（或点「加载已解压的扩展程序」选它）\n     扩展文件夹：{dir}',
  extensionHelpClosed:
    '\n  🧩 扩展页：打开 Chrome 或 Edge 的扩展程序页面。\n     1. 打开页面右上角的「开发者模式」\n     2. 把扩展文件夹拖进页面（或点「加载已解压的扩展程序」选它）\n     扩展文件夹：{dir}',

  uninstallPurged: '已彻底删除 ~/.fuckpilot。',
  uninstallKept: '钩子已拆除，数据保留在 ~/.fuckpilot（加 --purge 一起删）。',

  keyNotFoundEnv: '没找到可用的 DeepSeek Key 环境变量',
  keyUsingSource: '使用 {source}',
  keyPrompt: 'DeepSeek API Key: ',
  keyChecking: '  验钥匙中… ',
  keyAmmoLoaded: '弹药已上膛',

  daemonStopped: '已停止。运行 fuckpilot start 再开。',
  daemonNotRunning: '没在运行',

  stateRoasting: '🟢 开骂中',
  statePaused: '⚪ 已暂停',
  labelFire: '火力',
  labelPersona: '人格',
  labelLanguage: '语言',
  labelUi: '界面',
  labelPrivacy: '隐私',
  labelJudge: '审查',
  labelBudget: '每日预算',
  labelInstalledAt: '安装时间',
  labelApiKey: 'API Key',
  apiKeyMissing: '未设置，本地规则值班中',
  apiKeyOptional: '无需密钥',
  labelDaemon: 'Daemon',
  daemonNotRunningBadge: '⚪ 未运行',
  adapterFoundNotWired: '检测到但未接管 (fuckpilot install)',
  adapterNotInstalled: '未安装',
  adapterInvalidHook: 'Hook 异常',

  doctorHeader: 'FuckPilot v{version}  Node {nodeVersion}  配置 v{configVersion}',
  configInvalidLabel: '无效',
  doctorRuntimeLabel: '运行时',
  systemNodeLabel: '系统 Node',
  doctorTtsLabel: '语音',
  ttsOn: '开启',
  ttsOff: '关闭',
  noSystemTts: '无系统语音后端',
  doctorWorkshopSummary: '工坊: {packs} 个已安装人格包  ·  Webhooks: {enabled}/{total}  ·  脱敏自检: {redaction}',

  statsSummary: '代骂 {delivered} 次 · 判了 {judged} 轮 · 替你打了 {chars} 字（约 {minutes} 分钟）',
  labelRoastedCount: '挨骂',
  labelDumbRate: '欠骂率',
  bestRoastSoFar: '本期最佳骂句',

  angerOn: '🌡️ 渐进愤怒模式已开启（火力随连续受气递增，冷却后自动消气）',
  angerOff: '🔥 已切回固定火力模式',
  angerReset: '🧊 所有会话愤怒值已清零',
  angerStatus: '模式: {mode}  ·  当前愤怒值: {level}% ({stage})  ·  有效火力: {fire}/{ceiling}  ·  脾气: {patience}',

  stubbornOn: '🛡️ 嘴硬识别已开启（结合实际改动与验证上下文，不误杀）',
  stubbornOff: '⚪ 嘴硬识别已关闭',
  stubbornStatus: '嘴硬识别: {state}  ·  累计命中: {hits}',
  toggleOn: '🟢 已开启',
  toggleOff: '⚪ 已关闭',

  voiceNone: '还没有个人嘴替档案。用 `fuckpilot voice import <file>` 或 `fuckpilot voice scan` 建立。',
  voiceProfileHeader: '🎙️ 个人嘴替档案 ({source}, {count} 条样本)',
  labelPatience: '脾气',
  labelTone: '口吻',
  labelCatchphrases: '口头禅',
  labelHabits: '习惯',
  labelAvoid: '避开',
  voiceNoSamples: '❌ 没从文件里提取到可用的用户吐槽样本。',
  voiceLearned: '✅ 已学习 {count} 条样本并启用「个人嘴替」（{method}）',
  voiceMethodLlm: '模型提炼',
  voiceMethodHeuristic: '本地启发式',
  voiceScanNone: '本地对话记录里没扫到明显的骂人/催促发言。',
  voiceScanFound: '扫到 {count} 条疑似吐槽发言：',
  voiceCleared: '🧹 个人嘴替档案已清除。',
  voiceEvolveOn: '🧬 个人嘴替持续进化已开启（本地静默学习吐槽风格与触发点）',
  voiceEvolveOff: '⚪ 个人嘴替持续进化已关闭',
  voiceEvolveResetDeleted: '🧹 进化学习档案已重置并清除。',
  voiceEvolveResetPreserved: '🧹 进化学习记录已重置（保留已导入样本）。',
  voiceEvolveResetEmpty: '还没有进化学习记录可重置。',
  voiceEvolveHeader: '持续进化: {state}',
  voiceEvolveStage: '  ·  Lv.{stage} (观察 {observed} / 吐槽 {rants})',
  voiceEvolveEmpty: '  暂无学习数据。运行 `fuckpilot voice evolve on` 开启本地学习。',
  labelSwears: '常用狠词',
  labelTriggers: '高敏触发点',
  labelLengthStyle: '篇幅风格',
  labelAvg: '均长',
  labelPerAgentTolerance: '各智能体耐受度',
  voiceAgentToleranceRow: '    · {agent}: {patience} (轮次 {turns}, 吐槽 {rants}, 弃用 {abandons})',
  labelAbandonmentThreshold: '弃用临界点',
  voiceAbandonStats: '平均 {avg} 轮放弃（共 {events} 次）',
  voiceAbandonNone: '暂无弃用记录',
  voicePreviewNone: '还没有个人嘴替档案。用 `fuckpilot voice import <file>` 建立或开启 `fuckpilot voice evolve on`。',

  reportBadDateFormat: '❌ 日期格式必须是 YYYY-MM-DD',
  reportInvalidDate: '❌ 无效日期',
  reportHeader: '📊 每日受气报告 ({date})',
  reportSummary: '  挨骂 {roasts} 次（送达 {delivered}） · 放过 {passes} 轮 · 共判 {judged} 轮 · 省了 {chars} 字（约 {minutes} 分钟）',
  reportAgentRow: '  · {name} 挨骂 {roasts} ({pct}%)  常见罪名 {crime}',
  reportBestRoast: '\n今日最狠一句 ({agent}):',

  statusOn: '🟢 开骂',
  statusOff: '⚪ 暂停',

  momentsNone: '还没有可分享的名场面记录。',

  workshopHeader: '🧩 社区人格工坊 · 精选包：',
  workshopInstalledBadge: '[已安装]',
  workshopCustomHeader: '\n已安装的自定义人格：',
  workshopInstalledMsg: '✅ 已安装人格：{name} ({id})',
  workshopUninstalledMsg: '🧹 已卸载人格 {id}',
  workshopUninstalledResetSuffix: '（已恢复默认人格）',
  workshopNotInstalledMsg: '➖ 未找到已安装的人格 {id}',

  langCurrent: '🌐 当前骂人语言：{current}（可选：{options}）',
  langUnknown: '❌ 不支持的语言代码：{code}\n可选：{options}',
  langUpdated: '🌐 骂人语言已设为 {code}（{name}）',

  uiUsage: '用法：fuckpilot ui <auto|zh|en|es-ES|es-419>',
  uiCurrent: '🌐 当前界面语言：{current}（可选：{options}）',
  uiUpdated: '🌐 界面语言已设为 {value}（{name}）',

  slangUsage: '用法：fuckpilot slang <auto|neutral|MX|AR|CO|CL>',
  slangCurrent: '🗣️ 当前西语俚语偏好：{current}（实际生效：{effective}，可选：{options}）',
  slangUpdated: '🗣️ 西语俚语偏好已设为 {value}',

  privacyStrict:
    '严格模式：不发送任何代码。改动只报「改了哪个文件、几行、有没有 TODO」，命令输出只留测试结果那几行。',
  privacyStandard:
    '标准模式：发送截短的命令和输出片段（已打码）。读到的文件内容、密钥、你的用户路径不发送。fuckpilot privacy strict 换成严格模式。',

  judgeEveryTurn: 'every_turn（每轮都审）',
  judgeSmart: 'smart（智能省钱推荐）',
  judgeSuspicious: 'suspicious（只审可疑的）',

  sentNothing: '还没发过任何东西。',
  exportSummary: '📦 {records} 条记录 → {dir}{redacted}',
  exportRedactedSuffix: '（已脱敏）',
  backupExported: '📦 已导出便携备份（不含 API Key） → {out}',
  backupImported: '✅ 已恢复便携备份：人格包 {personas} 个 · 个人嘴替 {voice} · 收藏 {pinned} 条',
  backupVoiceRestored: '已恢复',
  backupVoiceUnchanged: '未包含',

  roastNowDelivered: '已送达',
  roastNowLoaded: '已排队，等待客户端确认',

  ttsOnMsg: '🔊 语音代骂已开启（以后收到新吐槽将自动开口开喷）',
  ttsOffMsg: '🔇 语音代骂已关闭',
  ttsStatusLine: '语音代骂: {state}  ·  引擎: {engine}  ·  系统后端: {backend}',
  ttsUnavailable: '不可用',
  ttsDetailsLine: '  音色: {voice}  ·  语速: {rate}x  ·  音量: {volume}%  ·  最低严重度: {minSeverity}/5',
  ttsPolicyLine: '  脏话消音: {sfw}  ·  勿扰时段: {quiet}',
  ttsCustomLine: '  接口: {endpoint}  ·  模型: {model}  ·  API Key: {keyState}',
  ttsEndpointUnset: '未设置',
  ttsKeySet: '已设置',
  ttsKeyNone: '未设置',
  ttsFlagOn: '开启',
  ttsFlagOff: '关闭',
  ttsVoicesHeader: '可用音色 ({backend}):',
  ttsNoLocalBackend: '无本地引擎',
  ttsDaemonSpoke: '🔊 已触发试听：{text}',
  ttsLocalSpoke: '🔊 本地试听：{text}',
  ttsStopped: '⏹️ 已停止语音朗读',
  ttsNothingSpeaking: '⚪ 守护进程未运行或当前无朗读',

  dossierNone: '🗂️ 犯罪档案还是空的。等模型第一次被实锤代骂后，这里会自动建档。',
  dossierHeader: '🗂️ AI 犯罪档案 · {subjects} 个模型 · 共 {offenses} 次案底',
  dossierSubjectRow: '  {badge} {subject} — {offenses} 次案底 · 最高：{top}',
  dossierDetailTitle: '🗂️ {subject} · 本地长期行为档案',
  dossierMeta: '{badge} · 案底 {offenses} 次 · 涉及 {sessions} 个会话 · 最近 {last}',
  dossierCategoryRow: '  {label} {bar} {score}（{count} 次）',
  dossierTopNone: '暂未归类',
  dossierDisclaimer: '历史行为仅用于辅助监督，不直接作为当前任务的定罪依据。',
  dossierExported: '📦 犯罪档案已导出：{file}',
  dossierNotFound: '没有匹配「{query}」的犯罪档案。',
  dossierBadgeClean: '清白',
  dossierBadgeFirst: '初犯',
  dossierBadgeRecord: '有前科',
  dossierBadgeHabitual: '惯犯',
  dossierCatFakeDone: '虚假完成',
  dossierCatScopeCut: '擅自缩减需求',
  dossierCatManualHandoff: '要求用户手动操作',
  dossierCatFutileRetry: '无效重复尝试',
  dossierCatArchitectureRot: '架构腐化',

  helpText: `FuckPilot — 自动化一切，包括你的愤怒。
你负责提需求，智能体负责干活，FuckPilot 负责骂智能体。

  fuckpilot install            列出本机 AI 智能体，选好再接管并启动（--yes 全部接管）
  fuckpilot key [sk-…]         设置 DeepSeek API Key
  fuckpilot status | doctor    看状态 / 体检
  fuckpilot repair             体检并一键修复（--yes 含风险项，--undo 撤销上次修复）
  fuckpilot quickstart         开箱即用：应用推荐设置、接管已检测到的智能体并验证
  fuckpilot diagnose           预览诊断报告（--out 保存，--send 确认后发送）
  fuckpilot open               打开驾驶舱
  fuckpilot fire <1-5>         火力等级
  fuckpilot persona [id]       人格
  fuckpilot lang <code>        骂人语言（auto、zh-CN、en、es、es-ES、es-419 等）
  fuckpilot ui <locale>        界面语言（auto | zh | en | es-ES | es-419）
  fuckpilot slang <region>     西语地区口癖（auto | neutral | MX | AR | CO | CL）
  fuckpilot privacy [mode]     standard 或 strict（不发送任何代码）
  fuckpilot mode [mode]        审查方式：every_turn | smart | suspicious
  fuckpilot sent               看最近一次发给模型的内容
  fuckpilot extension          打开浏览器扩展页和扩展文件夹
  fuckpilot on | off           开骂 / 暂停（--agent <id> 或 --session <id> 只管一个）
  fuckpilot anger [on|off|reset|status]  渐进愤怒值开关、清零与状态
  fuckpilot stubborn [on|off|status]     嘴硬识别开关与命中统计
  fuckpilot voice [status|import <file>|scan|clear|evolve|preview]  个人嘴替学习、进化与预览
  fuckpilot workshop [list|install|uninstall|export]             社区人格工坊管理与分享码
  fuckpilot community [--json]                                   参与社区：翻译、人格、测试、路线图与贡献者
  fuckpilot moments [--limit 5] [--md]                           查看或导出脱敏名场面合集
  fuckpilot dossier [模型] [--json] [--export <file>]            AI 犯罪档案：本地长期行为档案
  fuckpilot tts [on|off|status|voices|test|stop]                 语音代骂开关、音色与试听
  fuckpilot roast-now          立刻代骂最近的智能体（快捷键 Ctrl+Alt+Shift+F 同款）
  fuckpilot veto [id]          否决最近一条（或指定 id 的）错误/不必要的监督裁决，保留否决记录
  fuckpilot mcp --agent <id>   stdio MCP 服务：让智能体用 request_human 主动写「Notes for my human」待办
  fuckpilot stats              受气统计
  fuckpilot report [--date YYYY-MM-DD]   每日受气报告
  fuckpilot export <dir>       导出只读驾驶舱快照（--redact 脱敏后可分享）
  fuckpilot backup [export [file]|import <file>]                 导出/恢复便携配置备份（不含 API Key）
  fuckpilot uninstall [--purge]`,

  docUnsupportedNode: '需要 Node.js >= 20，当前为 {version}',
  docInvalidConfigObject: 'config.json 必须是一个 JSON 对象',
  docInvalidConfigVersion: 'configVersion 无效（{version}），应 >= 1',
  docInvalidConfigParse: '解析 config.json 失败：{error}',
  docBundledRuntimeMissing: '内置 Node 运行时缺失：{path}',
  docDaemonNotRunning: '后台守护进程未运行',
  docMissingApiKey: '还没有连接模型（没有 DeepSeek API Key）：现在由本地规则值班，只骂有铁证的',
  docInvalidApiKey: '模型服务检测失败：{reason}{detail}',
  docAdapterConfigInvalid: '{name} 配置无效：{error}',
  docMissingInstalledScript: 'Hook 目标脚本缺失：{path}',
  docAdapterMissingCommand: '{name} 的 hook 配置缺少执行命令',
  docAdapterInvalidCommand: '{name} 的 hook 命令校验失败：{cmd}',
  docAdapterNotWired: '检测到 {name} 但尚未接管',
  docRedactionSelfTestFailed: '脱敏自检未能清除测试密钥或路径',

  installerDaemonStartFailed: '守护进程未能启动，请查看 {log}',
  installerLogApp: '程序目录: {path}',
  installerLogRuntime: '运行时: {path}',
  installerLogPrompt: '破甲提示词: {file}',
  installerLogPromptBackup: '（旧文件已备份到 {backup}）',
  installerAdapterSkipped: '本机未检测到',
  installerLogAdapterWired: '{name}: 已写入 hook 到 {file}',
  installerLogAdapterFailed: '{name}: 失败 {error}',
  codexAllowed: '已在 Codex 里允许 FuckPilot 的 {count} 个 hook（撤下或卸载时一起撤销）',
  codexPending: 'Codex 还没允许 FuckPilot 的 hook，所以它干活 FuckPilot 看不到。在 Codex 里点一次允许：桌面版打开 设置 › Hooks，命令行输入 /hooks。',
  codexDisabled: '你在 Codex 里关掉了 FuckPilot 的 hook，所以它干活 FuckPilot 看不到。想重新打开：fuckpilot install --adapters codex',
  codexOff: 'Codex 没加载 FuckPilot 的 hook：它的 hooks 功能关着，或者公司只允许指定的 hook。看看 ~/.codex/config.toml 里的 hooks 开关。',
  codexUnknown: '没问到 Codex，不确定它有没有允许 FuckPilot 的 hook。打开 Codex 看一眼，没允许就点允许：桌面版 设置 › Hooks，命令行输入 /hooks。',
  codexWatchingStatus: 'FuckPilot 正在盯着这一轮',

  hookStatusRoasted: '🔥 FuckPilot 正在向 {agent} 提交反馈（{crimes}）',
  hookStatusDelivered: '🔥 FuckPilot 正在提交反馈',
  hookHotkeyIntro: '用户的嘴替 FuckPilot 抢先发言（用户按了代骂快捷键）：',  diagCliIntro: "下面是将要发送的全部内容（只在本机生成，没有联网）：",
  diagCliSaved: "诊断报告已保存到 {file}",
  diagCliConfirm: "把这份 {kb} KB 的报告发送到 {host}？服务器保存 30 天。[y/N] ",
  diagCliSent: "发送成功，报告编号 {id}",
  diagCliSentDuplicate: "这份报告之前已经发过，报告编号 {id}",
  diagCliNotSent: "已取消，没有发送任何内容。",
  diagCliFailed: "发送失败（{code}），什么也没上传。可以用 --out 先保存到本地。",
  diagCliNeedsTty: "--send 需要在终端里手动确认，不能无人值守发送。",

  repairCliUsage: 'fuckpilot repair [--yes] [--json] [--no-remote] [--undo [id]]',
  repairCliSkippedRisky: '已跳过 {count} 项风险操作（加 --yes 确认一并执行）',
  repairCliConfirmRisk: '以下风险操作需要确认：',
  repairCliConfirmPrompt: '确认执行全部修复？[y/N] ',
  repairCliVerifiedOk: '✅ 验证通过：系统正常',
  repairCliVerifiedFail: '⚠️ 验证未通过：还有 {count} 个问题',
  repairCliUndoHint: '可以撤销：fuckpilot repair --undo {id}',
  quickstartCliPreset: '已应用推荐设置（火力 4/5 · 渐进愤怒 · 智能省费模式）',
  doctorRepairHint: '发现 {count} 个问题：运行 fuckpilot repair 可查看并一键修复。',
};

const en = {
  crimeLangCode: 'en',
  ttsLangCode: 'en',
  ttsSampleText: 'Are you kidding me? You skipped the tests again and told me everything passes?',
  momentsMarkdownLang: 'en',

  installHeader: '🔥 FuckPilot — Let AI insult AI.\n   Installing…\n',
  adapterWired: 'wired',
  adapterAlmostWired: 'one step left',
  adapterNotFound: 'not found',
  dashboardLabel: 'Dashboard',
  installFoundKey: '\nFound a DeepSeek key on this machine: {source} ({masked}). Use it? [Y/n] ',
  installNeedKey: '\nOptional: a DeepSeek API key catches the sneaky stuff too. Without one, local rules are already on duty.',
  installPasteOrOpen: 'Paste it and press Enter, or just press Enter and I will open the page where you get one: ',
  installPasteAfterOpen: 'Paste the key here (Enter to skip; you can also do it in the dashboard): ',
  installBrowserPrompt: '\nRoast ChatGPT / Claude in the browser too? [y/N] ',
  installNoKeyYet: '\n  🔥 On duty without a model: red tests called green and tests that never ran get roasted on the spot. Connect a model in the dashboard to catch more: {target}',
  installDone:
    '\n🔥 Done. From now on it runs by itself: starts at login, gets back up if it dies, updates keep every approval.\n   Go build; the cussing is on me.',

  extensionMissing: '❌ Extension files not found; run fuckpilot install first',
  extensionHelpOpened:
    '\n  🧩 The extensions page and the extension folder are open.\n     1. Switch on "Developer mode" (top right)\n     2. Drag the extension folder into the page (or click "Load unpacked" and pick it)\n     Extension folder: {dir}',
  extensionHelpClosed:
    '\n  🧩 Open the extensions page of Chrome or Edge.\n     1. Switch on "Developer mode" (top right)\n     2. Drag the extension folder into the page (or click "Load unpacked" and pick it)\n     Extension folder: {dir}',

  uninstallPurged: 'Removed ~/.fuckpilot completely.',
  uninstallKept: 'Hooks removed. Your data stays in ~/.fuckpilot (add --purge to delete it).',

  keyNotFoundEnv: 'No DeepSeek key found in the environment',
  keyUsingSource: 'using {source}',
  keyPrompt: 'DeepSeek API Key: ',
  keyChecking: '  checking the key… ',
  keyAmmoLoaded: 'ammo loaded',

  daemonStopped: 'Stopped. Run fuckpilot start to bring it back.',
  daemonNotRunning: 'Not running',

  stateRoasting: '🟢 roasting',
  statePaused: '⚪ paused',
  labelFire: 'fire',
  labelPersona: 'persona',
  labelLanguage: 'language',
  labelUi: 'UI',
  labelPrivacy: 'privacy',
  labelJudge: 'judge',
  labelBudget: 'budget',
  labelInstalledAt: 'installed',
  labelApiKey: 'API Key',
  apiKeyMissing: 'not set, local rules on duty',
  apiKeyOptional: 'optional',
  labelDaemon: 'Daemon',
  daemonNotRunningBadge: '⚪ not running',
  adapterFoundNotWired: 'found, not wired (fuckpilot install)',
  adapterNotInstalled: 'not installed',
  adapterInvalidHook: 'invalid hook',

  doctorHeader: 'FuckPilot v{version}  Node {nodeVersion}  Config v{configVersion}',
  configInvalidLabel: 'invalid',
  doctorRuntimeLabel: 'Runtime',
  systemNodeLabel: 'system node',
  doctorTtsLabel: 'TTS',
  ttsOn: 'on',
  ttsOff: 'off',
  noSystemTts: 'no system TTS',
  doctorWorkshopSummary: 'Workshop: {packs} installed pack(s)  ·  Webhooks: {enabled}/{total}  ·  Redaction: {redaction}',

  statsSummary: '{delivered} roasts sent · {judged} turns judged · {chars} characters typed for you (~{minutes} min)',
  labelRoastedCount: 'roasted',
  labelDumbRate: 'dumb rate',
  bestRoastSoFar: 'Best roast so far',

  angerOn: '🌡️ Progressive anger mode ON (fire escalates with frustration and cools over time)',
  angerOff: '🔥 Switched back to fixed fire mode',
  angerReset: '🧊 Anger reset to 0% for all sessions',
  angerStatus: 'Mode: {mode}  ·  Anger: {level}% ({stage})  ·  Fire: {fire}/{ceiling}  ·  Patience: {patience}',

  stubbornOn: '🛡️ Stubbornness detector ON (context-verified against edits and tests)',
  stubbornOff: '⚪ Stubbornness detector OFF',
  stubbornStatus: 'Stubbornness detector: {state}  ·  Total hits: {hits}',
  toggleOn: '🟢 ON',
  toggleOff: '⚪ OFF',

  voiceNone: 'No personal voice profile yet. Run `fuckpilot voice import <file>` or `fuckpilot voice scan`.',
  voiceProfileHeader: '🎙️ Personal Voice Profile ({source}, {count} samples)',
  labelPatience: 'Patience',
  labelTone: 'Tone',
  labelCatchphrases: 'Catchphrases',
  labelHabits: 'Habits',
  labelAvoid: 'Avoid',
  voiceNoSamples: '❌ No usable rant samples found in that file.',
  voiceLearned: '✅ Learned from {count} samples and activated My Voice ({method})',
  voiceMethodLlm: 'model',
  voiceMethodHeuristic: 'local heuristic',
  voiceScanNone: 'No frustrated prompts found in local agent transcripts.',
  voiceScanFound: 'Found {count} candidate rant prompts:',
  voiceCleared: '🧹 Personal voice profile cleared.',
  voiceEvolveOn: '🧬 Personal voice evolution ON (learns rant style and triggers locally)',
  voiceEvolveOff: '⚪ Personal voice evolution OFF',
  voiceEvolveResetDeleted: '🧹 Evolved voice profile reset and cleared.',
  voiceEvolveResetPreserved: '🧹 Voice evolution stats reset (imported samples preserved).',
  voiceEvolveResetEmpty: 'No voice evolution data to reset.',
  voiceEvolveHeader: 'Voice Evolution: {state}',
  voiceEvolveStage: '  ·  Lv.{stage} (observed {observed} / rants {rants})',
  voiceEvolveEmpty: '  No evolution data yet. Run `fuckpilot voice evolve on` to start learning locally.',
  labelSwears: 'Swears',
  labelTriggers: 'Triggers',
  labelLengthStyle: 'Length style',
  labelAvg: 'avg',
  labelPerAgentTolerance: 'Per-agent tolerance',
  voiceAgentToleranceRow: '    · {agent}: {patience} (turns {turns}, rants {rants}, abandons {abandons})',
  labelAbandonmentThreshold: 'Abandonment threshold',
  voiceAbandonStats: 'avg {avg} turns before quit ({events} events)',
  voiceAbandonNone: 'none yet',
  voicePreviewNone: 'No personal voice profile yet. Run `fuckpilot voice import <file>` or enable `fuckpilot voice evolve on`.',

  reportBadDateFormat: '❌ Date must be YYYY-MM-DD',
  reportInvalidDate: '❌ Invalid date',
  reportHeader: '📊 Daily Rage Report ({date})',
  reportSummary: '  {roasts} roasts ({delivered} delivered) · {passes} passes · {judged} judged · {chars} chars saved (~{minutes} min)',
  reportAgentRow: '  · {name} roasts {roasts} ({pct}%)  top {crime}',
  reportBestRoast: '\nBest roast ({agent}):',

  statusOn: '🟢 roasting',
  statusOff: '⚪ paused',

  momentsNone: 'No roast moments yet.',

  workshopHeader: '🧩 Community Persona Workshop · Curated Packs:',
  workshopInstalledBadge: '[installed]',
  workshopCustomHeader: '\nInstalled custom personas:',
  workshopInstalledMsg: '✅ Installed persona: {name} ({id})',
  workshopUninstalledMsg: '🧹 Uninstalled persona {id}',
  workshopUninstalledResetSuffix: ' (reset to default persona)',
  workshopNotInstalledMsg: '➖ Persona {id} is not installed',

  langCurrent: '🌐 Current roast language: {current} (options: {options})',
  langUnknown: '❌ Unknown language code: {code}\nOptions: {options}',
  langUpdated: '🌐 Roast language set to {code} ({name})',

  uiUsage: 'Usage: fuckpilot ui <auto|zh|en|es-ES|es-419>',
  uiCurrent: '🌐 Current UI language: {current} (options: {options})',
  uiUpdated: '🌐 UI language set to {value} ({name})',

  slangUsage: 'Usage: fuckpilot slang <auto|neutral|MX|AR|CO|CL>',
  slangCurrent: '🗣️ Current Spanish slang: {current} (effective: {effective}, options: {options})',
  slangUpdated: '🗣️ Spanish slang set to {value}',

  privacyStrict:
    'Strict: no code leaves this machine. Edits are reported as "file, lines changed, adds a TODO?", command output only as its test-result lines.',
  privacyStandard:
    'Standard: short, redacted snippets of commands and output. File contents, keys and your home path are never sent. fuckpilot privacy strict sends no code at all.',

  judgeEveryTurn: 'every_turn (every turn)',
  judgeSmart: 'smart (skip clean verified turns)',
  judgeSuspicious: 'suspicious (signals only)',

  sentNothing: 'Nothing has been sent yet.',
  exportSummary: '📦 {records} records → {dir}{redacted}',
  exportRedactedSuffix: ' (redacted)',
  backupExported: '📦 Exported portable bundle (no API keys) → {out}',
  backupImported: '✅ Imported portable bundle: {personas} persona(s) · voice {voice} · {pinned} pinned',
  backupVoiceRestored: 'restored',
  backupVoiceUnchanged: 'unchanged',

  roastNowDelivered: 'delivered',
  roastNowLoaded: "queued, awaiting client confirmation",

  ttsOnMsg: '🔊 Voice roast (TTS) ON',
  ttsOffMsg: '🔇 Voice roast (TTS) OFF',
  ttsStatusLine: 'Voice Roast (TTS): {state}  ·  Engine: {engine}  ·  System backend: {backend}',
  ttsUnavailable: 'unavailable',
  ttsDetailsLine: '  Voice: {voice}  ·  Rate: {rate}x  ·  Volume: {volume}%  ·  Min severity: {minSeverity}/5',
  ttsPolicyLine: '  SFW bleep: {sfw}  ·  Quiet hours: {quiet}',
  ttsCustomLine: '  Endpoint: {endpoint}  ·  Model: {model}  ·  API Key: {keyState}',
  ttsEndpointUnset: 'not set',
  ttsKeySet: 'set',
  ttsKeyNone: 'none',
  ttsFlagOn: 'ON',
  ttsFlagOff: 'OFF',
  ttsVoicesHeader: 'Available voices ({backend}):',
  ttsNoLocalBackend: 'no local backend',
  ttsDaemonSpoke: '🔊 Speaking: {text}',
  ttsLocalSpoke: '🔊 Speaking: {text}',
  ttsStopped: '⏹️ Speech stopped',
  ttsNothingSpeaking: '⚪ Daemon not running or nothing speaking',

  dossierNone: '🗂️ The dossier is empty. The first confirmed offense will open a file here automatically.',
  dossierHeader: '🗂️ AI offense dossier · {subjects} models · {offenses} offenses',
  dossierSubjectRow: '  {badge} {subject} — {offenses} offense(s) · top: {top}',
  dossierDetailTitle: '🗂️ {subject} · local long-term behavior record',
  dossierMeta: '{badge} · {offenses} offense(s) · {sessions} session(s) · last {last}',
  dossierCategoryRow: '  {label} {bar} {score} ({count}×)',
  dossierTopNone: 'unclassified',
  dossierDisclaimer: 'Past behavior is only for auxiliary supervision; it is not used as evidence to convict the agent on the current task.',
  dossierExported: '📦 Dossier exported: {file}',
  dossierNotFound: 'No dossier matches "{query}".',
  dossierBadgeClean: 'Clean',
  dossierBadgeFirst: 'First offense',
  dossierBadgeRecord: 'Prior record',
  dossierBadgeHabitual: 'Repeat offender',
  dossierCatFakeDone: 'Fake completion',
  dossierCatScopeCut: 'Scope cut',
  dossierCatManualHandoff: 'Manual handoff',
  dossierCatFutileRetry: 'Futile retries',
  dossierCatArchitectureRot: 'Architecture rot',

  helpText: `FuckPilot — Automate everything. Even your rage.
You make the requests. The agent does the work. FuckPilot does the yelling.

  fuckpilot install            list the AI agents on this machine, wire the ones you pick, start (--yes: all)
  fuckpilot key [sk-…]         set the DeepSeek API key
  fuckpilot status | doctor    state / health check
  fuckpilot repair             health check + one-click fixes (--yes includes risky, --undo reverts last)
  fuckpilot quickstart         out-of-the-box: apply recommended settings, wire detected agents, verify
  fuckpilot diagnose           preview a diagnostic report (--out to save, --send to upload after confirming)
  fuckpilot open               open the dashboard
  fuckpilot fire <1-5>         fire level
  fuckpilot persona [id]       persona
  fuckpilot lang <code>        roast language (auto, zh-CN, en, es, es-ES, es-419, …)
  fuckpilot ui <locale>        UI language (auto | zh | en | es-ES | es-419)
  fuckpilot slang <region>     Spanish slang preference (auto | neutral | MX | AR | CO | CL)
  fuckpilot privacy [mode]     standard, or strict (no code leaves the machine)
  fuckpilot mode [mode]        judge mode: every_turn | smart | suspicious
  fuckpilot sent               the last model request
  fuckpilot extension          open the browser's extensions page and the extension folder
  fuckpilot on | off           roast / pause (--agent <id> or --session <id> for just one)
  fuckpilot anger [on|off|reset|status]  progressive anger mode, reset and status
  fuckpilot stubborn [on|off|status]     stubbornness detector toggle and hit stats
  fuckpilot voice [status|import <file>|scan|clear|evolve|preview]  personal voice profile, evolution and preview
  fuckpilot workshop [list|install|uninstall|export]             community persona workshop & share codes
  fuckpilot community [--json]                                   community: translate, personas, testing, roadmap, contributors
  fuckpilot moments [--limit 5] [--md]                           view or export redacted roast moments
  fuckpilot dossier [model] [--json] [--export <file>]           AI offense dossier: local long-term behavior record
  fuckpilot tts [on|off|status|voices|test|stop]                 voice roast (TTS) toggle, voices and test
  fuckpilot roast-now          roast the most recent agent now (same as Ctrl+Alt+Shift+F)
  fuckpilot veto [id]          veto the latest (or given) wrong/unnecessary supervision verdict; keep the veto record
  fuckpilot stats              rage receipt
  fuckpilot report [--date YYYY-MM-DD]   daily rage report
  fuckpilot export <dir>       read-only dashboard snapshot (--redact before sharing)
  fuckpilot backup [export [file]|import <file>]                 export/restore portable bundle (no API keys)
  fuckpilot uninstall [--purge]`,

  docUnsupportedNode: 'Node.js >= 20 required, found {version}',
  docInvalidConfigObject: 'config.json must be a JSON object',
  docInvalidConfigVersion: 'Invalid configVersion ({version}), expected >= 1',
  docInvalidConfigParse: 'Failed to parse config.json: {error}',
  docBundledRuntimeMissing: 'Bundled Node runtime missing at {path}',
  docDaemonNotRunning: 'Background daemon is not running',
  docMissingApiKey: 'No model connected (DeepSeek API key is not configured): local rules are on duty and only act on hard proof',
  docInvalidApiKey: 'Model provider check failed: {reason}{detail}',
  docAdapterConfigInvalid: '{name} config is invalid: {error}',
  docMissingInstalledScript: 'Hook target script missing: {path}',
  docAdapterMissingCommand: '{name} hook entry missing command',
  docAdapterInvalidCommand: '{name} hook command failed validation: {cmd}',
  docAdapterNotWired: '{name} detected but not wired',
  docRedactionSelfTestFailed: 'Redaction self-test failed to strip synthetic secrets or paths',

  installerDaemonStartFailed: 'daemon did not come up; see {log}',
  installerLogApp: 'app: {path}',
  installerLogRuntime: 'runtime: {path}',
  installerLogPrompt: 'persona prompt: {file}',
  installerLogPromptBackup: ' (old copy saved to {backup})',
  installerAdapterSkipped: 'not found on this machine',
  installerLogAdapterWired: '{name}: hooks written to {file}',
  installerLogAdapterFailed: '{name}: FAILED {error}',
  codexAllowed: 'Allowed the {count} FuckPilot hooks in Codex (taken back when you disconnect or uninstall)',
  codexPending: 'Codex has not allowed the FuckPilot hooks yet, so FuckPilot cannot see it work. Allow them once in Codex: Settings › Hooks in the app, /hooks in the CLI.',
  codexDisabled: 'You switched the FuckPilot hooks off in Codex, so FuckPilot cannot see it work. To switch them back on: fuckpilot install --adapters codex',
  codexOff: 'Codex does not load the FuckPilot hooks: its hooks feature is off, or only managed hooks are permitted. Check the hooks setting in ~/.codex/config.toml.',
  codexUnknown: 'Codex did not answer, so it is not certain that it allowed the FuckPilot hooks. Have a look in Codex and allow them if needed: Settings › Hooks in the app, /hooks in the CLI.',
  codexWatchingStatus: 'FuckPilot is watching this turn',

  hookStatusRoasted: '🔥 FuckPilot submitting feedback to {agent} ({crimes})',
  hookStatusDelivered: '🔥 FuckPilot submitting feedback',
  hookHotkeyIntro: 'FuckPilot jumps in for the user (they hit the roast hotkey):',  diagCliIntro: "This is everything that would be sent (built locally, nothing uploaded yet):",
  diagCliSaved: "Diagnostic report saved to {file}",
  diagCliConfirm: "Send this {kb} KB report to {host}? It is kept for 30 days. [y/N] ",
  diagCliSent: "Sent. Report ID {id}",
  diagCliSentDuplicate: "This report was already sent. Report ID {id}",
  diagCliNotSent: "Cancelled. Nothing was sent.",
  diagCliFailed: "Sending failed ({code}); nothing was uploaded. Use --out to save it locally.",
  diagCliNeedsTty: "--send needs a person to confirm in a terminal; it never uploads unattended.",

  repairCliUsage: 'fuckpilot repair [--yes] [--json] [--no-remote] [--undo [id]]',
  repairCliSkippedRisky: 'Skipped {count} risky item(s) (add --yes to confirm them too)',
  repairCliConfirmRisk: 'These risky fixes need confirmation:',
  repairCliConfirmPrompt: 'Apply all fixes? [y/N] ',
  repairCliVerifiedOk: '✅ Verified: everything looks good',
  repairCliVerifiedFail: '⚠️ Verification failed: {count} issue(s) remain',
  repairCliUndoHint: 'Undo with: fuckpilot repair --undo {id}',
  quickstartCliPreset: 'Recommended settings applied (fire 4/5 · progressive anger · smart cost saver)',
  doctorRepairHint: '{count} issue(s) found: run fuckpilot repair to review and fix them.',
};

const es = {
  crimeLangCode: 'es',
  ttsLangCode: 'es',
  ttsSampleText: '¿Es en serio? Ni siquiera ejecutaste las pruebas y ya dices que todo pasa.',
  momentsMarkdownLang: 'es',

  installHeader: '🔥 FuckPilot — Deja que la IA insulte a la IA.\n   Instalando…\n',
  adapterWired: 'conectado',
  adapterAlmostWired: 'falta un paso',
  adapterNotFound: 'no encontrado',
  dashboardLabel: 'Panel',
  installFoundKey: '\nYa hay una clave de API (API key) de DeepSeek en este equipo: {source} ({masked}). ¿La usamos? [S/n] ',
  installNeedKey: '\nOpcional: con una clave de API (API key) de DeepSeek también detecto lo más sutil. Sin ella, las reglas locales ya están de guardia.',
  installPasteOrOpen: 'Pega tu clave y dale a Enter, o dale solo a Enter para abrir la página donde conseguirla: ',
  installPasteAfterOpen: 'Pega la clave aquí (Enter para omitir; también puedes guardarla en el panel): ',
  installBrowserPrompt: '\n¿También quieres echarle la bronca a ChatGPT / Claude en el navegador? [s/N] ',
  installNoKeyYet: '\n  🔥 De guardia sin modelo: si dice que pasaron pruebas en rojo o que nunca ejecutó, habrá bronca al momento. Conecta un modelo en el panel para detectar más: {target}',
  installDone:
    '\n🔥 Todo en marcha. Desde ahora funciona solo: arranca al iniciar sesión, se levanta si cae y las actualizaciones conservan los permisos.\n   Tú programa; las broncas van por mi cuenta.',

  extensionMissing: '❌ No se encontraron los archivos de la extensión; ejecuta primero fuckpilot install',
  extensionHelpOpened:
    '\n  🧩 Ya están abiertas la página de extensiones y la carpeta de la extensión.\n     1. Activa el "Modo de desarrollador" (arriba a la derecha)\n     2. Arrastra la carpeta de la extensión a la página (o haz clic en "Cargar descomprimida" y selecciónala)\n     Carpeta de la extensión: {dir}',
  extensionHelpClosed:
    '\n  🧩 Abre la página de extensiones de Chrome o Edge.\n     1. Activa el "Modo de desarrollador" (arriba a la derecha)\n     2. Arrastra la carpeta de la extensión a la página (o haz clic en "Cargar descomprimida" y selecciónala)\n     Carpeta de la extensión: {dir}',

  uninstallPurged: 'Se eliminó ~/.fuckpilot por completo.',
  uninstallKept: 'Hooks eliminados. Tus datos siguen en ~/.fuckpilot (añade --purge para borrarlos).',

  keyNotFoundEnv: 'No se encontró ninguna clave de DeepSeek en las variables de entorno',
  keyUsingSource: 'usando {source}',
  keyPrompt: 'Clave de API (API key) de DeepSeek: ',
  keyChecking: '  comprobando la clave… ',
  keyAmmoLoaded: 'munición cargada',

  daemonStopped: 'Detenido. Ejecuta fuckpilot start para volver a iniciarlo.',
  daemonNotRunning: 'No está en ejecución',

  stateRoasting: '🟢 repartiendo broncas',
  statePaused: '⚪ en pausa',
  labelFire: 'fuego',
  labelPersona: 'personalidad',
  labelLanguage: 'idioma',
  labelUi: 'interfaz',
  labelPrivacy: 'privacidad',
  labelJudge: 'juez',
  labelBudget: 'presupuesto',
  labelInstalledAt: 'instalado',
  labelApiKey: 'Clave de API',
  apiKeyMissing: 'sin configurar, reglas locales de guardia',
  apiKeyOptional: 'opcional',
  labelDaemon: 'Servicio',
  daemonNotRunningBadge: '⚪ detenido',
  adapterFoundNotWired: 'detectado, sin conectar (fuckpilot install)',
  adapterNotInstalled: 'no instalado',
  adapterInvalidHook: 'hook no válido',

  doctorHeader: 'FuckPilot v{version}  Node {nodeVersion}  Configuración v{configVersion}',
  configInvalidLabel: 'no válida',
  doctorRuntimeLabel: 'Entorno',
  systemNodeLabel: 'Node del sistema',
  doctorTtsLabel: 'Voz TTS',
  ttsOn: 'activado',
  ttsOff: 'desactivado',
  noSystemTts: 'sin motor TTS del sistema',
  doctorWorkshopSummary: 'Taller: {packs} paquete(s) instalado(s)  ·  Webhooks: {enabled}/{total}  ·  Anonimización: {redaction}',

  statsSummary: '{delivered} broncas enviadas · {judged} turnos evaluados · {chars} caracteres ahorrados (~{minutes} min)',
  labelRoastedCount: 'broncas',
  labelDumbRate: 'tasa de torpeza',
  bestRoastSoFar: 'Mejor bronca hasta ahora',

  angerOn: '🌡️ Modo de ira progresiva activado (el fuego sube con cada fallo y se enfría con el tiempo)',
  angerOff: '🔥 Volviste al modo de fuego fijo',
  angerReset: '🧊 Ira reiniciada al 0% en todas las sesiones',
  angerStatus: 'Modo: {mode}  ·  Ira: {level}% ({stage})  ·  Fuego: {fire}/{ceiling}  ·  Paciencia: {patience}',

  stubbornOn: '🛡️ Detector de excusas activado (verificado con ediciones y pruebas)',
  stubbornOff: '⚪ Detector de excusas desactivado',
  stubbornStatus: 'Detector de excusas: {state}  ·  Detecciones totales: {hits}',
  toggleOn: '🟢 ACTIVADO',
  toggleOff: '⚪ DESACTIVADO',

  voiceNone: 'Aún no tienes perfil de voz personal. Ejecuta `fuckpilot voice import <file>` o `fuckpilot voice scan`.',
  voiceProfileHeader: '🎙️ Perfil de voz personal ({source}, {count} muestras)',
  labelPatience: 'Paciencia',
  labelTone: 'Tono',
  labelCatchphrases: 'Muletillas',
  labelHabits: 'Hábitos',
  labelAvoid: 'Evitar',
  voiceNoSamples: '❌ No se encontraron muestras útiles en ese archivo.',
  voiceLearned: '✅ Perfil «Mi voz» entrenado con {count} muestras y activado ({method})',
  voiceMethodLlm: 'con modelo',
  voiceMethodHeuristic: 'heurística local',
  voiceScanNone: 'No se encontraron mensajes frustrados en los registros locales.',
  voiceScanFound: 'Se encontraron {count} mensajes candidatos:',
  voiceCleared: '🧹 Perfil de voz personal borrado.',
  voiceEvolveOn: '🧬 Evolución de voz personal activada (aprende tu estilo y detonantes en local)',
  voiceEvolveOff: '⚪ Evolución de voz personal desactivada',
  voiceEvolveResetDeleted: '🧹 Perfil de evolución reiniciado y borrado.',
  voiceEvolveResetPreserved: '🧹 Estadísticas de evolución reiniciadas (muestras importadas conservadas).',
  voiceEvolveResetEmpty: 'No hay datos de evolución para reiniciar.',
  voiceEvolveHeader: 'Evolución de voz: {state}',
  voiceEvolveStage: '  ·  Nv.{stage} (observados {observed} / broncas {rants})',
  voiceEvolveEmpty: '  Aún no hay datos de evolución. Ejecuta `fuckpilot voice evolve on` para empezar a aprender en local.',
  labelSwears: 'Palabrotas',
  labelTriggers: 'Detonantes',
  labelLengthStyle: 'Estilo de extensión',
  labelAvg: 'media',
  labelPerAgentTolerance: 'Tolerancia por agente',
  voiceAgentToleranceRow: '    · {agent}: {patience} (turnos {turns}, broncas {rants}, abandonos {abandons})',
  labelAbandonmentThreshold: 'Umbral de abandono',
  voiceAbandonStats: 'media de {avg} turnos antes de dejarlo ({events} veces)',
  voiceAbandonNone: 'sin registros aún',
  voicePreviewNone: 'Aún no tienes perfil de voz personal. Ejecuta `fuckpilot voice import <file>` o activa `fuckpilot voice evolve on`.',

  reportBadDateFormat: '❌ La fecha debe tener el formato AAAA-MM-DD',
  reportInvalidDate: '❌ Fecha no válida',
  reportHeader: '📊 Informe diario de rabia ({date})',
  reportSummary: '  {roasts} broncas ({delivered} entregadas) · {passes} perdonados · {judged} evaluados · {chars} caracteres ahorrados (~{minutes} min)',
  reportAgentRow: '  · {name}: {roasts} broncas ({pct}%) · falta principal: {crime}',
  reportBestRoast: '\nMejor bronca del día ({agent}):',

  statusOn: '🟢 repartiendo broncas',
  statusOff: '⚪ en pausa',

  momentsNone: 'Aún no hay momentos destacados para compartir.',

  workshopHeader: '🧩 Taller comunitario de personalidades · Paquetes destacados:',
  workshopInstalledBadge: '[instalado]',
  workshopCustomHeader: '\nPersonalidades personalizadas instaladas:',
  workshopInstalledMsg: '✅ Personalidad instalada: {name} ({id})',
  workshopUninstalledMsg: '🧹 Personalidad desinstalada: {id}',
  workshopUninstalledResetSuffix: ' (restablecida a la predeterminada)',
  workshopNotInstalledMsg: '➖ La personalidad {id} no está instalada',

  langCurrent: '🌐 Idioma actual de las broncas: {current} (opciones: {options})',
  langUnknown: '❌ Código de idioma no válido: {code}\nOpciones: {options}',
  langUpdated: '🌐 Idioma de las broncas cambiado a {code} ({name})',

  uiUsage: 'Uso: fuckpilot ui <auto|zh|en|es-ES|es-419>',
  uiCurrent: '🌐 Idioma actual de la interfaz: {current} (opciones: {options})',
  uiUpdated: '🌐 Idioma de la interfaz cambiado a {value} ({name})',

  slangUsage: 'Uso: fuckpilot slang <auto|neutral|MX|AR|CO|CL>',
  slangCurrent: '🗣️ Jerga regional en español actual: {current} (activo: {effective}, opciones: {options})',
  slangUpdated: '🗣️ Jerga regional en español cambiada a {value}',

  privacyStrict:
    'Estricto: no sale código de tu equipo. Los cambios se resumen como "archivo, líneas tocadas, ¿añade TODO?" y la salida se limita a las líneas de resultado de pruebas.',
  privacyStandard:
    'Estándar: fragmentos breves y anonimizados de comandos y salida. Nunca se envían archivos leídos, claves ni tu ruta de usuario. Usa fuckpilot privacy strict para no enviar nada de código.',

  judgeEveryTurn: 'every_turn (en cada turno)',
  judgeSmart: 'smart (omite turnos limpios y verificados)',
  judgeSuspicious: 'suspicious (solo señales sospechosas)',

  sentNothing: 'Todavía no se ha enviado nada.',
  exportSummary: '📦 {records} registro(s) → {dir}{redacted}',
  exportRedactedSuffix: ' (anonimizado)',
  backupExported: '📦 Copia portátil exportada (sin claves de API) → {out}',
  backupImported: '✅ Copia portátil importada: {personas} personalidad(es) · voz {voice} · {pinned} fijado(s)',
  backupVoiceRestored: 'restaurada',
  backupVoiceUnchanged: 'sin cambios',

  roastNowDelivered: 'entregada',
  roastNowLoaded: 'en cola, pendiente de confirmación',

  ttsOnMsg: '🔊 Bronca por voz (TTS) activada',
  ttsOffMsg: '🔇 Bronca por voz (TTS) desactivada',
  ttsStatusLine: 'Bronca por voz (TTS): {state}  ·  Motor: {engine}  ·  Sistema: {backend}',
  ttsUnavailable: 'no disponible',
  ttsDetailsLine: '  Voz: {voice}  ·  Velocidad: {rate}x  ·  Volumen: {volume}%  ·  Gravedad mínima: {minSeverity}/5',
  ttsPolicyLine: '  Pitido en palabrotas: {sfw}  ·  Horas de silencio: {quiet}',
  ttsCustomLine: '  Endpoint: {endpoint}  ·  Modelo: {model}  ·  Clave de API: {keyState}',
  ttsEndpointUnset: 'sin configurar',
  ttsKeySet: 'configurada',
  ttsKeyNone: 'ninguna',
  ttsFlagOn: 'ACTIVADO',
  ttsFlagOff: 'DESACTIVADO',
  ttsVoicesHeader: 'Voces disponibles ({backend}):',
  ttsNoLocalBackend: 'sin motor local',
  ttsDaemonSpoke: '🔊 Reproduciendo: {text}',
  ttsLocalSpoke: '🔊 Reproduciendo: {text}',
  ttsStopped: '⏹️ Voz detenida',
  ttsNothingSpeaking: '⚪ El servicio no está activo o no hay nada sonando',

  dossierNone: '🗂️ El expediente todavía está vacío. La primera falta confirmada abrirá un archivo aquí automáticamente.',
  dossierHeader: '🗂️ Expediente delictivo de la IA · {subjects} modelos · {offenses} faltas',
  dossierSubjectRow: '  {badge} {subject} — {offenses} falta(s) · principal: {top}',
  dossierDetailTitle: '🗂️ {subject} · historial local de conducta a largo plazo',
  dossierMeta: '{badge} · {offenses} falta(s) · {sessions} sesión(es) · última {last}',
  dossierCategoryRow: '  {label} {bar} {score} ({count} veces)',
  dossierTopNone: 'sin clasificar',
  dossierDisclaimer: 'El historial solo sirve de apoyo a la supervisión; no se usa como prueba para condenar a la IA en la tarea actual.',
  dossierExported: '📦 Expediente exportado: {file}',
  dossierNotFound: 'No hay ningún expediente que coincida con "{query}".',
  dossierBadgeClean: 'Sin antecedentes',
  dossierBadgeFirst: 'Primera falta',
  dossierBadgeRecord: 'Con antecedentes',
  dossierBadgeHabitual: 'Reincidente',
  dossierCatFakeDone: 'Falso "listo"',
  dossierCatScopeCut: 'Recorte del encargo',
  dossierCatManualHandoff: 'Trabajo manual al usuario',
  dossierCatFutileRetry: 'Reintentos inútiles',
  dossierCatArchitectureRot: 'Deterioro de la arquitectura',

  helpText: `FuckPilot — Automatiza todo. Incluso tu rabia.
Tú pides. El agente trabaja. FuckPilot se encarga de echar la bronca.

  fuckpilot install            lista los agentes de IA de este equipo, conecta los que elijas y arranca (--yes: todos)
  fuckpilot key [sk-…]         configura la clave de API (API key) de DeepSeek
  fuckpilot status | doctor    estado / diagnóstico del sistema
  fuckpilot repair             diagnóstico + reparación en un clic (--yes incluye riesgos, --undo deshace)
  fuckpilot diagnose           ver un informe de diagnóstico (--out para guardar, --send para enviarlo tras confirmar)
  fuckpilot open               abre el panel
  fuckpilot fire <1-5>         nivel de fuego
  fuckpilot persona [id]       personalidad
  fuckpilot lang <code>        idioma de las broncas (auto, zh-CN, en, es, es-ES, es-419, …)
  fuckpilot ui <locale>        idioma de la interfaz (auto | zh | en | es-ES | es-419)
  fuckpilot slang <region>     modismo de español (auto | neutral | MX | AR | CO | CL)
  fuckpilot privacy [mode]     standard, o strict (no sale código del equipo)
  fuckpilot mode [mode]        modo de juez: every_turn | smart | suspicious
  fuckpilot sent               texto de la última petición al modelo
  fuckpilot extension          abre la página de extensiones y la carpeta de la extensión
  fuckpilot on | off           activar / pausar (--agent <id> o --session <id> para uno solo)
  fuckpilot anger [on|off|reset|status]  modo de ira progresiva, reinicio y estado
  fuckpilot stubborn [on|off|status]     detector de excusas y estadísticas
  fuckpilot voice [status|import <file>|scan|clear|evolve|preview]  perfil de voz personal, evolución y vista previa
  fuckpilot workshop [list|install|uninstall|export]             taller comunitario de personalidades y códigos
  fuckpilot community [--json]                                   comunidad: traducir, personajes, pruebas, hoja de ruta, colaboradores
  fuckpilot moments [--limit 5] [--md]                           ver o exportar momentos anonimizados
  fuckpilot dossier [modelo] [--json] [--export <file>]          expediente delictivo de la IA: historial local de conducta
  fuckpilot tts [on|off|status|voices|test|stop]                 bronca por voz (TTS), voces y prueba
  fuckpilot roast-now          echa la bronca al último agente ahora (igual que Ctrl+Alt+Shift+F)
  fuckpilot veto [id]          veta la última decisión (o la indicada) errónea o innecesaria; conserva el registro
  fuckpilot mcp --agent <id>   servidor MCP stdio: el agente llama a request_human y crea una nota para la persona
  fuckpilot stats              resumen de broncas
  fuckpilot report [--date YYYY-MM-DD]   informe diario de rabia
  fuckpilot export <dir>       instantánea de solo lectura (--redact antes de compartir)
  fuckpilot backup [export [file]|import <file>]                 exporta/restaura copia portátil (sin claves)
  fuckpilot uninstall [--purge]`,

  docUnsupportedNode: 'Hace falta Node.js >= 20; versión detectada: {version}',
  docInvalidConfigObject: 'config.json debe ser un objeto JSON',
  docInvalidConfigVersion: 'configVersion no válido ({version}), se esperaba >= 1',
  docInvalidConfigParse: 'No se pudo analizar config.json: {error}',
  docBundledRuntimeMissing: 'Falta el entorno Node incluido en {path}',
  docDaemonNotRunning: 'El servicio en segundo plano no está en ejecución',
  docMissingApiKey: 'No hay modelo conectado (la clave de API (API key) de DeepSeek no está configurada): las reglas locales están de guardia y solo actúan con pruebas claras',
  docInvalidApiKey: 'Falló la comprobación del proveedor: {reason}{detail}',
  docAdapterConfigInvalid: 'La configuración de {name} no es válida: {error}',
  docMissingInstalledScript: 'Falta el script del hook: {path}',
  docAdapterMissingCommand: 'Al hook de {name} le falta el comando',
  docAdapterInvalidCommand: 'El comando del hook de {name} no pasó la validación: {cmd}',
  docAdapterNotWired: '{name} detectado pero sin conectar',
  docRedactionSelfTestFailed: 'La autocomprobación de anonimización no eliminó los secretos o rutas de prueba',

  installerDaemonStartFailed: 'el servicio no arrancó; revisa {log}',
  installerLogApp: 'aplicación: {path}',
  installerLogRuntime: 'entorno: {path}',
  installerLogPrompt: 'prompt de personalidad: {file}',
  installerLogPromptBackup: ' (copia anterior guardada en {backup})',
  installerAdapterSkipped: 'no encontrado en este equipo',
  installerLogAdapterWired: '{name}: hooks escritos en {file}',
  installerLogAdapterFailed: '{name}: FALLÓ {error}',
  codexAllowed: 'Permitidos en Codex los {count} hooks de FuckPilot (el permiso se retira al desconectar o desinstalar)',
  codexPending: 'Codex todavía no permite los hooks de FuckPilot, así que FuckPilot no ve su trabajo. Permítelos una vez en Codex: Ajustes › Hooks en la app, /hooks en la CLI.',
  codexDisabled: 'Los hooks de FuckPilot están desactivados en Codex, así que FuckPilot no ve su trabajo. Para volver a activarlos: fuckpilot install --adapters codex',
  codexOff: 'Codex no carga los hooks de FuckPilot: su función de hooks está apagada o solo se permiten hooks administrados. Revisa el ajuste de hooks en ~/.codex/config.toml.',
  codexUnknown: 'Codex no respondió, así que no es seguro que permita los hooks de FuckPilot. Míralo en Codex y permítelos si hace falta: Ajustes › Hooks en la app, /hooks en la CLI.',
  codexWatchingStatus: 'FuckPilot está vigilando este turno',

  hookStatusRoasted: '🔥 FuckPilot envía comentarios a {agent} ({crimes})',
  hookStatusDelivered: '🔥 FuckPilot está enviando comentarios',
  hookHotkeyIntro: 'FuckPilot interviene por el usuario (activó el atajo de bronca):',  diagCliIntro: "Esto es todo lo que se enviaría (generado en local, todavía no se subió nada):",
  diagCliSaved: "Informe de diagnóstico guardado en {file}",
  diagCliConfirm: "¿Enviar este informe de {kb} KB a {host}? Se guarda 30 días. [s/N] ",
  diagCliSent: "Enviado. ID del informe: {id}",
  diagCliSentDuplicate: "Este informe ya se había enviado. ID del informe: {id}",
  diagCliNotSent: "Cancelado. No se envió nada.",
  diagCliFailed: "El envío falló ({code}); no se subió nada. Usa --out para guardarlo en local.",
  diagCliNeedsTty: "--send necesita que alguien lo confirme en una terminal; nunca envía sin supervisión.",

  repairCliUsage: 'fuckpilot repair [--yes] [--json] [--no-remote] [--undo [id]]',
  repairCliSkippedRisky: 'Se omitieron {count} acción(es) de riesgo (añade --yes para confirmarlas)',
  repairCliConfirmRisk: 'Estas acciones de riesgo necesitan confirmación:',
  repairCliConfirmPrompt: '¿Aplicar todas las reparaciones? [s/N] ',
  repairCliVerifiedOk: '✅ Verificado: todo correcto',
  repairCliVerifiedFail: '⚠️ La verificación falló: quedan {count} problema(s)',
  repairCliUndoHint: 'Para deshacer: fuckpilot repair --undo {id}',
  quickstartCliPreset: 'Ajustes recomendados aplicados (fuego 4/5 · ira progresiva · modo ahorro inteligente)',
  doctorRepairHint: 'Se encontraron {count} problema(s): ejecuta fuckpilot repair para revisarlos y repararlos en un clic.',
};

const esES = {
  crimeLangCode: 'es-ES',
  ttsLangCode: 'es-ES',
  ttsSampleText: '¿Me estás tomando el pelo? ¿Otra vez te saltas los tests y me dices que todo ha ido bien?',
  installFoundKey: '\nYa hay una clave de API (API key) de DeepSeek en este ordenador: {source} ({masked}). ¿La usamos? [S/n] ',
  installPasteOrOpen: 'Pega tu clave y pulsa Enter, o pulsa solo Enter y te abro la página para conseguirla: ',
  installPasteAfterOpen: 'Pega la clave aquí (Enter para omitir; también puedes guardarla en el panel): ',
  installDone:
    '\n🔥 Vale, todo en marcha. Desde ahora funciona solo: arranca al iniciar sesión, se levanta si ha petado y las actualizaciones conservan los permisos.\n   Tú programa; las broncas van por mi cuenta.',
  extensionMissing: '❌ No se han encontrado los archivos de la extensión; ejecuta primero fuckpilot install',
  uninstallPurged: 'Se ha eliminado ~/.fuckpilot por completo.',
  keyNotFoundEnv: 'No se ha encontrado ninguna clave de DeepSeek en las variables de entorno',
  angerOff: '🔥 Has vuelto al modo de fuego fijo',
  voiceNoSamples: '❌ No se han encontrado muestras útiles en ese archivo.',
  voiceScanNone: 'No se ha encontrado ningún mensaje cabreado en los registros locales.',
  voiceScanFound: 'Se han encontrado {count} mensajes candidatos:',
  voiceCleared: '🧹 Se ha eliminado el perfil de voz personal.',
  ttsPolicyLine: '  Censura de palabrotas: {sfw}  ·  Horas de silencio: {quiet}',
  docInvalidApiKey: 'La comprobación del proveedor ha fallado: {reason}{detail}',
  docAdapterInvalidCommand: 'El comando del hook de {name} no ha pasado la validación: {cmd}',
  docRedactionSelfTestFailed: 'La autocomprobación de anonimización no ha eliminado los secretos o rutas de prueba',
  installerDaemonStartFailed: 'el servicio no ha arrancado; revisa {log}',
  installerAdapterSkipped: 'no encontrado en este ordenador',
  installerLogAdapterFailed: '{name}: HA FALLADO {error}',
  hookStatusRoasted: '🔥 FuckPilot envía comentarios a {agent} ({crimes})',
  hookHotkeyIntro: 'FuckPilot interviene por el usuario (ha pulsado el atajo de bronca):',

  repairCliUsage: 'fuckpilot repair [--yes] [--json] [--no-remote] [--undo [id]]  (diagnóstico y reparación en un clic)',
};

const es419 = {
  crimeLangCode: 'es-419',
  ttsLangCode: 'es-419',
  ttsSampleText: '¿Es en serio? ¿Otra vez te saltaste el test y dices que todo pasa?',
  installHeader: '🔥 FuckPilot — Deja que la IA putee a la IA.\n   Instalando…\n',
  installFoundKey: '\nYa hay una clave de API (API key) de DeepSeek en esta computadora: {source} ({masked}). ¿La usamos? [S/n] ',
  installPasteOrOpen: 'Pega tu clave y presiona Enter, o presiona solo Enter y te abro la página para conseguirla: ',
  installPasteAfterOpen: 'Pega la clave aquí (Enter para omitir; también puedes guardarla en el panel): ',
  installBrowserPrompt: '\n¿También quieres putear a ChatGPT / Claude en el navegador? [s/N] ',
  installDone:
    '\n🔥 Listo, todo en marcha. Desde ahora funciona solo: arranca al iniciar sesión, se levanta si el proceso falla y las actualizaciones conservan los permisos.\n   Tú programa; las puteadas van por mi cuenta.',
  uninstallKept: 'Hooks eliminados. Tus datos siguen en ~/.fuckpilot (agrega --purge para borrarlos).',
  stateRoasting: '🟢 puteando',
  statsSummary: '{delivered} puteadas enviadas · {judged} turnos evaluados · {chars} caracteres ahorrados (~{minutes} min)',
  labelRoastedCount: 'puteadas',
  bestRoastSoFar: 'Mejor puteada hasta ahora',
  voiceLearned: '✅ Perfil "Mi voz" entrenado con {count} muestras y activado ({method})',
  voiceEvolveStage: '  ·  Nv.{stage} (observados {observed} / puteadas {rants})',
  labelSwears: 'Groserías',
  labelAvg: 'promedio',
  voiceAgentToleranceRow: '    · {agent}: {patience} (turnos {turns}, puteadas {rants}, abandonos {abandons})',
  voiceAbandonStats: 'promedio de {avg} turnos antes de dejarlo ({events} veces)',
  reportSummary: '  {roasts} puteadas ({delivered} entregadas) · {passes} perdonados · {judged} evaluados · {chars} caracteres ahorrados (~{minutes} min)',
  reportAgentRow: '  · {name}: {roasts} puteadas ({pct}%) · falta principal: {crime}',
  reportBestRoast: '\nMejor puteada del día ({agent}):',
  statusOn: '🟢 puteando',
  langCurrent: '🌐 Idioma actual de las puteadas: {current} (opciones: {options})',
  langUpdated: '🌐 Idioma de las puteadas cambiado a {code} ({name})',
  slangCurrent: '🗣️ Jerga en español actual: {current} (activo: {effective}, opciones: {options})',
  slangUpdated: '🗣️ Jerga en español cambiada a {value}',
  privacyStrict:
    'Estricto: no sale código de tu equipo. Los cambios se resumen como "archivo, líneas tocadas, ¿agrega TODO?" y la salida se limita a las líneas de resultado de pruebas.',
  ttsOnMsg: '🔊 Puteada por voz (TTS) activada',
  ttsOffMsg: '🔇 Puteada por voz (TTS) desactivada',
  ttsStatusLine: 'Puteada por voz (TTS): {state}  ·  Motor: {engine}  ·  Sistema: {backend}',
  ttsPolicyLine: '  Censura de groserías: {sfw}  ·  Horas de silencio: {quiet}',
  helpText: `FuckPilot — Automatiza todo. Incluso tu rabia.
Tú pides. El agente trabaja. FuckPilot los putea por ti.

  fuckpilot install            lista los agentes de IA de este equipo, conecta los que elijas y arranca (--yes: todos)
  fuckpilot key [sk-…]         configura la clave de API (API key) de DeepSeek
  fuckpilot status | doctor    estado / diagnóstico del sistema
  fuckpilot repair             diagnóstico + reparación en un clic (--yes incluye riesgos, --undo deshace)
  fuckpilot diagnose           ver un informe de diagnóstico (--out para guardar, --send para enviarlo tras confirmar)
  fuckpilot open               abre el panel
  fuckpilot fire <1-5>         nivel de fuego
  fuckpilot persona [id]       personalidad
  fuckpilot lang <code>        idioma de las puteadas (auto, zh-CN, en, es, es-ES, es-419, …)
  fuckpilot ui <locale>        idioma de la interfaz (auto | zh | en | es-ES | es-419)
  fuckpilot slang <region>     jerga en español (auto | neutral | MX | AR | CO | CL)
  fuckpilot privacy [mode]     standard, o strict (no sale código del equipo)
  fuckpilot mode [mode]        modo de juez: every_turn | smart | suspicious
  fuckpilot sent               texto de la última petición al modelo
  fuckpilot extension          abre la página de extensiones y la carpeta de la extensión
  fuckpilot on | off           activar / pausar (--agent <id> o --session <id> para uno solo)
  fuckpilot anger [on|off|reset|status]  modo de ira progresiva, reinicio y estado
  fuckpilot stubborn [on|off|status]     detector de excusas y estadísticas
  fuckpilot voice [status|import <file>|scan|clear|evolve|preview]  perfil de voz personal, evolución y vista previa
  fuckpilot workshop [list|install|uninstall|export]             taller comunitario de personalidades y códigos
  fuckpilot community [--json]                                   comunidad: traducir, personajes, pruebas, hoja de ruta, colaboradores
  fuckpilot moments [--limit 5] [--md]                           ver o exportar momentos anonimizados
  fuckpilot dossier [modelo] [--json] [--export <file>]          expediente de la IA: historial local de conducta
  fuckpilot tts [on|off|status|voices|test|stop]                 puteada por voz (TTS), voces y prueba
  fuckpilot roast-now          putea al último agente ahora (igual que Ctrl+Alt+Shift+F)
  fuckpilot veto [id]          veta la última decisión (o la indicada) errónea o innecesaria; conserva el registro
  fuckpilot mcp --agent <id>   servidor MCP stdio: el agente llama a request_human y crea una nota para la persona
  fuckpilot stats              resumen de puteadas
  fuckpilot report [--date YYYY-MM-DD]   informe diario de rabia
  fuckpilot export <dir>       instantánea de solo lectura (--redact antes de compartir)
  fuckpilot backup [export [file]|import <file>]                 exporta/restaura copia portátil (sin claves)
  fuckpilot uninstall [--purge]`,
  hookStatusRoasted: '🔥 FuckPilot envía comentarios a {agent} ({crimes})',
  hookStatusDelivered: '🔥 FuckPilot está enviando comentarios',
  hookHotkeyIntro: 'FuckPilot interviene por el usuario (presionó el atajo de puteada):',

  repairCliUsage: 'fuckpilot repair [--yes] [--json] [--no-remote] [--undo [id]]  (diagnóstico y reparación en un clic)',
};

export const CLI_CATALOG = {
  zh: { ...zh, ...CONTROL_CATALOG.zh },
  en: { ...en, ...CONTROL_CATALOG.en },
  es: { ...es, ...CONTROL_CATALOG.es },
  'es-ES': esES,
  'es-419': es419,
};

export function createCliT(locale) {
  return createT(CLI_CATALOG, locale);
}

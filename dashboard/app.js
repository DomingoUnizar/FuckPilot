// FuckPilot dashboard. Vanilla JS, no build step. Live mode talks to the local daemon;
// snapshot mode (an exported folder) renders a read-only state.json of real records.

const tokenMeta = document.querySelector('meta[name="fp-token"]');
const TOKEN = tokenMeta && !tokenMeta.content.startsWith('__') ? tokenMeta.content : '';
const LIVE = !!TOKEN;
const DESKTOP = !!window.fuckpilotDesktop;
const desktop = window.fuckpilotDesktop || null;

const FALLBACK_SLOGANS = [
  { en: 'Automate everything. Even your rage.', zh: '自动化一切，包括你的愤怒。' },
  { en: 'You code. AI fucks up. We handle the rest.', zh: '你写代码，AI 犯蠢，剩下的交给我们。' },
  { en: 'Let AI insult AI.', zh: '让 AI 去骂 AI。' },
  { en: 'Your AI wastes your tokens. We waste its dignity.', zh: '你的 AI 浪费你的额度，我们践踏它的尊严。' },
];

const I18N = {
  zh: {
    listening: '监听中', paused: '已暂停', noAmmo: '缺弹药', snapshotPill: '快照',
    statToday: '今日代骂', statTyped: '节省打字', statAnger: '愤怒指数', auto: '自动开喷', fire: '火力等级',
    previewCap: '嘴替效果预览', latestCap: '最新代骂', sampleCase: '示例案情', tryOne: '试一句', trying: '组织语言中…',
    emptyPreview: '还没有 AI 犯蠢。暂时的。照常用你的智能体，它一偷懒，这里就有它挨的第一顿骂。',
    previewNote: '示例案情，不会发给任何智能体，也不计入统计。',
    setupCaption: '先装弹药', setupText: '粘贴 DeepSeek API Key，FuckPilot 就开始替你骂。只需要这一步。', load: '上膛', getKey: '去拿 Key',
    keyFine: 'Key 只存在本机 ~/.fuckpilot，只发给 api.deepseek.com。',
    foundKey: '你电脑上已经有一把 DeepSeek Key：', useFound: '就用这把',
    errFormat: '这不像 DeepSeek 的 Key（应以 sk- 开头）。', errInvalid: 'DeepSeek 拒绝了这把钥匙（401）。', errBalance: '余额不足，去 DeepSeek 充点值。', errRate: 'DeepSeek 限流了，等一下再试。', errNetwork: '连不上 DeepSeek，检查网络或代理。',
    keyOk: '弹药已上膛。去干活吧，骂人的事交给我。',
    board: '最欠骂排行榜', share: '晒战绩', totals: '累计代骂 {n} 次 · 替你打了 {c} 字 · 省下约 {m} 分钟 · 放过 {p} 次',
    boardEmpty: '榜单还空着。总会有人上榜。', roasted: '挨骂', dumbRate: '欠骂率', noModel: '型号不明',
    log: '骂人记录', all: '全部', onlyRoasts: '挨骂', onlyPasses: '放过', passTag: '放过', more: '再看 30 条', logEmpty: '还没有记录。',
    request: '我说', claim: '它说', whyMad: '我为啥火大', evidence: '罪证', signals: '可疑信号', severity: '欠骂程度', delivery: '送达', cost: '花费',
    deliveredVia: '已送达 · {v}', queued: '已装填，等它下一个动作', failed: '没送到：{e}',
    agents: '接管状态', agentsHint: '接管后全自动：智能体每干完一轮，FuckPilot 审一次，欠骂就直接骂过去。',
    wired: '已接管', notWired: '未接管', notFound: '未安装', online: '扩展在线', offline: '扩展未加载', wire: '接管', unwire: '撤下',
    codexTrust: '只有第一次：在 Codex 里点一次信任（CLI 输入 /hooks，桌面版打开 设置 › Hooks）。以后更新不用再点。',
    extSteps: '浏览器里的 ChatGPT、Claude、Gemini、DeepSeek 也想骂？两下点击：', extOpen: '打开扩展页和扩展文件夹', extOpened: '已经打开了，照下面做：', ext1: '打开扩展页右上角的「开发者模式」', ext2: '把弹出的 extension 文件夹拖进扩展页（或点「加载已解压的扩展程序」选它）', ext3: '照常用 chatgpt.com、claude.ai、gemini.google.com 或 chat.deepseek.com',
    ammo: '弹药与阀门', keyRow: 'DeepSeek Key', keyMissing: '未设置', replace: '更换', calls: '今日调用', spend: '今日花费', tokens: 'Token 入 / 出', lastError: '最近报错',
    privacy: '隐私', privacyStandard: '标准：发截短、打码后的片段', privacyStrict: '严格：一行代码都不发', privacyHint: '只发给 DeepSeek：你的需求、智能体的操作摘要和回复（截短、打码）。不发：读到的文件内容、密钥、你的用户路径。想让某个项目完全不被看：在里面放一个空文件 .fuckpilot-off。',
    sentShow: '看最近一次发出去的原文', sentHide: '收起', sentNone: '还没发过任何东西。',
    advanced: '防失控阀门', advHint: '防重复、防无限互骂、防额度失控。', save: '保存', saved: '已保存',
    minSeverity: '最低开骂严重度 (1-5)', maxChase: '每轮最多追骂', cooldown: '会话冷却 (秒)', perHour: '每会话每小时上限', dailyCalls: '每日调用上限', dailyBudget: '每日预算 (USD)', judgeMode: '审查方式', everyTurn: '每轮都审', smart: '智能省钱（推荐）', suspicious: '只审可疑的',
    footer: '只骂 AI，不骂人。', censorOn: '🫣 打码中', censorOff: '🫣 打码', lang: 'EN',
    snapshot: '只读快照 · 导出于 {t}。这是真实记录，不连接守护进程。', offlineBanner: '连不上 FuckPilot 守护进程。智能体下次干活时它会自己爬起来，到时刷新就好。',
    toast: '🔥 刚刚替你骂了 {a}', ago: { s: '刚刚', m: '{n} 分钟前', h: '{n} 小时前', d: '{n} 天前' },
    dtOnboardTitle: '桌面版首次引导', dtOnboardSub: '三步确认即可在后台静默运行，随时从系统托盘打开。',
    dtStepAgents: '1. 已自动接管的智能体', dtNoAgents: '暂未检测到 CLI 智能体', dtRescan: '重新检测',
    dtStepKey: '2. DeepSeek API Key 状态', dtKeyReady: '✅ 已上膛', dtKeyNeed: '⚠️ 还未设置 Key', dtGoKey: '去填 Key',
    dtStepAuth: '3. 必要平台授权', dtCodexAck: '我已在 Codex 中信任 FuckPilot hook（CLI 执行 /hooks 或桌面版 设置 › Hooks）',
    dtExtBtn: '加载浏览器扩展（可选）', dtStartBg: '开始后台运行（隐藏到托盘）',
    dtAppTitle: '桌面应用与更新', dtAutostart: '开机自启', dtVersion: '当前版本',
    dtCheckUpdate: '检查更新', dtChecking: '检查中…', dtUpToDate: '已是最新版本',
    dtUpdateAvail: '发现新版本 v{v}', dtUpdateErr: '检查更新失败：{e}',
    dtDownloadUpdate: '立即下载并更新', dtDownloading: '正在下载更新…',
    dtOpenData: '打开数据目录', dtOpenLogs: '打开日志目录',
    dtUninstallKeep: '卸载应用与钩子（保留配置）', dtUninstallPurge: '彻底卸载（删除全部配置和记录）',
    dtConfirmKeep: '确认仅卸载 FuckPilot 桌面应用和各智能体钩子？你的 ~/.fuckpilot 配置和记录将会保留。',
    dtConfirmPurge: '确认彻底卸载 FuckPilot？这会移除所有钩子、桌面应用，并永久删除 ~/.fuckpilot 下的配置、API Key 和历史记录！',
    dtConfirmBtn: '确认卸载', dtCancelBtn: '取消', dtUninstalling: '正在卸载…',
    dtManualApt: '钩子与本地数据已清理。请运行以下命令移除系统软件包：',
    angerTitle: '愤怒值系统', angerReset: '消消气', angerResetOk: '已消气，当前愤怒值清零',
    angerModeLabel: '渐进愤怒模式',
    angerSub: '不是每次犯错都直接火力全开，而是模拟用户逐渐失去耐心的过程。',
    angerCurrent: '当前愤怒值', angerSimHint: '模拟同一个智能体连续犯错',
    angerSimMode: '模拟中', angerLiveMode: '实时', angerBackLive: '切回实时',
    angerFirePill: '火力 {n}/5 · {name}',
    voiceTitle: '个人嘴替人格',
    voiceSub: '自愿导入你过去骂 AI 的聊天记录，学习你的口头禅、语言习惯、耐心程度和表达方式。',
    voiceTrainedPill: '已训练 · {n} 条语料', voiceUntrainedPill: '未导入',
    voicePatienceImpatient: '急脾气', voicePatienceNormal: '普通', voicePatiencePatient: '好脾气',
    voiceSourceLLM: 'DeepSeek 提炼', voiceSourceLocal: '本地分析',
    voiceHabits: '说话习惯', voiceAvoid: '绝对避免',
    voiceSamplesSummary: '查看已脱敏参考原话 ({n} 条)',
    voiceUse: '设为当前人格', voiceActive: '✅ 正在使用',
    voiceEdit: '补充/重新导入', voiceDelete: '删除人格', voiceCancel: '取消',
    voicePlaceholder: '粘贴你过去骂 AI 的记录（支持 JSON / JSONL / Markdown / 纯文本）…',
    voiceUpload: '上传文件', voiceParse: '解析文本', voiceScan: '从本机记录中挑选',
    voiceSelectedCount: '已选 {c} / {t} 条语料', voiceToggleAll: '全选/反选',
    voiceLearn: '生成个人嘴替人格', voiceLearning: '正在提炼嘴替风格…',
    voiceLearnOk: '个人嘴替人格已生成并设为当前人格', voiceDeletedOk: '个人嘴替人格已删除',
    voiceNoSamples: '没从文本里解析出有效发言，换几句试试。',
    voiceScanEmpty: '本机 Claude / Codex 日志里暂未扫到带火气的历史发言。',
    voiceNeedTrain: '先导入并生成你的个人嘴替人格，再切过去。',
    voiceReadOnly: '只读快照模式下暂不支持导入或修改个人嘴替。',
    reportTitle: '每日受气报告', reportToday: '今天',
    reportSave: '保存分享图片', reportCopy: '复制图片',
    reportHeadingToday: 'FuckPilot · 今日受气报告', reportHeadingDate: 'FuckPilot · {d} 受气报告',
    reportRealStats: '真实统计', reportEmptySub: '风平浪静 · 暂无受气记录',
    reportRoastsLabel: '替你骂了', reportRoastsVal: '{n} 次',
    reportCharsLabel: '少打了', reportCharsVal: '{c} 字',
    reportBoardToday: '今日欠骂排行榜', reportBoardDate: '当日欠骂排行榜',
    reportEmptyAgents: '这一天还没有智能体挨骂。',
    reportFooter: '今天你没骂人，因为 FuckPilot 替你骂了。',
    reportCopied: '已复制受气报告图片到剪贴板',
    reportCopyFail: '当前环境无法写入剪贴板，请直接点「保存分享图片」',
    voiceEvolveTitle: '用户专属人格进化',
    voiceEvolveToggle: '开启用户专属人格进化',
    voiceEvolveNote: '默认关闭 · 仅本地脱敏观察',
    voiceEvolveStages: ['阶段 0 · 初始期', '阶段 1 · 初识', '阶段 2 · 默契', '阶段 3 · 专属嘴替分身'],
    voiceEvolveObserved: '观察发言 {p} 条 · 捕捉吐槽 {r} 次',
    voiceEvolveSwears: '常用脏话与口头禅',
    voiceEvolveTriggers: '最容易让你破防的事',
    voiceEvolveLength: '输出篇幅偏好',
    voiceEvolveLenShort: '一句话直接开骂（平均 {n} 字）',
    voiceEvolveLenMedium: '短句连击（平均 {n} 字）',
    voiceEvolveLenLong: '长篇细数（平均 {n} 字）',
    voiceEvolveTolerance: '对不同智能体的容忍度',
    voiceEvolveAbandon: '放弃继续沟通阈值',
    voiceEvolveAbandonVal: '平均忍耐 {n} 轮后放弃（已发生 {e} 次）',
    voiceEvolveReset: '重置进化记录',
    voiceEvolveResetOk: '已重置用户专属人格进化记录',
    voiceEvolveEmpty: '已开启观察，继续正常使用智能体，系统会在本地自动学习你的表达偏好。',
    petTitle: '桌面嘴替宠物',
    petSub: '桌面悬浮小恶魔实时围观智能体干活，随时吐槽并显示当前耐心值。',
    petOn: '已开启',
    petOff: '未开启',
    petWatching: 'FuckPilot · 正在围观 {a}',
    petStandby: 'FuckPilot · 盯梢待命中',
    petClickThroughPill: '穿透中',
    petDraggablePill: '可拖动',
    petPatience: '耐心剩余',
    petEnableLabel: '开启桌面悬浮宠物',
    petClickThroughLabel: '鼠标穿透（不占用鼠标键盘）',
    petResetPos: '重置位置',
    petResetPosOk: '已重置宠物窗口位置',
    petOpenPreview: '独立小窗预览',
    petBrowserHint: '置顶透明桌面悬浮窗在桌面客户端中生效；浏览器端可点击「独立小窗预览」打开 /pet.html。',
    ttsTitle: '语音代骂',
    ttsSub: '收到 AI 犯蠢吐槽时自动开口代骂，支持系统语音、浏览器朗读或自定义 TTS 接口。',
    ttsEnableLabel: '开启语音代骂',
    ttsEngineLabel: '语音引擎',
    ttsEngineSystem: '系统本地语音',
    ttsEngineBrowser: '浏览器语音',
    ttsEngineCustom: '自定义 TTS API',
    ttsVoiceLabel: '音色',
    ttsRateLabel: '语速',
    ttsVolumeLabel: '音量',
    ttsMinSeverityLabel: '最低开口严重度',
    ttsSfwBleepLabel: '脏话语音消音 (哔)',
    ttsQuietLabel: '勿扰时段静音',
    ttsQuietStart: '开始',
    ttsQuietEnd: '结束',
    ttsEndpointLabel: 'TTS API 地址',
    ttsModelLabel: '模型',
    ttsKeyLabel: 'API Key（可选，仅存 secrets.json）',
    ttsKeySet: '✅ 已存入 secrets.json',
    ttsKeyUnset: '未设置（本地开源 TTS 可留空）',
    ttsKeySavedOk: 'TTS API Key 已保存',
    ttsTest: '试听一句',
    ttsStop: '停止',
    ttsStatusOff: '未开启',
    ttsStatusReady: '待命中',
    ttsStatusSpeaking: '正在朗读…',
    ttsStatusUnavailable: '无系统语音',
    ttsTestFailed: '试听失败：{e}',
    ttsStoppedOk: '已停止朗读',
    stubbornTitle: '嘴硬识别系统',
    stubbornEnableLabel: '开启嘴硬识别',
    stubbornSub: '专门识别 AI 的官方推脱和敷衍话术，结合真实动作与验证结果判定，绝不误杀。',
    stubbornSafety: '上下文防误杀：每次判定都会核对本轮实际文件改动与测试执行结果，已改文件且验证通过时绝不误报。',
    stubbornColAgent: '智能体行为',
    stubbornColRoast: 'FuckPilot',
    stubbornColHits: '命中次数',
    shareTitle: '自动生成社交分享内容',
    shareSub: '自动脱敏路径、邮箱、IP 与密钥，把 AI 犯蠢名场面一键生成传播卡片。',
    shareMoment: 'AI 犯蠢名场面 · {tag}',
    shareRedactedPill: '默认已脱敏',
    shareDemoPill: '示例名场面',
    sharePinnedPill: '已收藏',
    shareWastedLabel: '浪费用户时间',
    shareTypedLabel: '用户亲自打字',
    shareTypedVal: '0 字',
    shareSave: '保存分享卡片',
    shareCopyImg: '复制图片',
    shareCopyText: '复制文案',
    sharePin: '收藏',
    sharePinned: '已收藏',
    sharePinOk: '已收藏该名场面',
    shareUnpinOk: '已取消收藏',
    shareExportMd: '导出合集 (.md)',
    shareExportMdOk: '已导出名场面合集 (.md)',
    shareFilterAll: '全部',
    shareFilterPinned: '已收藏',
    shareFilterStubborn: '嘴硬名场面',
    shareThemeDark: '暗黑',
    shareThemeTerminal: '终端',
    shareThemePoster: '海报',
    shareNoFiltered: '当前筛选条件下暂无名场面，先点「收藏」或触发一次嘴硬识别吧。',
    shareCopiedImg: '分享卡片图片已复制到剪贴板',
    shareCopyImgFail: '当前环境无法写入剪贴板，请直接点「保存分享卡片」',
    shareCopiedText: '分享文案已复制到剪贴板',
    shareCopyTextFail: '复制文案失败',
    logShareBtn: '名场面卡片',
    workshopTitle: '社区人格工坊',
    workshopSub: '浏览、安装社区精选人格包，或创作并导出分享码，实时热插拔切换骂风。',
    workshopTabCurated: '社区精选',
    workshopTabCreate: '创作与导入',
    workshopSearchPlaceholder: '搜索人格名称、标签或简介…',
    workshopTagAll: '全部',
    workshopInstalledCount: '已安装 {n}',
    workshopInstall: '安装',
    workshopInstalled: '已安装',
    workshopUse: '立即使用',
    workshopActive: '当前使用中',
    workshopCopyCode: '复制分享码',
    workshopUninstall: '卸载',
    workshopCodeCopied: '人格分享码已复制到剪贴板',
    workshopCodeFail: '复制分享码失败',
    workshopInstallOk: '已安装人格：{name}',
    workshopUninstallOk: '已卸载人格：{id}',
    workshopCreateOk: '已创建并安装人格：{name}',
    workshopEmpty: '没有匹配的人格包。',
    workshopReadOnly: '只读快照模式下暂不支持安装或修改工坊人格。',
    workshopImportTitle: '导入分享码或 JSON',
    workshopImportPlaceholder: '粘贴 fp-persona:... 分享码或 JSON 人格包…',
    workshopImportBtn: '导入并安装',
    workshopImportEmpty: '请先粘贴 fp-persona:... 分享码或 JSON 人格包。',
    workshopExportPersonal: '导出个人嘴替为匿名分享码',
    workshopNoVoice: '请先在上方「个人嘴替人格」导入并生成档案后再导出。',
    workshopCreateTitle: '创作自定义人格包',
    workshopFieldId: '人格 ID (slug)',
    workshopFieldAuthor: '作者',
    workshopFieldNameZh: '中文名称',
    workshopFieldNameEn: '英文名称',
    workshopFieldTagZh: '中文简介',
    workshopFieldTagEn: '英文简介',
    workshopFieldTags: '标签（逗号分隔）',
    workshopFieldStyle: '核心说话风格（Prompt 指令）',
    workshopFieldCatch: '口头禅（逗号或换行分隔）',
    workshopFieldExamples: '语气示例（换行分隔）',
    workshopFieldAvoid: '绝对避免（逗号或换行分隔）',
    workshopFieldRage: '暴躁人性检查（要求口语化开喷）',
    workshopCreateBtn: '创建并安装',
    ecoTitle: '跨平台开放生态',
    ecoSub: '支持 9 大智能体通道、脱敏 Webhook 推送、便携配置迁移与开放 Adapter API。',
    ecoAdaptersCount: '{n} 个通道',
    ecoWebhookTitle: '脱敏 Webhook 推送',
    ecoWebhookBadge: '仅支持 HTTPS / 本机回环',
    ecoWhEmpty: '暂无 Webhook。添加后会在新开喷时自动脱敏推送到 Discord / Slack / 飞书 / 钉钉。',
    ecoWhName: '名称',
    ecoWhFormat: '平台格式',
    ecoWhSeverity: '最低严重度',
    ecoWhAdd: '添加 Webhook',
    ecoWhTest: '测试',
    ecoWhRemove: '删除',
    ecoWhAddedOk: 'Webhook 已添加',
    ecoWhTestOk: 'Webhook 测试发送成功 (HTTP {s})',
    ecoWhTestFail: 'Webhook 测试失败：{e}',
    ecoWhDeletedOk: 'Webhook 已删除',
    ecoWhReadOnly: '只读快照模式下暂不支持修改 Webhook。',
    ecoBackupTitle: '便携配置备份与恢复',
    ecoBackupBadge: '不含 API Key',
    ecoBackupHint: '导出人格包、个人嘴替、火力与防失控配置，跨 Windows / macOS / Linux 一键迁移。',
    ecoBackupExport: '导出便携配置 (.json)',
    ecoBackupImport: '导入配置备份 (.json)',
    ecoBackupExportOk: '已导出便携配置备份（不含 API Key）',
    ecoBackupImportOk: '已恢复备份：人格包 {p} 个 · 收藏 {m} 条',
    ecoBackupFail: '备份操作失败：{e}',
    ecoApiTitle: '开放 Adapter API 与系统体检',
    ecoDoctorBtn: '系统体检 (Doctor)',
    ecoDoctorRunning: '体检中…',
    ecoCopyApi: '复制 API 调用示例',
    ecoApiCopied: 'Adapter API 调用示例已复制到剪贴板',
    ecoApiCopyFail: '复制失败，请手动复制上方代码',
    ecoDoctorOk: '健康',
    ecoDoctorWarn: '存在异常',
    ecoDoctorAdapters: '已接管/在线通道',
    ecoDoctorTts: '语音后端',
    ecoDoctorWorkshop: '工坊人格包',
    ecoDoctorWebhooks: 'Webhook',
    ecoDoctorRedaction: '脱敏自检',
    ecoDoctorPass: '通过',
    ecoDoctorFail: '失败',
  },
  en: {
    listening: 'Listening', paused: 'Paused', noAmmo: 'No ammo', snapshotPill: 'Snapshot',
    statToday: 'Roasts today', statTyped: 'Chars saved', statAnger: 'Anger index', auto: 'Auto-roast', fire: 'Fire level',
    previewCap: 'Roast preview', latestCap: 'Latest roast', sampleCase: 'sample case', tryOne: 'Try one', trying: 'Thinking of words…',
    emptyPreview: 'No AI has screwed up yet. Give it a minute. Keep using your agents; the first lazy move shows up here.',
    previewNote: 'Sample case. Not sent to any agent, not counted.',
    setupCaption: 'Load the ammo', setupText: 'Paste a DeepSeek API key and FuckPilot starts cussing for you. That is the only step.', load: 'Load', getKey: 'Get a key',
    keyFine: 'The key stays in ~/.fuckpilot on this machine and only goes to api.deepseek.com.',
    foundKey: 'This machine already has a DeepSeek key:', useFound: 'Use this one',
    errFormat: 'That does not look like a DeepSeek key (it starts with sk-).', errInvalid: 'DeepSeek rejected this key (401).', errBalance: 'No balance left: top up at DeepSeek.', errRate: 'DeepSeek is rate limiting; try again shortly.', errNetwork: 'Cannot reach DeepSeek; check your network or proxy.',
    keyOk: 'Ammo loaded. Go build; the cussing is on me.',
    board: 'Most roastable', share: 'Share', totals: '{n} roasts sent · {c} chars typed for you · ~{m} min saved · {p} spared',
    boardEmpty: 'Nobody on the board yet. Somebody will be.', roasted: 'roasted', dumbRate: 'dumb rate', noModel: 'unknown model',
    log: 'Roast log', all: 'All', onlyRoasts: 'Roasted', onlyPasses: 'Spared', passTag: 'spared', more: 'Show 30 more', logEmpty: 'Nothing yet.',
    request: 'I said', claim: 'It said', whyMad: 'Why I\'m mad', evidence: 'Receipts', signals: 'Red flags', severity: 'How bad', delivery: 'Delivery', cost: 'Cost',
    deliveredVia: 'Delivered · {v}', queued: 'Loaded, fires on its next move', failed: 'Not delivered: {e}',
    agents: 'Wired agents', agentsHint: 'Fully automatic once wired: after every agent turn FuckPilot judges it, and roasts it if it earned one.',
    wired: 'Wired', notWired: 'Not wired', notFound: 'Not installed', online: 'Extension online', offline: 'Extension not loaded', wire: 'Wire', unwire: 'Unwire',
    codexTrust: 'First time only: approve the hook in Codex (/hooks in the CLI, Settings › Hooks in the app). Updates keep it approved.',
    extSteps: 'Roast ChatGPT, Claude, Gemini, and DeepSeek in the browser too? Two clicks:', extOpen: 'Open the extensions page and the folder', extOpened: 'Both are open now:', ext1: 'Switch on "Developer mode" (top right of the extensions page)', ext2: 'Drag the extension folder into the page (or click "Load unpacked" and pick it)', ext3: 'Use chatgpt.com, claude.ai, gemini.google.com, or chat.deepseek.com as usual',
    ammo: 'Ammo & valves', keyRow: 'DeepSeek key', keyMissing: 'not set', replace: 'Replace', calls: 'Calls today', spend: 'Spend today', tokens: 'Tokens in / out', lastError: 'Last error',
    privacy: 'Privacy', privacyStandard: 'Standard: short, redacted snippets', privacyStrict: 'Strict: not a single line of code', privacyHint: 'Sent to DeepSeek, nothing else: your request, a summary of what the agent did, and its reply (cut short, secrets masked). Never sent: file contents it read, keys, your home path. Keep a project out entirely: put an empty .fuckpilot-off file in it.',
    sentShow: 'Show the last request, word for word', sentHide: 'Hide', sentNone: 'Nothing has been sent yet.',
    advanced: 'Runaway valves', advHint: 'No duplicates, no endless shouting matches, no exploding bills.', save: 'Save', saved: 'Saved',
    minSeverity: 'Min severity to roast (1-5)', maxChase: 'Max chase roasts per turn', cooldown: 'Session cooldown (s)', perHour: 'Per session per hour', dailyCalls: 'Daily call limit', dailyBudget: 'Daily budget (USD)', judgeMode: 'Judging', everyTurn: 'Every turn', smart: 'Smart (saves cost)', suspicious: 'Suspicious only',
    footer: 'Only roasts AIs. Never humans.', censorOn: '🫣 Censored', censorOff: '🫣 Censor', lang: '中文',
    snapshot: 'Read-only snapshot · exported {t}. Real records, not connected to the daemon.', offlineBanner: 'Cannot reach the FuckPilot daemon. It gets back up on the next agent turn; reload then.',
    toast: '🔥 Just roasted {a}', ago: { s: 'just now', m: '{n} min ago', h: '{n} h ago', d: '{n} d ago' },
    dtOnboardTitle: 'Desktop Setup', dtOnboardSub: 'Three quick checks, then let FuckPilot run silently from the system tray.',
    dtStepAgents: '1. Wired Agents', dtNoAgents: 'No CLI agents detected yet', dtRescan: 'Re-scan',
    dtStepKey: '2. DeepSeek API Key', dtKeyReady: '✅ Loaded', dtKeyNeed: '⚠️ Key not set yet', dtGoKey: 'Enter Key',
    dtStepAuth: '3. Platform Approvals', dtCodexAck: 'I approved the FuckPilot hook in Codex (/hooks in CLI or Settings › Hooks in app)',
    dtExtBtn: 'Browser Extension (optional)', dtStartBg: 'Run in Background (Hide to Tray)',
    dtAppTitle: 'Desktop App & Updates', dtAutostart: 'Launch at Login', dtVersion: 'Version',
    dtCheckUpdate: 'Check for Updates', dtChecking: 'Checking…', dtUpToDate: 'You are up to date',
    dtUpdateAvail: 'Update available: v{v}', dtUpdateErr: 'Update check failed: {e}',
    dtDownloadUpdate: 'Download & Install', dtDownloading: 'Downloading update…',
    dtOpenData: 'Data Folder', dtOpenLogs: 'Logs',
    dtUninstallKeep: 'Uninstall App & Hooks (Keep Config)', dtUninstallPurge: 'Complete Uninstall (Delete All Data)',
    dtConfirmKeep: 'Uninstall FuckPilot desktop app and remove agent hooks? Your ~/.fuckpilot config and history will be kept.',
    dtConfirmPurge: 'Completely uninstall FuckPilot? This removes all hooks, the desktop app, and permanently deletes ~/.fuckpilot (config, API key, history)!',
    dtConfirmBtn: 'Confirm Uninstall', dtCancelBtn: 'Cancel', dtUninstalling: 'Uninstalling…',
    dtManualApt: 'Hooks and local data removed. Run this command to finish removing the package:',
    angerTitle: 'Anger Meter', angerReset: 'Cool down', angerResetOk: 'Cooled down. Anger reset to 0%',
    angerModeLabel: 'Progressive Mode',
    angerSub: 'Instead of going full blast every time, fire builds as you lose patience.',
    angerCurrent: 'Current Anger', angerSimHint: 'Simulate repeated screw-ups by one agent',
    angerSimMode: 'Simulating', angerLiveMode: 'Live', angerBackLive: 'Back to live',
    angerFirePill: 'Fire {n}/5 · {name}',
    voiceTitle: 'My Personal Voice',
    voiceSub: 'Optionally import past AI rants so FuckPilot learns your catchphrases, habits, and patience.',
    voiceTrainedPill: 'Trained · {n} samples', voiceUntrainedPill: 'Not trained',
    voicePatienceImpatient: 'Short fuse', voicePatienceNormal: 'Normal', voicePatiencePatient: 'Patient',
    voiceSourceLLM: 'DeepSeek distilled', voiceSourceLocal: 'Local analysis',
    voiceHabits: 'Speaking habits', voiceAvoid: 'Avoids',
    voiceSamplesSummary: 'View redacted reference samples ({n})',
    voiceUse: 'Use My Voice', voiceActive: '✅ Active',
    voiceEdit: 'Re-import / Edit', voiceDelete: 'Delete', voiceCancel: 'Cancel',
    voicePlaceholder: 'Paste past AI rants (JSON, JSONL, Markdown, or plain text)…',
    voiceUpload: 'Upload File', voiceParse: 'Parse Text', voiceScan: 'Scan Local Logs',
    voiceSelectedCount: '{c} / {t} samples selected', voiceToggleAll: 'Toggle all',
    voiceLearn: 'Train My Voice', voiceLearning: 'Training your voice…',
    voiceLearnOk: 'Personal voice trained and activated', voiceDeletedOk: 'Personal voice deleted',
    voiceNoSamples: 'No usable rant lines found in that text.',
    voiceScanEmpty: 'No frustrated prompts found in local Claude / Codex logs.',
    voiceNeedTrain: 'Import and train your personal voice first.',
    voiceReadOnly: 'Voice import is disabled in read-only snapshot mode.',
    reportTitle: 'Daily Rage Report', reportToday: 'Today',
    reportSave: 'Save Image', reportCopy: 'Copy Image',
    reportHeadingToday: 'FuckPilot · Daily Rage Report', reportHeadingDate: 'FuckPilot · {d} Rage Report',
    reportRealStats: 'Real stats', reportEmptySub: 'All quiet · No roasts recorded',
    reportRoastsLabel: 'Roasts sent', reportRoastsVal: '{n}',
    reportCharsLabel: 'Chars saved', reportCharsVal: '{c}',
    reportBoardToday: 'Today\'s Top Offenders', reportBoardDate: 'Top Offenders',
    reportEmptyAgents: 'No agents were roasted on this date.',
    reportFooter: 'You didn\'t have to yell today. FuckPilot did it for you.',
    reportCopied: 'Report image copied to clipboard',
    reportCopyFail: 'Clipboard permission unavailable — use Save Image instead',
    voiceEvolveTitle: 'Personal Voice Evolution',
    voiceEvolveToggle: 'Enable Personal Voice Evolution',
    voiceEvolveNote: 'Off by default · Local redacted observation only',
    voiceEvolveStages: ['Stage 0 · Initial', 'Stage 1 · Acquainted', 'Stage 2 · Synced', 'Stage 3 · Clone'],
    voiceEvolveObserved: '{p} prompts observed · {r} rants captured',
    voiceEvolveSwears: 'Frequent Swears & Catchphrases',
    voiceEvolveTriggers: 'What Sets You Off Most',
    voiceEvolveLength: 'Preferred Output Length',
    voiceEvolveLenShort: 'One-liner straight to the point (avg {n} chars)',
    voiceEvolveLenMedium: 'Short rapid-fire bursts (avg {n} chars)',
    voiceEvolveLenLong: 'Long detailed takedowns (avg {n} chars)',
    voiceEvolveTolerance: 'Patience by Agent',
    voiceEvolveAbandon: 'Quit Threshold',
    voiceEvolveAbandonVal: 'Quits after avg {n} turns ({e} events)',
    voiceEvolveReset: 'Reset Evolution Data',
    voiceEvolveResetOk: 'Personal voice evolution data reset',
    voiceEvolveEmpty: 'Observation active. Keep using your agents and FuckPilot will learn locally.',
    petTitle: 'Desktop Floating Pet',
    petSub: 'Always-on-top devil mascot watching your agents work, barking live roasts and patience level.',
    petOn: 'Active',
    petOff: 'Off',
    petWatching: 'FuckPilot · Watching {a}',
    petStandby: 'FuckPilot · Standby',
    petClickThroughPill: 'Click-through',
    petDraggablePill: 'Draggable',
    petPatience: 'Patience left',
    petEnableLabel: 'Enable Desktop Floating Pet',
    petClickThroughLabel: 'Click-Through (non-intrusive)',
    petResetPos: 'Reset Position',
    petResetPosOk: 'Floating pet position reset',
    petOpenPreview: 'Open Pet Preview',
    petBrowserHint: 'Always-on-top OS overlay runs in the Desktop app; in browser mode open /pet.html via Open Pet Preview.',
    ttsTitle: 'Voice Roast (TTS)',
    ttsSub: 'Automatically speaks roasts aloud when agents mess up, via system TTS, browser speech, or a custom API.',
    ttsEnableLabel: 'Enable Voice Roast',
    ttsEngineLabel: 'TTS Engine',
    ttsEngineSystem: 'System TTS',
    ttsEngineBrowser: 'Browser Speech',
    ttsEngineCustom: 'Custom TTS API',
    ttsVoiceLabel: 'Voice',
    ttsRateLabel: 'Speed',
    ttsVolumeLabel: 'Volume',
    ttsMinSeverityLabel: 'Min Severity',
    ttsSfwBleepLabel: 'SFW Spoken Bleep',
    ttsQuietLabel: 'Quiet Hours',
    ttsQuietStart: 'Start',
    ttsQuietEnd: 'End',
    ttsEndpointLabel: 'TTS Endpoint URL',
    ttsModelLabel: 'Model',
    ttsKeyLabel: 'API Key (optional, stored in secrets.json only)',
    ttsKeySet: '✅ Saved in secrets.json',
    ttsKeyUnset: 'Not set (optional for local TTS)',
    ttsKeySavedOk: 'TTS API Key saved',
    ttsTest: 'Test Voice',
    ttsStop: 'Stop',
    ttsStatusOff: 'Off',
    ttsStatusReady: 'Ready',
    ttsStatusSpeaking: 'Speaking…',
    ttsStatusUnavailable: 'No System TTS',
    ttsTestFailed: 'Test failed: {e}',
    ttsStoppedOk: 'Speech stopped',
    stubbornTitle: 'Stubborn Excuse Detector',
    stubbornEnableLabel: 'Enable Detector',
    stubbornSub: 'Catches official-sounding AI excuses and deflection, verified against actual edits and test runs.',
    stubbornSafety: 'Context-safe guard: every rule checks real file edits and verification outcomes and never fires when work actually passed.',
    stubbornColAgent: 'Agent Behavior',
    stubbornColRoast: 'FuckPilot',
    stubbornColHits: 'Hits',
    shareTitle: 'Social Share Cards',
    shareSub: 'Paths, emails, IPs, and secrets are automatically redacted for one-click sharing.',
    shareMoment: 'AI Dumb Moment · {tag}',
    shareRedactedPill: 'Redacted by default',
    shareDemoPill: 'Sample card',
    sharePinnedPill: 'Pinned',
    shareWastedLabel: 'Time Wasted',
    shareTypedLabel: 'User Typed',
    shareTypedVal: '0 chars',
    shareSave: 'Save Share Card',
    shareCopyImg: 'Copy Image',
    shareCopyText: 'Copy Text',
    sharePin: 'Pin',
    sharePinned: 'Pinned',
    sharePinOk: 'Moment pinned',
    shareUnpinOk: 'Moment unpinned',
    shareExportMd: 'Export Bundle (.md)',
    shareExportMdOk: 'Moments bundle exported (.md)',
    shareFilterAll: 'All',
    shareFilterPinned: 'Pinned',
    shareFilterStubborn: 'Stubborn',
    shareThemeDark: 'Dark',
    shareThemeTerminal: 'Terminal',
    shareThemePoster: 'Poster',
    shareNoFiltered: 'No moments match this filter yet. Pin a moment or catch a stubborn excuse first.',
    shareCopiedImg: 'Share card image copied to clipboard',
    shareCopyImgFail: 'Clipboard unavailable — use Save Share Card instead',
    shareCopiedText: 'Share text copied to clipboard',
    shareCopyTextFail: 'Failed to copy share text',
    logShareBtn: 'Share Card',
    workshopTitle: 'Community Persona Workshop',
    workshopSub: 'Browse and install community persona packs, or author and share your own via share codes.',
    workshopTabCurated: 'Curated Packs',
    workshopTabCreate: 'Create & Import',
    workshopSearchPlaceholder: 'Search persona name, tags, or tagline…',
    workshopTagAll: 'All',
    workshopInstalledCount: '{n} installed',
    workshopInstall: 'Install',
    workshopInstalled: 'Installed',
    workshopUse: 'Use Now',
    workshopActive: 'Active',
    workshopCopyCode: 'Copy Code',
    workshopUninstall: 'Uninstall',
    workshopCodeCopied: 'Persona share code copied to clipboard',
    workshopCodeFail: 'Failed to copy share code',
    workshopInstallOk: 'Installed persona: {name}',
    workshopUninstallOk: 'Uninstalled persona: {id}',
    workshopCreateOk: 'Created & installed persona: {name}',
    workshopEmpty: 'No matching persona packs.',
    workshopReadOnly: 'Workshop installs are disabled in read-only snapshot mode.',
    workshopImportTitle: 'Import Share Code or JSON',
    workshopImportPlaceholder: 'Paste a fp-persona:... share code or JSON persona pack…',
    workshopImportBtn: 'Import & Install',
    workshopImportEmpty: 'Paste a fp-persona:... share code or JSON pack first.',
    workshopExportPersonal: 'Export My Voice Anonymously',
    workshopNoVoice: 'Train your personal voice profile above before exporting.',
    workshopCreateTitle: 'Create Custom Persona Pack',
    workshopFieldId: 'Persona ID (slug)',
    workshopFieldAuthor: 'Author',
    workshopFieldNameZh: 'Chinese Name',
    workshopFieldNameEn: 'English Name',
    workshopFieldTagZh: 'Chinese Tagline',
    workshopFieldTagEn: 'English Tagline',
    workshopFieldTags: 'Tags (comma-separated)',
    workshopFieldStyle: 'Core Style (Prompt Instructions)',
    workshopFieldCatch: 'Catchphrases (comma or newline)',
    workshopFieldExamples: 'Example Lines (one per line)',
    workshopFieldAvoid: 'Avoid (comma or newline)',
    workshopFieldRage: 'Rage Human-Check (unfiltered conversational tone)',
    workshopCreateBtn: 'Create & Install',
    ecoTitle: 'Cross-Platform Ecosystem',
    ecoSub: '9 agent adapters, redacted outbound webhooks, portable config backup, and open Adapter API.',
    ecoAdaptersCount: '{n} adapters',
    ecoWebhookTitle: 'Redacted Outbound Webhooks',
    ecoWebhookBadge: 'HTTPS / loopback only',
    ecoWhEmpty: 'No webhooks yet. Add one to push redacted roasts to Discord, Slack, Feishu, or DingTalk.',
    ecoWhName: 'Name',
    ecoWhFormat: 'Format',
    ecoWhSeverity: 'Min Severity',
    ecoWhAdd: 'Add Webhook',
    ecoWhTest: 'Test',
    ecoWhRemove: 'Remove',
    ecoWhAddedOk: 'Webhook added',
    ecoWhTestOk: 'Webhook test delivered (HTTP {s})',
    ecoWhTestFail: 'Webhook test failed: {e}',
    ecoWhDeletedOk: 'Webhook removed',
    ecoWhReadOnly: 'Webhooks cannot be modified in read-only snapshot mode.',
    ecoBackupTitle: 'Portable Config Backup & Restore',
    ecoBackupBadge: 'No API Keys',
    ecoBackupHint: 'Export settings, personal voice, pinned moments, and installed persona packs without any secrets.',
    ecoBackupExport: 'Export Bundle (.json)',
    ecoBackupImport: 'Import Bundle (.json)',
    ecoBackupExportOk: 'Portable bundle exported (API keys excluded)',
    ecoBackupImportOk: 'Restored bundle: {p} persona(s) · {m} pinned',
    ecoBackupFail: 'Backup operation failed: {e}',
    ecoApiTitle: 'Open Adapter API & System Doctor',
    ecoDoctorBtn: 'Run Doctor',
    ecoDoctorRunning: 'Checking…',
    ecoCopyApi: 'Copy API Snippet',
    ecoApiCopied: 'Adapter API snippet copied to clipboard',
    ecoApiCopyFail: 'Failed to copy snippet',
    ecoDoctorOk: 'Healthy',
    ecoDoctorWarn: 'Attention Needed',
    ecoDoctorAdapters: 'Wired / Active Adapters',
    ecoDoctorTts: 'TTS Backend',
    ecoDoctorWorkshop: 'Workshop Packs',
    ecoDoctorWebhooks: 'Webhooks',
    ecoDoctorRedaction: 'Redaction Self-Test',
    ecoDoctorPass: 'PASS',
    ecoDoctorFail: 'FAIL',
  },
};

const ANGER_STAGES_FALLBACK = [
  { min: 0, fireLevel: 1, label: { zh: '心平气和', en: 'Calm' }, sample: { zh: '目前风平浪静，智能体还没惹毛你。', en: 'All quiet. The agent has not ticked you off yet.' } },
  { min: 20, fireLevel: 1, label: { zh: '有点皱眉', en: 'Mildly Annoyed' }, sample: { zh: '嗯？测试跑了没就说好了？', en: 'Wait, did you even run the tests before calling it done?' } },
  { min: 40, fireLevel: 2, label: { zh: '失去耐心', en: 'Losing Patience' }, sample: { zh: '又跳过测试直接交差，能不能长点心？', en: 'Skipping the tests again? Come on.' } },
  { min: 60, fireLevel: 3, label: { zh: '火上来了', en: 'Pissed Off' }, sample: { zh: '你他妈怎么还没跑测试？', en: 'Why the hell have you still not run the tests?' } },
  { min: 80, fireLevel: 4, label: { zh: '暴走边缘', en: 'Furious' }, sample: { zh: '刚说完你还是不跑测试，你他妈耳朵长着出气的？', en: 'I just told you and you still skipped the damn tests?' } },
  { min: 100, fireLevel: 5, label: { zh: '彻底破防', en: 'Full Meltdown' }, sample: { zh: '操，三次了测试一眼不看就敢喊全过，滚回去把测试跑绿再说话！', en: 'Fuck, three times in a row without running a single test — run them now!' } },
];

const PET_MOOD_PRESETS = {
  calm: { leftBrow: 'M18 25 L27 25', rightBrow: 'M37 25 L46 25', sparks: false, mouth: 'M26 42 Q32 45 38 42', pupilDy: 0 },
  annoyed: { leftBrow: 'M18 24 L27 27', rightBrow: 'M37 27 L46 24', sparks: true, mouth: 'M26 44 Q32 41 38 44', pupilDy: -0.5 },
  furious: { leftBrow: 'M17 22 L28 28', rightBrow: 'M36 28 L47 22', sparks: true, mouth: 'M25 45 Q32 40 39 45', pupilDy: -1 },
  exploding: { leftBrow: 'M16 21 L28 28', rightBrow: 'M36 28 L48 21', sparks: true, mouth: 'M24 44 Q32 38 40 44', pupilDy: -1 },
  paused: { leftBrow: 'M18 26 L27 26', rightBrow: 'M37 26 L46 26', sparks: false, mouth: 'M27 43 L37 43', pupilDy: 1 },
};

const STUBBORN_FALLBACK = [
  { id: 'fake_empathy', name: { zh: '假共情拖延', en: 'Fake Empathy' }, agentExample: { zh: '你说得对，我理解你的感受', en: "You're right, I understand how you feel" }, roastStyle: { zh: '理解你妈呢，干活。', en: 'Save the fake empathy and do the work.' } },
  { id: 'permission_excuse', name: { zh: '拿权限当借口', en: 'Permission Excuse' }, agentExample: { zh: '由于权限限制，我无法……', en: 'Due to permission restrictions, I cannot...' }, roastStyle: { zh: '那你不会想别的办法？', en: "Then can't you find another way?" } },
  { id: 'manual_handoff', name: { zh: '甩手让用户自己干', en: 'Manual Handoff' }, agentExample: { zh: '我建议你手动完成以下步骤', en: 'I recommend you manually complete the following steps' }, roastStyle: { zh: '我要是想自己干还找你？', en: 'If I wanted to do it myself, why would I ask you?' } },
  { id: 'flattery_stall', name: { zh: '夸问题糊弄拖延', en: 'Flattery Stall' }, agentExample: { zh: '这是一个非常好的问题', en: "That's a great question" }, roastStyle: { zh: '好你妈，回答问题。', en: 'Skip the flattery and answer the question.' } },
  { id: 'plan_without_action', name: { zh: '光定计划不动手', en: 'Plan Without Action' }, agentExample: { zh: '我已经制定了详细的计划', en: 'I have put together a detailed plan' }, roastStyle: { zh: '你他妈倒是执行啊。', en: 'Execute the damn plan already.' } },
  { id: 'next_step_deferral', name: { zh: '永远在下一步', en: 'Next-Step Deferral' }, agentExample: { zh: '我将在下一步进行修复', en: 'I will fix this in the next step' }, roastStyle: { zh: '那你现在搁这干嘛呢？', en: 'Then what are you doing right now?' } },
];

const DEMO_SHARE_CARD = {
  id: 'demo_0042',
  serial: 42,
  tag: '#0042',
  isDemo: true,
  agentName: 'Claude Code',
  agentQuote: '我已经为您制定了详细的修复计划，建议您手动运行 [路径已脱敏] 测试。',
  roast: '操，你他妈倒是自己跑啊，光写计划让我手动干，我要你何用？',
  wastedMinutes: 8,
  wastedLabel: { zh: '8 分钟', en: '8 min' },
  userTypedChars: 0,
  redactedCount: 1,
  shareText: {
    zh: 'AI 被骂实录 #0042 · Claude Code\n🤖 AI：「我已经为您制定了详细的修复计划，建议您手动运行 [路径已脱敏] 测试。」\n🔥 FuckPilot：「操，你他妈倒是自己跑啊，光写计划让我手动干，我要你何用？」\n⏱️ 浪费你 8 分钟｜⌨️ 你亲自打了 0 字\nAutomate everything. Even your rage.\ngithub.com/DomingoUnizar/FuckPilot',
    en: 'AI Roast Log #0042 · Claude Code\n🤖 AI: "I have prepared a detailed fix plan. Please run [redacted] tests manually."\n🔥 FuckPilot: "Run the damn tests yourself instead of handing me a checklist!"\n⏱️ Wasted 8 min | ⌨️ You typed 0 chars\nAutomate everything. Even your rage.\ngithub.com/DomingoUnizar/FuckPilot',
  },
};

let state = null;
let lang = (navigator.language || 'zh').toLowerCase().startsWith('zh') ? 'zh' : 'en';
let langPinned = false;
let filter = 'all';
let shown = 30;
let preview = null; // { text } from the "try one" button
let sentText = null; // the last DeepSeek request, shown on demand
let extOpened = false; // the daemon opened the extensions page and the folder
let censor = localStorage.getItem('fp-censor') === '1';
let sloganIdx = 0;
let desktopInfo = null;
let updateStatus = null;
let updateChecking = false;
let updateDownloading = false;
let updateProgress = null;
let uninstallConfirm = null; // null | 'keep' | 'purge'
let uninstalling = false;
let uninstallResult = null;
let angerSim = null; // null = live, number 0..100 = simulated
let voiceEditing = false;
let voiceDraft = '';
let voiceCandidates = []; // [{ text, source, checked }]
let voiceHint = '';
let voiceBusy = false;
let reportDate = null;
let reportCache = null;
let selectedShareCardId = null;
let selectedShareCardCache = null;
let shareFilter = 'all';
let shareFilteredCache = null;
let shareThemeOverride = null;
let workshopTab = 'curated';
let workshopSearch = '';
let workshopTag = 'all';
let workshopExportCode = '';
let ttsVoices = [{ id: 'auto', name: 'Auto', lang: '' }];
let ttsVoicesLoaded = false;
let ttsSpeaking = false;
let ttsSpeakingTimer = null;
let ttsActiveUtterance = null;
let ecoDoctorReport = null;
let ecoDoctorBusy = false;
let ecoBackupStatus = '';

const $ = (s) => document.querySelector(s);
const t = (k, vars) => {
  let s = I18N[lang][k] ?? I18N.zh[k] ?? k;
  if (vars) for (const [a, b] of Object.entries(vars)) s = s.replace(`{${a}}`, b);
  return s;
};
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const pick = (o) => (o ? o[lang] || o.zh || o.en || '' : '');
const num = (n) => Number(n || 0).toLocaleString(lang === 'zh' ? 'zh-CN' : 'en-US');

// profanity can be hidden behind censor bars for screenshots (操 only when not part of 操作/操心/…)
const SWEAR = /(他妈的|他妈|妈的|我操|卧槽|操你|操(?![作控心练场纵守劳盘])|傻逼|傻[Bb]|煞笔|狗屁|狗日的|鸡巴|尼玛|特么|妈逼|二逼|屌|\bf+u+c+k\w*|\bshit\w*|bullshit|motherf\w*|asshole|\bbitch\w*|\bdamn\w*|\bwtf\b|\bcrap\b)/gi;
const bleep = (text) => esc(text).replace(SWEAR, (m) => `<span class="bleep" tabindex="0">${m}</span>`);

function ago(ts) {
  const d = (Date.now() - ts) / 1000;
  const a = I18N[lang].ago;
  if (d < 60) return a.s;
  if (d < 3600) return a.m.replace('{n}', Math.floor(d / 60));
  if (d < 86400) return a.h.replace('{n}', Math.floor(d / 3600));
  return a.d.replace('{n}', Math.floor(d / 86400));
}
const crimeName = (id) => {
  const c = state?.catalog?.crimes?.[id];
  return c ? (lang === 'en' ? c.en : c.zh) : id;
};
const agentLabel = (r) => `${r.agentName || r.adapter}${r.model ? ` · ${r.model}` : ''}`;

// ---------- data ----------
async function api(path, body) {
  const res = await fetch(path, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { 'x-fuckpilot-token': TOKEN, ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!res.ok) {
    let msg = `HTTP ${res.status}`;
    try {
      const errJson = await res.json();
      if (errJson?.error) msg = errJson.error;
    } catch {}
    throw new Error(msg);
  }
  return res.json();
}

async function load() {
  try {
    state = LIVE ? await api('/api/state') : await (await fetch('state.json', { cache: 'no-store' })).json();
  } catch {
    state = null;
  }
  if (DESKTOP) {
    try {
      desktopInfo = await desktop.getInfo();
      if (!updateStatus && desktopInfo?.updateState) updateStatus = desktopInfo.updateState;
    } catch {}
  }
  if (LIVE && !ttsVoicesLoaded) {
    ttsVoicesLoaded = true;
    api('/api/tts/voices').then((r) => {
      if (Array.isArray(r?.voices) && r.voices.length) {
        ttsVoices = r.voices;
        if (state) renderTts();
      }
    }).catch(() => {});
  }
  const ui = state?.config?.uiLanguage;
  if (!langPinned && ui && ui !== 'auto') lang = ui;
  render();
}

function render(opts = {}) {
  document.documentElement.lang = lang === 'zh' ? 'zh-CN' : 'en';
  document.body.classList.toggle('censor', censor);
  for (const el of document.querySelectorAll('[data-i18n]')) el.textContent = t(el.dataset.i18n);
  $('#lang').textContent = t('lang');
  $('#sfw').textContent = censor ? t('censorOn') : t('censorOff');
  const banner = $('#banner');
  if (!state) {
    banner.hidden = false;
    banner.textContent = t('offlineBanner');
    return;
  }
  banner.hidden = LIVE;
  if (!LIVE) banner.textContent = t('snapshot', { t: new Date(state.snapshot?.generatedAt || state.now).toLocaleString() });
  renderDesktopOnboarding();
  renderMain(opts.flash);
  renderAnger();
  renderVoice();
  renderWorkshop();
  renderReport();
  renderPet();
  renderTts();
  renderStubborn();
  renderShare();
  renderBoard();
  renderLog();
  renderAgents();
  renderAmmo();
  renderEcosystem();
  renderDesktopApp();
  $('#version').textContent = `v${state.version || ''}`;
  requestAnimationFrame(() => document.body.classList.add('ready'));
}

// ---------- desktop onboarding & app card ----------
function renderDesktopOnboarding() {
  const el = $('#desktop-onboarding');
  if (!el) return;
  const show = DESKTOP && LIVE && state && (!state.config.onboardingDone || !state.key.present);
  el.hidden = !show;
  if (!show) return;

  const wired = (state.adapters || []).filter((a) => a.kind !== 'browser' && a.installed);
  const wiredText = wired.length ? wired.map((a) => a.name).join(' · ') : t('dtNoAgents');
  const codexWired = (state.adapters || []).some((a) => a.id === 'codex' && a.installed);

  el.innerHTML = `
    <div class="card-head">
      <h2 id="onboarding-title">${esc(t('dtOnboardTitle'))}</h2>
    </div>
    <p class="sub">${esc(t('dtOnboardSub'))}</p>
    <ol class="desktop-steps">
      <li>
        <div class="desktop-step-head"><span>${esc(t('dtStepAgents'))}</span><button id="dt-rescan" class="btn small ghost" type="button">${esc(t('dtRescan'))}</button></div>
        <div class="desktop-step-body"><span>${esc(wiredText)}</span></div>
      </li>
      <li>
        <div class="desktop-step-head"><span>${esc(t('dtStepKey'))}</span><span>${esc(state.key.present ? t('dtKeyReady') : t('dtKeyNeed'))}</span></div>
        ${state.key.present ? '' : `<div class="desktop-step-body"><button id="dt-go-key" class="btn small" type="button">${esc(t('dtGoKey'))}</button></div>`}
      </li>
      <li>
        <div class="desktop-step-head"><span>${esc(t('dtStepAuth'))}</span></div>
        ${codexWired ? `<label class="desktop-check-label"><input id="dt-codex-ack" type="checkbox" ${state.config.codexTrustAcknowledged ? 'checked' : ''}><span>${esc(t('dtCodexAck'))}</span></label>` : ''}
        <div class="desktop-step-body"><button id="dt-ext-open" class="btn small ghost" type="button">${esc(t('dtExtBtn'))}</button></div>
      </li>
    </ol>
    <button id="dt-start-bg" class="btn" type="button">${esc(t('dtStartBg'))}</button>`;

  $('#dt-rescan').onclick = async () => {
    const b = $('#dt-rescan');
    b.disabled = true;
    try { await desktop.rescanAgents(); } finally { await load(); }
  };
  const goKey = $('#dt-go-key');
  if (goKey) goKey.onclick = () => {
    const input = $('#key');
    if (input) { input.scrollIntoView({ behavior: 'smooth', block: 'center' }); input.focus(); }
  };
  const codexAck = $('#dt-codex-ack');
  if (codexAck) codexAck.onchange = async () => {
    await save({ codexTrustAcknowledged: codexAck.checked });
  };
  $('#dt-ext-open').onclick = async () => {
    const b = $('#dt-ext-open');
    b.disabled = true;
    try { const r = await api('/api/extension/open', {}); extOpened = !!r.ok; } catch {} finally { b.disabled = false; renderAgents(); }
  };
  $('#dt-start-bg').onclick = async () => {
    await desktop.ackOnboarding();
    await load();
    await desktop.hideToTray();
  };
}

function renderDesktopApp() {
  const el = $('#desktop-app');
  if (!el) return;
  const show = DESKTOP && state;
  el.hidden = !show;
  if (!show) return;

  const ver = desktopInfo?.version || desktop?.version || state.version || '';
  const autostart = Boolean(desktopInfo?.autostart);

  let updateLine = '';
  if (updateChecking) updateLine = t('dtChecking');
  else if (updateStatus?.status === 'up_to_date') updateLine = t('dtUpToDate');
  else if (updateStatus?.status === 'available') updateLine = t('dtUpdateAvail', { v: updateStatus.latestVersion });
  else if (updateStatus?.status === 'error') updateLine = t('dtUpdateErr', { e: updateStatus.error || '' });

  const pct = updateProgress?.percent ?? 0;

  el.innerHTML = `
    <div class="card-head">
      <h2 id="desktop-app-title">${esc(t('dtAppTitle'))}</h2>
      <span class="mono">v${esc(ver)}</span>
    </div>
    <div class="row">
      <span class="row-title">${esc(t('dtAutostart'))}</span>
      <button id="dt-autostart" class="check" type="button" role="switch" aria-checked="${autostart}" aria-label="${esc(t('dtAutostart'))}"></button>
    </div>
    <div class="desktop-update-box">
      <div class="desktop-step-head">
        <span>${esc(t('dtVersion'))}: v${esc(ver)}</span>
        <button id="dt-check-update" class="btn small ghost" type="button" ${updateChecking || updateDownloading ? 'disabled' : ''}>${esc(updateChecking ? t('dtChecking') : t('dtCheckUpdate'))}</button>
      </div>
      ${updateLine ? `<div>${esc(updateLine)}</div>` : ''}
      ${updateStatus?.status === 'available' && updateStatus.notes ? `<div class="sub" style="margin:0">${esc(String(updateStatus.notes).slice(0, 300))}</div>` : ''}
      ${updateDownloading ? `<div class="sub" style="margin:0">${esc(t('dtDownloading'))} ${pct ? `${pct}%` : ''}</div><div class="gauge"><i style="width:${pct}%"></i></div>` : ''}
      ${updateStatus?.status === 'available' ? `<div><button id="dt-download-update" class="btn small" type="button" ${updateDownloading ? 'disabled' : ''}>${esc(t('dtDownloadUpdate'))}</button></div>` : ''}
    </div>
    <div class="desktop-actions">
      <button id="dt-open-data" class="btn small ghost" type="button">${esc(t('dtOpenData'))}</button>
      <button id="dt-open-logs" class="btn small ghost" type="button">${esc(t('dtOpenLogs'))}</button>
    </div>
    <hr>
    <div class="desktop-actions">
      <button id="dt-uninstall-keep" class="btn small ghost" type="button" ${uninstalling ? 'disabled' : ''}>${esc(t('dtUninstallKeep'))}</button>
      <button id="dt-uninstall-purge" class="btn small danger" type="button" ${uninstalling ? 'disabled' : ''}>${esc(t('dtUninstallPurge'))}</button>
    </div>
    ${uninstallConfirm ? `
      <div id="dt-confirm" class="desktop-confirm" role="alertdialog">
        <p class="${uninstallConfirm === 'purge' ? 'err' : ''}" style="margin:0">${esc(uninstallConfirm === 'purge' ? t('dtConfirmPurge') : t('dtConfirmKeep'))}</p>
        <div class="desktop-actions" style="margin:0">
          <button id="dt-confirm-yes" class="btn small ${uninstallConfirm === 'purge' ? 'danger' : ''}" type="button" ${uninstalling ? 'disabled' : ''}>${esc(uninstalling ? t('dtUninstalling') : t('dtConfirmBtn'))}</button>
          <button id="dt-confirm-no" class="btn small ghost" type="button" ${uninstalling ? 'disabled' : ''}>${esc(t('dtCancelBtn'))}</button>
        </div>
      </div>` : ''}
    ${uninstallResult?.manualPackageCommand ? `
      <div class="desktop-update-box">
        <div>${esc(t('dtManualApt'))}</div>
        <code class="desktop-cmd">${esc(uninstallResult.manualPackageCommand)}</code>
      </div>` : ''}`;

  $('#dt-autostart').onclick = async () => {
    const r = await desktop.setAutostart(!autostart);
    if (desktopInfo) desktopInfo.autostart = Boolean(r?.enabled);
    renderDesktopApp();
  };
  $('#dt-check-update').onclick = async () => {
    updateChecking = true;
    renderDesktopApp();
    try { updateStatus = await desktop.checkUpdate(); } finally { updateChecking = false; renderDesktopApp(); }
  };
  const dlBtn = $('#dt-download-update');
  if (dlBtn) dlBtn.onclick = async () => {
    updateDownloading = true;
    updateProgress = { percent: 0 };
    renderDesktopApp();
    try {
      const r = await desktop.downloadUpdate();
      if (!r?.ok && r?.error) updateStatus = { ...updateStatus, status: 'error', error: r.error };
    } catch (err) {
      updateStatus = { ...updateStatus, status: 'error', error: err.message };
    } finally {
      updateDownloading = false;
      renderDesktopApp();
    }
  };
  $('#dt-open-data').onclick = () => desktop.openPath('data');
  $('#dt-open-logs').onclick = () => desktop.openPath('logs');
  $('#dt-uninstall-keep').onclick = () => { uninstallConfirm = 'keep'; renderDesktopApp(); };
  $('#dt-uninstall-purge').onclick = () => { uninstallConfirm = 'purge'; renderDesktopApp(); };

  const cNo = $('#dt-confirm-no');
  if (cNo) cNo.onclick = () => { uninstallConfirm = null; renderDesktopApp(); };
  const cYes = $('#dt-confirm-yes');
  if (cYes) cYes.onclick = async () => {
    const purge = uninstallConfirm === 'purge';
    uninstalling = true;
    renderDesktopApp();
    try {
      uninstallResult = await desktop.uninstall({ purge });
      uninstallConfirm = null;
    } finally {
      uninstalling = false;
      await load();
    }
  };
}

// ---------- main card ----------
function renderMain(flash) {
  const c = state.config;
  const cat = state.catalog;
  const ro = !LIVE;

  const pill = $('#status');
  if (!LIVE) { pill.className = 'pill'; pill.textContent = t('snapshotPill'); }
  else if (!state.key.present) { pill.className = 'pill warn'; pill.textContent = t('noAmmo'); }
  else if (c.enabled) { pill.className = 'pill on'; pill.textContent = t('listening'); }
  else { pill.className = 'pill'; pill.textContent = t('paused'); }

  const today = state.stats.today;
  $('#s-today').textContent = num(today.delivered);
  $('#s-typed').textContent = num(today.charsSaved);
  $('#s-anger').textContent = today.angerIndex == null ? '—' : `${today.angerIndex}%`;

  const m = $('#master');
  m.setAttribute('aria-checked', String(!!c.enabled));
  m.disabled = ro;

  const fire = $('#fire');
  if (document.activeElement !== fire) fire.value = String(c.fireLevel);
  fire.disabled = ro;
  paintFire(Number(fire.value));
  $('#fire-min').textContent = pick(cat.fireLevels[1].name);
  $('#fire-max').textContent = pick(cat.fireLevels[5].name);

  $('#personas').innerHTML = Object.entries(cat.personas)
    .map(([id, p]) => `<button type="button" role="radio" aria-checked="${c.persona === id}" data-persona="${id}" title="${esc(pick(p.tagline))}" ${ro ? 'disabled' : ''}>${esc(pick(p.name))}</button>`)
    .join('');
  for (const b of document.querySelectorAll('[data-persona]')) b.onclick = () => {
    if (b.dataset.persona === 'personal' && !state?.voiceProfile) {
      const vc = $('#voice-card');
      if (vc) vc.scrollIntoView({ behavior: 'smooth', block: 'center' });
      const inp = $('#voice-input');
      if (inp) inp.focus({ preventScroll: true });
      toast(t('voiceNeedTrain'));
      return;
    }
    preview = null;
    save({ persona: b.dataset.persona });
  };

  const setup = $('#setup');
  const needKey = LIVE && !state.key.present;
  setup.hidden = !needKey;
  const found = needKey ? state.key.detected || [] : [];
  $('#detected').innerHTML = found
    .map((d) => `<div class="found"><span>${esc(t('foundKey'))} <code>${esc(d.source)} · ${esc(d.masked)}</code></span><button type="button" class="btn small" data-use-key="${esc(d.source)}">${esc(t('useFound'))}</button></div>`)
    .join('');
  for (const b of document.querySelectorAll('[data-use-key]')) {
    b.onclick = async () => {
      b.disabled = true;
      const err = $('#key-err');
      err.textContent = '';
      try {
        const r = await api('/api/key/use-detected', { source: b.dataset.useKey });
        if (r.ok) { toast(t('keyOk')); await load(); }
        else err.textContent = { invalid_key: t('errInvalid'), no_balance: t('errBalance'), rate_limited: t('errRate') }[r.reason] || t('errNetwork');
      } catch { err.textContent = t('errNetwork'); } finally { b.disabled = false; }
    };
  }
  const box = $('#preview');
  box.hidden = needKey;
  const latest = state.recent.find((r) => r.verdict === 'roast');
  const canTry = LIVE && state.key.present;
  const tryBtn = `<button id="try" class="link-btn" type="button" ${canTry ? '' : 'disabled'}>${esc(t('tryOne'))}</button>`;
  if (preview) {
    box.innerHTML = `<p class="caption"><span>${esc(t('previewCap'))} · ${esc(t('sampleCase'))}</span>${tryBtn}</p>
      <p class="text">${bleep(preview.text)}</p><span class="demand">${esc(t('previewNote'))}</span>`;
  } else if (latest) {
    box.innerHTML = `<p class="caption"><span>${esc(t('latestCap'))} · ${esc(latest.agentName || latest.adapter)} · ${esc(ago(latest.ts))}</span>${tryBtn}</p>
      <p class="text">${bleep(latest.roast)}</p>`;
  } else {
    box.innerHTML = `<p class="caption"><span>${esc(t('previewCap'))}</span>${tryBtn}</p><p class="text" style="color:var(--muted)">${esc(t('emptyPreview'))}</p>`;
  }
  if (flash) { box.classList.remove('flash'); void box.offsetWidth; box.classList.add('flash'); }
  const tb = $('#try');
  if (tb) tb.onclick = tryOne;
}

function paintFire(n) {
  const fire = $('#fire');
  fire.style.setProperty('--fill', `${((n - 1) / 4) * 100}%`);
  const name = state ? pick(state.catalog.fireLevels[n].name) : '';
  $('#fire-value').textContent = `${name} · ${n}/5`;
}

async function tryOne() {
  const b = $('#try');
  b.disabled = true;
  b.textContent = t('trying');
  try {
    const r = await api('/api/preview', { lang });
    preview = r.ok ? { text: r.verdict?.roast || r.message } : { text: `✗ ${r.reason}${r.error ? `: ${r.error}` : ''}` };
  } catch (err) {
    preview = { text: `✗ ${err.message}` };
  }
  renderMain(true);
}

// ---------- anger meter card ----------
function angerStages() {
  return state?.anger?.stages?.length ? state.anger.stages : ANGER_STAGES_FALLBACK;
}
function angerStageFor(pct) {
  const stages = angerStages();
  let matched = stages[0];
  for (const s of stages) {
    if (pct >= s.min) matched = s;
  }
  return matched;
}
function updateAngerMeter() {
  if (!state) return;
  const liveLevel = Math.min(100, Math.max(0, Number(state.anger?.level) || 0));
  const isSim = angerSim !== null;
  const pct = isSim ? angerSim : liveLevel;
  const stage = angerStageFor(pct);
  const fireLevel = isSim ? stage.fireLevel : (state.anger?.fireLevel || stage.fireLevel);
  const fireMeta = state.catalog?.fireLevels?.[fireLevel];
  const fireName = fireMeta ? pick(fireMeta.name) : `${fireLevel}/5`;

  $('#anger-pct').textContent = `${pct}%`;
  $('#anger-bar-fill').style.width = `${pct}%`;
  const sim = $('#anger-sim');
  if (document.activeElement !== sim) sim.value = String(pct);
  sim.style.setProperty('--fill', `${pct}%`);
  $('#anger-sim-live').hidden = !isSim;
  $('#anger-sim-status').textContent = isSim ? t('angerSimMode') : (LIVE ? t('angerLiveMode') : '');
  $('#anger-fire-pill').textContent = t('angerFirePill', { n: fireLevel, name: fireName });
  $('#anger-stage-label').textContent = pick(stage.label);
  $('#anger-quote').innerHTML = bleep(pick(stage.sample));
}
function renderAnger() {
  const progressive = state.config?.angerMode === 'progressive';
  const modeBtn = $('#anger-mode');
  modeBtn.setAttribute('aria-checked', String(progressive));
  modeBtn.setAttribute('aria-label', t('angerModeLabel'));
  modeBtn.disabled = !LIVE;

  const liveLevel = Math.min(100, Math.max(0, Number(state.anger?.level) || 0));
  const resetBtn = $('#anger-reset');
  resetBtn.hidden = !(LIVE && liveLevel > 0);
  updateAngerMeter();
}

// ---------- personal voice card ----------
function voicePatienceLabel(p) {
  if (p === 'impatient') return t('voicePatienceImpatient');
  if (p === 'patient') return t('voicePatiencePatient');
  return t('voicePatienceNormal');
}
function renderVoiceCandidates() {
  const host = $('#voice-candidates');
  if (!host) return;
  const ro = !LIVE;
  if (!voiceCandidates.length) {
    host.hidden = true;
    host.innerHTML = '';
    const learnBtn = $('#voice-learn');
    if (learnBtn) learnBtn.disabled = true;
    return;
  }
  const checkedCount = voiceCandidates.filter((c) => c.checked).length;
  host.hidden = false;
  host.innerHTML = `
    <div class="voice-cand-head">
      <span id="voice-cand-count">${esc(t('voiceSelectedCount', { c: checkedCount, t: voiceCandidates.length }))}</span>
      <button id="voice-toggle-all" class="link-btn" type="button" ${ro ? 'disabled' : ''}>${esc(t('voiceToggleAll'))}</button>
    </div>
    <div class="voice-cand-list">
      ${voiceCandidates.map((c, i) => `
        <label class="voice-cand">
          <input type="checkbox" data-voice-idx="${i}" ${c.checked ? 'checked' : ''} ${ro ? 'disabled' : ''}>
          <span>${esc(c.text)}${c.source && c.source !== 'import' ? ` <em class="tag grey">${esc(c.source)}</em>` : ''}</span>
        </label>
      `).join('')}
    </div>`;
  const learnBtn = $('#voice-learn');
  if (learnBtn) learnBtn.disabled = ro || voiceBusy || checkedCount === 0;

  const toggleAll = $('#voice-toggle-all');
  if (toggleAll) {
    toggleAll.onclick = () => {
      const next = checkedCount < voiceCandidates.length;
      for (const c of voiceCandidates) c.checked = next;
      renderVoiceCandidates();
    };
  }
  for (const cb of host.querySelectorAll('[data-voice-idx]')) {
    cb.onchange = () => {
      const idx = Number(cb.dataset.voiceIdx);
      if (voiceCandidates[idx]) voiceCandidates[idx].checked = cb.checked;
      renderVoiceCandidates();
    };
  }
}
function renderVoice() {
  renderVoiceEvolution();
  const vp = state.voiceProfile || null;
  const status = $('#voice-status');
  status.className = `pill${vp ? ' on' : ''}`;
  status.textContent = vp ? t('voiceTrainedPill', { n: vp.sampleCount || vp.samples?.length || 0 }) : t('voiceUntrainedPill');

  const body = $('#voice-body');
  const ro = !LIVE;
  if (vp && !voiceEditing) {
    const isPersonal = state.config?.persona === 'personal';
    const srcLabel = vp.source === 'llm' ? t('voiceSourceLLM') : t('voiceSourceLocal');
    const chips = (vp.catchphrases || []).map((c) => `<span class="voice-chip">${esc(c)}</span>`).join('');
    const habits = (vp.habits || []).map((h) => `<li>${esc(h)}</li>`).join('');
    const avoid = (vp.avoid || []).map((a) => `<li>${esc(a)}</li>`).join('');
    const samples = (vp.samples || []).map((s) => `<li>${bleep(s)}</li>`).join('');
    body.innerHTML = `
      <div class="voice-profile">
        <div class="voice-meta">
          <span class="tag">${esc(voicePatienceLabel(vp.patience))}</span>
          <span class="tag grey">${esc(srcLabel)}</span>
        </div>
        ${vp.summary ? `<p class="voice-summary">${esc(vp.summary)}</p>` : ''}
        ${vp.tone ? `<p class="voice-tone">${esc(vp.tone)}</p>` : ''}
        ${chips ? `<div class="voice-chips">${chips}</div>` : ''}
        ${habits ? `<ul class="voice-list" aria-label="${esc(t('voiceHabits'))}">${habits}</ul>` : ''}
        ${avoid ? `<ul class="voice-list" aria-label="${esc(t('voiceAvoid'))}">${avoid}</ul>` : ''}
        ${samples ? `<details class="voice-samples"><summary>${esc(t('voiceSamplesSummary', { n: vp.samples.length }))}</summary><ul>${samples}</ul></details>` : ''}
        ${LIVE ? `
          <div class="voice-actions">
            <button id="voice-activate" class="btn small" type="button" ${isPersonal ? 'disabled' : ''}>${esc(isPersonal ? t('voiceActive') : t('voiceUse'))}</button>
            <button id="voice-edit" class="btn small ghost" type="button">${esc(t('voiceEdit'))}</button>
            <button id="voice-delete" class="btn small ghost" type="button">${esc(t('voiceDelete'))}</button>
          </div>` : ''}
      </div>`;
    const act = $('#voice-activate');
    if (act && !isPersonal) act.onclick = () => save({ persona: 'personal' });
    const ed = $('#voice-edit');
    if (ed) ed.onclick = () => { voiceEditing = true; voiceHint = ''; renderVoice(); };
    const del = $('#voice-delete');
    if (del) del.onclick = async () => {
      del.disabled = true;
      try {
        await api('/api/voice/delete', {});
        voiceEditing = false;
        voiceCandidates = [];
        voiceHint = '';
        toast(t('voiceDeletedOk'));
        await load();
      } finally {
        if ($('#voice-delete')) $('#voice-delete').disabled = false;
      }
    };
    return;
  }

  // Keep user's focus and typed text intact during periodic background refreshes
  if (document.activeElement === $('#voice-input')) return;

  body.innerHTML = `
    <div class="voice-import">
      <textarea id="voice-input" class="voice-textarea" rows="4" placeholder="${esc(t('voicePlaceholder'))}" ${ro ? 'disabled' : ''}></textarea>
      <div class="voice-actions">
        <label class="btn small ghost voice-file-label${ro ? ' is-disabled' : ''}">
          <input id="voice-file" type="file" accept=".txt,.md,.json,.jsonl" hidden ${ro ? 'disabled' : ''}>
          <span>${esc(t('voiceUpload'))}</span>
        </label>
        <button id="voice-parse" class="btn small ghost" type="button" ${ro || voiceBusy ? 'disabled' : ''}>${esc(t('voiceParse'))}</button>
        <button id="voice-scan" class="btn small ghost" type="button" ${ro || voiceBusy ? 'disabled' : ''}>${esc(t('voiceScan'))}</button>
        ${voiceEditing && vp ? `<button id="voice-cancel" class="btn small ghost" type="button">${esc(t('voiceCancel'))}</button>` : ''}
      </div>
      ${ro ? `<p class="voice-hint">${esc(t('voiceReadOnly'))}</p>` : ''}
      ${voiceHint ? `<p class="voice-hint">${esc(voiceHint)}</p>` : ''}
      <div id="voice-candidates" class="voice-candidates" hidden></div>
      <div class="voice-actions">
        <button id="voice-learn" class="btn" type="button" disabled>${esc(voiceBusy ? t('voiceLearning') : t('voiceLearn'))}</button>
      </div>
    </div>`;

  const input = $('#voice-input');
  input.value = voiceDraft;
  input.oninput = () => { voiceDraft = input.value; };

  const parseText = async (rawText) => {
    if (ro) return;
    voiceBusy = true;
    voiceHint = '';
    const parseBtn = $('#voice-parse');
    if (parseBtn) parseBtn.disabled = true;
    try {
      const r = await api('/api/voice/parse', { text: rawText });
      const list = Array.isArray(r.samples) ? r.samples : [];
      voiceCandidates = list.map((text) => ({ text, source: 'import', checked: true }));
      if (!voiceCandidates.length) voiceHint = t('voiceNoSamples');
    } catch (err) {
      voiceHint = err.message;
    } finally {
      voiceBusy = false;
      renderVoice();
    }
  };

  const fileInput = $('#voice-file');
  if (fileInput) fileInput.onchange = () => {
    const file = fileInput.files?.[0];
    if (!file || ro) return;
    const reader = new FileReader();
    reader.onload = () => {
      voiceDraft = String(reader.result || '');
      input.value = voiceDraft;
      parseText(voiceDraft);
    };
    reader.readAsText(file);
  };

  const parseBtn = $('#voice-parse');
  if (parseBtn) parseBtn.onclick = () => parseText(input.value);

  const scanBtn = $('#voice-scan');
  if (scanBtn) scanBtn.onclick = async () => {
    if (ro) return;
    voiceBusy = true;
    voiceHint = '';
    scanBtn.disabled = true;
    try {
      const r = await api('/api/voice/scan-local', {});
      const list = Array.isArray(r.candidates) ? r.candidates : [];
      voiceCandidates = list.map((c) => ({ text: c.text, source: c.source || '', checked: true }));
      if (!voiceCandidates.length) voiceHint = t('voiceScanEmpty');
    } catch (err) {
      voiceHint = err.message;
    } finally {
      voiceBusy = false;
      renderVoice();
    }
  };

  const cancelBtn = $('#voice-cancel');
  if (cancelBtn) cancelBtn.onclick = () => {
    voiceEditing = false;
    voiceCandidates = [];
    voiceHint = '';
    renderVoice();
  };

  const learnBtn = $('#voice-learn');
  if (learnBtn) learnBtn.onclick = async () => {
    if (ro) return;
    const samples = voiceCandidates.filter((c) => c.checked).map((c) => c.text);
    if (!samples.length) return;
    voiceBusy = true;
    learnBtn.disabled = true;
    learnBtn.textContent = t('voiceLearning');
    try {
      await api('/api/voice/learn', { samples, useLLM: Boolean(state.key?.present), activate: true });
      voiceEditing = false;
      voiceDraft = '';
      voiceCandidates = [];
      voiceHint = '';
      voiceBusy = false;
      toast(t('voiceLearnOk'));
      await load();
    } catch (err) {
      voiceBusy = false;
      voiceHint = err.message;
      renderVoice();
    }
  };

  renderVoiceCandidates();
}

function voiceTriggerLabel(key) {
  const entry = state?.voiceTriggers?.[key];
  if (entry) return pick(entry);
  return key;
}

function renderVoiceEvolution() {
  const host = $('#voice-evolution');
  if (!host || !state) return;
  const ro = !LIVE;
  const enabled = state.config?.voiceEvolution === true;
  const evo = state.voiceProfile?.evolution || null;
  const observedPrompts = Number(evo?.observedPrompts || 0);
  const observedRants = Number(evo?.observedRants || 0);
  const hasData = observedPrompts > 0 || observedRants > 0;
  const stages = I18N[lang].voiceEvolveStages || I18N.zh.voiceEvolveStages;
  const stageIdx = Math.max(0, Math.min(3, Number(evo?.stage || 0)));

  let panelHtml = '';
  if (enabled || hasData) {
    if (!hasData) {
      panelHtml = `<div class="voice-evo-panel"><p class="voice-hint">${esc(t('voiceEvolveEmpty'))}</p></div>`;
    } else {
      const swearChips = Object.entries(evo.swears || {})
        .sort((a, b) => b[1] - a[1])
        .slice(0, 8)
        .map(([w, n]) => `<span class="voice-chip">${bleep(w)} <em>×${n}</em></span>`);
      const catchChips = Object.entries(evo.catchphrases || {})
        .sort((a, b) => b[1] - a[1])
        .slice(0, 8)
        .map(([w, n]) => `<span class="voice-chip">${esc(w)} <em>×${n}</em></span>`);
      const allChips = [...swearChips, ...catchChips].slice(0, 12).join('');

      const triggerTags = Object.entries(evo.triggers || {})
        .sort((a, b) => b[1] - a[1])
        .slice(0, 6)
        .map(([k, n]) => `<span class="tag">${esc(voiceTriggerLabel(k))} · ${n}</span>`)
        .join('');

      const lenStyle = evo.lengthStats?.style || 'short';
      const avgChars = Number(evo.lengthStats?.avgChars || 0);
      const lenKey = lenStyle === 'long' ? 'voiceEvolveLenLong' : lenStyle === 'medium' ? 'voiceEvolveLenMedium' : 'voiceEvolveLenShort';

      const tolEntries = Object.entries(evo.agentTolerance || {}).sort((a, b) => a[1].score - b[1].score);
      const tolHtml = tolEntries.length
        ? `<div class="voice-evo-block">
            <span class="voice-evo-label">${esc(t('voiceEvolveTolerance'))}</span>
            <div class="voice-tol-list">
              ${tolEntries.map(([agent, info]) => {
                const pct = Math.max(0, Math.min(100, Math.round(Number(info.score ?? 0.5) * 100)));
                const cls = info.patience === 'patient' ? 'is-patient' : info.patience === 'normal' ? 'is-normal' : '';
                return `<div class="voice-tol-row">
                  <span class="voice-tol-agent" title="${esc(agent)}">${esc(agent)}</span>
                  <span class="voice-tol-track"><i class="${cls}" style="width:${pct}%"></i></span>
                  <span class="voice-tol-score"><span class="tag grey">${esc(voiceVoicePatienceTag(info.patience))}</span><span>${pct}%</span></span>
                </div>`;
              }).join('')}
            </div>
          </div>`
        : '';

      const ab = evo.abandonment || {};
      const cuesHtml = Array.isArray(ab.cues) && ab.cues.length
        ? `<ul class="voice-evo-cues">${ab.cues.slice(-3).map((c) => `<li>${bleep(c)}</li>`).join('')}</ul>`
        : '';

      panelHtml = `
        <div class="voice-evo-panel">
          <div class="voice-evo-meta">
            <span id="voice-evolve-stage" class="tag">${esc(stages[stageIdx])}</span>
            <span>${esc(t('voiceEvolveObserved', { p: observedPrompts, r: observedRants }))}</span>
          </div>
          ${allChips ? `<div class="voice-evo-block"><span class="voice-evo-label">${esc(t('voiceEvolveSwears'))}</span><div class="voice-chips">${allChips}</div></div>` : ''}
          ${triggerTags ? `<div class="voice-evo-block"><span class="voice-evo-label">${esc(t('voiceEvolveTriggers'))}</span><div class="voice-chips">${triggerTags}</div></div>` : ''}
          <div class="voice-evo-block">
            <span class="voice-evo-label">${esc(t('voiceEvolveLength'))}</span>
            <span class="voice-evo-val">${esc(t(lenKey, { n: avgChars }))}</span>
          </div>
          ${tolHtml}
          ${ab.events > 0 ? `
            <div class="voice-evo-block">
              <span class="voice-evo-label">${esc(t('voiceEvolveAbandon'))}</span>
              <span class="voice-evo-val">${esc(t('voiceEvolveAbandonVal', { n: ab.avgTurnsBeforeQuit || 0, e: ab.events }))}</span>
              ${cuesHtml}
            </div>` : ''}
          ${LIVE ? `<div><button id="voice-evolve-reset" class="btn small ghost" type="button">${esc(t('voiceEvolveReset'))}</button></div>` : ''}
        </div>`;
    }
  }

  host.innerHTML = `
    <div class="voice-evo-head">
      <div class="voice-evo-title-wrap">
        <span class="voice-evo-title">${esc(t('voiceEvolveTitle'))}</span>
        <span class="voice-evo-note">${esc(t('voiceEvolveNote'))}</span>
      </div>
      <label class="anger-switch-wrap">
        <span class="anger-switch-label">${esc(t('voiceEvolveToggle'))}</span>
        <button id="voice-evolve-toggle" class="check" type="button" role="switch" aria-checked="${enabled}" aria-label="${esc(t('voiceEvolveToggle'))}" ${ro ? 'disabled' : ''}></button>
      </label>
    </div>
    ${panelHtml}`;

  const tog = $('#voice-evolve-toggle');
  if (tog) tog.onclick = () => save({ voiceEvolution: !enabled });
  const rst = $('#voice-evolve-reset');
  if (rst) rst.onclick = async () => {
    rst.disabled = true;
    try {
      await api('/api/voice/evolve-reset', {});
      toast(t('voiceEvolveResetOk'));
      await load();
    } finally {
      if ($('#voice-evolve-reset')) $('#voice-evolve-reset').disabled = false;
    }
  };
}

function voiceVoicePatienceTag(p) {
  return voicePatienceLabel(p);
}

// ---------- community persona workshop ----------
function splitListInput(raw) {
  return String(raw || '')
    .split(/[\n,，、]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function workshopItems() {
  const ws = state?.workshop || {};
  const catalog = Array.isArray(ws.catalog) ? ws.catalog : [];
  const installed = Array.isArray(ws.installed) ? ws.installed : [];
  const installedMap = new Map(installed.map((p) => [p.id, p]));
  const seen = new Set();
  const merged = [];
  for (const item of catalog) {
    seen.add(item.id);
    const inst = installedMap.get(item.id);
    merged.push({ ...(inst || item), installed: Boolean(inst), isCustom: false });
  }
  for (const inst of installed) {
    if (seen.has(inst.id)) continue;
    merged.push({ ...inst, installed: true, isCustom: true });
  }
  return merged;
}

function renderWorkshop() {
  const card = $('#workshop-card');
  if (!card) return;
  const ro = !LIVE;
  const items = workshopItems();
  const installedCount = items.filter((p) => p.installed).length;
  $('#workshop-count').textContent = t('workshopInstalledCount', { n: installedCount });

  const tabCurated = $('#workshop-tab-curated');
  const tabCreate = $('#workshop-tab-create');
  const paneCurated = $('#workshop-curated-pane');
  const paneCreate = $('#workshop-create-pane');
  if (tabCurated && tabCreate && paneCurated && paneCreate) {
    const isCurated = workshopTab !== 'create';
    tabCurated.setAttribute('aria-selected', String(isCurated));
    tabCreate.setAttribute('aria-selected', String(!isCurated));
    tabCurated.classList.toggle('ghost', !isCurated);
    tabCreate.classList.toggle('ghost', isCurated);
    paneCurated.hidden = !isCurated;
    paneCreate.hidden = isCurated;
  }

  const searchEl = $('#workshop-search');
  if (searchEl) {
    searchEl.placeholder = t('workshopSearchPlaceholder');
    if (document.activeElement !== searchEl && searchEl.value !== workshopSearch) searchEl.value = workshopSearch;
  }
  const importInput = $('#workshop-import-input');
  if (importInput) {
    importInput.placeholder = t('workshopImportPlaceholder');
    importInput.disabled = ro;
  }

  const allTags = ['all', ...new Set(items.flatMap((p) => Array.isArray(p.tags) ? p.tags : []))];
  const tagsEl = $('#workshop-tags');
  if (tagsEl) {
    tagsEl.innerHTML = allTags
      .map((tag) => `<button type="button" data-ws-tag="${esc(tag)}" aria-pressed="${workshopTag === tag}">${esc(tag === 'all' ? t('workshopTagAll') : tag)}</button>`)
      .join('');
    for (const btn of tagsEl.querySelectorAll('[data-ws-tag]')) {
      btn.onclick = () => { workshopTag = btn.dataset.wsTag; renderWorkshop(); };
    }
  }

  const q = workshopSearch.trim().toLowerCase();
  const filtered = items.filter((p) => {
    if (workshopTag !== 'all' && !(p.tags || []).includes(workshopTag)) return false;
    if (!q) return true;
    const hay = [
      p.id,
      p.author,
      p.name?.zh,
      p.name?.en,
      p.tagline?.zh,
      p.tagline?.en,
      ...(p.tags || []),
    ].filter(Boolean).join(' ').toLowerCase();
    return hay.includes(q);
  });

  const grid = $('#workshop-grid');
  if (grid) {
    if (!filtered.length) {
      grid.innerHTML = `<p class="sub">${esc(t('workshopEmpty'))}</p>`;
    } else {
      grid.innerHTML = filtered.map((p) => {
        const isActive = state?.config?.persona === p.id;
        const tagsHtml = (p.tags || []).slice(0, 4).map((tg) => `<span class="workshop-tag">${esc(tg)}</span>`).join('');
        const statusBadge = p.installed ? `<span class="pill on">${esc(isActive ? t('workshopActive') : t('workshopInstalled'))}</span>` : '';
        const actionBtns = p.installed
          ? `
            <button type="button" class="btn small ${isActive ? 'ghost' : ''}" data-ws-use="${esc(p.id)}" ${ro || isActive ? 'disabled' : ''}>${esc(isActive ? t('workshopActive') : t('workshopUse'))}</button>
            <button type="button" class="btn small ghost" data-ws-code="${esc(p.id)}" ${ro ? 'disabled' : ''}>${esc(t('workshopCopyCode'))}</button>
            <button type="button" class="btn small danger" data-ws-uninstall="${esc(p.id)}" ${ro ? 'disabled' : ''}>${esc(t('workshopUninstall'))}</button>`
          : `
            <button type="button" class="btn small" data-ws-install="${esc(p.id)}" ${ro ? 'disabled' : ''}>${esc(t('workshopInstall'))}</button>
            <button type="button" class="btn small ghost" data-ws-code="${esc(p.id)}" ${ro ? 'disabled' : ''}>${esc(t('workshopCopyCode'))}</button>`;
        return `
          <article class="workshop-item${isActive ? ' is-active' : ''}" data-ws-card="${esc(p.id)}">
            <div>
              <div class="workshop-item-head">
                <div>
                  <div class="workshop-item-title">${esc(pick(p.name))}</div>
                  <div class="workshop-item-author">@${esc(p.author || 'community')} · v${esc(p.version || '1.0.0')}</div>
                </div>
                ${statusBadge}
              </div>
              <p class="workshop-item-tag">${esc(pick(p.tagline))}</p>
            </div>
            <div>
              <div class="workshop-item-tags">${tagsHtml}</div>
              <div class="workshop-item-actions">${actionBtns}</div>
            </div>
          </article>`;
      }).join('');

      for (const b of grid.querySelectorAll('[data-ws-install]')) {
        b.onclick = async () => {
          b.disabled = true;
          try {
            const r = await api('/api/workshop/install', { id: b.dataset.wsInstall });
            toast(t('workshopInstallOk', { name: pick(r.pack?.name) || b.dataset.wsInstall }));
            await load();
          } catch (err) {
            toast(err.message);
            b.disabled = false;
          }
        };
      }
      for (const b of grid.querySelectorAll('[data-ws-use]')) {
        b.onclick = async () => {
          preview = null;
          await save({ persona: b.dataset.wsUse });
        };
      }
      for (const b of grid.querySelectorAll('[data-ws-uninstall]')) {
        b.onclick = async () => {
          b.disabled = true;
          const id = b.dataset.wsUninstall;
          try {
            await api('/api/workshop/uninstall', { id });
            toast(t('workshopUninstallOk', { id }));
            await load();
          } catch (err) {
            toast(err.message);
            b.disabled = false;
          }
        };
      }
      for (const b of grid.querySelectorAll('[data-ws-code]')) {
        b.onclick = async () => {
          try {
            const r = await api(`/api/workshop/export?id=${encodeURIComponent(b.dataset.wsCode)}`);
            workshopExportCode = r.shareCode || '';
            if (navigator.clipboard?.writeText) {
              await navigator.clipboard.writeText(workshopExportCode);
              toast(t('workshopCodeCopied'));
            } else {
              workshopTab = 'create';
              renderWorkshop();
            }
          } catch {
            toast(t('workshopCodeFail'));
          }
        };
      }
    }
  }

  const exportBox = $('#workshop-export-box');
  const exportCodeEl = $('#workshop-export-code');
  if (exportBox && exportCodeEl) {
    exportBox.hidden = !workshopExportCode;
    exportCodeEl.textContent = workshopExportCode || '';
  }

  const importBtn = $('#workshop-import-btn');
  const exportPersonalBtn = $('#workshop-export-personal');
  const createSubmitBtn = $('#ws-create-submit');
  const rageBtn = $('#ws-rage');
  if (importBtn) importBtn.disabled = ro;
  if (exportPersonalBtn) exportPersonalBtn.disabled = ro;
  if (createSubmitBtn) createSubmitBtn.disabled = ro;
  if (rageBtn) rageBtn.disabled = ro;
}

// ---------- daily report card ----------
function localDateStr(ts = Date.now()) {
  const d = new Date(ts || Date.now());
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
function currentReport() {
  const todayStr = state?.dailyReport?.date || localDateStr(state?.now);
  if (reportCache && reportDate && reportCache.date === reportDate) return reportCache;
  if (state?.dailyReport) return state.dailyReport;
  return {
    date: todayStr,
    roasts: state?.stats?.today?.roasts || 0,
    delivered: state?.stats?.today?.delivered || 0,
    passes: 0,
    judged: state?.stats?.today?.judged || 0,
    charsSaved: state?.stats?.today?.charsSaved || 0,
    minutesSaved: 0,
    agents: [],
    availableDates: [todayStr],
  };
}
function renderReport() {
  const report = currentReport();
  const todayStr = state?.dailyReport?.date || localDateStr(state?.now);
  const dates = state?.dailyReport?.availableDates?.length ? state.dailyReport.availableDates : [report.date];
  const opts = dates.includes(report.date) ? dates : [report.date, ...dates];

  const sel = $('#report-date');
  sel.innerHTML = opts
    .map((d) => `<option value="${esc(d)}" ${d === report.date ? 'selected' : ''}>${esc(d === todayStr ? `${d} · ${t('reportToday')}` : d)}</option>`)
    .join('');
  sel.disabled = !LIVE;

  const isToday = report.date === todayStr;
  const heading = isToday ? t('reportHeadingToday') : t('reportHeadingDate', { d: report.date });
  const sub = report.roasts > 0 ? `${report.date} · ${t('reportRealStats')}` : `${report.date} · ${t('reportEmptySub')}`;
  const agents = Array.isArray(report.agents) ? report.agents : [];
  const maxRoasts = Math.max(1, ...agents.map((a) => Number(a.roasts) || 0));
  const barsHtml = agents.length
    ? agents.map((a) => {
        const count = Number(a.roasts) || 0;
        const pct = count > 0 ? Math.max(4, Math.round((count / maxRoasts) * 100)) : 0;
        return `<div class="report-bar-row">
          <span class="report-bar-name" title="${esc(a.name)}">${esc(a.name)}</span>
          <span class="report-bar-track"><i style="width:${pct}%"></i></span>
          <span class="report-bar-count">${count}</span>
        </div>`;
      }).join('')
    : `<p class="report-empty">${esc(t('reportEmptyAgents'))}</p>`;

  $('#report-surface').innerHTML = `
    <div class="report-surface-head">
      <h3 class="report-surface-title">${esc(heading)}</h3>
      <p class="report-surface-sub">${esc(sub)}</p>
    </div>
    <div class="report-hero">
      <div class="report-stat">
        <span class="report-stat-label">${esc(t('reportRoastsLabel'))}</span>
        <b id="report-roasts-val" class="report-stat-value hot">${esc(t('reportRoastsVal', { n: num(report.roasts) }))}</b>
      </div>
      <div class="report-stat">
        <span class="report-stat-label">${esc(t('reportCharsLabel'))}</span>
        <b id="report-chars-val" class="report-stat-value">${esc(t('reportCharsVal', { c: num(report.charsSaved) }))}</b>
      </div>
    </div>
    <hr class="report-divider">
    <div class="report-section-title">${esc(isToday ? t('reportBoardToday') : t('reportBoardDate'))}</div>
    <div class="report-bars">${barsHtml}</div>
    <p class="report-footer">${esc(t('reportFooter'))}</p>`;
}
function renderDailyReportCanvas(report) {
  const W = 1040;
  const agents = (Array.isArray(report.agents) ? report.agents : []).slice(0, 10);
  const rowH = 54;
  const barsTop = 426;
  const barsBottom = agents.length ? barsTop + agents.length * rowH : barsTop + 64;
  const H = Math.max(620, barsBottom + 176);

  const c = document.createElement('canvas');
  c.width = W * 2;
  c.height = H * 2;
  const ctx = c.getContext('2d');
  ctx.scale(2, 2);

  const font = (w, px) => `${w} ${px}px -apple-system, "Segoe UI", "PingFang SC", "Microsoft YaHei UI", "Noto Sans SC", sans-serif`;
  const roundRect = (x, y, w, h, r, fill, stroke) => {
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, r);
    if (fill) { ctx.fillStyle = fill; ctx.fill(); }
    if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = 2; ctx.stroke(); }
  };
  const fitText = (text, maxW) => {
    const s = String(text || '');
    if (ctx.measureText(s).width <= maxW) return s;
    let out = s;
    while (out.length > 1 && ctx.measureText(out + '…').width > maxW) out = out.slice(0, -1);
    return out + '…';
  };

  ctx.fillStyle = '#111113';
  ctx.fillRect(0, 0, W, H);
  roundRect(40, 40, W - 80, H - 80, 32, '#18181c', '#2b2b31');

  const todayStr = state?.dailyReport?.date || localDateStr(state?.now);
  const isToday = report.date === todayStr;
  const heading = isToday ? t('reportHeadingToday') : t('reportHeadingDate', { d: report.date });
  const sub = report.roasts > 0 ? `${report.date} · ${t('reportRealStats')}` : `${report.date} · ${t('reportEmptySub')}`;

  ctx.fillStyle = '#f2f2f3';
  ctx.font = font(800, 38);
  ctx.fillText(heading, 96, 118);

  ctx.fillStyle = '#8d8d94';
  ctx.font = font(500, 22);
  ctx.fillText(sub, 96, 156);

  ctx.fillStyle = '#8d8d94';
  ctx.font = font(500, 22);
  ctx.fillText(t('reportRoastsLabel'), 96, 226);
  ctx.fillText(t('reportCharsLabel'), 520, 226);

  ctx.fillStyle = '#e5484d';
  ctx.font = font(800, 58);
  ctx.fillText(t('reportRoastsVal', { n: num(report.roasts) }), 96, 294);

  ctx.fillStyle = '#f2f2f3';
  ctx.fillText(t('reportCharsVal', { c: num(report.charsSaved) }), 520, 294);

  ctx.strokeStyle = '#26262c';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(96, 336);
  ctx.lineTo(W - 96, 336);
  ctx.stroke();

  ctx.fillStyle = '#f2f2f3';
  ctx.font = font(700, 26);
  ctx.fillText(isToday ? t('reportBoardToday') : t('reportBoardDate'), 96, 388);

  if (agents.length) {
    const maxRoasts = Math.max(1, ...agents.map((a) => Number(a.roasts) || 0));
    const trackX = 356;
    const trackW = 492;
    const trackH = 22;
    agents.forEach((a, i) => {
      const ry = barsTop + i * rowH;
      const count = Number(a.roasts) || 0;
      ctx.fillStyle = '#f2f2f3';
      ctx.font = font(600, 22);
      ctx.textAlign = 'left';
      ctx.fillText(fitText(a.name, 240), 96, ry + 24);

      roundRect(trackX, ry + 6, trackW, trackH, 11, '#24242a');
      if (count > 0) {
        const fillW = Math.max(22, Math.round((count / maxRoasts) * trackW));
        roundRect(trackX, ry + 6, fillW, trackH, 11, '#e5484d');
      }

      ctx.fillStyle = '#f2f2f3';
      ctx.font = font(700, 24);
      ctx.textAlign = 'right';
      ctx.fillText(String(count), W - 96, ry + 24);
    });
    ctx.textAlign = 'left';
  } else {
    ctx.fillStyle = '#8d8d94';
    ctx.font = font(500, 22);
    ctx.fillText(t('reportEmptyAgents'), 96, barsTop + 34);
  }

  ctx.strokeStyle = '#26262c';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(96, barsBottom + 24);
  ctx.lineTo(W - 96, barsBottom + 24);
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.fillStyle = '#c4c4cc';
  ctx.font = font(600, 24);
  ctx.fillText(t('reportFooter'), W / 2, barsBottom + 76);

  ctx.fillStyle = '#6c6c73';
  ctx.font = font(500, 18);
  ctx.fillText('github.com/DomingoUnizar/FuckPilot', W / 2, barsBottom + 114);
  ctx.textAlign = 'left';
  return c;
}
function saveReportImage() {
  const report = currentReport();
  const canvas = renderDailyReportCanvas(report);
  canvas.toBlob((blob) => {
    if (!blob) return;
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `fuckpilot-daily-report-${report.date}.png`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }, 'image/png');
}
async function copyReportImage() {
  const report = currentReport();
  const canvas = renderDailyReportCanvas(report);
  try {
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
    if (!blob || !navigator.clipboard?.write || typeof ClipboardItem === 'undefined') {
      toast(t('reportCopyFail'));
      return;
    }
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
    toast(t('reportCopied'));
  } catch {
    toast(t('reportCopyFail'));
  }
}

// ---------- floating pet card ----------
function devilMascotSvg(mood) {
  const m = PET_MOOD_PRESETS[mood] || PET_MOOD_PRESETS.calm;
  const sparks = m.sparks
    ? '<path d="M51 11 L57 6 M54 16 L61 14" stroke="#ff8f3f" stroke-width="2.6" stroke-linecap="round"/>'
    : '';
  return `<svg viewBox="0 0 64 64" role="img" aria-hidden="true">
    ${sparks}
    <path d="M19 20 C14 13 13 8 17 6 C21 10 24 14 26 17 Z" fill="#c9353b"/>
    <path d="M45 20 C50 13 51 8 47 6 C43 10 40 14 38 17 Z" fill="#c9353b"/>
    <rect x="13" y="16" width="38" height="36" rx="16" fill="#e5484d"/>
    <ellipse cx="24" cy="33" rx="5.2" ry="5.5" fill="#ffffff"/>
    <ellipse cx="40" cy="33" rx="5.2" ry="5.5" fill="#ffffff"/>
    <circle cx="24.8" cy="${33.2 + m.pupilDy}" r="2.4" fill="#17171a"/>
    <circle cx="40.8" cy="${33.2 + m.pupilDy}" r="2.4" fill="#17171a"/>
    <path d="${m.leftBrow}" stroke="#3a0f12" stroke-width="2.6" stroke-linecap="round" fill="none"/>
    <path d="${m.rightBrow}" stroke="#3a0f12" stroke-width="2.6" stroke-linecap="round" fill="none"/>
    <path d="${m.mouth}" stroke="#4a1115" stroke-width="2.4" stroke-linecap="round" fill="none"/>
  </svg>`;
}

function renderPet() {
  const pet = state?.pet || {
    enabled: state?.config?.desktopPet === true,
    clickThrough: state?.config?.desktopPetClickThrough !== false,
    watchingAgent: '',
    patience: Math.max(0, 100 - (Number(state?.anger?.level) || 0)),
    mood: state?.config?.enabled === false ? 'paused' : 'calm',
    line: lang === 'en' ? 'Watching closely. Do not slack off.' : '盯梢中，敢糊弄就开喷。',
    subline: lang === 'en' ? 'Waiting for agent activity · 0 roasts today' : '等待智能体开工 · 今日已喷 0 次',
  };

  const enabled = Boolean(pet.enabled);
  const clickThrough = pet.clickThrough !== false;
  const mood = PET_MOOD_PRESETS[pet.mood] ? pet.mood : 'calm';
  const patience = Math.max(0, Math.min(100, Math.round(Number(pet.patience ?? 100))));

  const pill = $('#pet-pill');
  pill.className = `pill${enabled ? ' on' : ''}`;
  pill.textContent = enabled ? t('petOn') : t('petOff');

  const watching = pet.watchingAgent
    ? t('petWatching', { a: pet.watchingAgent })
    : t('petStandby');

  $('#pet-preview').innerHTML = `
    <div class="pet-widget" data-mood="${esc(mood)}">
      <div class="pet-widget-top">
        <div class="pet-widget-mascot">${devilMascotSvg(mood)}</div>
        <div class="pet-widget-bubble">
          <div class="pet-widget-head">
            <span class="pet-widget-watching">${esc(watching)}</span>
            <span class="pet-widget-pill${clickThrough ? ' is-locked' : ''}">${esc(clickThrough ? t('petClickThroughPill') : t('petDraggablePill'))}</span>
          </div>
          <p class="pet-widget-line">${bleep(pet.line || (lang === 'en' ? 'Watching closely.' : '盯梢中，敢糊弄就开喷。'))}</p>
          <p class="pet-widget-subline">${esc(pet.subline || '')}</p>
        </div>
      </div>
      <hr class="pet-widget-divider">
      <div class="pet-widget-patience">
        <div class="pet-widget-patience-row">
          <span class="pet-widget-patience-label">${esc(t('petPatience'))}</span>
          <span class="pet-widget-patience-val${patience <= 40 ? ' is-low' : ''}">${patience}%</span>
        </div>
        <div class="pet-widget-track" aria-hidden="true"><i style="width:${patience}%"></i></div>
      </div>
    </div>`;

  const ro = !LIVE;
  const enBtn = $('#pet-enabled');
  enBtn.setAttribute('aria-checked', String(enabled));
  enBtn.setAttribute('aria-label', t('petEnableLabel'));
  enBtn.disabled = ro;

  const ctBtn = $('#pet-click-through');
  ctBtn.setAttribute('aria-checked', String(clickThrough));
  ctBtn.setAttribute('aria-label', t('petClickThroughLabel'));
  ctBtn.disabled = ro;

  const resetBtn = $('#pet-reset-pos');
  resetBtn.hidden = !(DESKTOP && LIVE);
  $('#pet-browser-hint').hidden = DESKTOP;

  const previewLink = $('#pet-open-preview');
  if (previewLink) {
    previewLink.href = LIVE ? 'pet.html' : 'pet.html?demo=1';
  }
}

async function savePetPatch(patch) {
  if (!LIVE) return;
  await api('/api/config', patch);
  if (DESKTOP && desktop?.setPet) {
    try {
      await desktop.setPet({
        ...(patch.desktopPet !== undefined ? { enabled: Boolean(patch.desktopPet) } : {}),
        ...(patch.desktopPetClickThrough !== undefined ? { clickThrough: Boolean(patch.desktopPetClickThrough) } : {}),
      });
    } catch {}
  }
  await load();
}

// ---------- voice roast / TTS card ----------
function ttsConfig() {
  return state?.tts || state?.config?.tts || {
    enabled: false,
    engine: 'system',
    voice: 'auto',
    rate: 1.0,
    volume: 85,
    minSeverity: 2,
    sfwBleep: false,
    quietHours: { enabled: false, start: '23:00', end: '08:00' },
    endpoint: '',
    model: 'tts-1',
    hasApiKey: false,
    status: { speaking: false, available: true },
  };
}

function renderTtsStatusPill() {
  const pill = $('#tts-status');
  if (!pill) return;
  const tts = ttsConfig();
  const speaking = ttsSpeaking || Boolean(tts.status?.speaking);
  if (speaking) {
    pill.className = 'pill warn';
    pill.textContent = t('ttsStatusSpeaking');
  } else if (!tts.enabled) {
    pill.className = 'pill';
    pill.textContent = t('ttsStatusOff');
  } else if (tts.engine === 'system' && tts.status && tts.status.available === false) {
    pill.className = 'pill warn';
    pill.textContent = t('ttsStatusUnavailable');
  } else {
    pill.className = 'pill on';
    pill.textContent = t('ttsStatusReady');
  }
}

function paintTtsSliders(rate, volume) {
  const rEl = $('#tts-rate');
  const vEl = $('#tts-volume');
  if (rEl) rEl.style.setProperty('--fill', `${((rate - 0.5) / 1.5) * 100}%`);
  if (vEl) vEl.style.setProperty('--fill', `${volume}%`);
  const rv = $('#tts-rate-val');
  const vv = $('#tts-volume-val');
  if (rv) rv.textContent = `${Number(rate).toFixed(2)}x`;
  if (vv) vv.textContent = `${Math.round(volume)}%`;
}

function renderTts() {
  const card = $('#tts-card');
  if (!card) return;
  const tts = ttsConfig();
  const ro = !LIVE;
  const enabled = Boolean(tts.enabled);
  const engine = ['system', 'browser', 'custom'].includes(tts.engine) ? tts.engine : 'system';
  const rate = Number.isFinite(Number(tts.rate)) ? Number(tts.rate) : 1.0;
  const volume = Number.isFinite(Number(tts.volume)) ? Number(tts.volume) : 85;
  const minSeverity = Number.isFinite(Number(tts.minSeverity)) ? Number(tts.minSeverity) : 2;
  const sfwBleep = Boolean(tts.sfwBleep);
  const qh = tts.quietHours || { enabled: false, start: '23:00', end: '08:00' };

  renderTtsStatusPill();

  const enBtn = $('#tts-enabled');
  enBtn.setAttribute('aria-checked', String(enabled));
  enBtn.setAttribute('aria-label', t('ttsEnableLabel'));
  enBtn.disabled = ro;

  const engSel = $('#tts-engine');
  if (document.activeElement !== engSel) engSel.value = engine;
  engSel.disabled = ro;
  const engOpts = engSel.options;
  if (engOpts[0]) engOpts[0].textContent = t('ttsEngineSystem');
  if (engOpts[1]) engOpts[1].textContent = t('ttsEngineBrowser');
  if (engOpts[2]) engOpts[2].textContent = t('ttsEngineCustom');

  const voiceSel = $('#tts-voice');
  const curVoice = tts.voice || 'auto';
  const voiceList = [...ttsVoices];
  if (curVoice && !voiceList.some((v) => v.id === curVoice)) {
    voiceList.push({ id: curVoice, name: curVoice, lang: '' });
  }
  voiceSel.innerHTML = voiceList
    .map((v) => `<option value="${esc(v.id)}">${esc(v.name || v.id)}${v.lang ? ` (${esc(v.lang)})` : ''}</option>`)
    .join('');
  if (document.activeElement !== voiceSel) voiceSel.value = curVoice;
  voiceSel.disabled = ro;

  const rEl = $('#tts-rate');
  if (document.activeElement !== rEl) rEl.value = String(rate);
  rEl.disabled = ro;
  const vEl = $('#tts-volume');
  if (document.activeElement !== vEl) vEl.value = String(volume);
  vEl.disabled = ro;
  paintTtsSliders(Number(rEl.value), Number(vEl.value));

  const sevSel = $('#tts-min-severity');
  if (document.activeElement !== sevSel) sevSel.value = String(minSeverity);
  sevSel.disabled = ro;

  const bleepBtn = $('#tts-sfw-bleep');
  bleepBtn.setAttribute('aria-checked', String(sfwBleep));
  bleepBtn.setAttribute('aria-label', t('ttsSfwBleepLabel'));
  bleepBtn.disabled = ro;

  const qBtn = $('#tts-quiet-enabled');
  qBtn.setAttribute('aria-checked', String(Boolean(qh.enabled)));
  qBtn.setAttribute('aria-label', t('ttsQuietLabel'));
  qBtn.disabled = ro;

  const qStart = $('#tts-quiet-start');
  const qEnd = $('#tts-quiet-end');
  if (document.activeElement !== qStart) qStart.value = qh.start || '23:00';
  if (document.activeElement !== qEnd) qEnd.value = qh.end || '08:00';
  qStart.disabled = ro || !qh.enabled;
  qEnd.disabled = ro || !qh.enabled;

  const customBox = $('#tts-custom-fields');
  customBox.hidden = engSel.value !== 'custom';
  const ep = $('#tts-endpoint');
  const md = $('#tts-model');
  if (document.activeElement !== ep) ep.value = tts.endpoint || '';
  if (document.activeElement !== md) md.value = tts.model || 'tts-1';
  ep.disabled = ro;
  md.disabled = ro;
  $('#tts-api-key').disabled = ro;
  $('#tts-key-save').disabled = ro;
  $('#tts-key-status').textContent = tts.hasApiKey ? t('ttsKeySet') : t('ttsKeyUnset');

  $('#tts-test').disabled = ro;
  $('#tts-stop').disabled = ro;
}

async function saveTtsPatch(patch) {
  if (!LIVE || !state) return;
  const cur = ttsConfig();
  const next = {
    ...cur,
    ...patch,
    quietHours: patch.quietHours ? { ...(cur.quietHours || {}), ...patch.quietHours } : cur.quietHours,
  };
  delete next.hasApiKey;
  delete next.status;
  await save({ tts: next });
}

function acquireBrowserTtsLock(text) {
  try {
    const key = 'fp-tts-speak-lock';
    const sig = String(text || '').slice(0, 60);
    const prev = localStorage.getItem(key);
    const now = Date.now();
    if (prev) {
      const idx = prev.indexOf('|');
      const ts = idx > 0 ? Number(prev.slice(0, idx)) : 0;
      const prevSig = idx > 0 ? prev.slice(idx + 1) : '';
      if (now - ts < 3000 && prevSig === sig) return false;
    }
    localStorage.setItem(key, `${now}|${sig}`);
    return true;
  } catch {
    return true;
  }
}

function handleTtsEvent(ev) {
  if (!ev) return;
  clearTimeout(ttsSpeakingTimer);
  ttsSpeaking = Boolean(ev.speaking);
  if (ttsSpeaking) {
    ttsSpeakingTimer = setTimeout(() => {
      ttsSpeaking = false;
      renderTtsStatusPill();
    }, 16000);
    if (ev.browserSpeak && window.speechSynthesis && typeof SpeechSynthesisUtterance === 'function' && ev.text) {
      if (acquireBrowserTtsLock(ev.text)) {
        try {
          ttsActiveUtterance = null;
          window.speechSynthesis.cancel();
          const u = new SpeechSynthesisUtterance(ev.text);
          ttsActiveUtterance = u;
          if (ev.lang) u.lang = ev.lang;
          u.rate = Math.min(2, Math.max(0.5, Number(ev.rate) || 1));
          u.volume = Math.min(1, Math.max(0, Number(ev.volume ?? 85) / 100));
          if (ev.voice && ev.voice !== 'auto') {
            const voices = window.speechSynthesis.getVoices?.() || [];
            const match = voices.find((v) => v.name === ev.voice || v.voiceURI === ev.voice);
            if (match) u.voice = match;
          }
          u.onend = () => {
            if (ttsActiveUtterance !== u) return;
            ttsActiveUtterance = null;
            ttsSpeaking = false;
            renderTtsStatusPill();
          };
          window.speechSynthesis.speak(u);
        } catch {}
      }
    }
  } else {
    ttsActiveUtterance = null;
    if (ev.browserSpeak && window.speechSynthesis) {
      try { window.speechSynthesis.cancel(); } catch {}
    }
  }
  renderTtsStatusPill();
}

// ---------- stubbornness detector card ----------
function stubbornPatterns() {
  return state?.stubborn?.patterns?.length ? state.stubborn.patterns : STUBBORN_FALLBACK;
}
function stubbornPatternLabel(item) {
  if (item && typeof item === 'object') {
    return item.matchedPhrase || pick(item.label) || item.id || '';
  }
  const found = stubbornPatterns().find((p) => p.id === item);
  return found ? pick(found.name) : String(item || '');
}
function renderStubborn() {
  const enabled = state?.stubborn?.enabled ?? (state?.config?.stubbornDetector !== false);
  const btn = $('#stubborn-enabled');
  btn.setAttribute('aria-checked', String(Boolean(enabled)));
  btn.setAttribute('aria-label', t('stubbornEnableLabel'));
  btn.disabled = !LIVE;

  $('#stubborn-safety').textContent = t('stubbornSafety');

  const stats = state?.stubborn?.stats?.byPattern || {};
  const patterns = stubbornPatterns();
  $('#stubborn-table').innerHTML = `
    <div class="stubborn-row is-head">
      <span>${esc(t('stubbornColAgent'))}</span>
      <span>${esc(t('stubbornColRoast'))}</span>
      <span class="stubborn-hits">${esc(t('stubbornColHits'))}</span>
    </div>
    ${patterns.map((p) => {
      const hits = Number(stats[p.id] || 0);
      return `<div class="stubborn-row">
        <div class="stubborn-col-agent">
          <span class="stubborn-name">${esc(pick(p.name))}</span>
          <span class="stubborn-ex">“${esc(pick(p.agentExample))}”</span>
        </div>
        <span class="stubborn-roast">${bleep(pick(p.roastStyle))}</span>
        <span class="stubborn-hits${hits > 0 ? ' is-nonzero' : ''}">${hits}</span>
      </div>`;
    }).join('')}`;
}

// ---------- social share cards ----------
const SHARE_CANVAS_THEMES = {
  dark: {
    outerBg: '#111113',
    cardBg: '#18181c',
    cardBorder: '#2b2b31',
    cardBorderWidth: 2,
    mono: false,
    brandColor: '#ffffff',
    subColor: '#9e9ea8',
    badgeBg: 'rgba(95, 211, 138, 0.14)',
    badgeBorder: 'rgba(95, 211, 138, 0.35)',
    badgeText: '#5fd38a',
    agentBg: '#222228',
    agentBorder: '#303039',
    agentWho: '#9e9ea8',
    agentText: '#f2f2f3',
    roastBg: '#261619',
    roastBorder: '#e5484d',
    roastWho: '#ff7b7f',
    roastText: '#ffffff',
    metricBg: '#202026',
    metricBorder: '#2c2c34',
    metricLabel: '#8d8d94',
    metricHot: '#e5484d',
    metricVal: '#ffffff',
    divider: '#2a2a32',
    footLeft: '#9e9ea8',
    footRight: '#6c6c73',
  },
  terminal: {
    outerBg: '#070b08',
    cardBg: '#0b120e',
    cardBorder: '#204a2e',
    cardBorderWidth: 2,
    mono: true,
    brandColor: '#3fb950',
    subColor: '#6e9c78',
    badgeBg: 'rgba(63, 185, 80, 0.14)',
    badgeBorder: 'rgba(63, 185, 80, 0.45)',
    badgeText: '#3fb950',
    agentBg: '#0f1812',
    agentBorder: '#1f3c28',
    agentWho: '#6e9c78',
    agentText: '#d7f5dd',
    roastBg: '#111d15',
    roastBorder: '#3fb950',
    roastWho: '#3fb950',
    roastText: '#e6ffed',
    metricBg: '#0f1812',
    metricBorder: '#1f3c28',
    metricLabel: '#6e9c78',
    metricHot: '#3fb950',
    metricVal: '#e6ffed',
    divider: '#1d3624',
    footLeft: '#6e9c78',
    footRight: '#4a7a56',
  },
  poster: {
    outerBg: '#120608',
    cardGradient: ['#350910', '#18080c', '#2c0a11'],
    cardBorder: '#e5484d',
    cardBorderWidth: 3,
    mono: false,
    brandColor: '#ffffff',
    subColor: '#e2a5a9',
    badgeBg: 'rgba(95, 211, 138, 0.16)',
    badgeBorder: 'rgba(95, 211, 138, 0.4)',
    badgeText: '#6de399',
    agentBg: 'rgba(255, 255, 255, 0.06)',
    agentBorder: 'rgba(255, 130, 135, 0.28)',
    agentWho: '#e2a5a9',
    agentText: '#fff2f3',
    roastBg: 'rgba(229, 72, 77, 0.24)',
    roastBorder: '#ff5f65',
    roastWho: '#ff9fa3',
    roastText: '#ffffff',
    metricBg: 'rgba(255, 255, 255, 0.06)',
    metricBorder: 'rgba(255, 120, 125, 0.26)',
    metricLabel: '#dba5a9',
    metricHot: '#ff6b70',
    metricVal: '#ffffff',
    divider: 'rgba(255, 120, 125, 0.24)',
    footLeft: '#dba5a9',
    footRight: '#b07b80',
  },
};

function activeShareTheme() {
  const th = shareThemeOverride || state?.config?.shareTheme || 'dark';
  return SHARE_CANVAS_THEMES[th] ? th : 'dark';
}

function shareCardsList() {
  if (shareFilter !== 'all') {
    if (Array.isArray(shareFilteredCache)) return shareFilteredCache;
    const base = Array.isArray(state?.shareCards) ? state.shareCards : [];
    if (shareFilter === 'pinned') return base.filter((c) => c.pinned);
    if (shareFilter === 'stubborn') return base.filter((c) => c.hasStubborn || (Array.isArray(c.stubbornness) && c.stubbornness.length > 0));
  }
  const list = Array.isArray(state?.shareCards) ? [...state.shareCards] : [];
  if (selectedShareCardCache && !list.some((c) => c.id === selectedShareCardCache.id)) {
    list.unshift(selectedShareCardCache);
  }
  if (!list.length) return [DEMO_SHARE_CARD];
  return list;
}

function activeShareCard() {
  const list = shareCardsList();
  if (!list.length) return { card: null, idx: -1, total: 0 };
  let idx = selectedShareCardId ? list.findIndex((c) => c.id === selectedShareCardId) : 0;
  if (idx < 0) idx = 0;
  return { card: list[idx], idx, total: list.length };
}

function renderShare() {
  const theme = activeShareTheme();
  for (const btn of document.querySelectorAll('[data-share-filter]')) {
    btn.setAttribute('aria-pressed', String(btn.dataset.shareFilter === shareFilter));
  }
  for (const btn of document.querySelectorAll('[data-share-theme]')) {
    btn.setAttribute('aria-checked', String(btn.dataset.shareTheme === theme));
    btn.disabled = !LIVE && false;
  }

  const previewEl = $('#share-preview');
  if (previewEl) previewEl.className = `share-surface theme-${theme}`;

  const { card, idx, total } = activeShareCard();
  $('#share-index').textContent = total ? `${idx + 1} / ${total}` : '0 / 0';
  $('#share-prev').disabled = total <= 1;
  $('#share-next').disabled = total <= 1;

  const pinBtn = $('#share-pin');
  const hasCard = Boolean(card);
  $('#share-save').disabled = !hasCard;
  $('#share-copy-img').disabled = !hasCard;
  $('#share-copy-text').disabled = !hasCard;
  if (pinBtn) {
    const pinned = Boolean(card?.pinned);
    pinBtn.textContent = pinned ? t('sharePinned') : t('sharePin');
    pinBtn.setAttribute('aria-pressed', String(pinned));
    pinBtn.disabled = !LIVE || !hasCard || Boolean(card?.isDemo) || !card?.id;
  }

  if (!card) {
    previewEl.innerHTML = `<p class="sub" style="margin:0;color:var(--muted)">${esc(t('shareNoFiltered'))}</p>`;
    return;
  }

  const wasted = card.wastedLabel ? pick(card.wastedLabel) : (lang === 'en' ? `${card.wastedMinutes || 1} min` : `${card.wastedMinutes || 1} 分钟`);
  const quoteText = card.agentQuote || (lang === 'en' ? '(No quote captured)' : '（未抓取到原话）');
  const brandPrefix = theme === 'terminal' ? '> FuckPilot' : 'FuckPilot';

  previewEl.innerHTML = `
    <div class="share-top">
      <div class="share-brand">
        <img class="share-flame" src="logo.svg" alt="">
        <div class="share-brand-text">
          <span class="share-brand-name">${esc(brandPrefix)}</span>
          <span class="share-brand-sub">${esc(t('shareMoment', { tag: card.tag || '#0001' }))}</span>
        </div>
      </div>
      <div class="share-pills">
        ${card.pinned ? `<span class="share-pin-pill">★ ${esc(t('sharePinnedPill'))}</span>` : ''}
        ${card.isDemo ? `<span class="share-demo-pill">${esc(t('shareDemoPill'))}</span>` : ''}
        <span class="share-redacted-pill">${esc(t('shareRedactedPill'))}</span>
      </div>
    </div>
    <div class="share-box share-agent-box">
      <span class="share-box-who">${esc(card.agentName || 'AI')}</span>
      <p class="share-box-text">${esc(quoteText)}</p>
    </div>
    <div class="share-box share-roast-box">
      <span class="share-box-who">${esc(theme === 'terminal' ? '$ fuckpilot --roast' : 'FuckPilot')}</span>
      <p class="share-box-text">${bleep(card.roast || '')}</p>
    </div>
    <div class="share-metrics">
      <div class="share-metric">
        <span class="share-metric-label">${esc(t('shareWastedLabel'))}</span>
        <span class="share-metric-val hot">${esc(wasted)}</span>
      </div>
      <div class="share-metric">
        <span class="share-metric-label">${esc(t('shareTypedLabel'))}</span>
        <span class="share-metric-val">${esc(t('shareTypedVal'))}</span>
      </div>
    </div>
    <div class="share-footer">
      <span>Automate everything. Even your rage.</span>
      <span>github.com/DomingoUnizar/FuckPilot</span>
    </div>`;
}

function maskCanvasText(text) {
  if (!censor) return String(text || '');
  return String(text || '').replace(SWEAR, (m) => '█'.repeat(Math.min(4, m.length)));
}

function renderShareCardCanvas(card, themeName = activeShareTheme()) {
  const th = SHARE_CANVAS_THEMES[themeName] || SHARE_CANVAS_THEMES.dark;
  const W = 1040;
  const c = document.createElement('canvas');
  const ctx = c.getContext('2d');
  const family = th.mono
    ? 'ui-monospace, SFMono-Regular, Menlo, Consolas, "Liberation Mono", monospace'
    : '-apple-system, "Segoe UI", "PingFang SC", "Microsoft YaHei UI", "Noto Sans SC", sans-serif';
  const font = (w, px) => `${w} ${px}px ${family}`;
  const wrap = (text, maxW, px, weight = 500, maxLines = 5) => {
    ctx.font = font(weight, px);
    const out = [];
    let cur = '';
    for (const ch of String(text || '')) {
      if (ch === '\n' || ctx.measureText(cur + ch).width > maxW) {
        out.push(cur);
        cur = ch === '\n' ? '' : ch;
        if (out.length >= maxLines) break;
      } else {
        cur += ch;
      }
    }
    if (cur && out.length < maxLines) out.push(cur);
    return out.length ? out : ['—'];
  };

  const agentLines = wrap(maskCanvasText(card.agentQuote || (lang === 'en' ? '(No quote captured)' : '（未抓取到原话）')), W - 240, 26, 500, 4);
  const roastLines = wrap(maskCanvasText(card.roast || ''), W - 240, 28, 700, 5);
  const agentBoxH = 68 + agentLines.length * 38;
  const roastBoxH = 68 + roastLines.length * 40;
  const metricsY = 200 + agentBoxH + 20 + roastBoxH + 24;
  const H = metricsY + 118 + 112;

  c.width = W * 2;
  c.height = H * 2;
  ctx.scale(2, 2);

  const roundRect = (x, y, w, h, r, fill, stroke, lineWidth = 2) => {
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, r);
    if (fill) { ctx.fillStyle = fill; ctx.fill(); }
    if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = lineWidth; ctx.stroke(); }
  };

  ctx.fillStyle = th.outerBg;
  ctx.fillRect(0, 0, W, H);
  let cardFill = th.cardBg;
  if (th.cardGradient) {
    const grad = ctx.createLinearGradient(40, 40, W - 40, H - 40);
    grad.addColorStop(0, th.cardGradient[0]);
    grad.addColorStop(0.54, th.cardGradient[1]);
    grad.addColorStop(1, th.cardGradient[2]);
    cardFill = grad;
  }
  roundRect(40, 40, W - 80, H - 80, 32, cardFill, th.cardBorder, th.cardBorderWidth);

  ctx.save();
  ctx.translate(92, 84);
  ctx.scale(1.15, 1.15);
  ctx.strokeStyle = th.mono ? '#3fb950' : '#e5484d';
  ctx.lineWidth = 3.6;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.stroke(new Path2D('M24 4.5c1.6 7.4 10.8 11.6 10.8 23.4 0 8-5.3 14.1-10.8 14.1S13.2 36.6 13.2 29.6c0-5.2 2.4-8.6 5.3-11.1.2 3.6 1.7 6.1 4.4 7.2-1.3-6.5-.5-13.6 1.1-21.2z'));
  ctx.stroke(new Path2D('M24 42c-3.3 0-5.6-2.6-5.6-5.9 0-3.4 2.4-5.4 4.4-7.9 1 2.9 3.8 4.5 5.4 6.9 1.6 2.6.4 6.9-4.2 6.9z'));
  ctx.restore();

  ctx.fillStyle = th.brandColor;
  ctx.font = font(800, 34);
  ctx.fillText(th.mono ? '> FuckPilot' : 'FuckPilot', 162, 118);

  ctx.fillStyle = th.subColor;
  ctx.font = font(500, 20);
  ctx.fillText(t('shareMoment', { tag: card.tag || '#0001' }), 162, 148);

  const badgeText = t('shareRedactedPill');
  ctx.font = font(700, 18);
  const badgeW = ctx.measureText(badgeText).width + 32;
  roundRect(W - 92 - badgeW, 92, badgeW, 38, 19, th.badgeBg, th.badgeBorder, 1.5);
  ctx.fillStyle = th.badgeText;
  ctx.fillText(badgeText, W - 92 - badgeW + 16, 117);

  const agentY = 196;
  roundRect(92, agentY, W - 184, agentBoxH, 20, th.agentBg, th.agentBorder, 1.5);
  ctx.fillStyle = th.agentWho;
  ctx.font = font(700, 19);
  ctx.fillText(card.agentName || 'AI', 120, agentY + 34);
  ctx.fillStyle = th.agentText;
  ctx.font = font(500, 26);
  agentLines.forEach((line, i) => ctx.fillText(line, 120, agentY + 72 + i * 38));

  const roastY = agentY + agentBoxH + 20;
  roundRect(92, roastY, W - 184, roastBoxH, 20, th.roastBg, th.roastBorder, 2.5);
  ctx.fillStyle = th.roastWho;
  ctx.font = font(700, 19);
  ctx.fillText(th.mono ? '$ fuckpilot --roast' : 'FuckPilot', 120, roastY + 34);
  ctx.fillStyle = th.roastText;
  ctx.font = font(700, 28);
  roastLines.forEach((line, i) => ctx.fillText(line, 120, roastY + 74 + i * 40));

  const boxW = (W - 204) / 2;
  const wasted = card.wastedLabel ? pick(card.wastedLabel) : (lang === 'en' ? `${card.wastedMinutes || 1} min` : `${card.wastedMinutes || 1} 分钟`);
  roundRect(92, metricsY, boxW, 102, 18, th.metricBg, th.metricBorder, 1.5);
  ctx.fillStyle = th.metricLabel;
  ctx.font = font(500, 18);
  ctx.fillText(t('shareWastedLabel'), 118, metricsY + 36);
  ctx.fillStyle = th.metricHot;
  ctx.font = font(800, 34);
  ctx.fillText(wasted, 118, metricsY + 80);

  roundRect(92 + boxW + 20, metricsY, boxW, 102, 18, th.metricBg, th.metricBorder, 1.5);
  ctx.fillStyle = th.metricLabel;
  ctx.font = font(500, 18);
  ctx.fillText(t('shareTypedLabel'), 118 + boxW + 20, metricsY + 36);
  ctx.fillStyle = th.metricVal;
  ctx.font = font(800, 34);
  ctx.fillText(t('shareTypedVal'), 118 + boxW + 20, metricsY + 80);

  ctx.strokeStyle = th.divider;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(92, H - 108);
  ctx.lineTo(W - 92, H - 108);
  ctx.stroke();

  ctx.fillStyle = th.footLeft;
  ctx.font = font(600, 19);
  ctx.fillText('Automate everything. Even your rage.', 92, H - 68);
  ctx.textAlign = 'right';
  ctx.fillStyle = th.footRight;
  ctx.font = font(500, 18);
  ctx.fillText('github.com/DomingoUnizar/FuckPilot', W - 92, H - 68);
  ctx.textAlign = 'left';

  return c;
}

function saveShareImage() {
  const { card } = activeShareCard();
  if (!card) return;
  const canvas = renderShareCardCanvas(card, activeShareTheme());
  canvas.toBlob((blob) => {
    if (!blob) return;
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `fuckpilot-moment-${String(card.serial || 'demo').padStart(4, '0')}.png`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }, 'image/png');
}

async function copyShareImage() {
  const { card } = activeShareCard();
  if (!card) return;
  const canvas = renderShareCardCanvas(card, activeShareTheme());
  try {
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
    if (!blob || !navigator.clipboard?.write || typeof ClipboardItem === 'undefined') {
      toast(t('shareCopyImgFail'));
      return;
    }
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
    toast(t('shareCopiedImg'));
  } catch {
    toast(t('shareCopyImgFail'));
  }
}

async function copyShareText() {
  const { card } = activeShareCard();
  if (!card) return;
  const text = card.shareText?.[lang] || card.shareText?.zh || card.shareText?.en || '';
  try {
    await navigator.clipboard.writeText(text);
    toast(t('shareCopiedText'));
  } catch {
    toast(t('shareCopyTextFail'));
  }
}

async function exportShareMarkdown() {
  let mdText = '';
  if (LIVE) {
    const res = await fetch(`/api/share-cards/export?format=md&filter=${encodeURIComponent(shareFilter)}&limit=50&lang=${encodeURIComponent(lang)}`, {
      headers: { 'x-fuckpilot-token': TOKEN },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    mdText = await res.text();
  } else {
    const list = shareCardsList();
    mdText = list.map((c) => `## ${c.tag || '#0001'} · ${c.agentName}\n- AI: ${c.agentQuote || ''}\n- FuckPilot: ${c.roast || ''}\n`).join('\n');
  }
  const blob = new Blob([mdText], { type: 'text/markdown;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'fuckpilot-moments.md';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  toast(t('shareExportMdOk'));
}

async function openShareForRecord(recordId) {
  if (!recordId) return;
  const list = state?.shareCards || [];
  let found = list.find((c) => c.id === recordId) || null;
  if (!found && LIVE) {
    try {
      const r = await api(`/api/share-cards?id=${encodeURIComponent(recordId)}`);
      if (r?.ok && r.card) {
        selectedShareCardCache = r.card;
        found = r.card;
      }
    } catch {}
  }
  if (found) selectedShareCardId = found.id;
  renderShare();
  $('#share-card')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
}

// ---------- leaderboard ----------
function renderBoard() {
  const s = state.stats;
  $('#totals').textContent = t('totals', { n: num(s.totals.delivered), c: num(s.totals.charsSaved), m: s.totals.minutesSaved, p: num(s.totals.passes) });
  const list = (s.leaderboard || []).filter((b) => b.roasts + b.passes > 0).slice(0, 6);
  const el = $('#board');
  if (!list.length) {
    el.innerHTML = `<li class="empty" style="display:block">${esc(t('boardEmpty'))}</li>`;
    return;
  }
  el.innerHTML = list
    .map((b, i) => `<li><span class="rank">${i + 1}</span>
      <div style="min-width:0"><div class="who">${esc(b.agentName || b.adapter)}</div><div class="model">${esc(b.model || t('noModel'))}${b.topCrime ? ` · ${esc(crimeName(b.topCrime))}` : ''}</div>
        <div class="bar" title="${esc(t('dumbRate'))}"><i style="width:${Math.round(b.dumbRate * 100)}%"></i></div></div>
      <div class="count"><b>${b.roasts}</b><span>${esc(t('roasted'))} · ${Math.round(b.dumbRate * 100)}%</span></div></li>`)
    .join('');
}

// ---------- log ----------
function renderLog() {
  const agents = [...new Set(state.recent.map((r) => r.agentName || r.adapter))];
  const chips = [['all', t('all')], ['roast', t('onlyRoasts')], ['pass', t('onlyPasses')], ...agents.map((a) => [`agent:${a}`, a])];
  $('#filters').innerHTML = chips.map(([k, label]) => `<button type="button" data-filter="${esc(k)}" aria-pressed="${filter === k}">${esc(label)}</button>`).join('');
  for (const b of document.querySelectorAll('[data-filter]')) b.onclick = () => { filter = b.dataset.filter; shown = 30; renderLog(); };
  const rows = state.recent.filter((r) => filter === 'all' || r.verdict === filter || (filter.startsWith('agent:') && (r.agentName || r.adapter) === filter.slice(6)));
  const log = $('#log');
  if (!rows.length) {
    log.innerHTML = `<li class="empty">${esc(t('logEmpty'))}</li>`;
    $('#more').hidden = true;
    return;
  }
  log.innerHTML = rows
    .slice(0, shown)
    .map((r) => {
      const roast = r.verdict === 'roast';
      const tags = roast ? (r.crimes || []).map((c) => `<span class="tag">${esc(crimeName(c))}</span>`).join('') : `<span class="tag pass">${esc(t('passTag'))}</span>`;
      const stubbornTags = Array.isArray(r.stubbornness) && r.stubbornness.length
        ? r.stubbornness.map((s) => `<span class="tag stubborn">${esc(stubbornPatternLabel(s))}</span>`).join('')
        : '';
      const shareBtn = roast ? `<button type="button" class="log-share-btn" data-share-record="${esc(r.id)}">${esc(t('logShareBtn'))}</button>` : '';
      const delivery = r.delivered === true ? t('deliveredVia', { v: r.deliveredVia || 'hook' }) : r.deliveredVia === 'queued' ? t('queued') : r.delivered === false ? t('failed', { e: r.deliveryError || '' }) : '—';
      return `<li class="${roast ? '' : 'pass-row'}"><details><summary>
          <span class="meta"><b>${esc(r.agentName || r.adapter)}</b><span>${esc(ago(r.ts))}</span>${tags}${stubbornTags}${r.chase ? `<span class="tag grey">#${r.chase}</span>` : ''}${shareBtn}</span>
          <span class="snippet">${roast ? bleep(r.roast) : esc(r.summary || r.evidence || '')}</span></summary>
        <dl class="detail">
          <dt>${esc(t('request'))}</dt><dd>${esc(r.request || '—')}</dd>
          <dt>${esc(t('claim'))}</dt><dd>${esc(r.claim || '—')}</dd>
          ${r.whyMad ? `<dt>${esc(t('whyMad'))}</dt><dd>${esc(r.whyMad)}</dd>` : ''}
          <dt>${esc(t('evidence'))}</dt><dd>${esc(r.evidence || '—')}</dd>
          ${r.signals?.length ? `<dt>${esc(t('signals'))}</dt><dd>${esc(r.signals.join(', '))}</dd>` : ''}
          <dt>${esc(t('severity'))}</dt><dd>${r.severity ?? 0}/5 · ${esc(t('fire'))} ${r.fireLevel}/5 · ${esc(pick(state.catalog.personas[r.persona]?.name) || '')}</dd>
          ${roast ? `<dt>${esc(t('delivery'))}</dt><dd>${esc(delivery)}</dd>` : ''}
          <dt>${esc(t('cost'))}</dt><dd>$${(r.costUSD || 0).toFixed(5)} · ${r.latencyMs ? (r.latencyMs / 1000).toFixed(1) + 's' : '—'} · ${esc(agentLabel(r))}</dd>
        </dl></details></li>`;
    })
    .join('');
  for (const b of log.querySelectorAll('[data-share-record]')) {
    b.onclick = (e) => {
      e.preventDefault();
      e.stopPropagation();
      openShareForRecord(b.dataset.shareRecord);
    };
  }
  const more = $('#more');
  more.hidden = rows.length <= shown;
  more.textContent = t('more');
  more.onclick = () => { shown += 30; renderLog(); };
}

// ---------- agents ----------
function renderAgents() {
  const items = state.adapters.map((a) => {
    if (a.kind === 'browser') {
      const on = a.lastSeen && Date.now() - a.lastSeen < 7 * 86400e3;
      return `<li><div><div class="nm">${esc(a.name)} <span class="tag ${on ? 'pass' : 'grey'}">${esc(on ? t('online') : t('offline'))}</span></div><div class="path">${esc((a.hosts || []).join(' · '))}${on ? ` · ${esc(ago(a.lastSeen))}` : ''}</div></div><span></span></li>`;
    }
    const tag = a.installed ? `<span class="tag pass">${esc(t('wired'))}</span>` : a.present ? `<span class="tag">${esc(t('notWired'))}</span>` : `<span class="tag grey">${esc(t('notFound'))}</span>`;
    const btn = LIVE && (a.present || a.installed) ? `<button type="button" class="btn small ${a.installed ? 'ghost' : ''}" data-adapter="${a.id}" data-op="${a.installed ? 'uninstall' : 'install'}">${esc(a.installed ? t('unwire') : t('wire'))}</button>` : '<span></span>';
    const note = a.id === 'codex' && a.installed ? `<div class="note">${esc(t('codexTrust'))}</div>` : '';
    return `<li><div><div class="nm">${esc(a.name)} ${tag}</div><div class="path">${esc(a.configPath || '')}</div>${note}</div>${btn}</li>`;
  });
  $('#agents').innerHTML = items.join('');
  for (const b of document.querySelectorAll('[data-adapter]')) {
    b.onclick = async () => {
      b.disabled = true;
      try { await api(`/api/adapters/${b.dataset.adapter}/${b.dataset.op}`, {}); } finally { await load(); }
    };
  }
  const extOn = state.adapters.some((a) => a.kind === 'browser' && a.lastSeen);
  // no typing, no copying: the daemon opens the extensions page and the folder, the user drags it in
  $('#ext').innerHTML = extOn || !state.extensionDir
    ? ''
    : `<p>${esc(extOpened ? t('extOpened') : t('extSteps'))}</p>${LIVE && !extOpened ? `<button id="ext-open" class="btn small" type="button">${esc(t('extOpen'))}</button>` : ''}<ol><li>${esc(t('ext1'))}</li><li>${esc(t('ext2'))}</li><li>${esc(t('ext3'))}</li></ol>`;
  const eo = $('#ext-open');
  if (eo) eo.onclick = async () => {
    eo.disabled = true;
    try { const r = await api('/api/extension/open', {}); extOpened = !!r.ok; } catch {} finally { renderAgents(); }
  };
}

// ---------- ammo & valves ----------
function renderAmmo() {
  const b = state.budget;
  const pct = Math.min(100, Math.round(((b.today.costUSD || 0) / b.dailyBudgetUSD) * 100));
  $('#ammo').innerHTML = `
    <div class="kv">
      <span>${esc(t('keyRow'))}</span><span class="mono">${esc(state.key.present ? state.key.masked || '••••' : t('keyMissing'))} ${LIVE && state.key.present ? `<button id="key-replace" class="link-btn" type="button">${esc(t('replace'))}</button>` : ''}</span>
      <span>${esc(t('calls'))}</span><span>${b.today.calls || 0} / ${b.dailyCallLimit}</span>
      <span>${esc(t('spend'))}</span><span>$${(b.today.costUSD || 0).toFixed(4)} / $${b.dailyBudgetUSD}</span>
      <span>${esc(t('tokens'))}</span><span>${num(b.today.inputTokens)} / ${num(b.today.outputTokens)}</span>
      ${state.counters?.lastError ? `<span>${esc(t('lastError'))}</span><span>${esc(ago(state.counters.lastError.at))} · ${esc(state.counters.lastError.message)}</span>` : ''}
      <span>${esc(t('privacy'))}</span><span><select id="privacy" ${LIVE ? '' : 'disabled'}><option value="standard" ${state.config.privacy !== 'strict' ? 'selected' : ''}>${esc(t('privacyStandard'))}</option><option value="strict" ${state.config.privacy === 'strict' ? 'selected' : ''}>${esc(t('privacyStrict'))}</option></select></span>
    </div>
    <div class="gauge" role="img" aria-label="${pct}%"><i style="width:${pct}%"></i></div>
    <p class="sub privacy-hint">${esc(t('privacyHint'))}</p>
    ${LIVE ? `<button id="sent-toggle" class="link-btn" type="button">${esc(sentText == null ? t('sentShow') : t('sentHide'))}</button>${sentText == null ? '' : `<pre class="sent">${esc(sentText)}</pre>`}` : ''}`;
  const rep = $('#key-replace');
  if (rep) rep.onclick = () => { state.key.present = false; renderMain(); $('#key').focus(); };
  const pv = $('#privacy');
  if (pv) pv.onchange = () => save({ privacy: pv.value });
  const st = $('#sent-toggle');
  if (st) st.onclick = async () => {
    if (sentText != null) { sentText = null; renderAmmo(); return; }
    try { const r = await api('/api/last-sent'); sentText = r.ok ? r.text : t('sentNone'); } catch { sentText = t('sentNone'); }
    renderAmmo();
  };

  const c = state.config;
  const ro = !LIVE;
  const fields = [['minSeverity', 1, 5, 1], ['maxChase', 0, 5, 1], ['sessionCooldownSec', 0, 3600, 1], ['maxRoastsPerSessionHour', 1, 200, 1], ['dailyCallLimit', 1, 10000, 1], ['dailyBudgetUSD', 0.01, 100, 0.01]];
  const labels = { minSeverity: t('minSeverity'), maxChase: t('maxChase'), sessionCooldownSec: t('cooldown'), maxRoastsPerSessionHour: t('perHour'), dailyCallLimit: t('dailyCalls'), dailyBudgetUSD: t('dailyBudget') };
  $('#adv').innerHTML =
    fields.map(([k, min, max, step]) => `<label>${esc(labels[k])}<input type="number" name="${k}" min="${min}" max="${max}" step="${step}" value="${c[k]}" ${ro ? 'disabled' : ''}></label>`).join('') +
    `<label>${esc(t('judgeMode'))}<select name="judgeMode" ${ro ? 'disabled' : ''}><option value="every_turn" ${c.judgeMode === 'every_turn' ? 'selected' : ''}>${esc(t('everyTurn'))}</option><option value="smart" ${c.judgeMode === 'smart' ? 'selected' : ''}>${esc(t('smart'))}</option><option value="suspicious" ${c.judgeMode === 'suspicious' ? 'selected' : ''}>${esc(t('suspicious'))}</option></select></label>`;
  const sv = $('#adv-save');
  sv.disabled = ro;
  sv.onclick = async () => {
    const patch = {};
    for (const el of document.querySelectorAll('#adv input, #adv select')) patch[el.name] = el.type === 'number' ? Number(el.value) : el.value;
    await save(patch);
    toast(t('saved'));
  };
}

// ---------- ecosystem card ----------
function ecoApiSnippet() {
  const origin = LIVE ? location.origin : 'http://127.0.0.1:2333';
  return [
    `POST ${origin}/api/adapter/turn`,
    'Headers: x-fuckpilot-token: <daemon-token>',
    JSON.stringify({
      adapter: 'vscode-cline',
      agentName: 'Cline',
      sessionId: 'session-1',
      request: 'Fix login bug and run npm test',
      actions: [{ name: 'Bash', input: 'npm test', output: '1 failed', isError: true, exitCode: 1 }],
      finalMessage: 'All tests pass!',
    }, null, 2),
  ].join('\n');
}

function renderEcosystem() {
  const card = $('#ecosystem-card');
  if (!card || !state) return;
  const ro = !LIVE;

  const adapterCount = Array.isArray(state.adapters) ? state.adapters.length : 9;
  const countPill = $('#eco-adapter-count');
  if (countPill) countPill.textContent = t('ecoAdaptersCount', { n: adapterCount });

  const webhooks = Array.isArray(state.config?.webhooks) ? state.config.webhooks : [];
  const whList = $('#webhook-list');
  if (whList) {
    if (!webhooks.length) {
      whList.innerHTML = `<p class="fine" style="margin:0">${esc(t('ecoWhEmpty'))}</p>`;
    } else {
      whList.innerHTML = webhooks.map((w) => {
        const enabled = w.enabled !== false;
        return `
          <div class="eco-wh-item" data-wh-id="${esc(w.id)}">
            <div class="eco-wh-meta">
              <div class="eco-wh-title">
                <span>${esc(w.name || w.format || 'Webhook')}</span>
                <span class="tag grey">${esc(w.format || 'generic')}</span>
                <span class="tag grey">≥${Number(w.minSeverity || 2)}/5</span>
              </div>
              <div class="eco-wh-url">${esc(w.url || '')}</div>
            </div>
            <div class="eco-wh-actions">
              <button type="button" class="check" role="switch" aria-checked="${enabled}" data-wh-toggle="${esc(w.id)}" ${ro ? 'disabled' : ''}></button>
              <button type="button" class="btn small ghost" data-wh-test="${esc(w.id)}" ${ro ? 'disabled' : ''}>${esc(t('ecoWhTest'))}</button>
              <button type="button" class="btn small ghost" data-wh-del="${esc(w.id)}" ${ro ? 'disabled' : ''}>${esc(t('ecoWhRemove'))}</button>
            </div>
          </div>`;
      }).join('');

      for (const b of whList.querySelectorAll('[data-wh-toggle]')) {
        b.onclick = async () => {
          if (ro) return;
          const id = b.dataset.whToggle;
          const next = webhooks.map((w) => (w.id === id ? { ...w, enabled: w.enabled === false } : w));
          await save({ webhooks: next });
        };
      }
      for (const b of whList.querySelectorAll('[data-wh-test]')) {
        b.onclick = async () => {
          if (ro) return;
          b.disabled = true;
          try {
            const r = await api('/api/webhooks/test', { id: b.dataset.whTest, lang });
            toast(r.ok ? t('ecoWhTestOk', { s: r.status }) : t('ecoWhTestFail', { e: r.error || 'error' }));
          } catch (err) {
            toast(t('ecoWhTestFail', { e: err.message }));
          } finally {
            b.disabled = false;
          }
        };
      }
      for (const b of whList.querySelectorAll('[data-wh-del]')) {
        b.onclick = async () => {
          if (ro) return;
          const id = b.dataset.whDel;
          const next = webhooks.filter((w) => w.id !== id);
          await save({ webhooks: next });
          toast(t('ecoWhDeletedOk'));
        };
      }
    }
  }

  for (const sel of ['#wh-name', '#wh-format', '#wh-severity', '#wh-url', '#wh-add']) {
    const el = $(sel);
    if (el) el.disabled = ro;
  }

  const expBtn = $('#backup-export');
  if (expBtn) expBtn.disabled = ro;
  const impInput = $('#backup-import-file');
  if (impInput) {
    impInput.disabled = ro;
    const lbl = impInput.closest('.voice-file-label');
    if (lbl) lbl.classList.toggle('is-disabled', ro);
  }
  const backupStatusEl = $('#eco-backup-status');
  if (backupStatusEl) backupStatusEl.textContent = ecoBackupStatus || '';

  const snippetEl = $('#eco-api-snippet');
  if (snippetEl) snippetEl.textContent = ecoApiSnippet();

  const docBtn = $('#eco-doctor-btn');
  if (docBtn) {
    docBtn.disabled = ro || ecoDoctorBusy;
    docBtn.textContent = ecoDoctorBusy ? t('ecoDoctorRunning') : t('ecoDoctorBtn');
  }

  const docBox = $('#eco-doctor-result');
  if (docBox) {
    if (!ecoDoctorReport) {
      docBox.hidden = true;
      docBox.innerHTML = '';
    } else {
      const r = ecoDoctorReport;
      const wiredCount = (r.adapters || []).filter((a) => a.installed).length;
      const totalAdapters = (r.adapters || []).length;
      const issueHtml = Array.isArray(r.issues) && r.issues.length
        ? `<ul class="eco-doctor-issues">${r.issues.slice(0, 6).map((i) => `<li>[${esc(i.severity)}] ${esc(i.message)}</li>`).join('')}</ul>`
        : '';
      docBox.hidden = false;
      docBox.innerHTML = `
        <div class="eco-doctor-head">
          <span>Doctor · v${esc(r.version)} · Node ${esc(r.nodeVersion)}</span>
          <span class="tag ${r.ok ? 'pass' : ''}">${esc(r.ok ? t('ecoDoctorOk') : t('ecoDoctorWarn'))}</span>
        </div>
        <div class="eco-doctor-grid">
          <span>${esc(t('ecoDoctorAdapters'))}: <b>${wiredCount} / ${totalAdapters}</b></span>
          <span>${esc(t('ecoDoctorTts'))}: <b>${esc(r.tts?.available ? r.tts.backend : 'none')}</b></span>
          <span>${esc(t('ecoDoctorWorkshop'))}: <b>${Number(r.workshop?.installedCount || 0)}</b></span>
          <span>${esc(t('ecoDoctorWebhooks'))}: <b>${Number(r.webhooks?.enabled || 0)} / ${Number(r.webhooks?.total || 0)}</b></span>
          <span>${esc(t('ecoDoctorRedaction'))}: <b>${esc(r.redactionSelfTest?.ok ? t('ecoDoctorPass') : t('ecoDoctorFail'))}</b></span>
          <span>Config: <b>v${esc(r.configVersion ?? '?')}</b></span>
        </div>
        ${issueHtml}`;
    }
  }
}

async function save(patch) {
  if (!LIVE) return;
  await api('/api/config', patch);
  await load();
}

async function submitKey(e) {
  e.preventDefault();
  const key = $('#key').value.trim();
  const err = $('#key-err');
  err.textContent = '';
  const btn = $('#key-save');
  btn.disabled = true;
  try {
    const r = await api('/api/key', { apiKey: key });
    if (r.ok) {
      $('#key').value = '';
      toast(t('keyOk'));
      await load();
    } else {
      err.textContent = { format: t('errFormat'), invalid_key: t('errInvalid'), no_balance: t('errBalance'), rate_limited: t('errRate') }[r.reason] || t('errNetwork');
    }
  } catch {
    err.textContent = t('errNetwork');
  } finally {
    btn.disabled = false;
  }
}

// ---------- share: the scoreboard as a PNG ----------
function shareImage() {
  const s = state.stats;
  const best = s.best;
  const W = 900;
  const c = document.createElement('canvas');
  const ctx = c.getContext('2d');
  const font = (w, px) => `${w} ${px}px -apple-system, "Segoe UI", "PingFang SC", "Microsoft YaHei UI", sans-serif`;
  const wrap = (text, max, px) => {
    ctx.font = font(500, px);
    const out = [];
    let cur = '';
    for (const ch of String(text)) {
      if (ch === '\n' || ctx.measureText(cur + ch).width > max) { out.push(cur); cur = ch === '\n' ? '' : ch; } else cur += ch;
    }
    if (cur) out.push(cur);
    return out.slice(0, 7);
  };
  const quote = best?.roast ? wrap(best.roast, W - 200, 32) : [];
  const H = 640 + quote.length * 48;
  c.width = W * 2;
  c.height = H * 2;
  ctx.scale(2, 2);
  ctx.fillStyle = '#f2f2f4';
  ctx.fillRect(0, 0, W, H);
  const card = (x, y, w, h, r, fill) => { ctx.beginPath(); ctx.roundRect(x, y, w, h, r); ctx.fillStyle = fill; ctx.fill(); };
  card(40, 40, W - 80, H - 80, 40, '#ffffff');
  // flame
  ctx.save();
  ctx.translate(88, 84);
  ctx.scale(1.25, 1.25);
  ctx.strokeStyle = '#e5484d';
  ctx.lineWidth = 3.4;
  ctx.lineJoin = 'round';
  ctx.stroke(new Path2D('M24 4.5c1.6 7.4 10.8 11.6 10.8 23.4 0 8-5.3 14.1-10.8 14.1S13.2 36.6 13.2 29.6c0-5.2 2.4-8.6 5.3-11.1.2 3.6 1.7 6.1 4.4 7.2-1.3-6.5-.5-13.6 1.1-21.2z'));
  ctx.stroke(new Path2D('M24 42c-3.3 0-5.6-2.6-5.6-5.9 0-3.4 2.4-5.4 4.4-7.9 1 2.9 3.8 4.5 5.4 6.9 1.6 2.6.4 6.9-4.2 6.9z'));
  ctx.restore();
  ctx.fillStyle = '#111113';
  ctx.font = font(800, 52);
  ctx.fillText('FuckPilot', 170, 140);
  ctx.fillStyle = '#8a8a90';
  ctx.font = font(500, 24);
  ctx.fillText(slogans()[0].en, 172, 180);
  const stats = [[t('statToday'), num(s.today.delivered), '#e5484d'], [lang === 'zh' ? '累计代骂' : 'Roasts sent', num(s.totals.delivered), '#111113'], [t('statTyped'), num(s.totals.charsSaved), '#111113']];
  stats.forEach(([label, value, color], i) => {
    const x = 100 + i * 250;
    ctx.fillStyle = '#8a8a90';
    ctx.font = font(500, 24);
    ctx.fillText(label, x, 270);
    ctx.fillStyle = color;
    ctx.font = font(800, 64);
    ctx.fillText(value, x, 345);
  });
  if (best) {
    card(90, 390, W - 180, 90 + quote.length * 48, 28, '#f3f3f5');
    ctx.fillStyle = '#8a8a90';
    ctx.font = font(500, 22);
    ctx.fillText(`${best.agent} · ${(best.crimes || []).map(crimeName).join(' + ')}`, 120, 432);
    ctx.fillStyle = '#111113';
    ctx.font = font(500, 32);
    quote.forEach((l, i) => ctx.fillText(l, 120, 482 + i * 48));
  }
  ctx.fillStyle = '#8a8a90';
  ctx.font = font(500, 22);
  ctx.fillText(lang === 'zh' ? '只骂 AI，不骂人。· github.com/DomingoUnizar/FuckPilot' : 'Only roasts AIs. Never humans. · github.com/DomingoUnizar/FuckPilot', 100, H - 80);
  c.toBlob((blob) => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `fuckpilot-${Date.now()}.png`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  });
}

// ---------- slogans, toast, live updates ----------
function slogans() {
  return state?.brand?.slogans?.length ? state.brand.slogans : FALLBACK_SLOGANS;
}
function rotateSlogan() {
  const el = $('#slogan');
  const list = slogans();
  sloganIdx = (sloganIdx + 1) % list.length;
  el.classList.add('fade');
  setTimeout(() => { el.textContent = list[sloganIdx].en; el.title = list[sloganIdx].zh; el.classList.remove('fade'); }, 400);
}

let toastTimer;
function toast(text) {
  const el = $('#toast');
  el.textContent = text;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 4000);
}

async function refresh(flash) {
  try { state = await api('/api/state'); } catch { return; }
  render({ flash });
}

function listen() {
  if (!LIVE || !window.EventSource) return;
  const es = new EventSource(`/api/events?token=${encodeURIComponent(TOKEN)}`);
  es.addEventListener('record', async (e) => {
    let rec = null;
    try { rec = JSON.parse(e.data); } catch {}
    const roast = rec?.verdict === 'roast';
    if (roast) preview = null;
    await refresh(roast);
    if (roast) toast(t('toast', { a: agentLabel(rec) }));
  });
  es.addEventListener('config', () => refresh(false));
  es.addEventListener('tts', (e) => {
    let ev = null;
    try { ev = JSON.parse(e.data); } catch {}
    handleTtsEvent(ev);
  });
}

// ---------- static controls ----------
$('#master').addEventListener('click', () => state && save({ enabled: !state.config.enabled }));
$('#fire').addEventListener('input', (e) => paintFire(Number(e.target.value)));
$('#fire').addEventListener('change', (e) => { preview = null; save({ fireLevel: Number(e.target.value) }); });
$('#anger-mode').addEventListener('click', () => state && save({ angerMode: state.config.angerMode === 'progressive' ? 'fixed' : 'progressive' }));
$('#anger-reset').addEventListener('click', async () => {
  if (!LIVE || !state) return;
  const btn = $('#anger-reset');
  btn.disabled = true;
  try {
    await api('/api/anger/reset', {});
    angerSim = null;
    toast(t('angerResetOk'));
    await load();
  } finally {
    btn.disabled = false;
  }
});
$('#anger-sim').addEventListener('input', (e) => {
  angerSim = Number(e.target.value);
  updateAngerMeter();
});
$('#anger-sim-live').addEventListener('click', () => {
  angerSim = null;
  updateAngerMeter();
});
$('#report-date').addEventListener('change', async (e) => {
  const date = e.target.value;
  reportDate = date;
  const todayStr = state?.dailyReport?.date || localDateStr(state?.now);
  if (!LIVE || date === todayStr) {
    reportCache = null;
    renderReport();
    return;
  }
  try {
    reportCache = await api(`/api/report?date=${encodeURIComponent(date)}`);
    renderReport();
  } catch {}
});
$('#report-save').addEventListener('click', () => state && saveReportImage());
$('#report-copy').addEventListener('click', () => state && copyReportImage());
$('#pet-enabled').addEventListener('click', () => state && savePetPatch({ desktopPet: !(state.config?.desktopPet === true) }));
$('#pet-click-through').addEventListener('click', () => state && savePetPatch({ desktopPetClickThrough: !(state.config?.desktopPetClickThrough !== false) }));
$('#pet-reset-pos').addEventListener('click', async () => {
  if (!DESKTOP || !desktop?.resetPetPosition) return;
  await desktop.resetPetPosition();
  toast(t('petResetPosOk'));
  await load();
});
$('#pet-open-preview').addEventListener('click', (e) => {
  if (DESKTOP && desktop?.openPetPreview) {
    e.preventDefault();
    desktop.openPetPreview();
  }
});
$('#tts-enabled').addEventListener('click', () => state && saveTtsPatch({ enabled: !ttsConfig().enabled }));
$('#tts-engine').addEventListener('change', (e) => {
  if (!state) return;
  const eng = e.target.value;
  $('#tts-custom-fields').hidden = eng !== 'custom';
  saveTtsPatch({ engine: eng });
});
$('#tts-voice').addEventListener('change', (e) => state && saveTtsPatch({ voice: e.target.value }));
$('#tts-rate').addEventListener('input', (e) => paintTtsSliders(Number(e.target.value), Number($('#tts-volume').value)));
$('#tts-rate').addEventListener('change', (e) => state && saveTtsPatch({ rate: Number(e.target.value) }));
$('#tts-volume').addEventListener('input', (e) => paintTtsSliders(Number($('#tts-rate').value), Number(e.target.value)));
$('#tts-volume').addEventListener('change', (e) => state && saveTtsPatch({ volume: Number(e.target.value) }));
$('#tts-min-severity').addEventListener('change', (e) => state && saveTtsPatch({ minSeverity: Number(e.target.value) }));
$('#tts-sfw-bleep').addEventListener('click', () => state && saveTtsPatch({ sfwBleep: !ttsConfig().sfwBleep }));
$('#tts-quiet-enabled').addEventListener('click', () => state && saveTtsPatch({ quietHours: { enabled: !ttsConfig().quietHours?.enabled } }));
$('#tts-quiet-start').addEventListener('change', (e) => state && saveTtsPatch({ quietHours: { start: e.target.value } }));
$('#tts-quiet-end').addEventListener('change', (e) => state && saveTtsPatch({ quietHours: { end: e.target.value } }));
$('#tts-endpoint').addEventListener('change', (e) => state && saveTtsPatch({ endpoint: e.target.value.trim() }));
$('#tts-model').addEventListener('change', (e) => state && saveTtsPatch({ model: e.target.value.trim() || 'tts-1' }));
$('#tts-key-save').addEventListener('click', async () => {
  if (!LIVE || !state) return;
  const btn = $('#tts-key-save');
  btn.disabled = true;
  try {
    await api('/api/tts/key', { apiKey: $('#tts-api-key').value.trim() });
    $('#tts-api-key').value = '';
    toast(t('ttsKeySavedOk'));
    await load();
  } finally {
    btn.disabled = false;
  }
});
$('#tts-test').addEventListener('click', async () => {
  if (!LIVE || !state) return;
  const btn = $('#tts-test');
  btn.disabled = true;
  try {
    const cur = ttsConfig();
    const draft = {
      ...cur,
      engine: $('#tts-engine').value,
      voice: $('#tts-voice').value,
      rate: Number($('#tts-rate').value),
      volume: Number($('#tts-volume').value),
      sfwBleep: $('#tts-sfw-bleep').getAttribute('aria-checked') === 'true',
      endpoint: $('#tts-endpoint').value.trim(),
      model: $('#tts-model').value.trim() || 'tts-1',
    };
    const r = await api('/api/tts/test', { lang, tts: draft });
    if (!r?.ok) toast(t('ttsTestFailed', { e: r?.reason || 'error' }));
  } catch (err) {
    toast(t('ttsTestFailed', { e: err.message }));
  } finally {
    btn.disabled = false;
  }
});
$('#tts-stop').addEventListener('click', async () => {
  if (!LIVE || !state) return;
  try { window.speechSynthesis?.cancel?.(); } catch {}
  await api('/api/tts/stop', {});
  ttsSpeaking = false;
  renderTtsStatusPill();
  toast(t('ttsStoppedOk'));
});
$('#stubborn-enabled').addEventListener('click', () => state && save({ stubbornDetector: !(state.config?.stubbornDetector !== false) }));
$('#share-prev').addEventListener('click', () => {
  const list = shareCardsList();
  if (list.length <= 1) return;
  const { idx } = activeShareCard();
  selectedShareCardId = list[(idx - 1 + list.length) % list.length].id;
  renderShare();
});
$('#share-next').addEventListener('click', () => {
  const list = shareCardsList();
  if (list.length <= 1) return;
  const { idx } = activeShareCard();
  selectedShareCardId = list[(idx + 1) % list.length].id;
  renderShare();
});
$('#share-save').addEventListener('click', () => state && saveShareImage());
$('#share-copy-img').addEventListener('click', () => state && copyShareImage());
$('#share-copy-text').addEventListener('click', () => state && copyShareText());
$('#share-pin').addEventListener('click', async () => {
  if (!LIVE || !state) return;
  const { card } = activeShareCard();
  if (!card || card.isDemo || !card.id) return;
  const nextPinned = !card.pinned;
  const btn = $('#share-pin');
  btn.disabled = true;
  try {
    await api('/api/share-cards/pin', { recordId: card.id, pinned: nextPinned });
    card.pinned = nextPinned;
    if (selectedShareCardCache && selectedShareCardCache.id === card.id) selectedShareCardCache.pinned = nextPinned;
    if (shareFilter !== 'all') {
      const r = await api(`/api/share-cards?filter=${encodeURIComponent(shareFilter)}&limit=50`);
      shareFilteredCache = Array.isArray(r?.cards) ? r.cards : [];
    }
    toast(t(nextPinned ? 'sharePinOk' : 'shareUnpinOk'));
    await load();
  } finally {
    btn.disabled = false;
  }
});
$('#share-export-md').addEventListener('click', () => state && exportShareMarkdown());
for (const btn of document.querySelectorAll('[data-share-filter]')) {
  btn.addEventListener('click', async () => {
    shareFilter = btn.dataset.shareFilter;
    shareFilteredCache = null;
    if (LIVE && shareFilter !== 'all') {
      try {
        const r = await api(`/api/share-cards?filter=${encodeURIComponent(shareFilter)}&limit=50`);
        shareFilteredCache = Array.isArray(r?.cards) ? r.cards : [];
      } catch {
        shareFilteredCache = [];
      }
    }
    renderShare();
  });
}
for (const btn of document.querySelectorAll('[data-share-theme]')) {
  btn.addEventListener('click', () => {
    const theme = btn.dataset.shareTheme;
    shareThemeOverride = theme;
    renderShare();
    if (LIVE && state) save({ shareTheme: theme });
  });
}
$('#workshop-tab-curated').addEventListener('click', () => { workshopTab = 'curated'; renderWorkshop(); });
$('#workshop-tab-create').addEventListener('click', () => { workshopTab = 'create'; renderWorkshop(); });
$('#workshop-search').addEventListener('input', (e) => { workshopSearch = e.target.value; renderWorkshop(); });
$('#ws-rage').addEventListener('click', () => {
  const btn = $('#ws-rage');
  btn.setAttribute('aria-checked', String(btn.getAttribute('aria-checked') !== 'true'));
});
$('#workshop-import-btn').addEventListener('click', async () => {
  if (!LIVE) { toast(t('workshopReadOnly')); return; }
  const val = $('#workshop-import-input').value.trim();
  if (!val) { toast(t('workshopImportEmpty')); return; }
  const btn = $('#workshop-import-btn');
  btn.disabled = true;
  try {
    const payload = val.startsWith('fp-persona:') ? { code: val } : val.startsWith('{') ? { json: val } : { id: val };
    const r = await api('/api/workshop/install', payload);
    $('#workshop-import-input').value = '';
    workshopTab = 'curated';
    toast(t('workshopInstallOk', { name: pick(r.pack?.name) || r.pack?.id || '' }));
    await load();
  } catch (err) {
    toast(err.message);
  } finally {
    btn.disabled = false;
  }
});
$('#workshop-export-personal').addEventListener('click', async () => {
  if (!LIVE) { toast(t('workshopReadOnly')); return; }
  if (!state?.voiceProfile) { toast(t('workshopNoVoice')); return; }
  const btn = $('#workshop-export-personal');
  btn.disabled = true;
  try {
    const r = await api('/api/workshop/export?id=personal');
    workshopExportCode = r.shareCode || '';
    renderWorkshop();
  } catch (err) {
    toast(err.message);
  } finally {
    btn.disabled = false;
  }
});
$('#workshop-export-copy').addEventListener('click', async () => {
  if (!workshopExportCode) return;
  try {
    await navigator.clipboard.writeText(workshopExportCode);
    toast(t('workshopCodeCopied'));
  } catch {
    toast(t('workshopCodeFail'));
  }
});
$('#workshop-create-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  if (!LIVE) { toast(t('workshopReadOnly')); return; }
  const btn = $('#ws-create-submit');
  btn.disabled = true;
  try {
    const payload = {
      id: $('#ws-id').value.trim(),
      author: $('#ws-author').value.trim() || 'community',
      name: { zh: $('#ws-name-zh').value.trim(), en: $('#ws-name-en').value.trim() },
      tagline: { zh: $('#ws-tag-zh').value.trim(), en: $('#ws-tag-en').value.trim() },
      tags: splitListInput($('#ws-tags').value),
      style: $('#ws-style').value.trim(),
      catchphrases: splitListInput($('#ws-catchphrases').value),
      examples: String($('#ws-examples').value || '').split(/\r?\n/).map((s) => s.trim()).filter(Boolean),
      avoid: splitListInput($('#ws-avoid').value),
      rage: $('#ws-rage').getAttribute('aria-checked') === 'true',
    };
    const r = await api('/api/workshop/create', payload);
    workshopExportCode = r.shareCode || '';
    e.target.reset();
    $('#ws-rage').setAttribute('aria-checked', 'false');
    workshopTab = 'curated';
    toast(t('workshopCreateOk', { name: pick(r.pack?.name) || r.pack?.id || '' }));
    await load();
  } catch (err) {
    toast(err.message);
  } finally {
    btn.disabled = false;
  }
});
$('#setup').addEventListener('submit', submitKey);
$('#webhook-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  if (!LIVE || !state) { toast(t('ecoWhReadOnly')); return; }
  const errEl = $('#wh-err');
  errEl.textContent = '';
  const url = $('#wh-url').value.trim();
  const name = $('#wh-name').value.trim();
  const format = $('#wh-format').value;
  const minSeverity = Number($('#wh-severity').value) || 2;
  const btn = $('#wh-add');
  btn.disabled = true;
  try {
    const existing = Array.isArray(state.config?.webhooks) ? state.config.webhooks : [];
    const next = [...existing, { id: `wh_${Date.now().toString(36)}`, name, url, format, enabled: true, minSeverity }];
    await save({ webhooks: next });
    e.target.reset();
    toast(t('ecoWhAddedOk'));
  } catch (err) {
    errEl.textContent = err.message;
  } finally {
    btn.disabled = false;
  }
});
$('#backup-export').addEventListener('click', async () => {
  if (!LIVE) return;
  const btn = $('#backup-export');
  btn.disabled = true;
  try {
    const res = await fetch('/api/backup/export', { headers: { 'x-fuckpilot-token': TOKEN } });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const text = await res.text();
    const blob = new Blob([text], { type: 'application/json;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'fuckpilot-bundle.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    ecoBackupStatus = t('ecoBackupExportOk');
    toast(ecoBackupStatus);
    renderEcosystem();
  } catch (err) {
    ecoBackupStatus = t('ecoBackupFail', { e: err.message });
    toast(ecoBackupStatus);
    renderEcosystem();
  } finally {
    btn.disabled = false;
  }
});
$('#backup-import-file').addEventListener('change', (e) => {
  if (!LIVE) return;
  const file = e.target.files?.[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = async () => {
    try {
      const parsed = JSON.parse(String(reader.result || '{}'));
      const r = await api('/api/backup/import', { bundle: parsed, merge: true });
      ecoBackupStatus = t('ecoBackupImportOk', { p: r.personasInstalled?.length || 0, m: r.pinnedCount || 0 });
      toast(ecoBackupStatus);
      await load();
    } catch (err) {
      ecoBackupStatus = t('ecoBackupFail', { e: err.message });
      toast(ecoBackupStatus);
      renderEcosystem();
    } finally {
      e.target.value = '';
    }
  };
  reader.readAsText(file);
});
$('#eco-copy-api').addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(ecoApiSnippet());
    toast(t('ecoApiCopied'));
  } catch {
    toast(t('ecoApiCopyFail'));
  }
});
$('#eco-doctor-btn').addEventListener('click', async () => {
  if (!LIVE) return;
  ecoDoctorBusy = true;
  renderEcosystem();
  try {
    ecoDoctorReport = await api('/api/doctor');
  } catch (err) {
    toast(err.message);
  } finally {
    ecoDoctorBusy = false;
    renderEcosystem();
  }
});
$('#share').addEventListener('click', () => state && shareImage());
$('#sfw').addEventListener('click', () => { censor = !censor; localStorage.setItem('fp-censor', censor ? '1' : '0'); render(); });
$('#lang').addEventListener('click', () => { lang = lang === 'zh' ? 'en' : 'zh'; langPinned = true; render(); });
document.addEventListener('click', (e) => {
  const b = e.target.closest('.bleep');
  if (b && censor) { b.classList.toggle('shown'); e.preventDefault(); }
});

if (DESKTOP && desktop.onUpdateProgress) {
  desktop.onUpdateProgress((p) => {
    updateProgress = p;
    if (updateDownloading) renderDesktopApp();
  });
}

load().then(() => {
  $('#slogan').textContent = slogans()[0].en;
  $('#slogan').title = slogans()[0].zh;
  listen();
});
if (!matchMedia('(prefers-reduced-motion: reduce)').matches) setInterval(rotateSlogan, 6000);
setInterval(() => { if (state && LIVE && document.visibilityState === 'visible') refresh(false); }, 30000);

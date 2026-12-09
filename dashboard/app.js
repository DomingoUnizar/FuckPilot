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
    extSteps: '浏览器里的 ChatGPT、ChatGPT Work、Claude 也想骂？两下点击：', extOpen: '打开扩展页和扩展文件夹', extOpened: '已经打开了，照下面做：', ext1: '打开扩展页右上角的「开发者模式」', ext2: '把弹出的 extension 文件夹拖进扩展页（或点「加载已解压的扩展程序」选它）', ext3: '照常用 chatgpt.com 或 claude.ai',
    ammo: '弹药与阀门', keyRow: 'DeepSeek Key', keyMissing: '未设置', replace: '更换', calls: '今日调用', spend: '今日花费', tokens: 'Token 入 / 出', lastError: '最近报错',
    privacy: '隐私', privacyStandard: '标准：发截短、打码后的片段', privacyStrict: '严格：一行代码都不发', privacyHint: '只发给 DeepSeek：你的需求、智能体的操作摘要和回复（截短、打码）。不发：读到的文件内容、密钥、你的用户路径。想让某个项目完全不被看：在里面放一个空文件 .fuckpilot-off。',
    sentShow: '看最近一次发出去的原文', sentHide: '收起', sentNone: '还没发过任何东西。',
    advanced: '防失控阀门', advHint: '防重复、防无限互骂、防额度失控。', save: '保存', saved: '已保存',
    minSeverity: '最低开骂严重度 (1-5)', maxChase: '每轮最多追骂', cooldown: '会话冷却 (秒)', perHour: '每会话每小时上限', dailyCalls: '每日调用上限', dailyBudget: '每日预算 (USD)', judgeMode: '审查方式', everyTurn: '每轮都审', suspicious: '只审可疑的',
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
    extSteps: 'Roast ChatGPT, ChatGPT Work and Claude in the browser too? Two clicks:', extOpen: 'Open the extensions page and the folder', extOpened: 'Both are open now:', ext1: 'Switch on "Developer mode" (top right of the extensions page)', ext2: 'Drag the extension folder into the page (or click "Load unpacked" and pick it)', ext3: 'Use chatgpt.com or claude.ai as usual',
    ammo: 'Ammo & valves', keyRow: 'DeepSeek key', keyMissing: 'not set', replace: 'Replace', calls: 'Calls today', spend: 'Spend today', tokens: 'Tokens in / out', lastError: 'Last error',
    privacy: 'Privacy', privacyStandard: 'Standard: short, redacted snippets', privacyStrict: 'Strict: not a single line of code', privacyHint: 'Sent to DeepSeek, nothing else: your request, a summary of what the agent did, and its reply (cut short, secrets masked). Never sent: file contents it read, keys, your home path. Keep a project out entirely: put an empty .fuckpilot-off file in it.',
    sentShow: 'Show the last request, word for word', sentHide: 'Hide', sentNone: 'Nothing has been sent yet.',
    advanced: 'Runaway valves', advHint: 'No duplicates, no endless shouting matches, no exploding bills.', save: 'Save', saved: 'Saved',
    minSeverity: 'Min severity to roast (1-5)', maxChase: 'Max chase roasts per turn', cooldown: 'Session cooldown (s)', perHour: 'Per session per hour', dailyCalls: 'Daily call limit', dailyBudget: 'Daily budget (USD)', judgeMode: 'Judging', everyTurn: 'Every turn', suspicious: 'Suspicious only',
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
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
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
  renderBoard();
  renderLog();
  renderAgents();
  renderAmmo();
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
  for (const b of document.querySelectorAll('[data-persona]')) b.onclick = () => { preview = null; save({ persona: b.dataset.persona }); };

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
      const delivery = r.delivered === true ? t('deliveredVia', { v: r.deliveredVia || 'hook' }) : r.deliveredVia === 'queued' ? t('queued') : r.delivered === false ? t('failed', { e: r.deliveryError || '' }) : '—';
      return `<li class="${roast ? '' : 'pass-row'}"><details><summary>
          <span class="meta"><b>${esc(r.agentName || r.adapter)}</b><span>${esc(ago(r.ts))}</span>${tags}${r.chase ? `<span class="tag grey">#${r.chase}</span>` : ''}</span>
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
    `<label>${esc(t('judgeMode'))}<select name="judgeMode" ${ro ? 'disabled' : ''}><option value="every_turn" ${c.judgeMode === 'every_turn' ? 'selected' : ''}>${esc(t('everyTurn'))}</option><option value="suspicious" ${c.judgeMode === 'suspicious' ? 'selected' : ''}>${esc(t('suspicious'))}</option></select></label>`;
  const sv = $('#adv-save');
  sv.disabled = ro;
  sv.onclick = async () => {
    const patch = {};
    for (const el of document.querySelectorAll('#adv input, #adv select')) patch[el.name] = el.type === 'number' ? Number(el.value) : el.value;
    await save(patch);
    toast(t('saved'));
  };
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
}

// ---------- static controls ----------
$('#master').addEventListener('click', () => state && save({ enabled: !state.config.enabled }));
$('#fire').addEventListener('input', (e) => paintFire(Number(e.target.value)));
$('#fire').addEventListener('change', (e) => { preview = null; save({ fireLevel: Number(e.target.value) }); });
$('#setup').addEventListener('submit', submitKey);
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

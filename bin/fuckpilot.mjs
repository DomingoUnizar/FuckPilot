#!/usr/bin/env node
// FuckPilot CLI. `fuckpilot install` once, paste your DeepSeek key, then forget it exists.
import { fileURLToPath } from 'node:url';

const [, , cmd = 'help', ...rest] = process.argv;

if (cmd === 'hook') {
  // hot path: keep imports minimal
  const { runHook } = await import('../src/hooks.mjs');
  await runHook(rest[0]);
} else {
  await main(cmd, rest);
}

function flag(args, name) {
  return args.includes(`--${name}`);
}

function opt(args, name) {
  const i = args.indexOf(`--${name}`);
  if (i >= 0 && args[i + 1] && !args[i + 1].startsWith('--')) return args[i + 1];
  const eq = args.find((a) => a.startsWith(`--${name}=`));
  return eq ? eq.slice(name.length + 3) : null;
}

async function ask(question) {
  const readline = await import('node:readline/promises');
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  try {
    return (await rl.question(question)).trim();
  } finally {
    rl.close();
  }
}

async function main(cmd, args) {
  const installer = await import('../src/installer.mjs');
  const { loadConfig, saveConfig, getApiKey, saveApiKey, maskKey } = await import('../src/config.mjs');
  const { verifyKey } = await import('../src/deepseek.mjs');
  const { PERSONAS, LANGUAGES, FIRE_LEVELS } = await import('../src/catalog.mjs');

  switch (cmd) {
    case 'install': {
      console.log('🔥 FuckPilot — Let AI insult AI. 让 AI 去骂 AI。\n   安装中 / installing…\n');
      const keyArg = opt(args, 'key') || '';
      const adapters = opt(args, 'adapters');
      const summary = await installer.install({
        dev: flag(args, 'dev'),
        autostart: !flag(args, 'no-autostart'),
        start: !flag(args, 'no-start'),
        apiKey: '',
        adapters: adapters ? adapters.split(',').map((s) => s.trim()) : null,
        log: (m) => console.log('  · ' + m),
      });
      console.log('');
      for (const a of summary.adapters) {
        console.log(`  ${a.installed ? '✅' : a.error ? '❌' : '➖'} ${a.name.padEnd(12)} ${a.installed ? '已接管 wired' : a.error ? a.error : '未安装 not found'}`);
      }
      const path = await import('node:path');
      console.log('  🧩 ChatGPT / Claude 网页版：在 chrome://extensions 打开开发者模式，加载这个目录 / load unpacked:');
      console.log(`     ${path.join(summary.app, 'extension')}`);
      if (summary.daemon?.port) console.log(`\n  🛩️  驾驶舱 dashboard: http://127.0.0.1:${summary.daemon.port}/`);
      for (const n of summary.notes) console.log(`\n  ⚠️  ${n}`);

      let key = keyArg || getApiKey().key;
      const interactive = process.stdin.isTTY && !flag(args, 'no-key-prompt');
      if (!key && interactive) {
        // a DeepSeek key may already be on this machine (e.g. set up for Codex); offer it, never take it silently
        const { detectKeys, detectedKey } = await import('../src/config.mjs');
        for (const d of detectKeys()) {
          const yes = (await ask(`\n检测到已有的 DeepSeek Key：${d.source}（${d.masked}）。直接用它？Use it? [Y/n] `)).toLowerCase();
          if (yes === '' || yes === 'y' || yes === 'yes') { key = detectedKey(d.source); break; }
        }
        if (!key) {
          console.log('\n只差一步：DeepSeek API Key（https://platform.deepseek.com/api_keys）');
          key = await ask('粘贴你的 DeepSeek API Key，回车跳过 / paste your DeepSeek API key (Enter to skip): ');
        }
      }
      if (key) await setKey(key);
      if (!getApiKey().key) {
        const url = summary.daemon?.port ? `http://127.0.0.1:${summary.daemon.port}/` : '';
        console.log(`\n  🔑 还没有 API Key。在控制台粘贴一下就能开骂：${url || '`fuckpilot open`'}  ·  or run \`fuckpilot key\``);
        // first-run only: open the page where the key goes, so setup finishes in one place
        if (url && interactive && !flag(args, 'no-open')) openUrl(url);
      }
      console.log('\n🔥 搞定。去干活吧，骂人的事交给我。Done. Go build; the cussing is on me.');
      console.log('   浏览器里的 ChatGPT / Claude：运行 `fuckpilot extension` 加载扩展。');
      break;
    }
    case 'extension': {
      // the browser extension cannot be installed silently; open everything needed for the two clicks
      const path = await import('node:path');
      const fs = await import('node:fs');
      const dir = path.join(path.dirname(path.dirname(currentScript())), 'extension');
      console.log(`扩展目录 / extension folder:\n  ${dir}\n\n1. 在打开的扩展页打开「开发者模式」 / turn on Developer mode\n2. 点「加载已解压的扩展程序」，选上面的目录 / Load unpacked -> pick the folder above`);
      if (!fs.existsSync(path.join(dir, 'manifest.json'))) { console.log('❌ manifest.json not found; run `fuckpilot install` first'); break; }
      if (!flag(args, 'print')) {
        const { spawn } = await import('node:child_process');
        const quiet = { detached: true, stdio: 'ignore', windowsHide: true };
        if (process.platform === 'win32') {
          spawn('explorer.exe', [dir], quiet).unref();
          // chrome:// pages can only be opened by the browser itself
          const browsers = [
            path.join(process.env.ProgramFiles || 'C:\\Program Files', 'Google', 'Chrome', 'Application', 'chrome.exe'),
            path.join(process.env.LOCALAPPDATA || '', 'Google', 'Chrome', 'Application', 'chrome.exe'),
            path.join(process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
          ];
          const exe = browsers.find((b) => fs.existsSync(b));
          if (exe) spawn(exe, [/msedge/i.test(exe) ? 'edge://extensions' : 'chrome://extensions'], quiet).unref();
        } else if (process.platform === 'darwin') {
          spawn('open', [dir], quiet).unref();
          spawn('open', ['-a', 'Google Chrome', 'chrome://extensions'], quiet).unref();
        } else {
          spawn('xdg-open', [dir], quiet).unref();
        }
      }
      break;
    }
    case 'uninstall': {
      const r = await installer.uninstall({ purge: flag(args, 'purge') });
      for (const a of r.adapters) console.log(`  ${a.changed ? '🧹' : '➖'} ${a.id}${a.file ? `  ${a.file}` : ''}${a.error ? `  ${a.error}` : ''}`);
      console.log(r.purged ? '已彻底删除 ~/.fuckpilot。' : '钩子已拆除，数据保留在 ~/.fuckpilot（加 --purge 一起删）。');
      break;
    }
    case 'key':
    case 'setup': {
      const { detectKeys, detectedKey } = await import('../src/config.mjs');
      let key = args[0] && !args[0].startsWith('--') ? args[0] : '';
      if (!key && flag(args, 'detected')) {
        // adopt a DeepSeek key that is already in this machine's environment, e.g. the one set up for Codex
        const found = detectKeys();
        const source = opt(args, 'detected') || found[0]?.source;
        key = source ? detectedKey(source) : '';
        if (!key) { console.log('没找到可用的 DeepSeek Key 环境变量 / no DeepSeek key found in the environment'); process.exitCode = 1; break; }
        console.log(`  使用 ${source}`);
      }
      if (!key) key = await ask('DeepSeek API Key: ');
      await setKey(key);
      break;
    }
    case 'start': {
      const r = await installer.startDaemon(currentScript());
      console.log(r.port ? `🛩️  http://127.0.0.1:${r.port}/ (pid ${r.pid})` : `❌ ${r.error}`);
      break;
    }
    case 'stop': {
      const r = await installer.stopDaemon();
      console.log(r.stopped ? '已停止 stopped' : '没在运行 not running');
      break;
    }
    case 'restart': {
      await installer.stopDaemon();
      const r = await installer.startDaemon(currentScript());
      console.log(r.port ? `🛩️  http://127.0.0.1:${r.port}/ (pid ${r.pid})` : `❌ ${r.error}`);
      break;
    }
    case 'open': {
      let info = installer.daemonInfo();
      if (!info) info = await installer.startDaemon(currentScript());
      const url = `http://127.0.0.1:${info.port}/`;
      console.log(url);
      if (!flag(args, 'print')) await openUrl(url);
      break;
    }
    case 'daemon': {
      const { startServer } = await import('../src/daemon/server.mjs');
      await startServer({ quiet: flag(args, 'quiet') });
      break;
    }
    case 'status':
    case 'doctor': {
      const { adapterStatus } = await import('../src/adapters/index.mjs');
      const c = loadConfig();
      const k = getApiKey();
      const info = installer.daemonInfo();
      console.log(`FuckPilot ${c.enabled ? '🟢 开骂中 ON' : '⚪ 已暂停 OFF'}  火力 ${c.fireLevel}/5  人格 ${PERSONAS[c.persona].name.zh}  语言 ${c.language}`);
      console.log(`API Key: ${k.key ? `${maskKey(k.key)} (${k.source})` : '❌ 未设置 missing'}`);
      console.log(`Daemon : ${info ? `http://127.0.0.1:${info.port}/ (pid ${info.pid})` : '⚪ not running'}`);
      for (const a of adapterStatus()) {
        if (a.kind === 'browser') continue;
        console.log(`  ${a.installed ? '✅' : a.present ? '⚠️ ' : '➖'} ${a.name.padEnd(12)} ${a.installed ? '已接管' : a.present ? '检测到但未接管 (fuckpilot install)' : '未安装'}  ${a.configPath}`);
      }
      if (cmd === 'doctor' && k.key) {
        const v = await verifyKey({ apiKey: k.key, baseUrl: c.baseUrl, model: c.model });
        console.log(`DeepSeek ${c.model}: ${v.ok ? '✅ ok' : `❌ ${v.reason} ${v.error || ''}`}`);
      }
      break;
    }
    case 'stats': {
      const { readRecords, computeStats } = await import('../src/store.mjs');
      const s = computeStats(readRecords());
      console.log(`代骂 ${s.totals.delivered} 次 · 审查 ${s.totals.judged} 轮 · 替你打了 ${s.totals.charsSaved} 字（约 ${s.totals.minutesSaved} 分钟）`);
      s.leaderboard.slice(0, 5).forEach((b, i) => console.log(`  #${i + 1} ${b.agent}  挨骂 ${b.roasts} 次  欠骂率 ${Math.round(b.dumbRate * 100)}%`));
      if (s.best) console.log(`\n本期最佳骂句：\n${s.best.roast}`);
      break;
    }
    case 'on':
    case 'off':
      saveConfig({ enabled: cmd === 'on' });
      console.log(cmd === 'on' ? '🟢 开骂' : '⚪ 暂停');
      break;
    case 'fire': {
      const n = Number(args[0]);
      if (!FIRE_LEVELS[n]) { console.log('fuckpilot fire <1-5>'); break; }
      saveConfig({ fireLevel: n });
      console.log(`🔥 火力 ${n}/5 ${FIRE_LEVELS[n].name.zh}`);
      break;
    }
    case 'persona': {
      if (!PERSONAS[args[0]]) {
        for (const [id, p] of Object.entries(PERSONAS)) console.log(`  ${id.padEnd(20)} ${p.name.zh} — ${p.tagline.zh}`);
        break;
      }
      saveConfig({ persona: args[0] });
      console.log(`🎭 ${PERSONAS[args[0]].name.zh}`);
      break;
    }
    case 'lang': {
      if (!LANGUAGES[args[0]]) { console.log(Object.keys(LANGUAGES).join(' ')); break; }
      saveConfig({ language: args[0] });
      console.log(`🌐 ${LANGUAGES[args[0]].name.zh}`);
      break;
    }
    case 'export': {
      const path = await import('node:path');
      const { exportSnapshot } = await import('../src/daemon/server.mjs');
      const out = path.resolve(args.find((a) => !a.startsWith('--')) || 'fuckpilot-snapshot');
      const r = exportSnapshot(out, { redact: flag(args, 'redact') });
      console.log(`📦 ${r.records} 条记录 → ${r.dir}${flag(args, 'redact') ? '（已脱敏 redacted）' : ''}`);
      break;
    }
    case 'roast-now': {
      const { roastNow } = await import('../src/daemon/server.mjs');
      const r = await roastNow();
      console.log(r.ok ? `🔥 ${r.delivery === 'sent' ? '已送达' : '已装填，下一次智能体动作时送达'} → ${r.target}\n\n${r.message}` : `➖ ${r.reason}`);
      break;
    }
    case 'version':
    case '--version':
    case '-v': {
      const fs = await import('node:fs');
      console.log(JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version);
      break;
    }
    default:
      console.log(`FuckPilot — Automate everything. Even your rage. 自动化一切，包括你的愤怒。
用户负责提需求，智能体负责干活，FuckPilot 负责骂智能体。

  fuckpilot install            接管本机所有 AI 智能体并启动 / wire every agent, start
  fuckpilot key [sk-…]         设置 DeepSeek API Key
  fuckpilot status | doctor    看状态 / health check
  fuckpilot open               打开驾驶舱 / open the dashboard
  fuckpilot fire <1-5>         火力等级
  fuckpilot persona [id]       人格
  fuckpilot lang <code>        骂人语言 (auto, zh-CN, en, ja, …)
  fuckpilot on | off           开骂 / 暂停
  fuckpilot roast-now          立刻代骂最近的智能体（快捷键 Ctrl+Alt+Shift+F 同款）
  fuckpilot export <dir>       导出只读驾驶舱快照（--redact 脱敏后可分享）
  fuckpilot stats              受气统计
  fuckpilot uninstall [--purge]`);
  }

  async function setKey(key) {
    const c = loadConfig();
    process.stdout.write('  验钥匙中 checking key… ');
    const v = await verifyKey({ apiKey: key, baseUrl: c.baseUrl, model: c.model });
    if (!v.ok) {
      console.log(`❌ ${v.reason}${v.status ? ` (HTTP ${v.status})` : ''}`);
      process.exitCode = 1;
      return;
    }
    saveApiKey(key);
    console.log(`✅ ${maskKey(key)} — 弹药已上膛 loaded`);
  }

  function currentScript() {
    return loadConfig().installedScript || fileURLToPath(import.meta.url);
  }

  async function openUrl(url) {
    // only ever a loopback dashboard URL built by us; no shell interpretation on Windows
    const { spawn } = await import('node:child_process');
    const quiet = { detached: true, stdio: 'ignore', windowsHide: true };
    if (process.platform === 'win32') spawn('rundll32.exe', ['url.dll,FileProtocolHandler', url], quiet).unref();
    else spawn(process.platform === 'darwin' ? 'open' : 'xdg-open', [url], quiet).unref();
  }
}

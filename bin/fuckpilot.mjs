#!/usr/bin/env node
// FuckPilot CLI. Install once, give it a DeepSeek key once, then forget it exists: it starts at login,
// brings itself back if it dies, and never asks you to copy or paste anything again.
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

const yes = (a, dflt) => (a === '' ? dflt : /^(y|yes|是|好|要)$/i.test(a));

async function main(cmd, args) {
  const installer = await import('../src/installer.mjs');
  const { loadConfig, saveConfig, getApiKey, saveApiKey, maskKey } = await import('../src/config.mjs');
  const { verifyKey } = await import('../src/deepseek.mjs');
  const { LANGUAGES, FIRE_LEVELS, allPersonas, resolvePersona } = await import('../src/catalog.mjs');
  const { systemLanguage } = await import('../src/lang.mjs');
  const zh = systemLanguage() === 'zh';
  const say = (z, e) => (zh ? z : e);
  const loc = (o) => (o ? (zh ? o.zh : o.en) || o.zh || o.en : '');

  switch (cmd) {
    case 'install': {
      console.log(say('🔥 FuckPilot — 让 AI 去骂 AI。\n   安装中…\n', '🔥 FuckPilot — Let AI insult AI.\n   Installing…\n'));
      const keyArg = opt(args, 'key') || '';
      const adapters = opt(args, 'adapters');
      const firstInstall = !loadConfig().installedAt;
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
        const state = a.installed ? say('已接管', 'wired') : a.error ? a.error : say('没装', 'not found');
        console.log(`  ${a.installed ? '✅' : a.error ? '❌' : '➖'} ${a.name.padEnd(12)} ${state}`);
      }
      const url = summary.daemon?.port ? `http://127.0.0.1:${summary.daemon.port}/` : '';
      if (url) console.log(`\n  🛩️  ${say('驾驶舱', 'Dashboard')}: ${url}`);
      for (const n of summary.notes) console.log(`\n  ⚠️  ${n}`);

      const interactive = process.stdin.isTTY && !flag(args, 'no-key-prompt');
      let key = keyArg || getApiKey().key;
      if (!key && interactive) {
        // a DeepSeek key may already be on this machine (e.g. set up for Codex); offer it, never take it silently
        const { detectKeys, detectedKey } = await import('../src/config.mjs');
        for (const d of detectKeys()) {
          if (yes((await ask(say(`\n这台电脑上已经有一把 DeepSeek Key：${d.source}（${d.masked}）。就用它？[Y/n] `, `\nFound a DeepSeek key on this machine: ${d.source} (${d.masked}). Use it? [Y/n] `))).toLowerCase(), true)) {
            key = detectedKey(d.source);
            break;
          }
        }
        if (!key) {
          console.log(say('\n只差一步：一把 DeepSeek API Key。', '\nOne last thing: a DeepSeek API key.'));
          key = await ask(say('粘贴 Key 回车；直接回车，我帮你打开 DeepSeek 拿 Key 的网页：', 'Paste it and press Enter, or just press Enter and I will open the page where you get one: '));
          if (!key) {
            await openUrl('https://platform.deepseek.com/api_keys');
            key = await ask(say('拿到了就粘贴到这里（回车跳过，之后在驾驶舱里填也行）：', 'Paste the key here (Enter to skip; you can also do it in the dashboard): '));
          }
        }
      }
      if (key) await setKey(key);

      if (interactive && !flag(args, 'no-extension-prompt')) {
        const want = yes((await ask(say('\n也在浏览器里骂 ChatGPT / Claude 网页版吗？[y/N] ', '\nRoast ChatGPT / Claude in the browser too? [y/N] '))).toLowerCase(), false);
        if (want) extensionHelp(installer.openExtensionSetup());
      }

      if (!getApiKey().key) {
        console.log(say(`\n  🔑 还没有 API Key。在驾驶舱里粘贴一下就能开骂：${url || 'fuckpilot open'}`, `\n  🔑 No API key yet. Paste one in the dashboard and the roasting starts: ${url || 'fuckpilot open'}`));
        if (url && interactive && !flag(args, 'no-open')) await openUrl(url);
      } else if (firstInstall && url && interactive && !flag(args, 'no-open')) {
        await openUrl(url);
      }
      console.log(say(
        '\n🔥 搞定。从现在起全自动：开机自己启动，挂了自己爬起来，更新也不用重新授权。\n   去干活吧，骂人的事交给我。',
        '\n🔥 Done. From now on it runs by itself: starts at login, gets back up if it dies, updates keep every approval.\n   Go build; the cussing is on me.'
      ));
      break;
    }
    case 'extension': {
      // the browser extension cannot be installed silently; open everything needed for the two clicks
      const r = flag(args, 'print') ? installer.openExtensionSetup({ dryRun: true }) : installer.openExtensionSetup();
      if (!r.ok) { console.log(say('❌ 没找到扩展文件，先运行 fuckpilot install', '❌ Extension files not found; run fuckpilot install first')); process.exitCode = 1; break; }
      extensionHelp(r);
      break;
    }
    case 'uninstall': {
      const r = await installer.uninstall({ purge: flag(args, 'purge'), desktop: flag(args, 'desktop') });
      for (const a of r.adapters) console.log(`  ${a.changed ? '🧹' : '➖'} ${a.id}${a.file ? `  ${a.file}` : ''}${a.error ? `  ${a.error}` : ''}`);
      console.log(r.purged ? say('已彻底删除 ~/.fuckpilot。', 'Removed ~/.fuckpilot completely.') : say('钩子已拆除，数据保留在 ~/.fuckpilot（加 --purge 一起删）。', 'Hooks removed. Your data stays in ~/.fuckpilot (add --purge to delete it).'));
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
        if (!key) { console.log(say('没找到可用的 DeepSeek Key 环境变量', 'No DeepSeek key found in the environment')); process.exitCode = 1; break; }
        console.log(`  ${say('使用', 'using')} ${source}`);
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
      const r = await installer.stopDaemon({ forGood: true });
      console.log(r.stopped ? say('已停止。运行 fuckpilot start 再开。', 'Stopped. Run fuckpilot start to bring it back.') : say('没在运行', 'Not running'));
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
    case 'status': {
      const { adapterStatus } = await import('../src/adapters/index.mjs');
      const c = loadConfig();
      const k = getApiKey();
      const info = installer.daemonInfo();
      console.log(`FuckPilot ${c.enabled ? say('🟢 开骂中', '🟢 roasting') : say('⚪ 已暂停', '⚪ paused')}  ${say('火力', 'fire')} ${c.fireLevel}/5  ${say('人格', 'persona')} ${loc(resolvePersona(c.persona).name)}  ${say('语言', 'language')} ${c.language}  ${say('隐私', 'privacy')} ${c.privacy}  ${say('审查', 'judge')} ${c.judgeMode}`);
      console.log(`API Key: ${k.key ? `${maskKey(k.key)} (${k.source})` : say('❌ 未设置', '❌ missing')}`);
      console.log(`Daemon : ${info ? `http://127.0.0.1:${info.port}/ (pid ${info.pid})` : '⚪ not running'}`);
      for (const a of adapterStatus()) {
        if (a.kind === 'browser') continue;
        console.log(`  ${a.installed ? '✅' : a.present ? '⚠️ ' : '➖'} ${a.name.padEnd(12)} ${a.installed ? say('已接管', 'wired') : a.present ? say('检测到但未接管 (fuckpilot install)', 'found, not wired (fuckpilot install)') : say('未安装', 'not installed')}  ${a.configPath}`);
      }
      break;
    }
    case 'doctor': {
      const { runDoctor } = await import('../src/doctor.mjs');
      const jsonOut = flag(args, 'json');
      const report = await runDoctor({ verifyRemote: !jsonOut && Boolean(getApiKey().key) });
      if (jsonOut) {
        console.log(JSON.stringify(report, null, 2));
        if (!report.ok) process.exitCode = 1;
        break;
      }
      const c = loadConfig();
      const k = getApiKey();
      console.log(`FuckPilot v${report.version}  Node ${report.nodeVersion}  Config v${report.configVersion ?? 'invalid'}`);
      console.log(`${c.enabled ? say('🟢 开骂中', '🟢 roasting') : say('⚪ 已暂停', '⚪ paused')}  ${say('火力', 'fire')} ${c.fireLevel}/5  ${say('人格', 'persona')} ${loc(resolvePersona(c.persona).name)}  ${say('语言', 'language')} ${c.language}  ${say('隐私', 'privacy')} ${c.privacy}`);
      console.log(`API Key: ${k.key ? `${maskKey(k.key)} (${k.source})` : say('❌ 未设置', '❌ missing')}`);
      console.log(`Daemon : ${report.daemon.running ? `http://127.0.0.1:${report.daemon.port}/ (pid ${report.daemon.pid})` : '⚪ not running'}`);
      console.log(`Runtime: ${report.bundledRuntime.present ? report.bundledRuntime.path : say('system node', 'system node')}`);
      console.log(`TTS    : ${report.tts?.available ? `${report.tts.backend} (${report.tts.enabled ? 'on' : 'off'})` : say('无系统语音后端', 'no system TTS')}`);
      console.log(`Workshop: ${report.workshop?.installedCount ?? 0} ${say('个已安装人格包', 'installed pack(s)')}  ·  Webhooks: ${report.webhooks?.enabled ?? 0}/${report.webhooks?.total ?? 0}  ·  Redaction: ${report.redactionSelfTest?.ok ? '✅' : '❌'}`);
      for (const a of report.adapters) {
        if (a.kind === 'browser') continue;
        const badge = a.installed ? (a.valid === false ? '❌' : '✅') : a.present ? '⚠️ ' : '➖';
        const state = a.installed
          ? (a.valid === false ? say('Hook 异常', 'invalid hook') : say('已接管', 'wired'))
          : a.present
            ? say('检测到但未接管 (fuckpilot install)', 'found, not wired (fuckpilot install)')
            : say('未安装', 'not installed');
        console.log(`  ${badge} ${a.name.padEnd(12)} ${state}  ${a.configPath}`);
      }
      for (const issue of report.issues) {
        if (issue.severity === 'error') console.log(`  ❌ [${issue.code}] ${issue.message}`);
      }
      if (!report.ok) process.exitCode = 1;
      break;
    }
    case 'stats': {
      const { readRecords, computeStats } = await import('../src/store.mjs');
      const s = computeStats(readRecords());
      console.log(say(`代骂 ${s.totals.delivered} 次 · 判了 ${s.totals.judged} 轮 · 替你打了 ${s.totals.charsSaved} 字（约 ${s.totals.minutesSaved} 分钟）`, `${s.totals.delivered} roasts sent · ${s.totals.judged} turns judged · ${s.totals.charsSaved} characters typed for you (~${s.totals.minutesSaved} min)`));
      s.leaderboard.slice(0, 5).forEach((b, i) => console.log(`  #${i + 1} ${b.agent}  ${say('挨骂', 'roasted')} ${b.roasts}  ${say('欠骂率', 'dumb rate')} ${Math.round(b.dumbRate * 100)}%`));
      if (s.best) console.log(`\n${say('本期最佳骂句', 'Best roast so far')}:\n${s.best.roast}`);
      break;
    }
    case 'anger': {
      const sub = args[0] || 'status';
      const { readState, updateState } = await import('../src/store.mjs');
      const { currentAngerSummary, PATIENCE_PROFILES } = await import('../src/anger.mjs');
      const { loadVoiceProfile } = await import('../src/voice.mjs');
      if (sub === 'on') {
        saveConfig({ angerMode: 'progressive' });
        console.log(say('🌡️ 渐进愤怒模式已开启（火力随连续受气递增，冷却后自动消气）', '🌡️ Progressive anger mode ON (fire escalates with frustration and cools over time)'));
      } else if (sub === 'off') {
        saveConfig({ angerMode: 'fixed' });
        console.log(say('🔥 已切回固定火力模式', '🔥 Switched back to fixed fire mode'));
      } else if (sub === 'reset') {
        const now = Date.now();
        updateState((state) => {
          for (const s of Object.values(state.sessions || {})) {
            if (s && typeof s === 'object') {
              s.anger = 0;
              s.angerUpdatedAt = now;
            }
          }
        });
        console.log(say('🧊 所有会话愤怒值已清零', '🧊 Anger reset to 0% for all sessions'));
      } else if (sub === 'status') {
        const c = loadConfig();
        const vp = loadVoiceProfile();
        const patience = vp?.patience || 'normal';
        const summary = currentAngerSummary(readState(), { patience, ceiling: c.fireLevel });
        console.log(
          `${say('模式', 'Mode')}: ${c.angerMode}  ·  ${say('当前愤怒值', 'Anger')}: ${summary.level}% (${loc(summary.stage.label)})  ·  ${say('有效火力', 'Fire')}: ${summary.fireLevel}/${c.fireLevel}  ·  ${say('脾气', 'Patience')}: ${loc(PATIENCE_PROFILES[patience])}`
        );
        for (const s of summary.sessions.slice(0, 5)) {
          console.log(`  · ${(s.agentName || s.adapter || s.key).padEnd(18)} ${s.level}%`);
        }
      } else {
        console.log('fuckpilot anger [on|off|reset|status]');
        process.exitCode = 1;
      }
      break;
    }
    case 'stubborn': {
      const sub = args[0] || 'status';
      const { readRecords } = await import('../src/store.mjs');
      const { STUBBORN_PATTERNS, stubbornStats } = await import('../src/stubborn.mjs');
      if (sub === 'on') {
        saveConfig({ stubbornDetector: true });
        console.log(say('🛡️ 嘴硬识别已开启（结合实际改动与验证上下文，不误杀）', '🛡️ Stubbornness detector ON (context-verified against edits and tests)'));
      } else if (sub === 'off') {
        saveConfig({ stubbornDetector: false });
        console.log(say('⚪ 嘴硬识别已关闭', '⚪ Stubbornness detector OFF'));
      } else if (sub === 'status') {
        const c = loadConfig();
        const stats = stubbornStats(readRecords());
        console.log(
          `${say('嘴硬识别', 'Stubbornness detector')}: ${c.stubbornDetector !== false ? say('🟢 已开启', '🟢 ON') : say('⚪ 已关闭', '⚪ OFF')}  ·  ${say('累计命中', 'Total hits')}: ${stats.totalHits}`
        );
        for (const p of STUBBORN_PATTERNS) {
          const hits = stats.byPattern[p.id] || 0;
          console.log(`  · ${p.id.padEnd(20)} ${loc(p.name)}  (${hits})`);
        }
      } else {
        console.log('fuckpilot stubborn [on|off|status]');
        process.exitCode = 1;
      }
      break;
    }
    case 'voice': {
      const sub = args[0] || 'status';
      const {
        loadVoiceProfile,
        deleteVoiceProfile,
        parseImportedRants,
        scanLocalRantCandidates,
        learnVoiceProfile,
        formatVoicePromptSection,
        resetVoiceEvolution,
        TRIGGER_LABELS,
      } = await import('../src/voice.mjs');
      const { PATIENCE_PROFILES } = await import('../src/anger.mjs');
      if (sub === 'status') {
        const p = loadVoiceProfile();
        if (!p) {
          console.log(say('还没有个人嘴替档案。用 `fuckpilot voice import <file>` 或 `fuckpilot voice scan` 建立。', 'No personal voice profile yet. Run `fuckpilot voice import <file>` or `fuckpilot voice scan`.'));
          break;
        }
        console.log(`🎙️ ${say('个人嘴替档案', 'Personal Voice Profile')} (${p.source}, ${p.sampleCount} ${say('条样本', 'samples')})`);
        console.log(`  ${say('脾气', 'Patience')}: ${loc(PATIENCE_PROFILES[p.patience])}`);
        if (p.tone) console.log(`  ${say('口吻', 'Tone')}: ${p.tone}`);
        if (p.catchphrases?.length) console.log(`  ${say('口头禅', 'Catchphrases')}: ${p.catchphrases.join('、')}`);
        if (p.habits?.length) console.log(`  ${say('习惯', 'Habits')}: ${p.habits.join('；')}`);
        if (p.avoid?.length) console.log(`  ${say('避开', 'Avoid')}: ${p.avoid.join('；')}`);
      } else if (sub === 'import') {
        const fs = await import('node:fs');
        const path = await import('node:path');
        const file = args[1] && !args[1].startsWith('--') ? args[1] : '';
        if (!file) {
          console.log('fuckpilot voice import <file>');
          process.exitCode = 1;
          break;
        }
        let raw;
        try {
          raw = fs.readFileSync(path.resolve(file), 'utf8');
        } catch (err) {
          console.log(`❌ ${err.message}`);
          process.exitCode = 1;
          break;
        }
        const samples = parseImportedRants(raw);
        if (!samples.length) {
          console.log(say('❌ 没从文件里提取到可用的用户吐槽样本。', '❌ No usable rant samples found in that file.'));
          process.exitCode = 1;
          break;
        }
        const { profile, usedLLM } = await learnVoiceProfile({
          samples,
          config: loadConfig(),
          apiKey: getApiKey().key,
          useLLM: !flag(args, 'no-llm'),
        });
        saveConfig({ persona: 'personal' });
        console.log(say(
          `✅ 已学习 ${profile.sampleCount} 条样本并启用「个人嘴替」（${usedLLM ? 'DeepSeek 提炼' : '本地启发式'}）`,
          `✅ Learned from ${profile.sampleCount} samples and activated My Voice (${usedLLM ? 'DeepSeek' : 'local heuristic'})`
        ));
        if (profile.catchphrases?.length) console.log(`  ${say('口头禅', 'Catchphrases')}: ${profile.catchphrases.join('、')}`);
      } else if (sub === 'scan') {
        const candidates = scanLocalRantCandidates();
        if (!candidates.length) {
          console.log(say('本地对话记录里没扫到明显的骂人/催促发言。', 'No frustrated prompts found in local agent transcripts.'));
          break;
        }
        console.log(say(`扫到 ${candidates.length} 条疑似吐槽发言：`, `Found ${candidates.length} candidate rant prompts:`));
        candidates.forEach((c, i) => console.log(`  ${String(i + 1).padStart(2)}. [${c.source}] ${c.text}`));
      } else if (sub === 'clear') {
        const { DEFAULT_PERSONA } = await import('../src/catalog.mjs');
        deleteVoiceProfile();
        if (loadConfig().persona === 'personal') saveConfig({ persona: DEFAULT_PERSONA });
        console.log(say('🧹 个人嘴替档案已清除。', '🧹 Personal voice profile cleared.'));
      } else if (sub === 'evolve') {
        const evoSub = args[1] || 'status';
        if (evoSub === 'on') {
          saveConfig({ voiceEvolution: true });
          console.log(say('🧬 个人嘴替持续进化已开启（本地静默学习吐槽风格与触发点）', '🧬 Personal voice evolution ON (learns rant style and triggers locally)'));
        } else if (evoSub === 'off') {
          saveConfig({ voiceEvolution: false });
          console.log(say('⚪ 个人嘴替持续进化已关闭', '⚪ Personal voice evolution OFF'));
        } else if (evoSub === 'reset') {
          const { DEFAULT_PERSONA } = await import('../src/catalog.mjs');
          const res = resetVoiceEvolution();
          if (!loadVoiceProfile() && loadConfig().persona === 'personal') saveConfig({ persona: DEFAULT_PERSONA });
          if (res.reset) {
            console.log(res.deleted
              ? say('🧹 进化学习档案已重置并清除。', '🧹 Evolved voice profile reset and cleared.')
              : say('🧹 进化学习记录已重置（保留已导入样本）。', '🧹 Voice evolution stats reset (imported samples preserved).'));
          } else {
            console.log(say('还没有进化学习记录可重置。', 'No voice evolution data to reset.'));
          }
        } else if (evoSub === 'status') {
          const c = loadConfig();
          const p = loadVoiceProfile();
          const evo = p?.evolution;
          console.log(
            `${say('持续进化', 'Voice Evolution')}: ${c.voiceEvolution === true ? say('🟢 已开启', '🟢 ON') : say('⚪ 已关闭', '⚪ OFF')}` +
            (evo ? `  ·  Lv.${evo.stage} (${say('观察', 'observed')} ${evo.observedPrompts} / ${say('吐槽', 'rants')} ${evo.observedRants})` : '')
          );
          if (!evo || evo.observedPrompts === 0) {
            console.log(say('  暂无学习数据。运行 `fuckpilot voice evolve on` 开启本地学习。', '  No evolution data yet. Run `fuckpilot voice evolve on` to start learning locally.'));
          } else {
            const swears = Object.entries(evo.swears || {}).slice(0, 6).map(([k, n]) => `${k}(${n})`);
            const catches = Object.entries(evo.catchphrases || {}).slice(0, 6).map(([k, n]) => `${k}(${n})`);
            const triggers = Object.entries(evo.triggers || {}).slice(0, 6).map(([k, n]) => `${loc(TRIGGER_LABELS[k]) || k}(${n})`);
            console.log(`  ${say('常用狠词', 'Swears')}: ${swears.length ? swears.join('、') : '-'}`);
            console.log(`  ${say('口头禅', 'Catchphrases')}: ${catches.length ? catches.join('、') : '-'}`);
            console.log(`  ${say('高敏触发点', 'Triggers')}: ${triggers.length ? triggers.join('、') : '-'}`);
            console.log(`  ${say('篇幅风格', 'Length style')}: ${evo.lengthStats?.style || 'short'} (${say('均长', 'avg')} ${evo.lengthStats?.avgChars || 0})`);
            const agents = Object.entries(evo.agentTolerance || {});
            if (agents.length) {
              console.log(`  ${say('各智能体耐受度', 'Per-agent tolerance')}:`);
              for (const [ag, tol] of agents) {
                console.log(`    · ${ag}: ${loc(PATIENCE_PROFILES[tol.patience]) || tol.patience} (${say('轮次', 'turns')} ${tol.turns}, ${say('吐槽', 'rants')} ${tol.rants}, ${say('弃用', 'abandons')} ${tol.abandons})`);
              }
            } else {
              console.log(`  ${say('各智能体耐受度', 'Per-agent tolerance')}: -`);
            }
            console.log(
              `  ${say('弃用临界点', 'Abandonment threshold')}: ` +
              (evo.abandonment?.events > 0
                ? say(`平均 ${evo.abandonment.avgTurnsBeforeQuit} 轮放弃（共 ${evo.abandonment.events} 次）`, `avg ${evo.abandonment.avgTurnsBeforeQuit} turns before quit (${evo.abandonment.events} events)`)
                : say('暂无弃用记录', 'none yet'))
            );
          }
        } else {
          console.log('fuckpilot voice evolve [on|off|status|reset]');
          process.exitCode = 1;
        }
      } else if (sub === 'preview') {
        const p = loadVoiceProfile();
        const section = formatVoicePromptSection(p);
        if (!section) {
          console.log(say('还没有个人嘴替档案。用 `fuckpilot voice import <file>` 建立或开启 `fuckpilot voice evolve on`。', 'No personal voice profile yet. Run `fuckpilot voice import <file>` or enable `fuckpilot voice evolve on`.'));
        } else {
          console.log(section);
        }
      } else {
        console.log('fuckpilot voice [status|import <file>|scan|clear|evolve [on|off|status|reset]|preview]');
        process.exitCode = 1;
      }
      break;
    }
    case 'report': {
      const { readRecords, computeDailyReport } = await import('../src/store.mjs');
      const { crimeName } = await import('../src/lang.mjs');
      const dateArg = opt(args, 'date');
      if (dateArg) {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(dateArg)) {
          console.log(say('❌ 日期格式必须是 YYYY-MM-DD', '❌ Date must be YYYY-MM-DD'));
          process.exitCode = 1;
          break;
        }
        const [y, m, d] = dateArg.split('-').map(Number);
        const dt = new Date(Date.UTC(y, m - 1, d));
        if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) {
          console.log(say('❌ 无效日期', '❌ Invalid date'));
          process.exitCode = 1;
          break;
        }
      }
      const r = computeDailyReport(readRecords(), dateArg ? { date: dateArg } : {});
      console.log(`📊 ${say('每日受气报告', 'Daily Rage Report')} (${r.date})`);
      console.log(say(
        `  挨骂 ${r.roasts} 次（送达 ${r.delivered}） · 放过 ${r.passes} 轮 · 共判 ${r.judged} 轮 · 省了 ${r.charsSaved} 字（约 ${r.minutesSaved} 分钟）`,
        `  ${r.roasts} roasts (${r.delivered} delivered) · ${r.passes} passes · ${r.judged} judged · ${r.charsSaved} chars saved (~${r.minutesSaved} min)`
      ));
      for (const a of r.agents) {
        const crime = a.topCrime ? crimeName(a.topCrime, zh ? 'zh-CN' : 'en') : '-';
        console.log(`  · ${a.name.padEnd(16)} ${say('挨骂', 'roasts')} ${a.roasts} (${a.pct}%)  ${say('常见罪名', 'top')} ${crime}`);
      }
      if (r.bestRoast) console.log(`\n${say('今日最狠一句', 'Best roast')} (${r.bestRoast.agent}):\n${r.bestRoast.roast}`);
      break;
    }
    case 'on':
    case 'off':
      saveConfig({ enabled: cmd === 'on' });
      console.log(cmd === 'on' ? say('🟢 开骂', '🟢 roasting') : say('⚪ 暂停', '⚪ paused'));
      break;
    case 'fire': {
      const n = Number(args[0]);
      if (!FIRE_LEVELS[n]) { console.log('fuckpilot fire <1-5>'); break; }
      saveConfig({ fireLevel: n });
      console.log(`🔥 ${say('火力', 'fire')} ${n}/5 ${loc(FIRE_LEVELS[n].name)}`);
      break;
    }
    case 'persona': {
      const personas = allPersonas();
      if (!personas[args[0]]) {
        for (const [id, p] of Object.entries(personas)) console.log(`  ${id.padEnd(22)} ${loc(p.name)} — ${loc(p.tagline)}`);
        break;
      }
      saveConfig({ persona: args[0] });
      console.log(`🎭 ${loc(personas[args[0]].name)}`);
      break;
    }
    case 'moments': {
      const { readRecords, readState } = await import('../src/store.mjs');
      const { buildShareCards, renderMomentsMarkdown } = await import('../src/share.mjs');
      const rawLimit = Number(opt(args, 'limit'));
      const limit = Number.isFinite(rawLimit) && rawLimit > 0 ? Math.min(100, Math.round(rawLimit)) : 5;
      const rawFilter = opt(args, 'filter') || 'all';
      const filter = ['all', 'pinned', 'stubborn'].includes(rawFilter) ? rawFilter : 'all';
      const cards = buildShareCards(readRecords(), { limit, pinnedIds: readState().pinnedMoments, filter });
      if (flag(args, 'md')) {
        console.log(renderMomentsMarkdown(cards, { lang: zh ? 'zh' : 'en' }).trimEnd());
        break;
      }
      if (!cards.length) {
        console.log(say('还没有可分享的名场面记录。', 'No roast moments yet.'));
        break;
      }
      for (const c of cards) {
        const pinMark = c.pinned ? ' ⭐' : '';
        console.log(`${c.tag} · ${c.agentName}${pinMark}  (${loc(c.wastedLabel)})`);
        if (c.agentQuote) console.log(`  AI: ${c.agentQuote}`);
        console.log(`  🔥 ${c.roast}`);
      }
      break;
    }
    case 'workshop': {
      const fs = await import('node:fs');
      const path = await import('node:path');
      const sub = args[0] || 'list';
      const {
        WORKSHOP_CATALOG,
        listInstalledPersonas,
        installPersonaPack,
        uninstallPersonaPack,
        exportPersonaPack,
      } = await import('../src/workshop.mjs');

      if (sub === 'list') {
        const installed = listInstalledPersonas();
        const installedIds = new Set(installed.map((p) => p.id));
        console.log(say('🧩 社区人格工坊 · 精选包：', '🧩 Community Persona Workshop · Curated Packs:'));
        for (const p of WORKSHOP_CATALOG) {
          const mark = installedIds.has(p.id) ? say('[已安装]', '[installed]') : '[ ]';
          console.log(`  ${mark.padEnd(11)} ${p.id.padEnd(22)} ${loc(p.name)} — ${loc(p.tagline)}`);
        }
        const custom = installed.filter((p) => !WORKSHOP_CATALOG.some((c) => c.id === p.id));
        if (custom.length) {
          console.log(say('\n已安装的自定义人格：', '\nInstalled custom personas:'));
          for (const p of custom) {
            console.log(`  ${say('[已安装]', '[installed]').padEnd(11)} ${p.id.padEnd(22)} ${loc(p.name)} — ${loc(p.tagline)}`);
          }
        }
      } else if (sub === 'install') {
        const target = args[1] && !args[1].startsWith('--') ? args[1] : '';
        if (!target) {
          console.log('fuckpilot workshop install <id|file|code>');
          process.exitCode = 1;
          break;
        }
        let input = target;
        if (!target.startsWith('fp-persona:') && !target.startsWith('{')) {
          const resolved = path.resolve(target);
          if (fs.existsSync(resolved) && fs.statSync(resolved).isFile()) {
            input = fs.readFileSync(resolved, 'utf8');
          }
        }
        try {
          const { pack } = installPersonaPack(input);
          console.log(say(`✅ 已安装人格：${loc(pack.name)} (${pack.id})`, `✅ Installed persona: ${loc(pack.name)} (${pack.id})`));
        } catch (err) {
          console.log(`❌ ${err.message}`);
          process.exitCode = 1;
        }
      } else if (sub === 'uninstall') {
        const id = args[1] && !args[1].startsWith('--') ? args[1] : '';
        if (!id) {
          console.log('fuckpilot workshop uninstall <id>');
          process.exitCode = 1;
          break;
        }
        try {
          const r = uninstallPersonaPack(id);
          console.log(r.removed
            ? say(`🧹 已卸载人格 ${id}${r.resetPersona ? '（已恢复默认人格）' : ''}`, `🧹 Uninstalled persona ${id}${r.resetPersona ? ' (reset to default persona)' : ''}`)
            : say(`➖ 未找到已安装的人格 ${id}`, `➖ Persona ${id} is not installed`));
        } catch (err) {
          console.log(`❌ ${err.message}`);
          process.exitCode = 1;
        }
      } else if (sub === 'export') {
        const id = args[1] && !args[1].startsWith('--') ? args[1] : '';
        if (!id) {
          console.log('fuckpilot workshop export <id>');
          process.exitCode = 1;
          break;
        }
        try {
          const { pack, shareCode } = exportPersonaPack(id);
          if (flag(args, 'json')) console.log(JSON.stringify(pack, null, 2));
          else console.log(shareCode);
        } catch (err) {
          console.log(`❌ ${err.message}`);
          process.exitCode = 1;
        }
      } else {
        console.log('fuckpilot workshop [list|install <id|file|code>|uninstall <id>|export <id>]');
        process.exitCode = 1;
      }
      break;
    }
    case 'lang': {
      if (!LANGUAGES[args[0]]) { console.log(Object.keys(LANGUAGES).join(' ')); break; }
      saveConfig({ language: args[0] });
      console.log(`🌐 ${loc(LANGUAGES[args[0]].name)}`);
      break;
    }
    case 'privacy': {
      if (args[0] === 'standard' || args[0] === 'strict') saveConfig({ privacy: args[0] });
      const mode = loadConfig().privacy;
      console.log(`🔒 ${mode}`);
      console.log(mode === 'strict'
        ? say('严格模式：不发送任何代码。改动只报「改了哪个文件、几行、有没有 TODO」，命令输出只留测试结果那几行。', 'Strict: no code leaves this machine. Edits are reported as "file, lines changed, adds a TODO?", command output only as its test-result lines.')
        : say('标准模式：发送截短的命令和输出片段（已打码）。读到的文件内容、密钥、你的用户路径不发送。fuckpilot privacy strict 换成严格模式。', 'Standard: short, redacted snippets of commands and output. File contents, keys and your home path are never sent. fuckpilot privacy strict sends no code at all.'));
      break;
    }
    case 'mode':
    case 'judge-mode': {
      const valid = ['every_turn', 'smart', 'suspicious'];
      if (args[0]) {
        if (!valid.includes(args[0])) {
          console.log(`fuckpilot mode [${valid.join('|')}]`);
          process.exitCode = 1;
          break;
        }
        saveConfig({ judgeMode: args[0] });
      }
      const mode = loadConfig().judgeMode;
      const labels = {
        every_turn: say('every_turn（每轮都审）', 'every_turn (every turn)'),
        smart: say('smart（智能省钱推荐）', 'smart (skip clean verified turns)'),
        suspicious: say('suspicious（只审可疑的）', 'suspicious (signals only)'),
      };
      console.log(`⚖️ ${labels[mode] || mode}`);
      break;
    }
    case 'sent': {
      // exactly what the last DeepSeek request contained
      const fs = await import('node:fs');
      const { fpPaths } = await import('../src/paths.mjs');
      try { process.stdout.write(fs.readFileSync(fpPaths().lastSent, 'utf8')); } catch { console.log(say('还没发过任何东西。', 'Nothing has been sent yet.')); }
      break;
    }
    case 'export': {
      const path = await import('node:path');
      const { exportSnapshot } = await import('../src/daemon/server.mjs');
      const out = path.resolve(args.find((a) => !a.startsWith('--')) || 'fuckpilot-snapshot');
      const r = exportSnapshot(out, { redact: flag(args, 'redact') });
      console.log(`📦 ${r.records} ${say('条记录', 'records')} → ${r.dir}${flag(args, 'redact') ? say('（已脱敏）', ' (redacted)') : ''}`);
      break;
    }
    case 'backup': {
      const fs = await import('node:fs');
      const path = await import('node:path');
      const sub = args[0] || 'export';
      const { exportPortableBundle, importPortableBundle } = await import('../src/backup.mjs');
      if (sub === 'export') {
        const fileArg = args.slice(1).find((a) => !a.startsWith('--'));
        const bundle = exportPortableBundle();
        if (flag(args, 'stdout')) {
          console.log(JSON.stringify(bundle, null, 2));
        } else {
          const out = path.resolve(fileArg || 'fuckpilot-bundle.json');
          fs.writeFileSync(out, JSON.stringify(bundle, null, 2));
          console.log(`📦 ${say('已导出便携备份（不含 API Key）', 'Exported portable bundle (no API keys)')} → ${out}`);
        }
      } else if (sub === 'import') {
        const fileArg = args.slice(1).find((a) => !a.startsWith('--'));
        if (!fileArg) {
          console.log('fuckpilot backup import <file> [--replace]');
          process.exitCode = 1;
          break;
        }
        try {
          const parsed = JSON.parse(fs.readFileSync(path.resolve(fileArg), 'utf8'));
          const r = importPortableBundle(parsed, { merge: !flag(args, 'replace') });
          console.log(say(
            `✅ 已恢复便携备份：人格包 ${r.personasInstalled.length} 个 · 个人嘴替 ${r.voiceRestored ? '已恢复' : '未包含'} · 收藏 ${r.pinnedCount} 条`,
            `✅ Imported portable bundle: ${r.personasInstalled.length} persona(s) · voice ${r.voiceRestored ? 'restored' : 'unchanged'} · ${r.pinnedCount} pinned`
          ));
        } catch (err) {
          console.log(`❌ ${err.message}`);
          process.exitCode = 1;
        }
      } else {
        console.log('fuckpilot backup [export [file]|import <file>]');
        process.exitCode = 1;
      }
      break;
    }
    case 'roast-now': {
      const { roastNow } = await import('../src/daemon/server.mjs');
      const r = await roastNow();
      console.log(r.ok ? `🔥 ${r.delivery === 'sent' ? say('已送达', 'delivered') : say('已装填，下一次智能体动作时送达', 'loaded, fires on the agent\'s next move')} → ${r.target}\n\n${r.message}` : `➖ ${r.reason}`);
      break;
    }
    case 'tts': {
      const sub = args[0] || 'status';
      const { detectSystemTts, listVoices, createTtsController } = await import('../src/tts.mjs');
      const { getTtsApiKey } = await import('../src/config.mjs');
      const c = loadConfig();
      const callDaemonTts = async (endpointPath, body = {}) => {
        const info = installer.daemonInfo();
        if (!info?.port || !info?.token) return null;
        try {
          const res = await fetch(`http://127.0.0.1:${info.port}${endpointPath}`, {
            method: 'POST',
            headers: { 'x-fuckpilot-token': info.token, 'Content-Type': 'application/json' },
            body: JSON.stringify(body),
          });
          return await res.json();
        } catch {
          return null;
        }
      };

      if (sub === 'on') {
        saveConfig({ tts: { ...(c.tts || {}), enabled: true } });
        console.log(say('🔊 语音代骂已开启（以后收到新吐槽将自动开口开喷）', '🔊 Voice roast (TTS) ON'));
      } else if (sub === 'off') {
        saveConfig({ tts: { ...(c.tts || {}), enabled: false } });
        await callDaemonTts('/api/tts/stop');
        console.log(say('🔇 语音代骂已关闭', '🔇 Voice roast (TTS) OFF'));
      } else if (sub === 'status') {
        const sys = detectSystemTts();
        const t = c.tts || {};
        console.log(
          `${say('语音代骂', 'Voice Roast (TTS)')}: ${t.enabled ? say('🟢 已开启', '🟢 ON') : say('⚪ 已关闭', '⚪ OFF')}  ·  ${say('引擎', 'Engine')}: ${t.engine || 'system'}  ·  ${say('系统后端', 'System backend')}: ${sys.available ? sys.backend : say('不可用', 'unavailable')}`
        );
        console.log(
          `  ${say('音色', 'Voice')}: ${t.voice || 'auto'}  ·  ${say('语速', 'Rate')}: ${t.rate ?? 1.0}x  ·  ${say('音量', 'Volume')}: ${t.volume ?? 85}%  ·  ${say('最低严重度', 'Min severity')}: ${t.minSeverity ?? 2}/5`
        );
        console.log(
          `  ${say('脏话消音', 'SFW bleep')}: ${t.sfwBleep ? say('开启', 'ON') : say('关闭', 'OFF')}  ·  ${say('勿扰时段', 'Quiet hours')}: ${t.quietHours?.enabled ? `${t.quietHours.start}-${t.quietHours.end}` : say('关闭', 'OFF')}`
        );
        if (t.engine === 'custom') {
          console.log(`  ${say('接口', 'Endpoint')}: ${t.endpoint || say('未设置', 'not set')}  ·  ${say('模型', 'Model')}: ${t.model || 'tts-1'}  ·  API Key: ${getTtsApiKey().key ? say('已设置', 'set') : say('未设置', 'none')}`);
        }
      } else if (sub === 'voices') {
        const voices = await listVoices();
        const sys = detectSystemTts();
        console.log(`${say('可用音色', 'Available voices')} (${sys.available ? sys.backend : say('无本地引擎', 'no local backend')}):`);
        for (const v of voices) {
          console.log(`  · ${v.id}${v.lang ? ` (${v.lang})` : ''}`);
        }
      } else if (sub === 'test') {
        const sample = zh
          ? '不是吧，测试都没跑就敢跟我说全过了？长点记性行不行！'
          : 'Are you kidding me? You skipped the tests again and told me everything passes?';
        const daemonRes = await callDaemonTts('/api/tts/test', { text: sample, lang: zh ? 'zh-CN' : 'en' });
        if (daemonRes) {
          console.log(daemonRes.ok ? say(`🔊 已触发试听：${daemonRes.text || sample}`, `🔊 Speaking: ${daemonRes.text || sample}`) : `❌ ${daemonRes.reason || 'failed'}`);
          if (!daemonRes.ok) process.exitCode = 1;
        } else {
          const ctrl = createTtsController();
          const res = await ctrl.speak({ text: sample, lang: zh ? 'zh-CN' : 'en', config: c, apiKey: getTtsApiKey().key, force: true });
          console.log(res.ok ? say(`🔊 本地试听：${res.text || sample}`, `🔊 Speaking: ${res.text || sample}`) : `❌ ${res.reason || 'failed'}`);
          if (!res.ok) process.exitCode = 1;
        }
      } else if (sub === 'stop') {
        const daemonRes = await callDaemonTts('/api/tts/stop');
        console.log(daemonRes?.ok ? say('⏹️ 已停止语音朗读', '⏹️ Speech stopped') : say('⚪ 守护进程未运行或当前无朗读', '⚪ Daemon not running or nothing speaking'));
      } else {
        console.log('fuckpilot tts [on|off|status|voices|test|stop]');
        process.exitCode = 1;
      }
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
      console.log(say(`FuckPilot — 自动化一切，包括你的愤怒。
你负责提需求，智能体负责干活，FuckPilot 负责骂智能体。

  fuckpilot install            接管本机所有 AI 智能体并启动
  fuckpilot key [sk-…]         设置 DeepSeek API Key
  fuckpilot status | doctor    看状态 / 体检
  fuckpilot open               打开驾驶舱
  fuckpilot fire <1-5>         火力等级
  fuckpilot persona [id]       人格
  fuckpilot lang <code>        骂人语言（默认 auto：跟着你说的语言走）
  fuckpilot privacy [mode]     standard 或 strict（不发送任何代码）
  fuckpilot mode [mode]        审查方式：every_turn | smart | suspicious
  fuckpilot sent               看最近一次发给 DeepSeek 的完整内容
  fuckpilot extension          打开浏览器扩展页和扩展文件夹
  fuckpilot on | off           开骂 / 暂停
  fuckpilot anger [on|off|reset|status]  渐进愤怒值开关、清零与状态
  fuckpilot stubborn [on|off|status]     嘴硬识别开关与命中统计
  fuckpilot voice [status|import <file>|scan|clear|evolve|preview]  个人嘴替学习、进化与预览
  fuckpilot workshop [list|install|uninstall|export]             社区人格工坊管理与分享码
  fuckpilot moments [--limit 5] [--md]                           查看或导出脱敏名场面合集
  fuckpilot tts [on|off|status|voices|test|stop]                 语音代骂开关、音色与试听
  fuckpilot roast-now          立刻代骂最近的智能体（快捷键 Ctrl+Alt+Shift+F 同款）
  fuckpilot stats              受气统计
  fuckpilot report [--date YYYY-MM-DD]   每日受气报告
  fuckpilot export <dir>       导出只读驾驶舱快照（--redact 脱敏后可分享）
  fuckpilot backup [export [file]|import <file>]                 导出/恢复便携配置备份（不含 API Key）
  fuckpilot uninstall [--purge]`, `FuckPilot — Automate everything. Even your rage.
You make the requests. The agent does the work. FuckPilot does the yelling.

  fuckpilot install            wire every AI agent on this machine and start
  fuckpilot key [sk-…]         set the DeepSeek API key
  fuckpilot status | doctor    state / health check
  fuckpilot open               open the dashboard
  fuckpilot fire <1-5>         fire level
  fuckpilot persona [id]       persona
  fuckpilot lang <code>        roast language (auto = whatever you speak)
  fuckpilot privacy [mode]     standard, or strict (no code leaves the machine)
  fuckpilot mode [mode]        judge mode: every_turn | smart | suspicious
  fuckpilot sent               the exact text of the last DeepSeek request
  fuckpilot extension          open the browser's extensions page and the extension folder
  fuckpilot on | off           roast / pause
  fuckpilot anger [on|off|reset|status]  progressive anger mode, reset and status
  fuckpilot stubborn [on|off|status]     stubbornness detector toggle and hit stats
  fuckpilot voice [status|import <file>|scan|clear|evolve|preview]  personal voice profile, evolution and preview
  fuckpilot workshop [list|install|uninstall|export]             community persona workshop & share codes
  fuckpilot moments [--limit 5] [--md]                           view or export redacted roast moments
  fuckpilot tts [on|off|status|voices|test|stop]                 voice roast (TTS) toggle, voices and test
  fuckpilot roast-now          roast the most recent agent now (same as Ctrl+Alt+Shift+F)
  fuckpilot stats              rage receipt
  fuckpilot report [--date YYYY-MM-DD]   daily rage report
  fuckpilot export <dir>       read-only dashboard snapshot (--redact before sharing)
  fuckpilot backup [export [file]|import <file>]                 export/restore portable bundle (no API keys)
  fuckpilot uninstall [--purge]`));
  }

  function extensionHelp(r) {
    console.log(say(
      `\n  🧩 扩展页${r.opened?.length ? '和扩展文件夹已经打开了' : '：打开 Chrome 或 Edge 的扩展程序页面'}。\n     1. 打开页面右上角的「开发者模式」\n     2. 把扩展文件夹拖进页面（或点「加载已解压的扩展程序」选它）\n     扩展文件夹：${r.dir}`,
      `\n  🧩 ${r.opened?.length ? 'The extensions page and the extension folder are open.' : 'Open the extensions page of Chrome or Edge.'}\n     1. Switch on "Developer mode" (top right)\n     2. Drag the extension folder into the page (or click "Load unpacked" and pick it)\n     Extension folder: ${r.dir}`
    ));
  }

  async function setKey(key) {
    const c = loadConfig();
    process.stdout.write(say('  验钥匙中… ', '  checking the key… '));
    const v = await verifyKey({ apiKey: key, baseUrl: c.baseUrl, model: c.model });
    if (!v.ok) {
      console.log(`❌ ${v.reason}${v.status ? ` (HTTP ${v.status})` : ''}`);
      process.exitCode = 1;
      return;
    }
    saveApiKey(key);
    console.log(`✅ ${maskKey(key)} — ${say('弹药已上膛', 'ammo loaded')}`);
  }

  function currentScript() {
    return loadConfig().installedScript || fileURLToPath(import.meta.url);
  }

  async function openUrl(url) {
    // only ever a loopback dashboard URL built by us or the DeepSeek key page; no shell interpretation
    const { spawn } = await import('node:child_process');
    const quiet = { detached: true, stdio: 'ignore', windowsHide: true };
    try {
      if (process.platform === 'win32') spawn('rundll32.exe', ['url.dll,FileProtocolHandler', url], quiet).on('error', () => {}).unref();
      else spawn(process.platform === 'darwin' ? 'open' : 'xdg-open', [url], quiet).on('error', () => {}).unref();
    } catch {}
  }
}

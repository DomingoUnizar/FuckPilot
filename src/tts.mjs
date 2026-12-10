import { execFile, execFileSync, spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const DEFAULT_MAX_LEN = 280;
const VOICE_LIST_TIMEOUT_MS = 3000;
const PLAYBACK_TIMEOUT_MS = 30000;
const LINUX_BACKENDS = ['espeak-ng', 'espeak', 'spd-say', 'festival'];
const LINUX_PLAYERS = ['paplay', 'aplay'];

const SWEAR_FOR_SPEECH =
  /(他妈的|他妈|他娘|他媽的|他媽|他娘|妈的|媽的|妈逼|媽逼|我操|卧槽|臥槽|我靠|操你|操(?![作控心练場场纵縱守劳勞盘盤])|肏|特么|tmd|尼玛|去你|傻逼|傻[bB比屄]|煞笔|沙比|(?<![a-z])sb(?![a-z])|废物|廢物|狗东西|狗東西|狗屁|狗日|放屁|滚(?!动)|滾(?!動)|垃圾(?!回收)|智障|扯淡|混蛋|王八|白痴|白癡|饭桶|飯桶|扑街|撲街|仆街|屌|撚|閪|戇鳩|收皮|廢柴|靠北|北七|機掰|雞掰|鸡巴|二逼|屎|幹(?![嘛活部])|\bf+u+c+k\w*|\bshit\w*|bullshit|motherf\w*|asshole|\bbitch\w*|\bdamn\w*|goddamn|\bwtf\b|\bcrap\b|\bidiot\b|\bmoron\b|\bstupid\b|\bdumbass\b|\bbastard\b|\bpiss\w*)/gi;

const PS_SPEAK_SCRIPT = [
  'Add-Type -AssemblyName System.Speech',
  '$s = New-Object System.Speech.Synthesis.SpeechSynthesizer',
  '$rate = 0',
  'if ([int]::TryParse($env:FP_TTS_RATE, [ref]$rate)) { $s.Rate = [Math]::Max(-10, [Math]::Min(10, $rate)) }',
  '$vol = 85',
  'if ([int]::TryParse($env:FP_TTS_VOLUME, [ref]$vol)) { $s.Volume = [Math]::Max(0, [Math]::Min(100, $vol)) }',
  'if ($env:FP_TTS_VOICE -and $env:FP_TTS_VOICE -ne "auto") { try { $s.SelectVoice($env:FP_TTS_VOICE) } catch {} }',
  'if ($env:FP_TTS_TEXT) { $s.Speak($env:FP_TTS_TEXT) }',
].join('; ');

const PS_VOICES_SCRIPT = [
  'Add-Type -AssemblyName System.Speech',
  '$s = New-Object System.Speech.Synthesis.SpeechSynthesizer',
  '$s.GetInstalledVoices() | Where-Object { $_.Enabled } | ForEach-Object { $v = $_.VoiceInfo; "$($v.Name)`t$($v.Culture.Name)" }',
].join('; ');

const PS_PLAY_WAV_SCRIPT = '(New-Object System.Media.SoundPlayer $env:FP_TTS_WAV).PlaySync()';

function parseTimeMinutes(str) {
  if (typeof str !== 'string') return null;
  const m = /^(\d{1,2}):(\d{2})$/.exec(str.trim());
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h < 0 || h > 23 || min < 0 || min > 59) return null;
  return h * 60 + min;
}

export function isInQuietHours(quietHours, nowDate = new Date()) {
  if (!quietHours || quietHours.enabled !== true) return false;
  const start = parseTimeMinutes(quietHours.start);
  const end = parseTimeMinutes(quietHours.end);
  if (start == null || end == null || start === end) return false;
  const dt = nowDate instanceof Date ? nowDate : new Date(nowDate);
  if (Number.isNaN(dt.getTime())) return false;
  const cur = dt.getHours() * 60 + dt.getMinutes();
  if (start < end) return cur >= start && cur < end;
  return cur >= start || cur < end;
}

export function prepareSpeechText(text, { sfwBleep = false, maxLen = DEFAULT_MAX_LEN } = {}) {
  let s = String(text ?? '');
  if (!s.trim()) return '';

  s = s
    .replace(/\[FuckPilot[^\]]*\]/gi, ' ')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`([^`\n]+)`/g, '$1')
    .replace(/\[([^\]]+)\]\((?:https?:\/\/|\/)[^)]+\)/g, '$1')
    .replace(/\bhttps?:\/\/\S+/gi, ' ')
    .replace(/^\s{0,3}(?:#{1,6}\s+|>\s+|[-*+]\s+)/gm, '')
    .replace(/(\*\*|__|~~)/g, '')
    .replace(/[*_]/g, '');

  if (sfwBleep) {
    s = s.replace(SWEAR_FOR_SPEECH, (m) => (/[\u3400-\u9fff]|^(?:sb|tmd)$/i.test(m) ? '哔' : 'beep'));
  }

  s = s.replace(/\s+/g, ' ').trim();
  if (!s) return '';

  const limit = Number.isFinite(Number(maxLen)) && Number(maxLen) > 0 ? Math.round(Number(maxLen)) : DEFAULT_MAX_LEN;
  if (s.length <= limit) return s;

  let clipped = s.slice(0, limit);
  if (/[A-Za-z0-9]$/.test(clipped) && /^[A-Za-z0-9]/.test(s.slice(limit))) {
    const lastSpace = clipped.lastIndexOf(' ');
    if (lastSpace > limit - 24 && lastSpace > 0) clipped = clipped.slice(0, lastSpace);
  }
  return clipped.trim();
}

function defaultWhich(cmd) {
  if (process.platform === 'win32') {
    if (cmd.toLowerCase() === 'powershell.exe') {
      const sysRoot = process.env.SystemRoot || 'C:\\Windows';
      const full = path.join(sysRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
      if (fs.existsSync(full)) return full;
    }
    try {
      const out = execFileSync('where.exe', [cmd], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 1500 });
      const first = out.split(/\r?\n/).find((l) => l.trim());
      return first ? first.trim() : null;
    } catch {
      return null;
    }
  }
  if (cmd.startsWith('/')) return fs.existsSync(cmd) ? cmd : null;
  try {
    const out = execFileSync('which', [cmd], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 1500 });
    const first = out.split(/\r?\n/).find((l) => l.trim());
    return first ? first.trim() : null;
  } catch {
    return null;
  }
}

export function detectSystemTts({ platform = process.platform, whichImpl } = {}) {
  const probe = whichImpl || defaultWhich;
  const hit = (cmd) => {
    try {
      const res = probe(cmd);
      if (!res) return null;
      return typeof res === 'string' ? res : cmd;
    } catch {
      return null;
    }
  };

  if (platform === 'win32') {
    const bin = hit('powershell.exe');
    return { available: Boolean(bin), backend: 'powershell', bin: bin || null };
  }
  if (platform === 'darwin') {
    const bin = hit('/usr/bin/say');
    return { available: Boolean(bin), backend: 'say', bin: bin || null };
  }
  if (platform === 'linux') {
    for (const candidate of LINUX_BACKENDS) {
      const bin = hit(candidate);
      if (bin) return { available: true, backend: candidate, bin };
    }
    return { available: false, backend: null, bin: null };
  }
  return { available: false, backend: null, bin: null };
}

function runExecFile(execImpl, bin, args, timeout = VOICE_LIST_TIMEOUT_MS) {
  return new Promise((resolve, reject) => {
    execImpl(bin, args, { encoding: 'utf8', timeout, windowsHide: true }, (err, stdout) => {
      if (err) reject(err);
      else resolve(String(stdout || ''));
    });
  });
}

export async function listVoices({ platform = process.platform, execFileImpl, whichImpl } = {}) {
  const base = [{ id: 'auto', name: 'Auto', lang: '' }];
  const sys = detectSystemTts({ platform, whichImpl });
  if (!sys.available || !sys.bin) return base;

  const execImpl = execFileImpl || execFile;
  try {
    if (platform === 'win32') {
      const out = await runExecFile(execImpl, sys.bin, ['-NoProfile', '-NonInteractive', '-Command', PS_VOICES_SCRIPT]);
      const seen = new Set(['auto']);
      for (const line of out.split(/\r?\n/)) {
        const [name, lang = ''] = line.split('\t').map((s) => s.trim());
        if (!name || seen.has(name)) continue;
        seen.add(name);
        base.push({ id: name, name, lang });
      }
      return base;
    }
    if (platform === 'darwin') {
      const out = await runExecFile(execImpl, sys.bin, ['-v', '?']);
      const seen = new Set(['auto']);
      for (const line of out.split(/\r?\n/)) {
        const m = /^(.+?)\s{2,}([a-z]{2,3}[_-][A-Za-z0-9]+)\s+#/.exec(line);
        if (!m) continue;
        const name = m[1].trim();
        const lang = m[2].replace('_', '-');
        if (!name || seen.has(name)) continue;
        seen.add(name);
        base.push({ id: name, name, lang });
      }
      return base;
    }
    if (platform === 'linux' && (sys.backend === 'espeak-ng' || sys.backend === 'espeak')) {
      const out = await runExecFile(execImpl, sys.bin, ['--voices']);
      const seen = new Set(['auto']);
      for (const line of out.split(/\r?\n/).slice(1)) {
        const cols = line.trim().split(/\s+/);
        if (cols.length < 4) continue;
        const lang = cols[1] || '';
        const name = cols[3] || '';
        if (!name || seen.has(name)) continue;
        seen.add(name);
        base.push({ id: name, name, lang });
      }
      return base;
    }
  } catch {}
  return base;
}

function buildSystemCommand({ platform, backend, bin, text, rate, volume, voice }) {
  if (platform === 'win32') {
    const sapiRate = Math.max(-10, Math.min(10, Math.round((rate - 1.0) * 6)));
    return {
      bin,
      args: ['-NoProfile', '-NonInteractive', '-Command', PS_SPEAK_SCRIPT],
      env: {
        ...process.env,
        FP_TTS_TEXT: text,
        FP_TTS_RATE: String(sapiRate),
        FP_TTS_VOLUME: String(volume),
        FP_TTS_VOICE: voice,
      },
      stdio: 'ignore',
      stdinText: null,
    };
  }
  if (platform === 'darwin') {
    const wpm = Math.max(90, Math.min(400, Math.round(175 * rate)));
    const args = ['-r', String(wpm)];
    if (voice && voice !== 'auto') args.push('-v', voice);
    args.push(text);
    return { bin, args, env: process.env, stdio: 'ignore', stdinText: null };
  }
  if (backend === 'spd-say') {
    const spdRate = Math.max(-100, Math.min(100, Math.round((rate - 1.0) * 100)));
    return { bin, args: ['-r', String(spdRate), '-w', '--', text], env: process.env, stdio: 'ignore', stdinText: null };
  }
  if (backend === 'festival') {
    return { bin, args: ['--tts'], env: process.env, stdio: ['pipe', 'ignore', 'ignore'], stdinText: text };
  }
  const wpm = Math.max(80, Math.min(450, Math.round(160 * rate)));
  const amp = Math.max(0, Math.min(200, Math.round(volume * 2)));
  const args = ['-s', String(wpm), '-a', String(amp)];
  if (voice && voice !== 'auto') args.push('-v', voice);
  args.push('--', text);
  return { bin, args, env: process.env, stdio: 'ignore', stdinText: null };
}

function buildWavPlayerCommand({ platform, wavPath, whichImpl }) {
  if (platform === 'win32') {
    const sys = detectSystemTts({ platform, whichImpl });
    if (!sys.bin) return null;
    return {
      bin: sys.bin,
      args: ['-NoProfile', '-NonInteractive', '-Command', PS_PLAY_WAV_SCRIPT],
      env: { ...process.env, FP_TTS_WAV: wavPath },
    };
  }
  if (platform === 'darwin') {
    return { bin: 'afplay', args: [wavPath], env: process.env };
  }
  if (platform === 'linux') {
    const probe = whichImpl || defaultWhich;
    for (const p of LINUX_PLAYERS) {
      try {
        const hit = probe(p);
        if (hit) return { bin: typeof hit === 'string' ? hit : p, args: [wavPath], env: process.env };
      } catch {}
    }
    return { bin: 'aplay', args: [wavPath], env: process.env };
  }
  return null;
}

export function createTtsController({ execFileImpl, spawnImpl, fetchImpl, platform = process.platform, whichImpl, onEvent } = {}) {
  const spawnFn = spawnImpl || spawn;
  const fetchFn = fetchImpl || globalThis.fetch;

  let activeChild = null;
  let activeTimer = null;
  let activeAbort = null;
  let activeTempFile = null;
  let activeCancelPlay = null;
  let speakSeq = 0;
  let speaking = false;
  let lastSpokenAt = 0;
  let lastError = '';
  let lastMeta = { agentName: '', engine: 'system' };

  function clearTempFile(filePath = activeTempFile) {
    if (!filePath) return;
    try { fs.rmSync(filePath, { force: true }); } catch {}
    if (filePath === activeTempFile) activeTempFile = null;
  }

  function stop() {
    speakSeq++;
    if (activeAbort) {
      try { activeAbort.abort(); } catch {}
      activeAbort = null;
    }
    if (activeTimer) {
      clearTimeout(activeTimer);
      activeTimer = null;
    }
    if (activeCancelPlay) {
      const cancel = activeCancelPlay;
      activeCancelPlay = null;
      cancel();
    }
    if (activeChild) {
      try { activeChild.kill?.(); } catch {}
      activeChild = null;
    }
    clearTempFile();
    if (speaking) {
      speaking = false;
      onEvent?.({ speaking: false, ...lastMeta });
    }
  }

  function finishUtterance(seq, errorMsg = '') {
    if (seq !== speakSeq) return;
    if (activeTimer) {
      clearTimeout(activeTimer);
      activeTimer = null;
    }
    activeChild = null;
    activeAbort = null;
    activeCancelPlay = null;
    if (errorMsg) lastError = errorMsg;
    if (speaking) {
      speaking = false;
      onEvent?.({ speaking: false, ...lastMeta, ...(errorMsg ? { error: errorMsg } : {}) });
    }
  }

  function attachChild(child, seq, { waitExit = false } = {}) {
    activeChild = child;
    let settled = false;
    return new Promise((resolve) => {
      const done = (ok, errMsg = '') => {
        if (settled) return;
        settled = true;
        if (activeCancelPlay === cancel) activeCancelPlay = null;
        finishUtterance(seq, errMsg);
        resolve({ ok, error: errMsg });
      };
      const cancel = () => done(false, 'stopped');
      activeCancelPlay = cancel;
      activeTimer = setTimeout(() => {
        try { child.kill?.(); } catch {}
        done(false, 'tts_timeout');
      }, PLAYBACK_TIMEOUT_MS);
      activeTimer.unref?.();

      child.on?.('exit', (code) => {
        done(code === 0 || code === null, code && code !== 0 ? `exit_${code}` : '');
      });
      child.on?.('error', (err) => {
        done(false, err?.message || 'spawn_error');
      });

      if (!waitExit) resolve({ ok: true, error: '' });
    });
  }

  async function speak({
    text,
    lang = 'zh-CN',
    severity = 3,
    fireLevel = 3,
    anger = 0,
    agentName = '',
    config = {},
    apiKey = '',
    force = false,
  } = {}) {
    const ttsCfg = config?.tts && typeof config.tts === 'object' ? config.tts : {};
    if (!force) {
      if (ttsCfg.enabled !== true) return { ok: false, skipped: 'disabled' };
      const minSeverity = Number.isFinite(Number(ttsCfg.minSeverity)) ? Number(ttsCfg.minSeverity) : 2;
      if (Number(severity) < minSeverity) return { ok: false, skipped: 'severity' };
      if (isInQuietHours(ttsCfg.quietHours)) return { ok: false, skipped: 'quiet_hours' };
    }

    const spokenText = prepareSpeechText(text, { sfwBleep: Boolean(ttsCfg.sfwBleep) });
    if (!spokenText) return { ok: false, skipped: 'empty' };

    const engine = ['system', 'browser', 'custom'].includes(ttsCfg.engine) ? ttsCfg.engine : 'system';
    const baseRate = Number.isFinite(Number(ttsCfg.rate)) ? Number(ttsCfg.rate) : 1.0;
    const angerBoost = Number(anger) >= 60 ? 0.12 : Number(fireLevel) >= 4 ? 0.06 : 0;
    const rate = Math.round(Math.min(2.0, Math.max(0.5, baseRate + angerBoost)) * 100) / 100;
    const volume = Math.min(100, Math.max(0, Math.round(Number(ttsCfg.volume ?? 85))));
    const voice = typeof ttsCfg.voice === 'string' && ttsCfg.voice.trim() ? ttsCfg.voice.trim() : 'auto';

    stop();
    const seq = ++speakSeq;
    speaking = true;
    lastSpokenAt = Date.now();
    lastError = '';
    lastMeta = { agentName, engine };

    onEvent?.({
      speaking: true,
      browserSpeak: engine === 'browser',
      text: spokenText,
      lang,
      rate,
      volume,
      voice,
      agentName,
      engine,
    });

    if (engine === 'browser') {
      const durationMs = Math.min(15000, Math.max(2500, Math.round((spokenText.length * 180) / rate)));
      activeTimer = setTimeout(() => finishUtterance(seq), durationMs);
      activeTimer.unref?.();
      return { ok: true, engine, browserSpeak: true, text: spokenText, rate };
    }

    if (engine === 'system') {
      const sys = detectSystemTts({ platform, whichImpl });
      if (!sys.available || !sys.bin) {
        finishUtterance(seq, 'no_system_tts');
        return { ok: false, reason: 'no_system_tts' };
      }
      const cmd = buildSystemCommand({
        platform,
        backend: sys.backend,
        bin: sys.bin,
        text: spokenText,
        rate,
        volume,
        voice,
      });
      const child = spawnFn(cmd.bin, cmd.args, {
        env: cmd.env,
        stdio: cmd.stdio,
        shell: false,
        windowsHide: true,
      });
      if (cmd.stdinText != null && child.stdin) {
        try {
          child.stdin.write(cmd.stdinText);
          child.stdin.end();
        } catch {}
      }
      await attachChild(child, seq, { waitExit: false });
      return { ok: true, engine, backend: sys.backend, text: spokenText, rate };
    }

    const endpoint = typeof ttsCfg.endpoint === 'string' ? ttsCfg.endpoint.trim() : '';
    if (!/^https?:\/\/.+/.test(endpoint)) {
      finishUtterance(seq, 'missing_endpoint');
      return { ok: false, reason: 'missing_endpoint' };
    }
    if (typeof fetchFn !== 'function') {
      finishUtterance(seq, 'no_fetch');
      return { ok: false, reason: 'no_fetch' };
    }

    const ac = new AbortController();
    activeAbort = ac;
    const tmpWav = path.join(os.tmpdir(), `fuckpilot-tts-${process.pid}-${Date.now()}-${crypto.randomBytes(4).toString('hex')}.wav`);
    activeTempFile = tmpWav;

    try {
      const headers = { 'Content-Type': 'application/json' };
      if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
      const res = await fetchFn(endpoint, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          model: ttsCfg.model || 'tts-1',
          voice: voice === 'auto' ? 'alloy' : voice,
          input: spokenText,
          response_format: 'wav',
          speed: rate,
        }),
        signal: ac.signal,
      });
      if (!res.ok) {
        finishUtterance(seq, `http_${res.status}`);
        return { ok: false, reason: 'http_error', status: res.status };
      }
      const buf = Buffer.from(await res.arrayBuffer());
      if (seq !== speakSeq) return { ok: false, skipped: 'stopped' };
      fs.writeFileSync(tmpWav, buf);

      const player = buildWavPlayerCommand({ platform, wavPath: tmpWav, whichImpl });
      if (!player) {
        finishUtterance(seq, 'no_audio_player');
        return { ok: false, reason: 'no_audio_player' };
      }

      const child = spawnFn(player.bin, player.args, {
        env: player.env,
        stdio: 'ignore',
        shell: false,
        windowsHide: true,
      });
      const playRes = await attachChild(child, seq, { waitExit: true });
      if (!playRes.ok) {
        return { ok: false, reason: playRes.error || 'playback_error' };
      }
      return { ok: true, engine, text: spokenText, rate };
    } catch (err) {
      const msg = err?.name === 'AbortError' ? 'aborted' : (err?.message || 'custom_tts_error');
      finishUtterance(seq, msg === 'aborted' ? '' : msg);
      return { ok: false, reason: msg };
    } finally {
      clearTempFile(tmpWav);
    }
  }

  function getStatus() {
    const sys = detectSystemTts({ platform, whichImpl });
    return {
      speaking,
      available: sys.available,
      backend: sys.backend,
      lastSpokenAt,
      lastError,
    };
  }

  return {
    speak,
    stop,
    getStatus,
    listVoices: () => listVoices({ platform, execFileImpl, whichImpl }),
  };
}

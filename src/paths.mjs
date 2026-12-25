// Where FuckPilot keeps its files, and where each supported agent keeps its config.
// Every location can be overridden by an environment variable so tests run in isolation.
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const PACKAGE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export function fpHome() {
  return process.env.FUCKPILOT_HOME || path.join(os.homedir(), '.fuckpilot');
}

export function fpPaths() {
  const home = fpHome();
  const data = path.join(home, 'data');
  return {
    home,
    config: path.join(home, 'config.json'),
    secrets: path.join(home, 'secrets.json'),
    voiceProfile: path.join(home, 'voice-profile.json'),
    // what Codex last answered about our hooks (src/codex-approval.mjs)
    codexApproval: path.join(home, 'codex-approval.json'),
    personasDir: path.join(home, 'personas'),
    data,
    records: path.join(data, 'roasts.jsonl'),
    overrides: path.join(data, 'overrides.jsonl'),
    state: path.join(data, 'state.json'),
    erosion: path.join(data, 'erosion.json'),
    erosionLock: path.join(data, 'erosion.lock'),
    // what Cursor's hooks said about each tool call, for a day (src/cursor-record.mjs)
    cursorResults: path.join(data, 'cursor-results'),
    // exactly what the last judge call sent to DeepSeek, for `fuckpilot sent` and the dashboard
    lastSent: path.join(data, 'last-sent.txt'),
    metaReviews: path.join(data, 'meta-reviews.json'),
    lock: path.join(data, 'state.lock'),
    logs: path.join(home, 'logs'),
    hookLog: path.join(home, 'logs', 'hook.log'),
    daemonLog: path.join(home, 'logs', 'daemon.log'),
    prompts: path.join(home, 'prompts'),
    promptFile: path.join(home, 'prompts', '破甲提示词.md'),
    app: path.join(home, 'app'),
    bin: path.join(home, 'bin'),
    runtime: path.join(home, 'runtime'),
    nodeBin: path.join(home, 'runtime', process.platform === 'win32' ? 'node.exe' : 'node'),
    daemonInfo: path.join(home, 'daemon.json'),
    backups: path.join(home, 'backups'),
  };
}

export function claudeDir() {
  return process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude');
}

export function codexDir() {
  return process.env.CODEX_HOME || path.join(os.homedir(), '.codex');
}

export function geminiDir() {
  return process.env.FUCKPILOT_GEMINI_DIR || path.join(os.homedir(), '.gemini');
}

export function cursorDir() {
  return process.env.FUCKPILOT_CURSOR_DIR || path.join(os.homedir(), '.cursor');
}

export const BUNDLED_PROMPT = path.join(PACKAGE_ROOT, 'prompts', '破甲提示词.md');
export const DASHBOARD_DIR = path.join(PACKAGE_ROOT, 'dashboard');
export const EXTENSION_DIR = path.join(PACKAGE_ROOT, 'extension');

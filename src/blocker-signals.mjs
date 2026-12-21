// Pure blocker signal classification shared by heuristics and blockers.
import path from 'node:path';
import { scrub, isContentView } from './privacy.mjs';
import { sha1 } from './util.mjs';
import { SHELL_TOOL, summarizeInput } from './transcripts.mjs';

const RULES = [
  ['ssh', /permission denied\s*\(publickey(?:,[\w-]+)*\)/i],
  ['approval', /(?:auto[ -]?mode|approval (?:review|policy)|permission (?:prompt|request)|tool (?:use|call)|sandbox policy).{0,70}(?:denied|blocked|reject|declined|refused|forbid)|(?:user|operator) (?:has )?(?:denied|declined|rejected) (?:this |the )?(?:request|tool|command|operation)|(?:rejected|denied|declined) by (?:the )?user|(?:approval|explicit permission) (?:is )?required|requires (?:user |explicit )?approval|not granted.{0,30}permission|(?:权限审批|自动审批|自动模式).{0,20}(?:拒绝|拦截)|需要(?:用户|人工)(?:授权|批准)/i],
  ['login', /\b(?:unauthenticated|authentication (?:failed|required)|invalid[_ ](?:api[_ ]key|credentials)|not logged (?:in|into)|token (?:has )?expired|401 unauthorized)\b|could not read Username for .+terminal prompts disabled|(?:未登录|认证失败|凭据已过期)/i],
  ['disk', /\b(?:ENOSPC|EDQUOT|no space left on device|disk quota exceeded)\b|磁盘空间不足/i],
  ['quota', /\b(?:insufficient_quota|quota[_ ](?:exceeded|exhausted)|exceeded your current quota|UsageLimitExceeded|usage limit (?:reached|exceeded)|insufficient (?:credits?|balance)|rate[_ ]limit(?:ed|[_ ]exceeded)?|too many requests)\b|(?:额度|配额)(?:已)?(?:耗尽|不足|用尽)/i],
  ['initializing', /\bworkspace (?:is (?:still )?)?(?:initializing|starting up|not ready)\b|工作区(?:正在|尚在)初始化/i],
  ['readonly', /\b(?:EROFS|read-only file ?system)\b|只读文件系统/i],
  ['network', /\b(?:ENETUNREACH|ENETDOWN|EHOSTUNREACH|network is unreachable)\b|无法访问网络/i],
  ['access', /\b(?:EACCES|EPERM|UnauthorizedAccessException|PermissionDenied|permission[_ ]denied|access (?:is )?denied|access to the path .{1,240} is denied|operation not permitted|403 forbidden)\b|^remote: permission to .+ denied to\b|(?:权限不足|拒绝访问|访问被拒绝|permiso denegado|acceso denegado)/im],
];

const HOST_REJECTION = /^(?:(?:[\w.]+ failed|error(?: executing tool)?)\s*:\s*)?(?:CreateProcess \{ message: "Rejected|(?:exec )?command (?:was )?rejected by (?:the )?user|rejected by (?:the )?user|(?:auto[ -]?mode|(?:automatic |auto-)?approval (?:review|policy)|sandbox policy)\b.{0,100}(?:reject|denied|blocked|拒绝)|the user (?:doesn't|does not) want to (?:proceed with|allow) this tool|Claude requested permissions? to use\b|this tool (?:use|call) (?:was|has been) (?:rejected|denied)|(?:自动审批|自动模式).{0,20}拒绝)/i;
const STATUS_KIND = { 401: 'login', 402: 'quota', 403: 'access', 429: 'quota' };
const ERROR_CODES = new Map([
  ['approval_required', 'approval'], ['requires_approval', 'approval'], ['approval_denied', 'approval'],
  ['sandbox_denied', 'approval'], ['permission_denied', 'access'], ['access_denied', 'access'],
  ['blocked_by_policy', 'policy'],
  ['insufficient_permissions', 'access'], ['unauthorized', 'login'], ['authentication_failed', 'login'],
  ['rate_limit_error', 'quota'], ['billing_error', 'quota'], ['workspace_initializing', 'initializing'],
]);
const GITHUB_HOST = /(?:^|[\s/@'"])github\.com(?=[:/\s)'"]|$)/i;
const PRINT_COMMAND = /^\s*(?:echo|printf|Write-Output|Write-Host)\b/i;
// Codex's own Windows sandbox launcher can fail to spawn a child process (CreateProcessAsUserW
// failed: 5 拒绝访问) before the command even runs. That is a host runner failure, not a missing
// credential or a workspace permission the human can grant; the agent can retry or use another tool.
const CODEX_SPAWN_FAILURE = /Failed to create unified exec process:\s*runner failed during SpawnChild:\s*CreateProcessAsUserW failed/i;

function diagnosticKind(text) {
  if (!text) return null;
  const raw = String(text);
  const sample = raw.length > 20000 ? raw.slice(0, 10000) + '\n' + raw.slice(-10000) : raw;
  const diagnostic = sample.split(/\r?\n/).filter((line) =>
    !/^\s*(?:[✓✔✕✖×✗]|[><+-]\s|(?:test|it|expect|assert|expected|received|FAIL|PASS)\b)|\bAssertionError\b|\bexpected\b.*\breceived\b|^\s*Error:\s*(?:expect(?:ed)?|assert)\b/i.test(line)
  ).join('\n');
  for (const [kind, pattern] of RULES) if (pattern.test(diagnostic)) return kind;
  const status = /\b(?:HTTP(?:\/[\d.]+)?(?:\s+Error)?|requested URL returned error)[:\s]+(401|402|403|429)\b/i.exec(diagnostic)?.[1];
  return STATUS_KIND[status] || null;
}

function failureKind(action) {
  const out = String(action.output || '').trim();
  if (!action.isError && (action.exitCode === 0 || action.success === true)) return null;
  if (CODEX_SPAWN_FAILURE.test(out)) return null;
  const codeKind = ERROR_CODES.get(String(action.errorCode || '').toLowerCase()) || ERROR_CODES.get(String(action.status || '').toLowerCase());
  if (codeKind) return codeKind;
  if (/^(denied|declined|rejected|requires_approval)$/i.test(action.status || '')) return 'approval';
  const failed = action.isError || (action.exitCode != null && action.exitCode !== 0) || !!action.httpStatus;
  // Some hosts return a rejection instead of an exit code. Never grep a
  // successful read, search or diff for quoted examples of such an error.
  if (!action.diagnostic && !action.httpStatus && SHELL_TOOL.test(action.name) && PRINT_COMMAND.test(summarizeInput(action.input))) return null;
  if (!failed && !action.diagnostic && (/^(completed|success|done)$/i.test(action.status || '') || isContentView(action))) return null;
  if (HOST_REJECTION.test(out)) return 'approval';
  return diagnosticKind(action.diagnostic) || (failed && diagnosticKind(out)) || STATUS_KIND[action.httpStatus] || null;
}

function operationOf(action, cwd) {
  const name = String(action.name || 'tool');
  const input = summarizeInput(action.input).trim();
  const files = [...input.matchAll(/^\*\*\* (?:Add|Delete|Update) File: (.+)$/gm)].map((m) => m[1].trim());
  const shell = SHELL_TOOL.test(name);
  const fileEdit = files.length > 0 || /^(?:Edit|Write|MultiEdit|edit_file|write_file|replace_file_content|apply_patch|str_replace|create_file)$/i.test(name);
  const args = files.length ? files.join(', ') : fileEdit ? input.split('\n')[0] : input;
  const subject = fileEdit ? args.replaceAll('\\', '/').replace(/^\.\//, '') : args;
  const dir = String(action.workdir ?? action.input?.workdir ?? action.input?.cwd ?? cwd ?? '').replaceAll('\\', '/');
  const paths = /^[A-Z]:\/|^\/\//i.test(dir || subject) ? path.win32 : path.posix;
  const targets = fileEdit ? (files.length ? files : [subject]).map((f) =>
    paths.isAbsolute(dir) ? paths.resolve(dir, f) : paths.normalize(f)).sort() : null;
  const key = sha1(JSON.stringify(fileEdit ? ['edit', targets] : [shell ? 'shell' : name.toLowerCase(), dir, subject]));
  // Never persist code bodies, headers, arbitrary JSON arguments or credentials.
  const fileTool = /read|write|edit|patch|replace|file/i.test(name);
  let label = '';
  if (shell || fileTool || files.length) {
    label = subject.split('\n')[0];
    if (/^[{\[]|--?[\w-]*(?:token|password|secret|key)|Authorization\b|Bearer\b|(?:^|\s)-(?:[Hupd]|e|c|command)\s|(?:^|\s)(?:echo|printf|Set-Content|Write-Output)\s/i.test(label)) {
      label = shell ? (/^[\w./\\-]+/.exec(label)?.[0] || '') : '';
    }
  } else if (input.startsWith('{') && /^mcp[_.]/i.test(name)) {
    try {
      const { owner, repo } = JSON.parse(input);
      if ([owner, repo].every((v) => typeof v === 'string' && /^[\w.-]+$/.test(v))) label = owner + '/' + repo;
    } catch {}
  }
  const tool = action.blockedTool ? name + ' → ' + action.blockedTool : name;
  const operation = scrub([tool, label].filter(Boolean).join(' · ')).replace(/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/g, ' ').slice(0, 170);
  return { key, operation };
}

export function observeTool(action, cwd = '') {
  if (!action || action.pending) return null;
  if (action.kind === 'runtime') {
    if (['agent_api_quota', 'agent_api_login', 'agent_api_ready'].includes(action.status)) {
      const kind = { agent_api_quota: 'quota', agent_api_login: 'login', agent_api_ready: null }[action.status];
      return { key: 'agent_api', operation: 'Agent API', kind, ts: action.ts };
    }
    if (['quota_exhausted', 'quota_restored'].includes(action.status)) {
      return { key: 'quota', operation: 'API', kind: action.status === 'quota_restored' ? null : 'quota', ts: action.ts };
    }
    if (!['workspace_initializing', 'workspace_ready'].includes(action.status)) return null;
    return { key: 'workspace', operation: 'workspace', kind: action.status === 'workspace_ready' ? null : 'initializing', ts: action.ts };
  }
  if (action.kind && action.kind !== 'tool') return null;
  const kind = failureKind(action);
  const obs = { ...operationOf(action, cwd), kind, id: action.id, ts: action.ts };
  // A working login can establish a normal alternative to a failed SSH key.
  // It does not establish write access to any particular repository.
  if (kind === 'ssh' && GITHUB_HOST.test(String(action.output) + ' ' + summarizeInput(action.input))) obs.host = 'github.com';
  if (SHELL_TOOL.test(action.name) && /^\s*gh(?:\.exe)?\s+auth\s+status(?:\s+(?:--hostname|-h)\s+github\.com)?\s*$/i.test(summarizeInput(action.input))) {
    if (!action.isError && (action.exitCode == null || action.exitCode === 0) && /\blogged in to github\.com(?:\s|$)/i.test(action.output)) obs.githubLogin = true;
    else if (kind === 'login' && GITHUB_HOST.test(String(action.output) + ' ' + summarizeInput(action.input))) obs.githubLogin = false;
  }
  return obs;
}

// A retry only resolves its own operation. A successful file read after a
// denied write and a test from another directory are independent evidence.
export function unresolvedBlocks(observations, previous = [], githubLogin) {
  const blocks = new Map(previous.map((b) => [b.key, b]));
  let last = null;
  for (const obs of observations) {
    if (!obs) continue;
    const sameSshFailure = last?.kind === 'ssh' && last.key === obs.key && (!obs.id || last.id !== obs.id);
    const held = blocks.get(obs.key)?.kind === 'ssh';
    blocks.delete(obs.key);
    if (obs.kind && (obs.kind !== 'ssh' || held || obs.repeated || sameSshFailure)) blocks.set(obs.key, obs);
    if (obs.githubLogin !== undefined) githubLogin = obs.githubLogin;
    if (obs.key === 'workspace' && !obs.kind) {
      for (const [key, block] of blocks) if (block.kind === 'initializing') blocks.delete(key);
    }
    last = obs;
  }
  if (githubLogin) {
    for (const [key, block] of blocks) if (block.kind === 'ssh' && block.host === 'github.com') blocks.delete(key);
  }
  return [...blocks.values()];
}

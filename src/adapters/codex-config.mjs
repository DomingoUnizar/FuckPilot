// Edits of ~/.codex/config.toml. The file belongs to Codex and its user, who both keep writing to it, so we touch two
// things only: our own MCP server, and Codex's approvals of the hooks we remove or move. Every other byte stays.
import { normalizeCommandPath } from './common.mjs';

// Codex adds new settings right behind our server, in front of the closing comment. So these two comments never mean
// "everything in between is ours". They stay because versions before beta.3 look for them.
const MCP_START = '# >>> fuckpilot mcp >>>';
const MCP_END = '# <<< fuckpilot mcp <<<';

const KEY = String.raw`(?:[\w-]+|"(?:[^"\\]|\\.)*"|'[^']*')`;
const KEYS = new RegExp(KEY, 'g');
const TABLE = new RegExp(String.raw`^\s*\[\[?\s*(${KEY}(?:\s*\.\s*${KEY})*)\s*\]\]?\s*(?:#.*)?$`);
// Our server written by hand in another TOML form: a dotted key, or a key inside [mcp_servers].
const OTHER_FORM = /^\s*mcp_servers\s*\.\s*(["']?)fuckpilot\1\s*[.=]|^\s*\[\s*mcp_servers\s*\]\s*(?:#.*)?$(?:\r?\n(?!\s*\[).*)*?\r?\n\s*(["']?)fuckpilot\2\s*[.=]/m;

const newline = (text) => (text.includes('\r\n') ? '\r\n' : '\n');

function readKey(key) {
  if (key[0] === '"') try { return JSON.parse(key); } catch { /* an escape only TOML knows */ }
  return /^["']/.test(key) ? key.slice(1, -1) : key;
}

/** What this line leaves open for the next one: the quotes of a """ or ''' text, and the number of lists. */
function openAfter(line, { quotes, lists }) {
  let rest = line;
  for (;;) {
    if (quotes) {
      const end = (quotes === '"""' ? /^(?:[^\\]|\\.)*?"""/ : /^.*?'''/).exec(rest);
      if (!end) return { quotes, lists };
      rest = rest.slice(end[0].length);
    }
    const next = /"""|'''|[#[\]]|"(?:[^"\\]|\\.)*"|'[^']*'/.exec(rest);
    if (!next || next[0] === '#') return { quotes: '', lists };
    rest = rest.slice(next.index + next[0].length);
    quotes = ['"""', "'''"].includes(next[0]) ? next[0] : '';
    if (next[0] === '[') lists += 1;
    else if (next[0] === ']' && lists) lists -= 1;
  }
}

// ["a"] or [1] alone on a line of a list is one of its elements. [name] cannot be: there the list was never closed.
const ELEMENT = /^\s*\[+\s*(?:["'+\d-]|(?:true|false|inf|nan)\b)/;

/** All tables as line ranges [from, to). Comments and blank lines in front of a table are not part of the one before. */
function tables(lines) {
  const out = [];
  const nothing = { quotes: '', lists: 0 };
  let open = nothing;
  lines.forEach((raw, i) => {
    const line = raw.replace(/\r$/, '');
    const name = open.quotes || (open.lists && ELEMENT.test(line)) ? null : TABLE.exec(line)?.[1].match(KEYS).map(readKey);
    if (name) out.push({ name, from: i, to: i + 1 });
    else if (out.length && (open.quotes || !/^\s*(?:#|$)/.test(line))) out.at(-1).to = i + 1;
    open = name ? nothing : openAfter(line, open);
  });
  return out;
}

const isOurServer = ({ name }) => name[0] === 'mcp_servers' && name[1] === 'fuckpilot';

/** Drop these lines, and with each stretch the blank line in front of it. */
function without(text, lines, gone) {
  for (const i of [...gone]) if (i > 0 && !gone.has(i - 1) && !lines[i - 1].trim()) gone.add(i - 1);
  const kept = lines.filter((_, i) => !gone.has(i)).join('\n').replace(/[\r\n]+$/, '');
  return kept.trim() ? kept + newline(text) : '';
}

/** Add our MCP server, or correct how an existing entry starts it. What else is set for the server stays as it is. */
export function withServer(text, { command, args }) {
  const quote = (value) => JSON.stringify(String(value));
  const values = { command: quote(command), args: `[${args.map(quote).join(', ')}]` };
  const lines = text.split('\n');
  const table = tables(lines).find((t) => isOurServer(t) && t.name.length === 2);
  if (!table) {
    // a second entry of the same name would make the whole file unreadable for Codex
    if (OTHER_FORM.test(text)) return text;
    const rest = withoutServer(text).trimEnd();
    return [...(rest ? [rest, ''] : []), MCP_START, '[mcp_servers.fuckpilot]', `command = ${values.command}`, `args = ${values.args}`,
      'default_tools_approval_mode = "auto"', MCP_END, ''].join(newline(text));
  }
  const cr = lines[table.from].endsWith('\r') ? '\r' : '';
  for (const [key, value] of Object.entries(values)) {
    const at = lines.findIndex((line, i) => i > table.from && i < table.to && new RegExp(`^\\s*${key}\\s*=`).test(line));
    const from = at < 0 ? table.from + 1 : at;
    let to = at < 0 ? from : from + 1;
    // a list may run over several lines
    const open = () => {
      const brackets = lines.slice(from, to).join('\n').replace(/"(?:[^"\\]|\\.)*"|'[^']*'|#.*/g, '');
      return brackets.split('[').length > brackets.split(']').length;
    };
    while (at >= 0 && to < table.to && open()) to += 1;
    lines.splice(from, to - from, `${key} = ${value}${cr}`);
    table.to += 1 - (to - from);
  }
  return lines.join('\n');
}

/** Take our MCP server out, with whatever Codex or the user set for it. */
export function withoutServer(text) {
  const lines = text.split('\n');
  const gone = new Set();
  lines.forEach((line, i) => { if ([MCP_START, MCP_END].includes(line.trim())) gone.add(i); });
  for (const t of tables(lines).filter(isOurServer)) for (let i = t.from; i < t.to; i++) gone.add(i);
  return gone.size ? without(text, lines, gone) : text;
}

/** Where every hook stands: hook object -> "stop:0:0". */
export function hookSpots(hooks) {
  const spots = new Map();
  for (const [event, groups] of Object.entries(hooks || {})) {
    const name = event.replace(/(?!^)[A-Z]/g, (c) => `_${c}`).toLowerCase();
    if (!Array.isArray(groups)) continue;
    groups.forEach((group, i) => (Array.isArray(group?.hooks) ? group.hooks : []).forEach((hook, j) => spots.set(hook, `${name}:${i}:${j}`)));
  }
  return spots;
}

/**
 * Codex files an approval under the place of the hook, "<hooks.json>:<event>:<group>:<hook>". When we take one of ours
 * out, the hooks of other tools behind it move up, and without this Codex would stop running them until its user approves
 * them again. The approval still only fits the exact hook it was given for: Codex compares the hash.
 */
export function moveApprovals(text, hooksFile, before, after) {
  const moved = new Map([...before].filter(([hook, spot]) => after.get(hook) !== spot).map(([hook, spot]) => [spot, after.get(hook) ?? null]));
  if (!moved.size) return text;
  const lines = text.split('\n');
  const gone = new Set();
  const state = tables(lines).filter(({ name }) => name[0] === 'hooks' && name[1] === 'state');
  for (const { name, from, to } of state) {
    const [, file, spot] = (name.length === 3 && /^(.*):([a-z_]+:\d+:\d+)$/.exec(name[2])) || [];
    if (!moved.has(spot) || normalizeCommandPath(file) !== normalizeCommandPath(hooksFile)) continue;
    if (moved.get(spot)) lines[from] = lines[from].replace(new RegExp(`:${spot}(?=["']\\s*\\])`), `:${moved.get(spot)}`);
    else for (let i = from; i < to; i++) gone.add(i);
  }
  if (!gone.size) return lines.join('\n');
  // Codex wrote the heading [hooks.state] along with the first approval; it goes with the last one
  if (state.every((t) => gone.has(t.from) || (t.name.length === 2 && t.to === t.from + 1))) for (const t of state) gone.add(t.from);
  return without(text, lines, gone);
}

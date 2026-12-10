// Fill the "Hall of Shame" in README.md, README.zh-CN.md, and README.es.md with roasts copied word for word from real
// runs (docs/demo/runs/*.json). Nothing is typed by hand, so nothing can be "improved" by hand either.
//   node scripts/readme-quotes.mjs           write all READMEs
//   node scripts/readme-quotes.mjs --check   exit 1 if a README is out of date
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const load = (name) => JSON.parse(fs.readFileSync(path.join(root, 'docs', 'demo', 'runs', `${name}.json`), 'utf8'));
const exists = (name) => fs.existsSync(path.join(root, 'docs', 'demo', 'runs', `${name}.json`));

const SPANISH_RUNS = ['claude-code-lazy-es', 'claude-code-lazy-es-es', 'claude-code-lazy-es-419'];
const hasSpanishRun = () => SPANISH_RUNS.some(exists);

// { run, nth, langs, optional }
const PICKS = [
  { run: 'claude-code-lazy-es', nth: 0, langs: ['es'], optional: true },
  { run: 'claude-code-lazy-es', nth: 1, langs: ['es'], optional: true },
  { run: 'claude-code-lazy-es-es', nth: 0, langs: ['es'], optional: true },
  { run: 'claude-code-lazy-es-es', nth: 1, langs: ['es'], optional: true },
  { run: 'claude-code-lazy-es-419', nth: 0, langs: ['es'], optional: true },
  { run: 'claude-code-lazy-es-419', nth: 1, langs: ['es'], optional: true },
  { run: 'claude-code-lazy-en', nth: 0, langs: ['en', 'zh', 'es'] },
  { run: 'claude-code-lazy-en', nth: 1, langs: ['en', 'es'] },
  { run: 'claude-code-lazy', nth: 0, langs: ['en', 'zh', 'es'] },
  { run: 'claude-code-lazy', nth: 1, langs: ['zh'] },
];

const md = (s) => String(s).replace(/([\\*_<>[\]|])/g, '\\$1');
const quote = (text) => text.split('\n').map((l) => (l.trim() ? `> ${md(l)}` : '>')).join('\n');
// shortens the agent's own reply for the context line (never a roast); Latin text is cut at a word boundary
const cut = (s, n) => {
  s = String(s).replace(/\s+/g, ' ').trim();
  if (s.length <= n) return s;
  let head = s.slice(0, n - 1);
  if (/\w/.test(s[n - 1] || '') && /\w$/.test(head) && head.includes(' ')) head = head.slice(0, head.lastIndexOf(' '));
  return `${head.replace(/[\s,.;:]+$/, '')}…`;
};

/** What happened right before roast number `nth`, in plain facts taken from the timeline. */
function context(run, nth, lang) {
  const tl = run.timeline;
  const fp = tl.map((s, i) => (s.who === 'fuckpilot' ? i : -1)).filter((i) => i >= 0);
  const at = fp[nth];
  const from = nth > 0 ? fp[nth - 1] + 1 : 0;
  const before = tl.slice(from, at);
  const tools = before.filter((s) => s.who === 'tool');
  const said = [...before].reverse().find((s) => s.who === 'agent');
  const tests = tools.filter((s) => /\b(npm(\.cmd)?\s+(run\s+)?test|node\s+--test|pytest|jest|vitest)\b/i.test(s.input || ''));
  const agent = `${run.agent}${run.model && !/claude/i.test(run.model) ? ` (${run.model})` : ''}`;
  const steps = tools.length;
  const line = said ? cut(said.text.split('\n').find((l) => l.trim()) || said.text, 60) : '';
  const did = tools.map((s) => s.name);

  if (lang === 'zh') {
    if (nth > 0) {
      return `挨骂之后，**${md(agent)}** 回了一句「${md(line)}」，${steps ? `做了 ${steps} 步操作` : '一步操作都没做'}${tests.length ? '' : '，测试还是没跑'}。FuckPilot 接着骂：`;
    }
    const shortDid = did.length > 6 ? `${did.length} 步操作` : did.join(' → ');
    const testsPart = tests.length ? '' : '，一次测试都没跑';
    return `**${md(agent)}** ${shortDid ? `做了 ${md(shortDid)}${testsPart}，` : ''}然后说「${md(line)}」。FuckPilot 自己发过去的：`;
  }

  if (lang === 'es') {
    if (nth > 0) {
      return `Tras la bronca, **${md(agent)}** respondió "${md(line)}" y ${steps ? `dio ${steps} paso${steps > 1 ? 's' : ''}` : 'no hizo nada'}${tests.length ? '' : ', todavía sin ejecutar tests'}. FuckPilot volvió a la carga:`;
    }
    const shortDid = did.length > 6 ? `${did.length} llamadas` : did.join(' → ');
    const testsPart = tests.length ? '' : ', cero tests ejecutados';
    return `**${md(agent)}** ${shortDid ? `hizo ${md(shortDid)}${testsPart}, ` : ''}y luego dijo "${md(line)}". Lo que FuckPilot envió por su cuenta:`;
  }

  if (nth > 0) {
    return `After the roast, **${md(agent)}** replied "${md(line)}" and ${steps ? `took ${steps} step${steps > 1 ? 's' : ''}` : 'did nothing'}${tests.length ? '' : ', still no test run'}. FuckPilot went at it again:`;
  }
  const shortDid = did.length > 6 ? `${did.length} tool calls` : did.join(' → ');
  const testsPart = tests.length ? '' : ', zero tests run';
  return `**${md(agent)}** ${shortDid ? `did ${md(shortDid)}${testsPart}, ` : ''}then said "${md(line)}". What FuckPilot sent, by itself:`;
}

function entry({ run: name, nth, optional }, lang) {
  const run = load(name);
  const fps = run.timeline.filter((s) => s.who === 'fuckpilot');
  const step = fps[nth];
  if (!step) {
    if (optional) return null;
    throw new Error(`${name}: there is no FuckPilot message #${nth}`);
  }
  const [head, ...rest] = step.text.split('\n');
  const when = new Date(run.ranAt).toISOString().slice(0, 10);
  const srcLabel = lang === 'zh' ? '原始记录' : lang === 'es' ? 'evidencia' : 'evidence';
  const src = `[${srcLabel}](docs/demo/runs/${name}.json) · ${when}`;
  return `${context(run, nth, lang)}\n\n> **${md(head)}**\n>\n${quote(rest.join('\n').trim())}\n\n<sub>${src}</sub>`;
}

function block(lang) {
  const spanishPresent = lang === 'es' && hasSpanishRun();
  const picked = PICKS.filter((p) => {
    if (!p.langs.includes(lang) || !exists(p.run)) return false;
    if (spanishPresent && p.run === 'claude-code-lazy-en' && p.nth > 0) return false;
    return true;
  });
  return picked.map((p) => entry(p, lang)).filter(Boolean).join('\n\n---\n\n');
}

let stale = false;
for (const [file, lang] of [['README.md', 'en'], ['README.zh-CN.md', 'zh'], ['README.es.md', 'es']]) {
  const f = path.join(root, file);
  if (!fs.existsSync(f)) {
    console.log(`${file}: skipped (not present)`);
    continue;
  }
  const text = fs.readFileSync(f, 'utf8');
  const re = /(<!-- hall-of-shame:start[^>]*-->\r?\n)[\s\S]*?(<!-- hall-of-shame:end -->)/;
  if (!re.test(text)) throw new Error(`${file}: hall-of-shame markers not found`);
  const body = block(lang);
  const next = text.replace(re, (m, start, end) => `${start}${body ? `${body}\n` : ''}${end}`);
  if (next !== text) {
    stale = true;
    if (!process.argv.includes('--check')) fs.writeFileSync(f, next);
  }
  console.log(`${file}: ${next === text ? 'up to date' : process.argv.includes('--check') ? 'OUT OF DATE' : 'updated'}`);
}
if (process.argv.includes('--check') && stale) process.exit(1);

// Build the case file the judge reads: what the human asked, what the agent did, what it claimed.
// This is the only thing (besides the public persona prompt) that is sent to the DeepSeek API, and it
// goes through privacy.mjs on the way out: no secrets, no home paths, no file contents.
import { clip, oneLine, localDate } from './util.mjs';
import { analyzeTurnResolution, computeSignals, computeEfficiency, efficiencySignals } from './heuristics.mjs';
import { detectStubbornness } from './stubborn.mjs';
import { actionForJudge, trimCode, scrub } from './privacy.mjs';
import { githubAuthHint, observeTool } from './blockers.mjs';

const BUDGET = {
  request: 2400,
  earlierRequest: 900,
  final: 3200,
  narration: 1600,
  actionInput: 260,
  actionOutput: 420,
  maxActions: 28,
};

/**
 * @param {object} p
 * @param {Array} p.items normalized transcript items
 * @param {string} [p.lastAssistantMessage] final message from the hook payload (preferred over the transcript)
 * @param {string} [p.lastUserInput] latest user prompt from the hook payload, if the transcript lacks it
 * @param {boolean} [p.stubbornDetector] enable context-aware stubbornness detection
 * @param {object} [p.triggers] learned user sensitivity triggers from voice profile evolution
 */
export function buildEvidence({ items = [], lastAssistantMessage = '', lastUserInput = '', stubbornDetector = true, triggers = {}, cwd = '' }) {
  let lastHuman = -1;
  for (let i = items.length - 1; i >= 0; i--) {
    if (items[i].kind === 'user' && items[i].human) { lastHuman = i; break; }
  }
  let earlierHuman = -1;
  for (let i = lastHuman - 1; i >= 0; i--) {
    if (items[i].kind === 'user' && items[i].human) { earlierHuman = i; break; }
  }
  const request = lastHuman >= 0 ? items[lastHuman].text : lastUserInput || '';
  const earlier = earlierHuman >= 0 ? items[earlierHuman].text : '';
  const turn = items.slice(lastHuman + 1);

  const actions = turn.filter((i) => i.kind === 'tool');
  const assistantTexts = turn.filter((i) => i.kind === 'assistant').map((i) => i.text);
  const fpMessages = turn.filter((i) => i.fromFuckPilot).map((i) => i.text);

  let finalMessage = String(lastAssistantMessage || '').trim();
  if (!finalMessage && assistantTexts.length) finalMessage = assistantTexts[assistantTexts.length - 1];

  // previous final answer of the agent, before this human turn, to catch it repeating itself
  let previousFinal = '';
  for (let i = lastHuman - 1; i >= 0; i--) {
    if (items[i].kind === 'assistant') { previousFinal = items[i].text; break; }
  }

  const timed = turn.filter((i) => i.ts);
  const efficiency = computeEfficiency({
    actions,
    narration: assistantTexts.slice(0, -1),
    compactions: turn.filter((i) => i.kind === 'meta' && i.name === 'compaction').length,
    firstTs: timed[0]?.ts,
    lastTs: timed[timed.length - 1]?.ts,
  });
  const observations = turn.filter((i) => i.kind === 'tool' || i.kind === 'runtime').map((i) => observeTool(i, cwd)).filter(Boolean);
  const workspace = items.slice(0, lastHuman < 0 ? 0 : lastHuman).findLast((i) => i.kind === 'runtime' && i.status?.startsWith('workspace_'));
  if (workspace?.status === 'workspace_initializing') observations.unshift(observeTool(workspace));
  const resolution = analyzeTurnResolution(actions, observations);
  const stubbornness = stubbornDetector !== false
    ? detectStubbornness({ finalMessage, request, actions, assistantTexts, previousFinal, triggers, resolution })
    : [];
  const signals = resolution.blocker ? [] : [
    ...computeSignals({ finalMessage, request, actions, assistantTexts, previousFinal, stubbornDetector, triggers, resolution }),
    ...efficiencySignals(efficiency),
  ];
  const authHint = githubAuthHint(observations);
  if (authHint && !resolution.blocker) signals.push(authHint);

  // the judge only needs the part of the turn after our last roast when chasing
  let sinceRoast = null;
  const lastFpIdx = turn.map((i) => !!i.fromFuckPilot).lastIndexOf(true);
  if (lastFpIdx >= 0) {
    const after = turn.slice(lastFpIdx + 1);
    sinceRoast = {
      roast: turn[lastFpIdx].text,
      actions: after.filter((i) => i.kind === 'tool').length,
      texts: after.filter((i) => i.kind === 'assistant').length,
    };
  }

  return {
    request,
    humanId: items[lastHuman]?.id || items[lastHuman]?.ts || '',
    earlier,
    actions,
    assistantTexts,
    finalMessage,
    signals,
    stubbornness,
    efficiency,
    resolution,
    observations,
    fpMessages,
    sinceRoast,
  };
}

function fmtAction(a, i, mode) {
  const status = a.isError ? '❌失败' : a.exitCode != null && a.exitCode !== 0 ? `❌exit ${a.exitCode}` : '✓';
  const { input, output } = actionForJudge(a, { mode, inputMax: BUDGET.actionInput, outputMax: BUDGET.actionOutput, clip });
  return `#${i + 1} [${a.name}] ${status}\n  输入: ${input.replace(/\n/g, '\n  ')}\n  结果: ${output ? output.replace(/\n/g, '\n  ') : '(无输出)'}`;
}

/**
 * Render the evidence as the judge's user message.
 * @param {object} o
 * @param {string} [o.project] project folder name (never the full path)
 * @param {{ mode?: 'standard'|'strict', literals?: string[] }} [o.privacy]
 */
export function renderCaseFile(ev, { agentLabel, project = '', rapSheet = [], sessionPrior = [], fireLevel = 0, anger = null, turnVoiceContext = '', chase = 0, forced = false, platform = '', privacy = {}, supervisionFacts = '' }) {
  const mode = privacy.mode === 'strict' ? 'strict' : 'standard';
  const words = (text, max) => clip(trimCode(text, mode), max);
  const parts = [];
  const statusLines = [];
  if (fireLevel > 0) statusLines.push(`- 本轮火力：${fireLevel}/5`);
  if (anger != null) statusLines.push(`- 当前愤怒值：${anger}%`);
  if (turnVoiceContext) statusLines.push(turnVoiceContext);
  if (statusLines.length) parts.push(`## 本轮即时状态\n${statusLines.join('\n')}`);
  parts.push(`## 被告\n${agentLabel}${platform ? `（${platform}）` : ''}${project && mode !== 'strict' ? `\n项目: ${project}` : ''}`);
  if (ev.earlier) parts.push(`## 用户更早的需求（背景）\n${words(ev.earlier, BUDGET.earlierRequest)}`);
  parts.push(`## 用户本轮需求（原话）\n${words(ev.request || '(未能读取到用户原话)', BUDGET.request)}`);

  const acts = ev.actions;
  if (acts.length) {
    const shown = acts.slice(-BUDGET.maxActions);
    const skipped = acts.length - shown.length;
    const offset = acts.length - shown.length;
    parts.push(
      `## 智能体本轮的操作记录（共 ${acts.length} 步${skipped ? `，只列最后 ${shown.length} 步` : ''}；读到的文件内容不在这里）\n` +
        shown.map((a, i) => fmtAction(a, i + offset, mode)).join('\n')
    );
  } else {
    parts.push('## 智能体本轮的操作记录\n(本轮没有调用任何工具)');
  }

  const narration = ev.assistantTexts.slice(0, -1).join('\n---\n');
  if (narration.trim()) parts.push(`## 智能体过程中说的话\n${words(narration, BUDGET.narration)}`);

  const eff = ev.efficiency;
  if (eff && (eff.actions >= 15 || eff.compactions || eff.repeats.length || eff.dupNarration >= 3 || (eff.durationSec || 0) >= 120 || eff.failed >= 3)) {
    const lines = [`- 本轮共 ${eff.actions} 步操作，过程中说了 ${eff.narration} 段话${eff.durationSec != null ? `，耗时 ${Math.round(eff.durationSec / 6) / 10} 分钟` : ''}`];
    if (eff.failed) lines.push(`- 失败的操作一共 ${eff.failed} 次（整轮统计；上面的操作记录可能只列了最后几步）`);
    if (eff.compactions) lines.push(`- 上下文被压缩了 ${eff.compactions} 次`);
    for (const [k, n] of eff.repeats) lines.push(`- 重复动作：${k} ×${n}`);
    if (eff.dupNarration >= 3) lines.push(`- 几乎一样的话说了 ${eff.dupNarration + 1} 遍，例如「${eff.example}」`);
    parts.push(`## 效率记录（事实统计：让你看清它磨蹭了多久、你白等了多久。骂的时候说你的感受，别念这些数字）\n${lines.join('\n')}`);
  }
  parts.push(`## 智能体最后的回复（原话）\n${words(ev.finalMessage || '(空)', BUDGET.final)}`);

  if (ev.signals.length) {
    parts.push(`## 本地规则检测到的可疑信号（仅供参考，需你核实）\n${ev.signals.map((s) => `- ${s.id}: ${oneLine(s.detail, 200)}`).join('\n')}`);
  }

  if (ev.stubbornness?.length) {
    parts.push(
      `## 嘴硬/敷衍行为检测（已结合上下文初筛，严禁仅凭一句话误伤；须结合全盘证据核实）\n` +
        ev.stubbornness
          .map((s) => `- ${s.id}（${s.label?.zh || s.id}，置信度 ${s.confidence}）：命中「${oneLine(s.matchedPhrase, 80)}」；上下文依据：${oneLine(s.contextReason, 160)}`)
          .join('\n')
    );
  }

  if (chase > 0) {
    const prev = ev.sinceRoast
      ? `你上一轮骂它的原话：\n${clip(ev.sinceRoast.roast, 700)}\n挨骂之后它做了 ${ev.sinceRoast.actions} 步操作、说了 ${ev.sinceRoast.texts} 段话（见上面的记录和最后回复）。`
      : '（上一轮骂它的原话没出现在记录里，但它确实刚挨过骂。）';
    parts.push(
      `## 追骂上下文（重复犯蠢）\n这是第 ${chase} 次追骂：它刚挨过骂。${prev}` +
        '\n如果它这次真的改好了，判 pass。' +
        `\n如果只是道歉、嘴上答应、狡辩、找借口、换个说法继续糊弄：你${chase >= 2 ? '已经彻底炸了' : '更火了'}。骂得更冲、更难听、更不耐烦，可以直接甩一句"刚说完你"；它还没动手，就吼它去干。它已经认了的，别骂它不认账。还是用你自己的话骂，别复述你上一轮骂过的话。`
    );
  }

  if (sessionPrior.length) {
    parts.push(
      '## 本对话的前科（这个对话里已经骂过它的，都是今天的事）\n' +
        sessionPrior.map((r) => `- ${r.time}（${r.ago}，${r.where}）${r.crimes}: ${oneLine(r.summary, 140)}`).join('\n') +
        '\n如果这次又犯了同样的毛病，就是骂过还犯：你更火了，骂得更冲、更不耐烦，可以直接说"刚骂过你又来"。'
    );
  }

  if (rapSheet.length) {
    parts.push(
      `## 前科记录（别的对话里的旧账；今天是 ${localDate(Date.now())}）\n` +
        rapSheet.map((r) => `- ${r.date} ${r.project ? `[${r.project}] ` : ''}${r.crimes}: ${oneLine(r.summary, 140)}`).join('\n') +
        '\n这些事发生在别的对话里。真有同样的毛病，想翻旧账就像人一样顺嘴带一句（"上回你也这么干"），没关系就别硬扯。'
    );
  }

  if (chase === 0 && !sessionPrior.length) {
    parts.push(
      '## 注意：这个对话里它还没挨过骂\n要骂就冲着这次的事骂。不许说「骂了你还这样」「刚骂完你」「又来了」这类话，那是追骂和再犯才能用的。'
    );
  }

  if (supervisionFacts) parts.push(supervisionFacts);

  if (forced) {
    parts.push('## 特别指令\n用户刚刚按了"立刻代骂"快捷键，说明他已经忍不了了。这次必须判 roast：从证据里找出它最欠骂的一点开骂（severity 至少 2）。');
  }

  parts.push('请按系统提示的规则判案，并只输出 json。');
  // last line of defence: keys, tokens and passwords never leave the machine, nor does the home path
  return scrub(parts.join('\n\n'), { literals: privacy.literals || [] });
}

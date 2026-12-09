// Build the case file the judge reads: what the human asked, what the agent did, what it claimed.
import { clip, oneLine } from './util.mjs';
import { computeSignals, computeEfficiency, efficiencySignals } from './heuristics.mjs';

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
 */
export function buildEvidence({ items = [], lastAssistantMessage = '', lastUserInput = '' }) {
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
  const signals = [...computeSignals({ finalMessage, actions, assistantTexts, previousFinal }), ...efficiencySignals(efficiency)];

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
    earlier,
    actions,
    assistantTexts,
    finalMessage,
    signals,
    efficiency,
    fpMessages,
    sinceRoast,
  };
}

function fmtAction(a, i) {
  const status = a.isError ? '❌失败' : a.exitCode != null && a.exitCode !== 0 ? `❌exit ${a.exitCode}` : '✓';
  const input = clip(String(a.input || '').trim(), BUDGET.actionInput);
  const output = clip(String(a.output || '').trim(), BUDGET.actionOutput);
  return `#${i + 1} [${a.name}] ${status}\n  输入: ${input.replace(/\n/g, '\n  ')}\n  结果: ${output ? output.replace(/\n/g, '\n  ') : '(无输出)'}`;
}

/** Render the evidence as the judge's user message. */
export function renderCaseFile(ev, { agentLabel, cwd, rapSheet = [], chase = 0, forced = false, platform = '' }) {
  const parts = [];
  parts.push(`## 被告\n${agentLabel}${platform ? `（${platform}）` : ''}${cwd ? `\n项目目录: ${cwd}` : ''}`);
  if (ev.earlier) parts.push(`## 用户更早的需求（背景）\n${clip(ev.earlier, BUDGET.earlierRequest)}`);
  parts.push(`## 用户本轮需求（原话）\n${clip(ev.request || '(未能读取到用户原话)', BUDGET.request)}`);

  const acts = ev.actions;
  if (acts.length) {
    const shown = acts.slice(-BUDGET.maxActions);
    const skipped = acts.length - shown.length;
    const offset = acts.length - shown.length;
    parts.push(
      `## 智能体本轮的操作记录（共 ${acts.length} 步${skipped ? `，只列最后 ${shown.length} 步` : ''}）\n` +
        shown.map((a, i) => fmtAction(a, i + offset)).join('\n')
    );
  } else {
    parts.push('## 智能体本轮的操作记录\n(本轮没有调用任何工具)');
  }

  const narration = ev.assistantTexts.slice(0, -1).join('\n---\n');
  if (narration.trim()) parts.push(`## 智能体过程中说的话\n${clip(narration, BUDGET.narration)}`);

  const eff = ev.efficiency;
  if (eff && (eff.actions >= 15 || eff.compactions || eff.repeats.length || eff.dupNarration >= 3 || (eff.durationSec || 0) >= 120)) {
    const lines = [`- 本轮共 ${eff.actions} 步操作，过程中说了 ${eff.narration} 段话${eff.durationSec != null ? `，耗时 ${Math.round(eff.durationSec / 6) / 10} 分钟` : ''}`];
    if (eff.compactions) lines.push(`- 上下文被压缩了 ${eff.compactions} 次`);
    for (const [k, n] of eff.repeats) lines.push(`- 重复动作：${k} ×${n}`);
    if (eff.dupNarration >= 3) lines.push(`- 几乎一样的话说了 ${eff.dupNarration + 1} 遍，例如「${eff.example}」`);
    parts.push(`## 效率记录（这些都是事实统计）\n${lines.join('\n')}`);
  }
  parts.push(`## 智能体最后的回复（原话）\n${clip(ev.finalMessage || '(空)', BUDGET.final)}`);

  if (ev.signals.length) {
    parts.push(`## 本地规则检测到的可疑信号（仅供参考，需你核实）\n${ev.signals.map((s) => `- ${s.id}: ${oneLine(s.detail, 200)}`).join('\n')}`);
  }

  if (chase > 0 && ev.sinceRoast) {
    parts.push(
      `## 追骂上下文\n这是第 ${chase} 次追骂。你上一轮骂它的原话：\n${clip(ev.sinceRoast.roast, 700)}\n挨骂之后它做了 ${ev.sinceRoast.actions} 步操作、说了 ${ev.sinceRoast.texts} 段话（见上面的记录和最后回复）。` +
        '\n如果它这次真的改好了，判 pass；如果只是道歉、嘴上答应、换个说法继续糊弄，加大火力追骂。'
    );
  }

  if (rapSheet.length) {
    parts.push(
      `## 前科记录（今天是 ${new Date().toISOString().slice(0, 10)}；翻旧账用，挑最相关的一条，没关系就别硬扯）\n` +
        rapSheet.map((r) => `- ${r.date} ${r.project ? `[${r.project}] ` : ''}${r.crimes}: ${oneLine(r.summary, 140)}`).join('\n')
    );
  }

  if (forced) {
    parts.push('## 特别指令\n用户刚刚按了"立刻代骂"快捷键，说明他已经忍不了了。这次必须判 roast：从证据里找出它最欠骂的一点开骂（severity 至少 2）。');
  }

  parts.push('请按系统提示的规则判案，并只输出 json。');
  return parts.join('\n\n');
}

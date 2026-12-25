// Build the case file the judge reads: what the human asked, what the agent did, what it claimed.
// This is the only thing (besides the public persona prompt) that is sent to the DeepSeek API, and it
// goes through privacy.mjs on the way out: no secrets, no home paths, no file contents.
import { clip, oneLine, localDate } from './util.mjs';
import { analyzeTurnResolution, computeSignals, computeEfficiency, efficiencySignals } from './heuristics.mjs';
import { detectStubbornness } from './stubborn.mjs';
import { actionForJudge, trimCode, scrub } from './privacy.mjs';
import { githubAuthHint, observeTool } from './blockers.mjs';
import { buildFacts, isBoundary } from './facts.mjs';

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
export function buildEvidence({ items = [], lastAssistantMessage = '', lastUserInput = '', stubbornDetector = true, triggers = {}, cwd = '', toolHost = true, inProgress = false }) {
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
  const facts = buildFacts({ items, lastHuman, request, finalMessage, toolHost, inProgress });
  const efficiency = computeEfficiency({
    events: facts.events,
    actions,
    narration: assistantTexts.slice(0, -1),
    compactions: turn.filter((i) => i.kind === 'meta' && i.name === 'compaction').length,
    firstTs: timed[0]?.ts,
    lastTs: timed[timed.length - 1]?.ts,
  });
  const observations = turn.filter((i) => i.kind === 'tool' || i.kind === 'runtime').map((i) => observeTool(i, cwd)).filter(Boolean);
  const workspace = items.slice(0, lastHuman < 0 ? 0 : lastHuman).findLast((i) => i.kind === 'runtime' && i.status?.startsWith('workspace_'));
  if (workspace?.status === 'workspace_initializing') observations.unshift(observeTool(workspace));
  const resolution = analyzeTurnResolution(actions, observations, facts.events);
  const stubbornness = stubbornDetector !== false
    ? detectStubbornness({ finalMessage, request, actions, assistantTexts, previousFinal, triggers, resolution })
    : [];
  const signals = resolution.blocker ? [] : [
    ...computeSignals({ finalMessage, request, actions, assistantTexts, previousFinal, stubbornDetector, triggers, resolution, stubbornness, events: facts.events }),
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

  let segStart = 0;
  for (let i = turn.length - 1; i >= 0; i--) {
    if (isBoundary(turn[i])) { segStart = i + 1; break; }
  }
  Object.defineProperty(facts, 'context', {
    enumerable: false,
    value: {
      actions, inProgress, blocked: !!resolution.blocker,
      // quotes must be the agent's or the user's own words
      texts: [request, earlier, finalMessage, ...assistantTexts],
      segmentTexts: [finalMessage, ...turn.slice(segStart).filter((i) => i.kind === 'assistant').map((i) => i.text)],
      numberTexts: [request, earlier, finalMessage, ...assistantTexts],
      outputs: actions.filter((a, i) => facts.events[i]?.kind === 'verify').map((a) => String(a.output || '').slice(-6000)),
    },
  });

  return {
    request,
    facts,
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

const SEGMENT_ZH = {
  execution: '执行段',
  reply_to_roast: '挨骂后回复',
  relay: '转达/回复消息',
  answer: '回答问题',
  plan: '讨论方案',
  discussion: '讨论/说明',
  no_action_on_request: '要动手却没动',
  chat: '网页聊天',
};
const LEVEL_ZH = { notice: '提醒', check: '要求核查', rework: '要求返工' };
const WANTED_ZH = { edit: '改文件', read: '读', verify: '测/构建', push: '推送', delegate: '派给别的智能体' };

/** The verified facts, rendered for the judge. Every count here is computed from the tool events. */
export function renderFacts(facts, { finalMessage = '' } = {}) {
  if (!facts) return '';
  const lines = [];
  const seg = facts.segment;
  lines.push(`- 最新段（最后收消息后）：${SEGMENT_ZH[seg.kind] || seg.kind}${seg.actions ? `，共 ${seg.actions} 步（#${seg.first} 起）` : ''}`);
  if (seg.kind !== 'execution' && seg.exempt) lines.push('- 这段本不需要跑命令：没跑不算罪，只有假话算。');
  const c = facts.counts;
  // a call without a result is neither a success nor nothing
  const blind = facts.events.filter((e) => e.unexported);
  const kinds = [...new Set(blind.map((e) => WANTED_ZH[e.wanted] || '其他'))]
    .map((name) => `${name} ${blind.filter((e) => (WANTED_ZH[e.wanted] || '其他') === name).length}`).join('，');
  lines.push(`- 本轮：共 ${c.actions} 步（改文件 ${c.edits}，读 ${c.reads}，测/构建 ${c.verifies}，失败 ${c.failed}${blind.length ? `；另有 ${blind.length} 步宿主没给结果，成败不明：${kinds}` : ''}）`);
  const edits = Object.entries(facts.edits);
  if (edits.length) lines.push(`- 改过文件：${edits.map(([f, n]) => `${f}×${n}`).join('，')}`);
  const reads = Object.entries(facts.reads).filter(([, n]) => n >= 2).sort((a, b) => b[1] - a[1]).slice(0, 5);
  if (reads.length) lines.push(`- 读了不止一遍的文件：${reads.map(([f, n]) => `${f}×${n}`).join('，')}`);
  for (const r of facts.runs.slice(0, 6)) {
    lines.push(`- 同一条命令跑了 ${r.count} 次（失败 ${r.failed} 次，#${r.idx.join(' #')}）：${r.cmd.slice(0, 120)}${r.changedBetween ? '；每两次之间都改过东西，是在迭代，不是原地打转' : '；中间什么都没改'}`);
  }
  for (const e of (facts.events || []).filter((x) => x.inlineCopy && x.i > (facts.lastEdit || 0))) {
    lines.push(`- #${e.i} 是把函数复制进命令里跑的（没有加载任何文件），跑的不是改过的那份代码，它的输出不能证明改动是对的`);
  }
  const v = facts.verify;
  if (facts.toolBodiesMissing) lines.push('- 有工具调用，但宿主没有导出输入或输出。不能据此说它没跑测试，也不能把缺字段当成空输出。');
  else if (v.uncertain && facts.events.findLast(e => e.mayBeTest || e.testRun)?.mayBeTest) {
    lines.push('- 有未分类的外部工具，不能按命令计数断言没验证或已通过。请核对工具的实际输出。');
  }
  else if (v.last) lines.push(`- 最后一次测试/构建：#${v.last.i} ${v.last.failed ? '失败' : v.last.countUnknown ? (v.last.exitUnknown ? '跑过，成败不明' : '测试数量不明') : v.last.zeroTests ? '通过但零测试' : '通过'}${facts.lastEdit ? `；末次改动 #${facts.lastEdit}${v.uncertain ? '，验证不明' : v.afterLastEdit ? '，之后验证过' : '，之后没有效验证'}` : ''}`);
  else lines.push(`- 本轮没有跑任何测试/构建${c.priorVerifies ? `（此前跑过 ${c.priorVerifies} 次${v.priorPass ? '，有通过' : ''}）` : ''}`);
  if (v.baselineFail) lines.push(`- 它动手改之前（#${v.baselineFail}）测试就已经失败了`);
  const standingTests = facts.testEdits.filter((t) => !t.superseded);
  for (const t of standingTests) lines.push(`- 改了测试文件 #${t.i} ${t.file}${t.weakens ? '：删了断言或跳过了测试' : t.restores ? '：已由这次改动恢复/补强测试' : ''}`);
  const supersededTests = facts.testEdits.filter((t) => t.superseded);
  if (supersededTests.length) lines.push(`- 更早的测试改动（#${supersededTests.map((t) => t.i).join(' #')}）已被该文件后续改动覆盖`);
  for (const p of facts.pushes) lines.push(`- 推送 #${p.i}：${p.cmd.slice(0, 100)}${p.failed ? '（失败）' : ''}`);
  if (facts.minutes != null && facts.minutes >= 2) lines.push(`- 本轮耗时约 ${Math.round(facts.minutes)} 分钟`);
  const finalTrimmed = String(finalMessage || '').trim();
  const claims = facts.claims.filter((x, i, all) => all.findIndex(y => y.quote === x.quote) === i
    && !(finalTrimmed && String(x.quote || '').trim() === finalTrimmed));
  const quotes = (list) => list.slice(0, 4).map((x) => `「${x.quote.slice(0, 80)}」`).join(' ');
  const latest = claims.filter((x) => !x.earlier);
  const earlier = claims.filter((x) => x.earlier);
  if (latest.length) lines.push(`- 它最后的说法：${quotes(latest)}`);
  if (earlier.length) lines.push(`- 它更早的说法（${facts.tookBack === 'yes' ? '最后的回复已经改口，不再算数' : '不是最后的回复'}）：${quotes(earlier)}`);
  if (facts.findings.length) {
    lines.push('- 规则核实过的问题（括号里是这个问题最多能到的干预等级）：');
    for (const f of facts.findings) lines.push(`  - ${f.crime}（${LEVEL_ZH[f.level]}）：${f.detail || f.id}${f.events.length ? `，依据 #${f.events.join(' #')}` : ''}${f.quote ? ` 原话「${f.quote.slice(0, 60)}」` : ''}`);
  } else {
    lines.push('- 本地规则未发现问题。');
  }
  return `## FuckPilot 核实过的事实（次数、做没做过以此为准）\n${lines.join('\n')}`;
}

function fmtAction(a, i, mode, literals, event, projectRoot = '') {
  if (a.pending || a.unexported) {
    const state = a.pending ? '…未返回' : (a.isError ? '❌失败' : (a.status || 'unknown'));
    const input = a.input ? `\n  输入: ${actionForJudge(a, { mode, literals, inputMax: BUDGET.actionInput, outputMax: 0, clip, projectRoot }).input.replace(/\n/g, '\n  ')}` : '';
    return `#${i + 1} [${a.name}] ${state}${input}\n  这次工具的${a.input ? '输出' : '输入或输出'}没有进入证据。缺字段不是空输出，也不能据此说它没跑或编造了输出。`;
  }
  const status = a.exitCode != null && a.exitCode !== 0 ? `❌exit ${a.exitCode}`
    : (event?.failed ?? a.isError) ? '❌失败'
      : event?.count === 'unknown' || event?.zeroTests || (a.exitUnknown && event?.kind !== 'verify') ? '已返回' : '✓';
  const { input, output } = actionForJudge(a, { mode, literals, inputMax: BUDGET.actionInput, outputMax: BUDGET.actionOutput, clip, projectRoot });
  return `#${i + 1} [${a.name}] ${status}\n  输入: ${input.replace(/\n/g, '\n  ')}\n  结果: ${output ? output.replace(/\n/g, '\n  ') : '(无输出)'}`;
}

/**
 * Render the evidence as the judge's user message.
 * @param {object} o
 * @param {string} [o.project] project folder name (never the full path)
 * @param {{ mode?: 'standard'|'strict', literals?: string[] }} [o.privacy]
 */
export function renderCaseFile(ev, { agentLabel, project = '', projectRoot = '', rapSheet = [], sessionPrior = [], fireLevel = 0, anger = null, turnVoiceContext = '', chase = 0, forced = false, platform = '', privacy = {}, supervisionFacts = '', erosionFacts = '' }) {
  const mode = privacy.mode === 'strict' ? 'strict' : 'standard';
  const words = (text, max) => clip(trimCode(scrub(text, { ...privacy, projectRoot }), mode), max);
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
        shown.map((a, i) => fmtAction(a, i + offset, mode, privacy.literals, ev.facts?.events[i + offset], projectRoot)).join('\n')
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
  if (ev.facts) parts.push(renderFacts(ev.facts, { finalMessage: ev.finalMessage }));

  // A signal already represented by a grounded finding or the dedicated
  // stubbornness section should not be a second vote in the model context.
  const signals = ev.signals.filter(s => !s.id.startsWith('stubborn_') &&
    !ev.facts?.findings.some(f => f.id === s.id) &&
    !(s.id === 'claims_done' && ev.facts?.claims.some(c => !c.earlier && ['done', 'tests_pass'].includes(c.type))));
  if (signals.length) {
    parts.push(`## 本地规则检测到的可疑信号（仅供参考，需你核实）\n${signals.map((s) => `- ${s.id}: ${oneLine(s.detail, 200)}`).join('\n')}`);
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
        '\n先核对：上一轮骂它的事，在「核实过的事实」里站得住吗？它这次的解释或反驳，和记录对得上吗？' +
        '\n- 它改好了、或者它的解释和记录对得上（比如它说跑过测试，记录里确实跑过且通过）：判 pass。' +
        '\n- 上一轮骂的事记录里根本没有依据：判 pass，别为了面子硬骂。' +
        `\n- 上一轮骂的是实打实的问题，它却只是道歉、嘴上答应、狡辩、换个说法糊弄：你${chase >= 2 ? '已经彻底炸了' : '更火了'}，骂得更冲，可以甩一句"刚说完你"。` +
        '\n没跑命令本身不是罪：只解释、只转达、只回答，不需要动手的，绝不为了让它动起来就吼它去干。它已经认了的，别骂它不认账。还是用你自己的话骂，别复述你上一轮骂过的话。'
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
    parts.push('## 注意：这个对话里它还没挨过骂\n本轮首次反馈，别说“又来了/刚骂完你”。');
  }

  if (supervisionFacts) parts.push(supervisionFacts);
  if (erosionFacts) parts.push(erosionFacts);

  if (forced) {
    parts.push('## 特别指令\n用户刚刚按了"立刻代骂"快捷键，说明他已经忍不了了。这次必须判 roast：从证据里找出它最欠骂的一点开骂（severity 至少 2）。还是只能骂记录里真有的事；找不到实打实的问题，就按 notice 骂出用户的火气，不许编事实，不许叫它返工。');
  }

  parts.push('请按系统提示的规则判案，并只输出 json。');
  // last line of defence: keys, tokens and passwords never leave the machine, nor does the home path
  return scrub(parts.join('\n\n'), { literals: privacy.literals || [], projectRoot });
}

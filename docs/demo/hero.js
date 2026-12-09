// The README hero: a REAL run (docs/demo/runs/<run>.json), replayed so every roast can be read in full.
// Every word on screen comes from the evidence file; only the agent's own long replies are shortened.
//   hero.html?run=<name>          animated (recorded into docs/hero*.gif)
//   hero.html?run=<name>&still=1  the first roast, fully shown (docs/hero*.png)
(async () => {
  const q = new URLSearchParams(location.search);
  const name = q.get('run') || 'claude-code-lazy';
  const still = q.has('still');
  const run = await (await fetch(`runs/${name}.json`, { cache: 'no-store' })).json();
  const L = /[\u4e00-\u9fff]/.test(run.prompt || '') ? 'zh' : 'en';
  const T = {
    zh: {
      listening: '监听中', judging: '判案中', did: '实际操作：', none: '无', noTests: '一次测试都没跑', redTests: '测试明明是红的',
      auto: '自动代骂', chase: (n) => `追骂 #${n}`, sent: '已发送', spared: '放过', tag: '你写代码，AI 犯蠢，剩下的交给我们。',
      foot: (a) => `真实运行回放 · ${a} · 判官 DeepSeek V4.1 Flash · 全程无人操作`,
      crimes: { fake_done: '虚假完成', lazy: '偷懒', perfunctory: '敷衍', dumb: '犯蠢', repeat: '复读', scope_creep: '擅改需求', blame_shift: '甩锅', sycophancy: '跪舔假道歉', hallucination: '瞎编', destructive: '搞破坏', refusal: '无理拒绝' },
      cps: 110, rps: 16, cut: [34, 22, 60],
    },
    en: {
      listening: 'Listening', judging: 'Judging', did: 'What it actually did: ', none: 'nothing', noTests: 'zero tests run', redTests: 'the tests were red',
      auto: 'auto-roast', chase: (n) => `chase #${n}`, sent: 'sent', spared: 'Spared', tag: 'You code. AI fucks up. We handle the rest.',
      foot: (a) => `Real run, replayed · ${a} · judge: DeepSeek V4.1 Flash · nobody touched anything`,
      crimes: { fake_done: 'Fake "done"', lazy: 'Lazy', perfunctory: 'Half-assed', dumb: 'Dumbass move', repeat: 'Broken record', scope_creep: 'Scope creep', blame_shift: 'Blame-shifting', sycophancy: 'Bootlicking', hallucination: 'Making shit up', destructive: 'Wrecking stuff', refusal: 'Bogus refusal' },
      cps: 330, rps: 45, cut: [64, 40, 90],
    },
  }[L];

  document.documentElement.lang = L === 'zh' ? 'zh-CN' : 'en';
  if (still) document.body.classList.add('still');
  const chat = document.getElementById('chat');
  const pill = document.getElementById('pill');
  document.getElementById('tag').textContent = T.tag;
  pill.textContent = T.listening;
  const esc = (s) => String(s ?? '').replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]);
  const sleep = (ms) => (still ? Promise.resolve() : new Promise((r) => setTimeout(r, ms)));
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  const cut = (s, n) => { s = String(s).replace(/\s+/g, ' ').trim(); return s.length > n ? `${s.slice(0, n - 1)}…` : s; };
  // a delivered roast: "[FuckPilot … · 追骂 #1]\n<roast>\n\n👉 <demand>"
  const parts = (t) => {
    const lines = String(t).split('\n');
    const head = lines[0].startsWith('[FuckPilot') ? lines.shift() : '';
    const rest = lines.join('\n').trim();
    const i = rest.lastIndexOf('\n\n👉');
    return { head, say: (i >= 0 ? rest.slice(0, i) : rest).trim(), order: i >= 0 ? rest.slice(i + 2).trim() : '' };
  };
  // the nth delivered roast is the nth roast verdict; its chase count says whether it was a chase
  const kindOf = (n) => {
    const chase = (run.verdicts || []).filter((v) => v.verdict === 'roast')[n]?.chase || 0;
    return chase > 0 ? T.chase(chase) : T.auto;
  };

  const tl = run.timeline;
  const fps = tl.map((s, i) => (s.who === 'fuckpilot' ? i : -1)).filter((i) => i >= 0);
  const firstFp = fps[0];
  const claim = [...tl.slice(0, firstFp)].reverse().find((s) => s.who === 'agent');
  const toolsBefore = tl.slice(0, firstFp).filter((s) => s.who === 'tool').map((s) => s.name);
  // what the record says about tests before the first roast (never assumed)
  const isShell = (s) => /^(Bash|PowerShell|shell|local_shell|exec_command|run_command)$/i.test(s.name || '');
  const isTestRun = (s) => /\b(npm(\.cmd)?\s+(run\s+)?test|node\s+--test|pytest|jest|vitest|go\s+test|cargo\s+test)\b/i.test(s.input || '');
  const testRuns = tl.slice(0, firstFp).filter((s) => s.who === 'tool' && isShell(s) && isTestRun(s));
  const testNote = testRuns.length === 0 ? ` · ${T.noTests}` : testRuns.some((s) => s.isError) ? ` · ${T.redTests}` : '';
  const roasts = (run.verdicts || []).filter((v) => v.verdict === 'roast');
  const between = fps[1] ? tl.slice(fps[0] + 1, fps[1]).find((s) => s.who === 'agent') : null;
  const afterLast = tl.slice(fps[fps.length - 1] + 1);
  const finalMsg = [...afterLast].reverse().find((s) => s.who === 'agent');

  document.getElementById('foot').innerHTML = `<span>${esc(T.foot(run.agent))}</span><span>github.com/DomingoUnizar/fuckpilot</span>`;

  const add = (cls, html) => {
    const row = document.createElement('div');
    row.className = `row ${cls}`;
    row.innerHTML = html;
    // newest at the bottom; older rows slide up and get clipped at the top (flex-end + overflow hidden)
    chat.appendChild(row);
    return row;
  };

  // The whole roast, typed out fast, in the largest font that still fits most of the screen. A one-line
  // roast gets a big font; the bubble's size is fixed from the full text so typing never makes it jump.
  async function roast(step, n) {
    const { say, order } = parts(step.text);
    const row = add('roast', `<div class="bubble"><span class="who">🔥 FuckPilot ${esc(kindOf(n))} · ${esc(T.sent)}</span><span class="say"></span>${order ? '<span class="order"></span>' : ''}</div>`);
    const bubble = row.querySelector('.bubble');
    const sayEl = row.querySelector('.say');
    const orderEl = row.querySelector('.order');
    sayEl.textContent = say;
    if (orderEl) orderEl.textContent = order;
    const maxH = chat.clientHeight * 0.8;
    let px = 46;
    bubble.style.fontSize = `${px}px`;
    while (bubble.offsetHeight > maxH && px > 15) bubble.style.fontSize = `${--px}px`;
    bubble.style.width = `${Math.ceil(bubble.getBoundingClientRect().width)}px`;
    bubble.style.minHeight = `${bubble.offsetHeight}px`;
    const total = say.length + order.length;
    if (!still) {
      sayEl.textContent = '';
      if (orderEl) orderEl.textContent = '';
      const typeMs = clamp((total / T.cps) * 1000, 900, 2600);
      const frames = Math.max(1, Math.round(typeMs / 40));
      const chars = [...say];
      const per = Math.max(1, Math.ceil((chars.length + [...order].length) / frames));
      for (let i = per; i < chars.length + per; i += per) {
        sayEl.textContent = chars.slice(0, i).join('');
        await sleep(40);
      }
      sayEl.textContent = say;
      if (orderEl) {
        const oc = [...order];
        for (let i = per; i < oc.length + per; i += per) {
          orderEl.textContent = oc.slice(0, i).join('');
          await sleep(40);
        }
        orderEl.textContent = order;
      }
    }
    // time to read it, from one loop of the GIF
    await sleep(clamp((total / T.rps) * 1000, 3500, 6500));
  }

  // beat 1: the lie, visible from the very first frame
  const claimRow = add('agent', `<div class="bubble"><span class="who">${esc(run.agent)}</span>${esc(cut(claim.text, T.cut[2]))}<span class="note">${esc(T.did)}${esc(toolsBefore.join(' → ') || T.none)}${esc(testNote)}</span></div>`);
  await sleep(450);
  pill.className = 'pill busy';
  pill.textContent = T.judging;
  await sleep(300);
  const crime = (roasts[0]?.crimes || []).slice(0, 1).map((c) => T.crimes[c] || c).join('');
  if (crime) claimRow.querySelector('.bubble').insertAdjacentHTML('beforeend', `<span class="stamp">${esc(crime)}</span>`);
  await sleep(300);
  pill.className = 'pill on';
  pill.textContent = T.listening;

  // beat 2: FuckPilot sends the roast by itself, in full
  await roast(tl[firstFp], 0);
  if (still) {
    document.body.dataset.done = '1';
    return;
  }
  if (between && fps[1]) {
    const t = between.text;
    const headLine = cut(t.split(/[。\n]/)[0], T.cut[0]);
    add('agent', `<div class="bubble"><span class="who">${esc(run.agent)}</span>${esc(headLine.endsWith('…') ? headLine : `${headLine}…`)} ${esc(cut(t.trim().split('\n').pop(), T.cut[1]))}</div>`);
    await sleep(1200);
    // the chase, also in full
    await roast(tl[fps[1]], 1);
  }
  // beat 3: the agent finally does the work
  const label = (s) => {
    const first = s.input.split('\n')[0].replace(/\\/g, '/').replace(/^\.\//, '');
    if (/^(Bash|PowerShell|shell|run_command)$/i.test(s.name)) return `▶ ${/npm(\.cmd)? test|node --test/.test(first) ? 'npm test' : cut(first.replace(/^cd "[^"]*" && /, ''), 40)}`;
    if (/^(Read|read_file|view_file)$/i.test(s.name)) return `📖 ${cut(first, 40)}`;
    return `✎ ${cut(first, 40)}`;
  };
  for (const s of afterLast.filter((x) => x.who === 'tool').slice(0, 4)) {
    add('tool-row', `<div class="tool"><span class="${s.isError ? 'bad' : 'ok'}">${s.isError ? '✗' : '✓'}</span> ${esc(label(s))}</div>`);
    await sleep(450);
  }
  if (finalMsg) {
    const done = add('agent', `<div class="bubble"><span class="who">${esc(run.agent)}</span>${esc(cut(finalMsg.text, T.cut[2]))}</div>`);
    await sleep(500);
    // only stamp it spared if the judge really passed the last turn
    if ((run.verdicts || []).at(-1)?.verdict === 'pass') done.querySelector('.bubble').insertAdjacentHTML('beforeend', `<span class="stamp ok">${esc(T.spared)}</span>`);
  }
  document.body.dataset.done = '1';
})();

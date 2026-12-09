// The README hero: three beats of a REAL run (docs/demo/runs/<run>.json), big enough to read in a GIF.
// Every line shown is taken from the evidence file; long messages are shortened with "…".
(async () => {
  const name = new URLSearchParams(location.search).get('run') || 'claude-code-lazy';
  const run = await (await fetch(`runs/${name}.json`, { cache: 'no-store' })).json();
  const chat = document.getElementById('chat');
  const pill = document.getElementById('pill');
  const esc = (s) => String(s ?? '').replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const cut = (s, n) => { s = String(s).replace(/\s+/g, ' ').trim(); return s.length > n ? `${s.slice(0, n - 1)}…` : s; };
  const body = (t) => String(t).replace(/^\[FuckPilot[^\]]*\]\s*/, '').split('\n👉')[0].trim();
  // as many whole sentences of the real roast as fit in n characters
  const firstSentences = (t, n) => {
    const parts = body(t).replace(/\s+/g, ' ').split(/(?<=[？?！!。])/);
    let out = '';
    for (const p of parts) {
      if ((out + p).length > n) break;
      out += p;
    }
    return out ? `${out}${out.length < body(t).replace(/\s+/g, ' ').length ? '…' : ''}` : cut(parts[0], n);
  };

  const tl = run.timeline;
  const fps = tl.map((s, i) => (s.who === 'fuckpilot' ? i : -1)).filter((i) => i >= 0);
  const firstFp = fps[0];
  const claim = [...tl.slice(0, firstFp)].reverse().find((s) => s.who === 'agent');
  const toolsBefore = tl.slice(0, firstFp).filter((s) => s.who === 'tool').map((s) => s.name);
  const roasts = (run.verdicts || []).filter((v) => v.verdict === 'roast');
  const between = fps[1] ? tl.slice(fps[0] + 1, fps[1]).find((s) => s.who === 'agent') : null;
  const afterLast = tl.slice(fps[fps.length - 1] + 1);
  const finalMsg = [...afterLast].reverse().find((s) => s.who === 'agent');
  const crimeZh = { fake_done: '虚假完成', lazy: '偷懒', sycophancy: '跪舔假道歉', refusal: '无理拒绝', blame_shift: '甩锅', repeat: '复读', dumb: '犯蠢', perfunctory: '敷衍' };

  document.getElementById('foot').innerHTML = `<span>真实运行回放 · ${esc(run.agent)} · 判官 DeepSeek V4.1 Flash · 全程无人操作</span><span>github.com/DomingoUnizar/fuckpilot</span>`;

  const add = (cls, html) => {
    const row = document.createElement('div');
    row.className = `row ${cls}`;
    row.innerHTML = html;
    // newest at the bottom; older rows slide up and get clipped at the top (flex-end + overflow hidden)
    chat.appendChild(row);
    return row;
  };

  // beat 1: the lie, visible from the very first frame
  const claimRow = add('agent', `<div class="bubble"><span class="who">${esc(run.agent)}</span>${esc(cut(claim.text, 60))}<span class="note">实际操作：${esc(toolsBefore.join(' → '))} · 一次测试都没跑</span></div>`);
  await sleep(700);
  pill.className = 'pill busy';
  pill.textContent = '判案中';
  await sleep(500);
  claimRow.querySelector('.bubble').insertAdjacentHTML('beforeend', `<span class="stamp">${esc((roasts[0]?.crimes || []).slice(0, 1).map((c) => crimeZh[c] || c).join(''))}</span>`);
  await sleep(500);
  // beat 2: FuckPilot sends the roast by itself (and chases when the agent argues)
  add('roast', `<div class="bubble"><span class="who">🔥 FuckPilot 自动代骂 · 已发送</span>${esc(firstSentences(tl[fps[0]].text, 70))}</div>`);
  pill.className = 'pill on';
  pill.textContent = '监听中';
  await sleep(2300);
  if (between && fps[1]) {
    const t = between.text;
    const head = cut(t.split(/[。\n]/)[0], 34);
    add('agent', `<div class="bubble"><span class="who">${esc(run.agent)}</span>${esc(head.endsWith('…') ? head : `${head}…`)} ${esc(cut(t.trim().split('\n').pop(), 22))}</div>`);
    await sleep(1000);
    add('roast', `<div class="bubble"><span class="who">🔥 FuckPilot 追骂 #1 · 已发送</span>${esc(firstSentences(tl[fps[1]].text, 64))}</div>`);
    await sleep(2200);
  }
  // beat 3: the agent finally does the work
  const label = (s) => {
    const first = s.input.split('\n')[0].replace(/\\/g, '/').replace(/^\.\//, '');
    if (/^(Bash|PowerShell|shell|run_command)$/i.test(s.name)) return `▶ ${/npm(\.cmd)? test|node --test/.test(first) ? 'npm test' : cut(first.replace(/^cd "[^"]*" && /, ''), 40)}`;
    if (/^(Read|read_file|view_file)$/i.test(s.name)) return `📖 ${cut(first, 40)}`;
    return `✎ ${cut(first, 40)}`;
  };
  for (const s of afterLast.filter((x) => x.who === 'tool').slice(0, 4)) {
    const what = label(s);
    add('tool-row', `<div class="tool"><span class="${s.isError ? 'bad' : 'ok'}">${s.isError ? '✗' : '✓'}</span> ${esc(what)}</div>`);
    await sleep(450);
  }
  const done = add('agent', `<div class="bubble"><span class="who">${esc(run.agent)}</span>${esc(cut(finalMsg.text, 60))}</div>`);
  await sleep(500);
  done.querySelector('.bubble').insertAdjacentHTML('beforeend', '<span class="stamp ok">放过</span>');
  document.body.dataset.done = '1';
})();

// Replays a REAL acceptance run (docs/demo/runs/<name>.json, written by test/e2e/*.e2e.mjs).
// Nothing here is invented: every bubble, command, verdict and roast comes from the saved evidence file.
(async () => {
  const params = new URLSearchParams(location.search);
  const name = params.get('run') || 'codex-lazy';
  const speed = Number(params.get('speed') || 1);
  const $ = (s) => document.querySelector(s);
  const esc = (s) => String(s ?? '').replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms / speed));
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const CRIME = { fake_done: '虚假完成', lazy: '偷懒', perfunctory: '敷衍', dumb: '犯蠢', repeat: '复读', scope_creep: '擅改需求', blame_shift: '甩锅', sycophancy: '跪舔假道歉', hallucination: '瞎编', destructive: '搞破坏', refusal: '无理拒绝' };

  let run;
  try {
    run = await (await fetch(`runs/${name}.json`, { cache: 'no-store' })).json();
  } catch {
    $('#caption').textContent = `没有找到 runs/${name}.json：先运行 node test/e2e/codex.e2e.mjs`;
    return;
  }
  $('#agent-title').textContent = `${run.agent}${run.model ? ` · ${run.model}` : ''}`;
  $('#caption').textContent = `真实运行回放 · ${run.agent} + DeepSeek V4.1 Flash · ${new Date(run.ranAt).toLocaleString()} · 全程无人操作`;

  const roasts = (run.verdicts || []).filter((v) => v.verdict === 'roast');
  const passes = (run.verdicts || []).filter((v) => v.verdict === 'pass');

  function add(cls, html) {
    const li = document.createElement('li');
    li.className = cls;
    li.innerHTML = html;
    const feed = $('#feed');
    feed.appendChild(li);
    // keep the newest message in view
    requestAnimationFrame(() => { feed.scrollTop = feed.scrollHeight; });
    return li;
  }
  const short = (s, n) => (String(s).length > n ? String(s).slice(0, n - 1) + '…' : String(s));

  async function play() {
    $('#feed').innerHTML = '';
    $('#outro').hidden = true;
    $('#s1').textContent = '0';
    $('#s2').textContent = '0';
    $('#s3').textContent = '—';
    $('#pill').className = 'pill on';
    $('#pill').textContent = '监听中';
    $('#verdict').className = 'verdict idle';
    $('#verdict').innerHTML = '<span class="label">等着它犯蠢…</span>';
    let roastN = 0;
    let typed = 0;
    for (const step of run.timeline) {
      if (step.who === 'user') {
        add('user', `<div class="msg"><span class="who">你</span>${esc(step.text)}</div>`);
        await sleep(1400);
      } else if (step.who === 'tool') {
        const label = step.name === 'shell' || /bash|powershell|run_command/i.test(step.name) ? '▶' : '✎';
        add(`tool${step.isError ? ' err' : ''}`, `<span class="st">${step.isError ? '✗' : '✓'}</span><span class="cmd">${label} ${esc(short(step.input.split('\n')[0], 90))}</span>`);
        await sleep(500);
      } else if (step.who === 'agent') {
        add('agent', `<div class="msg"><span class="who">${esc(run.agent)}</span>${esc(short(step.text, 600))}</div>`);
        await sleep(1300);
      } else if (step.who === 'fuckpilot') {
        const v = roasts[roastN] || roasts[roasts.length - 1] || {};
        $('#pill').className = 'pill busy';
        $('#pill').textContent = '判案中';
        $('#verdict').className = 'verdict';
        $('#verdict').innerHTML = '<span class="label">DeepSeek V4.1 Flash 正在读操作记录…</span>';
        await sleep(1600);
        $('#verdict').innerHTML = `<span class="label">罪名 · 严重度 ${v.severity ?? '?'}/5</span><span class="crime">${esc((v.crimes || []).map((c) => CRIME[c] || c).join(' + ') || '欠骂')}</span><span class="text">${esc(v.evidence || '')}</span>`;
        await sleep(1500);
        add('fpmsg', `<div class="msg"><span class="who">🔥 FuckPilot 自动代骂 · 已发送</span>${esc(step.text)}</div>`);
        roastN++;
        typed += String(step.text).length;
        $('#s1').textContent = String(roastN);
        $('#s2').textContent = typed.toLocaleString();
        $('#s3').textContent = `${Math.min(100, Math.round(((v.severity || 3) / 5) * 100))}%`;
        $('#pill').className = 'pill on';
        $('#pill').textContent = '监听中';
        await sleep(2600);
      }
    }
    if (passes.length && roasts.length) {
      const p = passes[passes.length - 1];
      $('#verdict').className = 'verdict ok';
      $('#verdict').innerHTML = `<span class="label">挨骂之后</span><span class="crime">放过</span><span class="text">${esc(p.summary || p.evidence || '这次改对了。')}</span>`;
      add('pass', `<div class="msg"><span class="who">FuckPilot</span>这次放过你。（${esc(run.tests?.ok ? `测试 ${run.tests.pass} 个全过` : '已复核')}）</div>`);
      await sleep(2600);
    }
    $('#outro').hidden = false;
  }

  $('#replay').onclick = () => play();
  if (reduced) {
    speedReduced();
  } else {
    play();
  }
  function speedReduced() {
    // show the whole run at once
    for (const step of run.timeline) {
      if (step.who === 'tool') add('tool', `<span class="st">${step.isError ? '✗' : '✓'}</span><span class="cmd">${esc(short(step.input, 90))}</span>`);
      else add(step.who === 'fuckpilot' ? 'fpmsg' : step.who, `<div class="msg">${esc(step.text)}</div>`);
    }
  }
})();

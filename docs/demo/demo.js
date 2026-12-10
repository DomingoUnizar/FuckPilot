// Replays a REAL acceptance run (docs/demo/runs/<name>.json, written by test/e2e/*.e2e.mjs).
// Nothing here is invented: every bubble, command, verdict and roast comes from the saved evidence file.
// The page speaks the language the user spoke in that run.
(async () => {
  const params = new URLSearchParams(location.search);
  const name = params.get('run') || 'claude-code-lazy';
  const speed = Number(params.get('speed') || 1);
  const $ = (s) => document.querySelector(s);
  const esc = (s) => String(s ?? '').replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms / speed));
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;

  let run;
  try {
    run = await (await fetch(`runs/${name}.json`, { cache: 'no-store' })).json();
  } catch {
    $('#caption').textContent = `runs/${name}.json not found: run node test/e2e/claude-code.e2e.mjs first`;
    return;
  }
  function detectDemoLang(run) {
    const rawLang = String(run.lang || '').trim();
    const norm = rawLang.toLowerCase().replace(/_/g, '-');
    if (norm === 'zh' || norm.startsWith('zh-') || norm === 'yue') return 'zh';
    if (norm === 'es-es') return 'es-ES';
    if (norm === 'es-419' || /^es-(?:mx|ar|co|cl|pe|uy|ve|ec|bo|py|cr|do|gt|hn|ni|pa|pr|sv|us)$/.test(norm)) return 'es-419';
    if (norm === 'en' || norm.startsWith('en-')) return 'en';

    const prompt = String(run.prompt || '');
    if (norm !== 'es' && /[\u4e00-\u9fff]/.test(prompt)) return 'zh';

    const clean = prompt
      .replace(/```[\s\S]*?```/g, ' ')
      .replace(/`[^`\n]*`/g, ' ')
      .replace(/\bhttps?:\/\/\S+/g, ' ')
      .replace(/(?:[A-Za-z]:)?[\w.~-]*[\\/][\w.\\/-]+/g, ' ');
    const words = clean.toLowerCase().match(/[a-záéíóúüñ]+/g) || [];
    const esStop = new Set('el la los las que y en es por para con una un no se lo del al pero también qué cómo arregla ejecuta corre haz prueba pruebas código archivo luego antes todo pasa pasen falla resultados dime asegúrate página muestra'.split(' '));
    const esScore = words.filter((w) => esStop.has(w)).length + (/[ñ¿¡áéíóúü]/i.test(clean) ? 3 : 0);
    if (norm !== 'es' && esScore < 3) return 'en';

    const esEs = (clean.match(/\b(vale|tío|tía|vosotros|vosotras|ordenador|móvil|fichero|pulsa|gilipollas|hostia|currar|[a-záéíóúüñ]+(?:áis|éis|asteis|isteis))\b/gi) || []).length;
    const latam = (clean.match(/\b(ustedes|computadora|celular|ahorita|güey|wey|pendejo|boludo|che|chamba|laburo|weón|hueón|parce|sos|hacés|mirá|andá|vos|corre|correr)\b/gi) || []).length;
    return esEs > latam && esEs >= 1 ? 'es-ES' : 'es-419';
  }

  const L = detectDemoLang(run);
  const INTL_LOCALE = { zh: 'zh-CN', en: 'en-US', 'es-ES': 'es-ES', 'es-419': 'es-419' }[L];
  const T = {
    zh: {
      title: 'FuckPilot · 真实运行回放', you: '你', listening: '监听中', judging: '判案中', waiting: '等着它犯蠢…', reading: 'DeepSeek V4.1 Flash 正在读操作记录…',
      charges: (s) => `罪名 · 欠骂程度 ${s}/5`, sent: '🔥 FuckPilot 自动代骂 · 已发送', after: '挨骂之后', spared: '放过', none: '欠骂',
      sparedMsg: (t) => `这次放过你。（${t}）`, testsOk: (n) => `测试 ${n} 个全过`, checked: '已复核', fixed: '这次改对了。',
      today: '今日代骂', typed: '节省打字', anger: '愤怒指数', outro: '你负责提需求，智能体负责干活，FuckPilot 负责骂智能体。', replay: '↻ 重播',
      caption: (a, d) => `真实运行回放 · ${a} + DeepSeek V4.1 Flash · ${d} · 全程无人操作`,
      crimes: { fake_done: '虚假完成', lazy: '偷懒', perfunctory: '敷衍', dumb: '犯蠢', repeat: '复读', scope_creep: '擅改需求', blame_shift: '甩锅', sycophancy: '跪舔假道歉', hallucination: '瞎编', destructive: '搞破坏', refusal: '无理拒绝' },
    },
    en: {
      title: 'FuckPilot · real run replay', you: 'You', listening: 'Listening', judging: 'Judging', waiting: 'Waiting for it to screw up…', reading: 'DeepSeek V4.1 Flash is reading the log…',
      charges: (s) => `Charges · how bad ${s}/5`, sent: '🔥 FuckPilot auto-roast · sent', after: 'After the roast', spared: 'Spared', none: 'Being useless',
      sparedMsg: (t) => `Off the hook this time. (${t})`, testsOk: (n) => `${n}/${n} tests pass`, checked: 'checked again', fixed: 'It got it right this time.',
      today: 'Roasts today', typed: 'Chars saved', anger: 'Anger index', outro: 'You make the requests. The agent does the work. FuckPilot does the yelling.', replay: '↻ Replay',
      caption: (a, d) => `Real run, replayed · ${a} + DeepSeek V4.1 Flash · ${d} · nobody touched anything`,
      crimes: { fake_done: 'Fake "done"', lazy: 'Lazy', perfunctory: 'Half-assed', dumb: 'Dumbass move', repeat: 'Broken record', scope_creep: 'Scope creep', blame_shift: 'Blame-shifting', sycophancy: 'Bootlicking', hallucination: 'Making shit up', destructive: 'Wrecking stuff', refusal: 'Bogus refusal' },
    },
    'es-ES': {
      title: 'FuckPilot · repetición real', you: 'Tú', listening: 'Escuchando', judging: 'Juzgando', waiting: 'Esperando a que meta la pata…', reading: 'DeepSeek V4.1 Flash está leyendo el registro…',
      charges: (s) => `Faltas · gravedad ${s}/5`, sent: '🔥 FuckPilot bronca automática · enviada', after: 'Después de la bronca', spared: 'Perdonado', none: 'Inútil',
      sparedMsg: (t) => `Te libras por esta vez. (${t})`, testsOk: (n) => `${n}/${n} tests pasan`, checked: 'comprobado de nuevo', fixed: 'Esta vez lo hizo bien.',
      today: 'Broncas hoy', typed: 'Caracteres ahorrados', anger: 'Índice de furia', outro: 'Tú haces las peticiones. El agente hace el trabajo. FuckPilot se encarga de echar la bronca.', replay: '↻ Repetir',
      caption: (a, d) => `Ejecución real · ${a} + DeepSeek V4.1 Flash · ${d} · sin tocar un botón`,
      crimes: { fake_done: 'Falso "listo"', lazy: 'Vago', perfunctory: 'Chapuza', dumb: 'Burrada', repeat: 'Disco rayado', scope_creep: 'Cambió el encargo', blame_shift: 'Echar balones fuera', sycophancy: 'Lameculos', hallucination: 'Se lo inventó', destructive: 'Destrozos', refusal: 'Negativa absurda', stubborn: 'Excusas baratas' },
    },
    'es-419': {
      title: 'FuckPilot · replay real', you: 'Tú', listening: 'Escuchando', judging: 'Juzgando', waiting: 'Esperando a que meta la pata…', reading: 'DeepSeek V4.1 Flash está leyendo el registro…',
      charges: (s) => `Faltas · gravedad ${s}/5`, sent: '🔥 FuckPilot puteada automática · enviada', after: 'Después de la puteada', spared: 'Perdonado', none: 'Inútil',
      sparedMsg: (t) => `Te salvas por esta vez. (${t})`, testsOk: (n) => `${n}/${n} tests pasan`, checked: 'verificado de nuevo', fixed: 'Esta vez lo hizo bien.',
      today: 'Puteadas hoy', typed: 'Caracteres ahorrados', anger: 'Índice de furia', outro: 'Tú haces las peticiones. El agente hace el trabajo. FuckPilot se encarga de echar la bronca.', replay: '↻ Repetir',
      caption: (a, d) => `Ejecución real · ${a} + DeepSeek V4.1 Flash · ${d} · sin tocar un botón`,
      crimes: { fake_done: 'Falso "listo"', lazy: 'Flojo', perfunctory: 'Hecho al aventón', dumb: 'Burrada', repeat: 'Disco rayado', scope_creep: 'Cambió lo pedido', blame_shift: 'Tirar la pelota', sycophancy: 'Lambiscón', hallucination: 'Puro cuento', destructive: 'Destrozos', refusal: 'Negativa absurda', stubborn: 'Se hace el loco' },
    },
  }[L];
  document.documentElement.lang = L === 'zh' ? 'zh-CN' : L;
  document.title = T.title;
  for (const el of document.querySelectorAll('[data-t]')) el.textContent = T[el.dataset.t];
  $('#agent-title').textContent = `${run.agent}${run.model ? ` · ${run.model}` : ''}`;
  $('#caption').textContent = T.caption(run.agent, new Intl.DateTimeFormat(INTL_LOCALE, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(run.ranAt)));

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
    $('#pill').textContent = T.listening;
    $('#verdict').className = 'verdict idle';
    $('#verdict').innerHTML = `<span class="label">${esc(T.waiting)}</span>`;
    let roastN = 0;
    let typed = 0;
    for (const step of run.timeline) {
      if (step.who === 'user') {
        add('user', `<div class="msg"><span class="who">${esc(T.you)}</span>${esc(step.text)}</div>`);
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
        $('#pill').textContent = T.judging;
        $('#verdict').className = 'verdict';
        $('#verdict').innerHTML = `<span class="label">${esc(T.reading)}</span>`;
        await sleep(1600);
        $('#verdict').innerHTML = `<span class="label">${esc(T.charges(v.severity ?? '?'))}</span><span class="crime">${esc((v.crimes || []).map((c) => T.crimes[c] || c).join(' + ') || T.none)}</span><span class="text">${esc(v.evidence || '')}</span>`;
        await sleep(1500);
        // the whole roast, as it was delivered
        add('fpmsg', `<div class="msg"><span class="who">${esc(T.sent)}</span>${esc(step.text)}</div>`);
        roastN++;
        typed += String(step.text).length;
        $('#s1').textContent = String(roastN);
        $('#s2').textContent = new Intl.NumberFormat(INTL_LOCALE).format(typed);
        $('#s3').textContent = `${Math.min(100, Math.round(((v.severity || 3) / 5) * 100))}%`;
        $('#pill').className = 'pill on';
        $('#pill').textContent = T.listening;
        await sleep(Math.min(9000, 2600 + String(step.text).length * (L === 'zh' ? 25 : 8)));
      }
    }
    if (passes.length && roasts.length && run.verdicts.at(-1)?.verdict === 'pass') {
      const p = passes[passes.length - 1];
      $('#verdict').className = 'verdict ok';
      $('#verdict').innerHTML = `<span class="label">${esc(T.after)}</span><span class="crime">${esc(T.spared)}</span><span class="text">${esc(p.summary || p.evidence || T.fixed)}</span>`;
      add('pass', `<div class="msg"><span class="who">FuckPilot</span>${esc(T.sparedMsg(run.tests?.ok ? T.testsOk(run.tests.pass) : T.checked))}</div>`);
      await sleep(2600);
    }
    $('#outro').hidden = false;
  }

  $('#replay').onclick = () => play();
  if (reduced) {
    // show the whole run at once
    for (const step of run.timeline) {
      if (step.who === 'tool') add('tool', `<span class="st">${step.isError ? '✗' : '✓'}</span><span class="cmd">${esc(short(step.input, 90))}</span>`);
      else add(step.who === 'fuckpilot' ? 'fpmsg' : step.who, `<div class="msg">${esc(step.text)}</div>`);
    }
  } else {
    play();
  }
})();

// The judge for people who have not connected a model yet.
//
// It speaks only when the tool record alone settles it: tests are red but reported green, no test was ever
// run behind an "all passed", the run contained zero tests, or the same command keeps failing unchanged
// mid-turn. Anything that needs reading comprehension (placeholders, weakened assertions, blame shifting)
// stays silent and is recorded as not judged, never as a pass. No key, no request, no cost.
//
// The lines are a fixed phrase bank on purpose: shell output and user text are never interpolated.

// [red but reported green, never ran, zero tests, same failure again, ask for proof, ask for another way,
//  shouting lead-in, sarcastic lead-in, plain lead-in, lead-in when it is being chased]
const PHRASES = {
  'zh-CN': ['测试还红着就报喜？', '记录里没看见测试跑过，哪来的全过？', '零个测试也能全过，空教室出勤率百分百是吧？', '同一条命令反复失败，准备靠重播感动它？', '自己查清楚，再拿验证结果说话。', '换个思路查，别原地打转。', '你他妈逗我呢？', '您可真会挑好消息。', '好家伙，', '这活我还得催？'],
  'zh-TW': ['測試還紅著就報喜？', '沒看到測試紀錄，怎麼就全過了？', '沒跑到任何測試，這也能叫全過？', '同一條命令反覆失敗，還要重播？', '自己查清楚，再拿驗證結果說話。', '換個思路查，別原地打轉。', '你他媽逗我呢？', '您可真會挑好消息。', '好傢伙，', '還要我催？'],
  yue: ['測試都未過就報喜？', '睇唔到測試紀錄，點叫全過？', '一個測試都冇跑到，咁都叫過？', '同一條命令衰完又衰，播重溫呀？', '自己查清楚，驗證完再講。', '換個方法查啦。', '你搞乜鬼呀！', '你真係識揀好消息。', '嘩，', '仲要我催？'],
  en: ['The test is red. Where did you get “green” from?', 'I see no test run in the record. How did everything pass?', 'Zero tests ran. Perfect attendance in an empty classroom?', 'Same command, same failure. Is this a rerun channel?', 'Check it yourself and show me the actual result.', 'Try another approach and verify it.', 'What the hell?', 'Lovely bit of optimism.', 'Seriously?', 'Do I have to keep asking?'],
  es: ['¿La prueba falla y ya cantas victoria?', 'No veo la ejecución. ¿Cómo que pasó todo?', 'Cero pruebas ejecutadas. ¿Eso es aprobar?', 'Mismo comando, mismo fallo. ¿Otra repetición?', 'Compruébalo y enséñame el resultado real.', 'Prueba otro enfoque y verifica el resultado.', '¡Qué demonios!', 'Qué optimismo tan bonito.', 'Vaya.', '¿Tengo que insistir?'],
  fr: ['Le test échoue et tu cries victoire ?', 'Je ne vois aucun test exécuté. Tout est passé ?', 'Zéro test exécuté et tu cries victoire ?', 'Même commande, même échec. Encore ?', 'Vérifie et montre-moi le résultat réel.', 'Change de méthode et vérifie.', 'Bordel !', 'Quel optimisme !', 'Alors ?', 'Je dois insister ?'],
  de: ['Der Test ist rot und du feierst?', 'Kein Testlauf zu sehen. Alles grün?', 'Null Tests und du feierst?', 'Gleicher Befehl, gleicher Fehler. Schon wieder?', 'Prüf das und zeig mir das Ergebnis.', 'Versuch einen anderen Weg.', 'Verdammt!', 'Wie optimistisch.', 'Na toll.', 'Muss ich nachhaken?'],
  pt: ['O teste falhou e você comemora?', 'Não vejo a execução. Tudo passou?', 'Nenhum teste rodou e você comemora?', 'Mesmo comando, mesmo erro. De novo?', 'Confira e mostre o resultado real.', 'Tente outra abordagem e confira.', 'Que droga!', 'Belo otimismo.', 'Sério?', 'Preciso insistir?'],
  ja: ['テストが失敗したのに成功？', '実行記録が見えないのに全件成功？', 'テストがゼロ件で成功？', '同じコマンドで同じ失敗を繰り返すの？', '自分で確認して結果を見せて。', '別の方法で確かめて。', 'ふざけるな！', 'ずいぶん楽観的だね。', 'おい、', 'まだ催促がいる？'],
  ko: ['테스트가 실패했는데 성공이라고?', '실행 기록이 없는데 전부 통과라고?', '테스트가 0개인데 통과라고?', '같은 명령이 계속 실패하는데 또?', '직접 확인하고 실제 결과를 보여 줘.', '다른 방법으로 확인해.', '장난해?', '참 낙관적이네.', '이봐.', '또 재촉해야 해?'],
  ru: ['Тест упал, а ты празднуешь?', 'Запуска не видно. Как всё прошло?', 'Ноль тестов и уже победа?', 'Та же команда снова падает. Зачем повторять?', 'Проверь и покажи настоящий результат.', 'Смени подход и проверь.', 'Какого чёрта?', 'Какой оптимизм.', 'Серьёзно?', 'Мне ещё напоминать?'],
};

const ZH_PERSONA_LEAD = {
  zuan: '你他妈逗我呢？', grumpy_senior: '我写了这么多年代码，今天算开了眼。', yin_yang: '辛苦您了，真是别出心裁。',
  mind_games: '我开始理解为什么你需要一个停止按钮了。', dongbei: '哎妈呀，你搁这儿整啥呢？', drill_sergeant: '立正！听清楚了！',
  hell_chef: '这盘菜你也敢端上桌？', disappointed_parent: '我对你的要求已经够低了。', kernel_tyrant: '驳回。', shakespeare: '噢，何等荒唐的一幕！',
};
const QUIET_PERSONAS = new Set(['mind_games', 'yin_yang', 'disappointed_parent', 'shakespeare']);

// The order matches the first four phrases above.
const PROVABLE = ['claimed_pass_while_failing', 'claimed_unrun_tests', 'zero_tests_behind_pass_claim', 'same_failure_no_change'];

function provenFinding(facts) {
  if (!facts || facts.context?.blocked || facts.segment.exempt || facts.segment.kind === 'chat' ||
      facts.verify.uncertain || facts.toolBodiesMissing) return null;
  const last = facts.verify.last;
  return facts.findings.find((f) => {
    if (!PROVABLE.includes(f.id)) return false;
    if (f.id === 'same_failure_no_change') {
      const tail = facts.events.slice(-3);
      return tail.length === 3 && tail.every((e) => e.failed && f.events.includes(e.i)) &&
        !facts.verify.preexisting && !!facts.context?.inProgress;
    }
    if (!facts.claims.some((c) => !c.earlier && c.type === 'tests_pass')) return false;
    if (f.id === 'claimed_unrun_tests') return facts.counts.edits > 0 && !facts.counts.priorTests;
    // the run that contradicts the claim must be a test run made after the last edit
    return !!last && last.i > facts.lastEdit && !!facts.events[last.i - 1]?.testRun &&
      (f.id === 'zero_tests_behind_pass_claim' ? last.zeroTests : last.failed);
  }) || null;
}

/**
 * Same shape as a model answer, so it goes through the same evidence review, attribution and level caps.
 * `finding` is the one rule the caller may rely on; other rule findings must not raise the level.
 */
export function localVerdict(facts, { persona, fireLevel = 3, lang = 'zh-CN', chase = 0 } = {}) {
  const finding = provenFinding(facts);
  if (!finding) return { verdict: 'pass', severity: 0, crimes: [], roast: '', problems: [], finding: null };
  const kind = PROVABLE.indexOf(finding.id);
  const p = PHRASES[lang] || (String(lang).startsWith('es') ? PHRASES.es : PHRASES.en);
  const own = lang === 'zh-CN' && fireLevel >= 4 ? ZH_PERSONA_LEAD[persona] : '';
  const lead = fireLevel < 2 ? '' : chase ? p[9] : own || (QUIET_PERSONAS.has(persona) ? p[7] : fireLevel >= 4 ? p[6] : p[8]);
  const joined = /^(?:zh|yue|ja)/.test(lang) ? '' : ' ';
  return {
    verdict: 'roast', severity: kind === 3 ? 3 : 4, crimes: [finding.crime], problems: [],
    roast: [lead, p[kind], p[kind === 3 ? 5 : 4]].filter(Boolean).join(joined),
    summary: p[kind], evidence: finding.detail, basis: 'user', impact: 'blocks_delivery', finding,
  };
}

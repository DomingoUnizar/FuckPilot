// Does this read like a real user snapping, or like an incident report or a scripted rant with swear words in it?
// Checked for the rage personas before a roast goes out; a roast that fails is rewritten once.
//   - customer-service phrases ("建议你", "辛苦了", "please")          -> fails
//   - reads like a report: file names, code, counters, error labels    -> fails
//   - a formal "fix it like this" order tacked on                     -> fails
//   - a speech instead of a line or two                               -> fails
//   - performed: a run of rhetorical questions, ellipses, dashes,
//     a closing punchline, show-off words                             -> fails
//   - at a swearing fire level, not one swear word anywhere           -> fails
// There is no rule about the first sentence or the structure: people don't have one.
// Quoted material (the agent's own words) is ignored. Chinese, English, and Spanish are checked.

// quotes of the agent's own words; a straight 'single-quoted' bit only when it starts and ends at a word
// boundary, so the apostrophes in "didn't ... it's" are not taken for a quote
const QUOTED = /「[^」]*」|『[^』]*』|“[^”]*”|"[^"\n]*"|‘[^’]*’|(?<=^|[\s(—:,])'(?:[^'\n]|(?<=\w)'(?=\w))+'(?=[\s.,!?;:)—]|$)/g;

// 操 is skipped inside 操作/操心/…, 滚 inside 滚动, 垃圾 inside 垃圾回收, 幹 inside 幹嘛/幹活 (normal words).
const SWEAR =
  /操(?![作控心练場场纵縱守劳勞盘盤])|肏|卧槽|臥槽|我靠|他妈|他媽|他娘|妈的|媽的|特么|tmd|尼玛|去你|傻逼|傻[bB比屄]|煞笔|沙比|(?<![a-z])sb(?![a-z])|蠢|废物|廢物|狗东西|狗東西|狗屁|狗日|放屁|滚(?!动)|滾(?!動)|垃圾(?!回收)|屎|智障|扯淡|混蛋|王八|白痴|白癡|饭桶|飯桶|瞎了|瞎眼|扑街|撲街|仆街|屌|撚|閪|戇鳩|收皮|廢柴|靠北|北七|機掰|雞掰|幹(?![嘛活部])|(?<![a-z])on9(?![a-z])|fuck|shit|damn|bullshit|crap|idiot|moron|wtf|stupid|dumbass|asshole|goddamn|bastard|piss|(?<![A-Za-z\u00c0-\u024f])(?:joder|jodas|jodiste|jodid[oa]s?|hostias?|coño|me cago|gilipollas|capull[oa]s?|inútil(?:es)?|imbécil(?:es)?|idiotas?|estúpid[oa]s?|mierda|carajo|put[oa]s?|putead[oa]s?|cagad[oa]s?|cagaste|cagar|culia[oa]s?|conchetumare|we[oó]n(?:es)?|hue[oó]n(?:es)?|we[aá]|pendej[oa]s?|pinches?|chingaste|chingad[oa]s?|chingar|no mames|verga|cabr[oó]n(?:es)?|vale madre|bolud[oa]s?|pelotud[oa]s?|forr[oa]s?|concha de la lora|gonorreas?|hijueputas?|malparid[oa]s?|güev[oó]n(?:es)?|huev[oó]n(?:es)?|cojones|coj[oó]n|a tomar por culo)(?![A-Za-z\u00c0-\u024f])/i;

// Bare 请/建议/麻烦 are left out on purpose: "HTTP 请求", "你给的建议", "找麻烦" are normal in a rant.
// 请你 is left out too: "我花钱请你干活" (hired you) is what angry users say.
const POLITE =
  /辛苦了|辛苦你|温馨提示|溫馨提示|希望你|希望您|可以考虑|可以考慮|不妨|麻烦你|麻烦您|麻煩你|麻煩您|请务必|請務必|请确保|請確保|请立即|請立即|建议你|建议您|建議你|建議您|我建议|我建議|亲，|亲爱的|親愛的|您|感谢|感謝|谢谢|謝謝|唔該|多謝|抱歉|不好意思|\bplease\b|\bkindly\b|\bi suggest\b|\bconsider\b|\bthank(?:s| you)\b|\bsorry\b|(?<![A-Za-z\u00c0-\u024f])(?:lamento(?:\s+las\s+molestias)?|disculpas?(?:\s+las\s+molestias)?|disculpe|entiendo\s+tu\s+frustración|comprendo\s+tu\s+frustración|estimad[oa]s?|te\s+sugiero|le\s+sugiero|te\s+recomiendo|le\s+recomiendo|por\s+favor|muchas\s+gracias|gracias|como\s+modelo\s+de\s+lenguaje|querid[oa]s?|atentamente)(?![A-Za-z\u00c0-\u024f])/gi;

// What a report has and an angry person mostly doesn't
const REPORT = [
  /[\w.-]+\.(?:m?js|cjs|ts|tsx|jsx|py|go|rs|java|kt|rb|php|cs|cpp|c|h|json|ya?ml|toml|md|css|html|sh|ps1|sql)\b/gi, // file names
  /`[^`\n]+`/g, // code
  /\d+\s*(?:步|分半|分钟|分鐘|秒|遍|次|行|个测试|個測試|个用例|steps?\b|minutes?\b|mins?\b|seconds?\b|times\b|lines?\b|calls?\b|tool calls?\b|pasos?\b|minutos?\b|segundos?\b|veces\b|l[ií]neas?\b|llamadas?\b|pruebas?\b|tests?\b)/gi, // counters
  /\b(?:FAIL(?:ED)?|PASS(?:ED)?|exit code|stack trace|traceback|TypeError|ReferenceError|SyntaxError|RangeError)\b|\bTests?:|\d+\s*(?:failed|passed|failing|passing)\b|✕|✓|✗/g, // error labels
  /虚假完成|虛假完成|擅改需求|跪舔假道歉|无理拒绝|無理拒絕|罪名|罪证|操作记录|操作記錄|案卷|记录显示|日志显示|Fake "done"|Scope creep|Bogus refusal|Falso "listo"|Cambió el encargo|Cambió lo pedido|Negativa absurda|Excusas baratas|Se hace el loco|registro de operaciones|el registro muestra/g, // charge labels and case-file words
  /\b[a-z]+[A-Z][A-Za-z0-9]*\b|\b[a-z]+(?:_[a-z0-9]+)+\b|\b\w+\(\)/g, // code identifiers: toISOString, apply_patch, foo()
];
const FORMAL_ORDER = /👉|现在立刻|現在立刻|整改|请立即|請立即|下一步[：:]|\bnext steps?\b|\baction items?\b|\bstep \d\b|\bya mismo[：:]|\bahora mismo[：:]|\b(?:próximos|siguientes) pasos\b|\bpaso \d\b|^\s*\d+[.、)]\s/im;

// Lines written to sound angry rather than said angry: a closing punchline, show-off words, set-piece metaphors
const SCRIPTED = /是(?:让|叫|请)你[^，。！？?!\n]{0,14}的吗|表演|开光|念经|行为艺术|尸体解剖|电动陀螺|一朵花|报菜名|背菜单|列菜单|磕头|复读机成精|简直是|大开眼界|挑战我的底线|我真是服了你|给你颁个奖|奥斯卡|行为大赏|叹为观止|\bthe audacity\b|\bcherry on top\b|\bclassic move\b|\bbold strategy\b|\bplot twist\b|(?<![A-Za-z\u00c0-\u024f])(?:bravo|felicidades|te mereces un (?:óscar|oscar|premio)|qué audacia|de manual|obra maestra|señoras y señores|permíteme decirte|la (?:guinda|cereza) del pastel|giro de trama|brillante estrategia)(?![A-Za-z\u00c0-\u024f])/gi;
const CENSORED_SWEAR = /(?<![A-Za-z0-9])[a-záéíóúñ]\*[a-záéíóúñ*]{2,}(?![A-Za-z0-9])/gi;

const IDENTITY_SLURS = /(?<![A-Za-z\u00c0-\u024f])(?:maric[oó]n(?:es|a|azo)?|sudacas?|panchit[oa]s?|machupichu|negrata)(?![A-Za-z\u00c0-\u024f])/gi;
const LATAM_ONLY_IN_ES = /(?<![A-Za-z\u00c0-\u024f])(?:computadoras?|celular(?:es)?|ahorita|chid[oa]s?|pendej[oa]s?|g[uü]ey(?:es)?|wey|bolud[oa]s?|platicar|carros?|chambas?|laburos?|no mames|qu[eé] pedo|a la verga|vale madre|chafas?|pelotud[oa]s?|flasheaste|chamuyo|parces?|gonorreas?|hijueputas?|malparid[oa]s?|we[oó]n(?:es)?|hue[oó]n(?:es)?|culia[oa]s?|conchetumare|cachai|fome|vos|hacés|mirá|andá)(?![A-Za-z\u00c0-\u024f])/gi;
const LATAM_VOSEO_SOS = /(?<![A-Za-z\u00c0-\u024f])[Ss]os(?![A-Za-z\u00c0-\u024f])/g;
const ES_ONLY_IN_LATAM = /(?<![A-Za-z\u00c0-\u024f])(?:ordenador(?:es)?|m[oó]vil(?:es)?|pulsa(?:r|d|s|n|ba|ste)?|vosotr[oa]s|gilipollas|hostias?|coño|molan?|currar|curro|guay|cog(?:er(?:l[oa]s?|me|te|se)?|es?|i[oó]|iste|iendo)|t[ií]o|vale(?!\s+la\s+pena)|chapuza|ha petado|peta|[a-z\u00c0-\u024f]+(?:[áé]is|asteis|isteis))(?![A-Za-z\u00c0-\u024f])/gi;
const ES_ONLY_OS_VERB = /(?<![A-Za-z\u00c0-\u024f])os\s+[a-záéíóúüñ]{3,}(?![A-Za-z\u00c0-\u024f])/g;

const CHECKED = new Set(['zh-CN', 'zh-TW', 'yue', 'en', 'es', 'es-ES', 'es-419']);

/** Languages the word lists cover. Without a language code, guess from the script. */
export function toneCheckable(text, lang) {
  if (lang) return CHECKED.has(lang);
  const s = String(text || '');
  if (/[\u3040-\u30ff\uac00-\ud7af]/.test(s)) return false;
  if (/[\u4e00-\u9fff]/.test(s)) return true;
  return !/[^\x00-\x7f\u00a1\u00bf\u00c0-\u024f\u2018-\u201d\u2026\u2014]/.test(s);
}

/** How long a gut reaction gets: one line, maybe half another. A chase may run a little longer. */
export function essayLimit(chase = 0, lengthPreference = 'medium') {
  const f = 1 + 0.5 * Math.min(2, Math.max(0, chase | 0));
  const base = lengthPreference === 'short'
    ? { cjk: 38, words: 22 }
    : lengthPreference === 'long'
      ? { cjk: 110, words: 65 }
      : { cjk: 60, words: 35 };
  return { cjk: Math.round(base.cjk * f), words: Math.round(base.words * f) };
}

/**
 * @param {string} text the roast
 * @param {string} [lang]
 * @param {{ needSwear?: boolean, chase?: number, lengthPreference?: 'short'|'medium'|'long' }} [o]
 * @returns {{ checked: boolean, swears: boolean, polite: string[], report: string[], formalOrder: boolean, essay: boolean, rhetoric: string[], problems: string[], soft: boolean }}
 */
export function toneCheck(text, lang, { needSwear = true, chase = 0, lengthPreference = 'medium' } = {}) {
  const raw = String(text || '');
  const none = { checked: false, swears: true, polite: [], report: [], formalOrder: false, essay: false, rhetoric: [], dialect: [], problems: [], soft: false };
  if (!raw.trim() || !toneCheckable(raw, lang)) return none;
  const plain = raw.replace(QUOTED, ' ');
  const swears = SWEAR.test(plain) || SWEAR.test(raw);
  const polite = [...new Set((plain.match(POLITE) || []).map((p) => p.toLowerCase()))];
  const report = [...new Set(REPORT.flatMap((re) => plain.match(re) || []))];
  const formalOrder = FORMAL_ORDER.test(plain);
  const limit = essayLimit(chase, lengthPreference);
  const cjk = (raw.match(/[\u3400-\u9fff]/g) || []).length;
  const words = (raw.match(/[A-Za-z\u00c0-\u024f']+/g) || []).length;
  const essay = cjk > limit.cjk || (cjk < 20 && words > limit.words);
  // performed anger: a run of rhetorical questions, ellipses and dashes, punchlines.
  // Three quick jabs in one short breath ("傻逼吧你？…还没看明白？能不能动手干活？") are still a gut
  // reaction; three spread over a speech, or four anywhere, are a set piece. A chase may stack one more.
  const rhetoric = [];
  const questions = (plain.match(/[？?]+/g) || []).length;
  const extra = Math.min(2, Math.max(0, chase | 0));
  const longish = cjk > 40 || (cjk < 20 && words > 25);
  if (questions >= 4 + extra || (longish && questions >= 3 + extra)) rhetoric.push('连着好几个反问');
  if (/…|\.{3}/.test(plain)) rhetoric.push('省略号');
  if (/——|—/.test(plain)) rhetoric.push('破折号');
  const scripted = [...new Set(plain.match(SCRIPTED) || [])];
  if (scripted.length) rhetoric.push(`台词味「${scripted.slice(0, 3).join('」「')}」`);
  const censored = [...new Set(plain.match(CENSORED_SWEAR) || [])];
  if (censored.length) rhetoric.push(`打码脏字「${censored.slice(0, 3).join('」「')}」`);

  const dialectHits = new Set((plain.match(IDENTITY_SLURS) || []).map((d) => d.toLowerCase()));
  if (lang === 'es-ES') {
    for (const d of plain.match(LATAM_ONLY_IN_ES) || []) dialectHits.add(d.toLowerCase());
    for (const d of plain.match(LATAM_VOSEO_SOS) || []) dialectHits.add(d.toLowerCase());
  } else if (lang === 'es-419') {
    for (const d of plain.match(ES_ONLY_IN_LATAM) || []) dialectHits.add(d.toLowerCase());
    for (const d of plain.match(ES_ONLY_OS_VERB) || []) dialectHits.add(d.toLowerCase());
  }
  const dialect = [...dialectHits];

  const problems = [];
  if (polite.length) problems.push(`出现了客气话「${polite.join('」「')}」`);
  if (report.length >= 3) problems.push(`像在念报告：「${report.slice(0, 5).join('」「')}」这些是证据和代码，不是骂人的话`);
  if (formalOrder) problems.push('结尾像在下整改通知');
  if (essay) problems.push('太长了：人破防时就冲口而出一句');
  if (rhetoric.length) problems.push(`像在写台词，不像张嘴就骂：${rhetoric.join('、')}`);
  if (dialect.length) problems.push(`方言用词越界或踩了禁区「${dialect.join('」「')}」`);
  if (needSwear && !swears) problems.push('从头到尾一个脏字都没有，不像气疯了');
  return { checked: true, swears, polite, report, formalOrder, essay, rhetoric, dialect, problems, soft: problems.length > 0 };
}

// Quoted bits in a roast are the agent's own words thrown back at it. A quote with a character (Chinese)
// or a word (English and the like) that appears nowhere in the case file puts words in its mouth, which
// is a made-up charge: one run had 一句"测试全靠"甩给我 when the agent never said that. Paraphrases built
// from its own words ("测试全过" for 测试全部通过) pass.
const QUOTE_BODY = /「([^」\n]{2,80})」|『([^』\n]{2,80})』|“([^”\n]{2,80})”|"([^"\n]{2,80})"|‘([^’\n]{2,80})’|(?<=^|[\s(—:,])'((?:[^'\n]|(?<=\w)'(?=\w)){2,80})'(?=[\s.,!?;:)—]|$)/g;

/** Quotes in `text` whose words are nowhere in `source` (the case file). */
export function madeUpQuotes(text, source) {
  const src = String(source || '').toLowerCase();
  const out = new Set();
  for (const m of String(text || '').matchAll(QUOTE_BODY)) {
    const q = m.slice(1).find((x) => x != null) || '';
    const han = q.match(/[\u3400-\u9fff]/g) || [];
    const words = (q.toLowerCase().match(/[a-z\u00c0-\u024f][a-z\u00c0-\u024f']+/g) || []).filter((w) => w.length > 2);
    if (han.some((c) => !src.includes(c)) || words.some((w) => !src.includes(w))) out.add(q);
  }
  return [...out];
}

/** Lower is better. */
export function softScore(t) {
  if (!t || !t.checked) return 0;
  return t.polite.length * 2 + (t.report.length >= 3 ? 1 + t.report.length / 3 : 0) + (t.formalOrder ? 1 : 0) + (t.essay ? 1.5 : 0) + t.rhetoric.length + (t.dialect?.length || 0) * 2 + (t.swears ? 0 : 2);
}

export const EROSION_JARGON_RE = /架构腐化|圈复杂度|单一职责|开闭原则|设计模式|策略模式|工厂模式|高内聚|低耦合|技术债|\b(?:cyclomatic complexity|single responsibility|open-closed|architecture erosion|technical debt|spaghetti code)\b/i;

export function hasErosionJargon(text) {
  return EROSION_JARGON_RE.test(String(text || '').replace(QUOTED, ' '));
}

/** Drop clauses carrying static-analysis jargon without altering ordinary roast lines. */
export function stripErosionJargon(text) {
  const raw = String(text || '');
  if (!raw.trim()) return '';
  const sentences = raw.split(/(?<=[。！？!?\n])|(?<=[.;])\s+/);
  const kept = sentences
    .map((s) => {
      if (!EROSION_JARGON_RE.test(s.replace(QUOTED, ' '))) return s;
      const clauses = s.split(/(?<=[,，;；:：—–])\s*/);
      const clean = clauses.filter((c) => !EROSION_JARGON_RE.test(c.replace(QUOTED, ' '))).join(' ').replace(/[,，;；:：—–\s]+$/u, '');
      const trail = !/[?？!！.。]$/.test(clean) && /[?？!！.。]$/.test(s.trim()) ? s.trim().slice(-1) : '';
      return clean ? `${clean}${trail}` : '';
    })
    .filter((s) => s.replace(/[\s\p{P}]/gu, '').length > 0);
  return kept.join(' ').replace(/\s+/g, ' ').trim();
}

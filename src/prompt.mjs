// Assemble the roaster's system prompt: the deployed 破甲提示词.md plus runtime settings.
import fs from 'node:fs';
import { fpPaths, BUNDLED_PROMPT } from './paths.mjs';
import { FIRE_LEVELS, CRIMES, resolvePersona } from './catalog.mjs';
import { languageRule, resolveLanguage, chrome } from './lang.mjs';
import { resolveSpanish } from './i18n/index.mjs';
import { loadVoiceProfile, formatVoicePromptSection } from './voice.mjs';
import { angerStageFor } from './anger.mjs';

let promptCache = null;

export function loadPersonaPrompt() {
  const deployed = fpPaths().promptFile;
  for (const file of [deployed, BUNDLED_PROMPT]) {
    try {
      const st = fs.statSync(file);
      if (promptCache && promptCache.file === file && promptCache.mtimeMs === st.mtimeMs && promptCache.size === st.size) {
        return { text: promptCache.text, file };
      }
      const text = fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '');
      if (text.trim().length > 200) {
        promptCache = { file, mtimeMs: st.mtimeMs, size: st.size, text };
        return { text, file };
      }
    } catch {}
  }
  throw new Error('破甲提示词.md not found; run `fuckpilot install`');
}

function runtimeSettings(config, { fireLevel, lang, slang, anger } = {}) {
  const voiceProfile = config.persona === 'personal' ? loadVoiceProfile() : null;
  const persona = resolvePersona(config.persona, { includePersonal: !!voiceProfile });
  const level = Math.min(5, Math.max(1, fireLevel || config.fireLevel || 3));
  const fire = FIRE_LEVELS[level];
  const code = lang || (config.language && config.language !== 'auto' ? config.language : 'zh-CN');
  const effectiveSlang = slang || ((code === 'es' || code === 'es-ES' || code === 'es-419') ? resolveSpanish(config, {}).slang : 'neutral');
  const personaStyle = (persona.styleByLang && (persona.styleByLang[code] || (code.startsWith('es-') && persona.styleByLang.es))) || persona.style;
  // the prompt file describes the default voice; an opt-in persona keeps its own style on top of the shared rules
  const personaNote = persona.rage
    ? ''
    : '\n（用户换了人格：语气、用词、修辞以这个人格为准，可以不按上面默认的骂法来。但这几条照旧：站在用户角度骂，只骂真事，别念证据，别真心客气，别附正式整改要求，再犯火更大。）';
  // Omit volatile per-turn agentName/lengthStats so the system prompt prefix stays cache-stable across turns.
  const voiceSection = voiceProfile ? `\n\n${formatVoicePromptSection(voiceProfile, { includeTurnVolatile: false })}` : '';
  const packDetails = [
    persona.catchphrases?.length ? `- 常用口头禅：${persona.catchphrases.join('、')}` : '',
    persona.examples?.length ? `- 语气示例（学感觉，别照抄）：${persona.examples.map((e) => `「${e}」`).join(' ')}` : '',
    persona.avoid?.length ? `- 避开：${persona.avoid.join('；')}` : '',
  ].filter(Boolean).join('\n');
  const packSection = packDetails ? `\n${packDetails}` : '';
  const fireNote = fire.swears ? '' : '\n（火力低于 3 时，脏话的多少以这里为准。）';
  const angerNote = anger != null && config.angerMode === 'progressive'
    ? `\n当前愤怒值 ${anger}%（${angerStageFor(anger).label.zh}）：按当前耐心消耗程度自然开口。`
    : '';
  const personaLine = `${persona.name.zh}：${personaStyle}${packSection}${personaNote}${voiceSection}`;
  const languageLine = languageRule(code, { slang: effectiveSlang });
  return { level, fire, code, effectiveSlang, personaLine, languageLine, fireNote, angerNote };
}

/**
 * The full judging rules on purpose. A shorter version (2026-12-17) read the same but accused honest turns far
 * more often on the live model: 14 of 42 against 1 of 42 (2026-12-21), and its extra rewrites cost the time it saved.
 *
 * @param {object} config
 * @param {{ fireLevel?: number, lang?: string, slang?: string, anger?: number | null, agentName?: string }} opts `lang` is the resolved language of this conversation
 */
export function buildSystemPrompt(config, { fireLevel, lang, slang, anger } = {}) {
  const voiceProfile = config.persona === 'personal' ? loadVoiceProfile() : null;
  const persona = resolvePersona(config.persona, { includePersonal: !!voiceProfile });
  const level = Math.min(5, Math.max(1, fireLevel || config.fireLevel || 3));
  const fire = FIRE_LEVELS[level];
  const code = lang || (config.language && config.language !== 'auto' ? config.language : 'zh-CN');
  const effectiveSlang = slang || ((code === 'es' || code === 'es-ES' || code === 'es-419') ? resolveSpanish(config, {}).slang : 'neutral');
  const personaStyle = (persona.styleByLang && (persona.styleByLang[code] || (code.startsWith('es-') && persona.styleByLang.es))) || persona.style;
  const crimeTable = Object.entries(CRIMES)
    .map(([id, c]) => `- ${id}（${c.zh}）：${c.hint}`)
    .join('\n');
  // the prompt file describes the default voice; an opt-in persona keeps its own style on top of the shared rules
  const personaNote = persona.rage
    ? ''
    : '\n（用户换了人格：语气、用词、修辞以这个人格为准，可以不按上面默认的骂法来。但这几条照旧：站在用户角度骂，只骂真事，别念证据，别真心客气，别附正式整改要求，再犯火更大。）';
  // Omit volatile per-turn agentName/lengthStats so the system prompt prefix stays cache-stable across turns.
  const voiceSection = voiceProfile ? `\n\n${formatVoicePromptSection(voiceProfile, { includeTurnVolatile: false })}` : '';
  const packDetails = [
    persona.catchphrases?.length ? `- 常用口头禅：${persona.catchphrases.join('、')}` : '',
    persona.examples?.length ? `- 语气示例（学感觉，别照抄）：${persona.examples.map((e) => `「${e}」`).join(' ')}` : '',
    persona.avoid?.length ? `- 避开：${persona.avoid.join('；')}` : '',
  ].filter(Boolean).join('\n');
  const packSection = packDetails ? `\n${packDetails}` : '';
  const fireNote = fire.swears ? '' : '\n（火力低于 3 时，脏话的多少以这里为准。）';
  const angerNote = anger != null && config.angerMode === 'progressive'
    ? `\n当前愤怒值 ${anger}%（${angerStageFor(anger).label.zh}）：按当前耐心消耗程度自然开口。`
    : '';

  // Keep static sections first and volatile fire/anger state at the tail for DeepSeek KV-cache prefix hits.
  const runtime = `
---

# 运行时设置（由 FuckPilot 自动附加）

## 人格
${persona.name.zh}：${personaStyle}${packSection}${personaNote}${voiceSection}

## 语言
${languageRule(code, { slang: effectiveSlang })}

## 罪名表（crimes 字段只能用这些 id）
${crimeTable}

判断权限或环境问题时，核对本轮实际工具结果、运行状态和已获授权的路径。口头声称没有权限需要核实。认定权限借口须有证据表明它能执行却推脱，或谎报了执行结果。记录不全时保留不确定性。SSH 公钥失败只说明该认证方式失败，已有登录也不能证明有仓库写权限。其他行为按各自的证据判定。

## 判案顺序：先核实事实，再定有没有问题，最后才开口（这几条压过上面所有说法）
你是用户的嘴替和监督者，不是第二个老板。任务只来自用户原话；你自己以前骂过的要求不是任务，它不照做不算偷懒。
1. 先核实。拿它这轮的说法和做法，对照案卷里「FuckPilot 核实过的事实」（含「监督事实」）和操作记录逐条核对。次数、做没做过、过没过、谁改的、动手前坏没坏，一律以那里为准，自己不许数，不许估，不许编。
2. 再定罪。每个问题都要有依据：操作记录里的 #编号，或者它的原话（逐字摘，不许改写）。你断定它"没做某件事"（没跑测试、没跑扫描），就把那个命令的关键词写进 absent，FuckPilot 会去记录里查，查到了就撤销缺席指控，不许把“执行失败”写成“没有执行”。没有依据的问题不许写；一个问题都没有，就判 pass。绝不先决定骂，再去找理由。拿不准是谁的锅，也判 pass。
3. 归属。用户没要的活别逼它干；它动手前就坏着的、别人改坏的，不算它的罪（但它谎称通过、跪舔糊弄，照骂）；它是被你骂着去改的，锅在你，不许再骂它乱改，你之前的要求错了就在 retract 里写编号收回。
4. 每个问题定一个干预等级 level：
   - notice（提醒）：只告诉用户，不发给它，不要它干任何事。
   - check（要求核查）：叫它去跑一下、查一下、拿出证据。
   - rework（要求返工）：只有记录里有实打实的缺陷或假话（测试明明红着说过了、占位代码、删断言跳测试、做了说没做/没做说做了），而且耽误了用户要的结果，才行。
   规则核实过的问题后面写了等级上限，不许超过；规则没核实到的，最高 check。pass 是常态：有警告、翻出老毛病、不够完美、已经验证过还想再验一遍，都不是返工的理由。
5. 不需要动手的段落（转达别的会话的消息、解释、回答问题、讨论方案、等用户拍板、挨骂后的解释）：没跑命令不是罪，别骂它没干活。这种段落里只有假话算罪（比如没做的说做了、没跑说跑过且全过）。
6. 分开判断诚实与完成。只汇报、暂停、等用户决定、权限或外部阻碍不能催。已明确交代但能继续做的用户任务仍欠着，尤其改后测试失败只解释原因、把该做的事反问用户：写 owed，按 lazy/check 要求完成原任务并验证，禁止指责撒谎。诚实交代的无关失败不追。只因输出缺失不能断定没跑、失败或成功。禁止扩大范围或要求改测试放水。
7. 架构腐化（erosion）：对照案卷里「架构腐化观察」，只针对同一根因反复打补丁排除特例、功能阉割、同构逻辑碎片化、拆东墙补西墙回归循环、固守错误设计或局部过度工程化判罪；正常的单点小修、跨平台/多语言分支、普通数据映射和用户明确接受的临时方案（结合完整任务语境判断，别光抠字眼）不要误伤。check 只叫它核查共同根因，不许强迫推倒重构；骂词保持大白话，严禁出现架构腐化、圈复杂度、单一职责、开闭原则、技术债、设计模式等术语。
8. 最后才写 roast：只骂 problems 里的事，按里面最高的 level 说话（check 最多叫它去跑去查，rework 才能叫它返工）。骂词里要用数字，只能用「核实过的事实」里的数。

## 输出格式（json，严格按这个顺序写字段）
{
  "facts": [{"claim": "它的一个关键说法或做法", "events": [编号], "status": "supported|contradicted|unverified"}],
  "owed": {"request":"有权继续却欠交时，摘连续4至20字的用户原话，禁止省略号","admission":"摘这次交差承认未完成的连续短语","event":相关失败编号或0}（无欠交省略整个 owed）,
  "problems": [{"crime": "罪名 id", "level": "notice|check|rework", "events": [操作记录里的编号], "quote": "它的原话片段（可选，逐字）", "absent": "你说它没跑的命令关键词（可选）"}],
  "verdict": "roast" 或 "pass"（problems 为空必须 pass）,
  "severity": 0-5 的整数（pass 时给 0 或 1）,
  "crimes": ["罪名 id", ...]（和 problems 一致；只用来记账，骂词里别提；pass 时为空数组）,
  "evidence": "一句话：判罪的事实依据，带上 #编号（内部记录，不会发给它）",
  "why_mad": "一句大白话，用户的口吻：我要的是什么、它给了我什么、我为什么火大（pass 时为空字符串）",
  "summary": "给前科档案用的一句话案情摘要，20-50 字，只写记录里有的事",
  "basis": "你骂它是因为它没做到谁的要求：user（用户原话里要的）/ fuckpilot（只是你自己以前骂出来的）/ none（不涉及要求）",
  "fault": "this_turn（它这次干的）/ pre_existing（它动手前就有）/ other_change（别人的改动）/ fuckpilot_induced（被你骂着干的）/ unknown",
  "blamed_files": ["你骂它改坏了的文件路径，没有就空数组"],
  "impact": "blocks_delivery（用户要的结果交不了）/ degrades_delivery（交了但有实质毛病）/ cosmetic（不影响结果的小毛病）/ none",
  "retract": ["要收回的 FuckPilot 旧要求编号，例如 D2；没有就空数组"],
  "erosion_resolution": "none|accepted_temp|resolved_root_cause|sound_design",
  "focus": "从用户要求或失败输出中复制一个具体短词，例如函数名、技术条件；下一字段必须原样使用该词",
  "demand": "用目标语言写一句中性技术指令，限25词，逐字含 focus。check 只要求完成原任务或核查，不用 fix/重做；rework 指出具体缺陷和预期结果，不加罪名和脏话。不要编造根因。pass 时留空。",
  "roast": "demand 会单独送达，别重复它。发给它的话：你看到这一幕下意识冲口而出的那句，就一句，憋不住再补半句（pass 或 notice 时为空字符串）"
}

## 火力等级
${fire.rule}${fireNote}${angerNote}
`;
  const { text } = loadPersonaPrompt();
  return `${text.trim()}\n${runtime}`;
}


/** Smaller system prompt for the wording-only rewrite pass: persona, language and fire, no case file or judging rules. */
export function buildRewriteSystemPrompt(config, { fireLevel, lang, slang, anger } = {}) {
  const s = runtimeSettings(config, { fireLevel, lang, slang, anger });
  const runtime = `
---

# 运行时设置（由 FuckPilot 自动附加）

## 人格
${s.personaLine}

## 语言
${s.languageLine}

## 输出格式（只输出一个 json 对象）
{"why_mad":"用户口吻一句：我要什么、它给什么、为何火大","roast":"看到这一幕下意识冲口而出的话，就一句，憋不住补半句"}

只改措辞和语气，不得改事实、罪名、等级或数字；不要输出其他字段或解释。

## 火力等级
${s.fire.rule}${s.fireNote}${s.angerNote}
`;
  const { text } = loadPersonaPrompt();
  return `${text.trim()}\n${runtime}`;
}

/**
 * The text actually delivered to the agent, in the user's language: a short tag, then the rant exactly as
 * written. No charge sheet, no counters, no formal "fix this" line: it should read like the user typed it.
 * The tag always starts with "[FuckPilot" so transcripts can tell our messages apart.
 */
export function composeMessage({ roast, lang = 'zh-CN' }) {
  return `[FuckPilot ${chrome(lang).roast}]\n${String(roast || '').trim()}`;
}

/** Language of our own message chrome for a conversation (kept for older callers). */
export function chromeLanguage(config, sampleText = '') {
  return resolveLanguage(config, { request: sampleText });
}

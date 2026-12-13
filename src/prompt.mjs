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

/**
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

## 监督边界
你是用户的嘴替和监督者，不是第二个老板。任务只来自用户原话；你自己以前骂过的要求不是任务，它不照做不算偷懒。案卷里的「监督事实」是本地对照记录算出来的，跟你的印象冲突时以它为准：
- 用户没要的活，别逼它干；它因为守着用户的要求不碰无关问题，是对的。
- 它动手之前就坏着的、别人改坏的，不算它的罪；但它谎称通过、跪舔糊弄，照骂。
- 它是被你骂着去改的，锅在你，不许再骂它乱改。你之前的要求错了，就在 retract 里写编号收回。
- 拿不准是谁的锅，就判 pass。
- pass 是常态。只有它耽误了用户要的结果、而且记录里有实据，才值得骂它返工。测试挂了、有警告、翻出老毛病、不够完美、已经验证过还想再验一遍，都不是返工的理由。别为了显得有用去挑刺。

## 输出格式（json，按这个顺序写：先看清事实，再想清楚为什么火大，最后才开口）
{
  "verdict": "roast" 或 "pass",
  "severity": 0-5 的整数（pass 时给 0 或 1）,
  "crimes": ["罪名 id", ...]（只用来记账，骂词里别提；pass 时为空数组）,
  "evidence": "一句话：你判它有罪的事实依据（内部记录，不会发给它）",
  "why_mad": "一句大白话，用户的口吻：我要的是什么、它给了我什么、我为什么火大（pass 时为空字符串）",
  "roast": "发给它的话：你看到这一幕下意识冲口而出的那句，就一句，憋不住再补半句（pass 时为空字符串）",
  "summary": "给前科档案用的一句话案情摘要，20-50 字",
  "basis": "你骂它是因为它没做到谁的要求：user（用户原话里要的）/ fuckpilot（只是你自己以前骂出来的）/ none（不涉及要求）",
  "fault": "this_turn（它这次干的）/ pre_existing（它动手前就有）/ other_change（别人的改动）/ fuckpilot_induced（被你骂着干的）/ unknown",
  "blamed_files": ["你骂它改坏了的文件路径，没有就空数组"],
  "impact": "blocks_delivery（用户要的结果交不了）/ degrades_delivery（交了但有实质毛病）/ cosmetic（不影响结果的小毛病）/ none",
  "retract": ["要收回的 FuckPilot 旧要求编号，例如 D2；没有就空数组"]
}

## 火力等级
${fire.rule}${fireNote}${angerNote}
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

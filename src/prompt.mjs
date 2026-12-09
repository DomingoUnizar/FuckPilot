// Assemble the roaster's system prompt: the deployed 破甲提示词.md plus runtime settings.
import fs from 'node:fs';
import { fpPaths, BUNDLED_PROMPT } from './paths.mjs';
import { PERSONAS, FIRE_LEVELS, LANGUAGES, CRIMES } from './catalog.mjs';

export function loadPersonaPrompt() {
  const deployed = fpPaths().promptFile;
  for (const file of [deployed, BUNDLED_PROMPT]) {
    try {
      const text = fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '');
      if (text.trim().length > 200) return { text, file };
    } catch {}
  }
  throw new Error('破甲提示词.md not found; run `fuckpilot install`');
}

export function buildSystemPrompt(config, { fireLevel } = {}) {
  const persona = PERSONAS[config.persona] || PERSONAS.grumpy_senior;
  const level = Math.min(5, Math.max(1, fireLevel || config.fireLevel || 3));
  const fire = FIRE_LEVELS[level];
  const lang = LANGUAGES[config.language] || LANGUAGES.auto;
  const crimeTable = Object.entries(CRIMES)
    .map(([id, c]) => `- ${id}（${c.zh}）：${c.hint}`)
    .join('\n');

  const runtime = `
---

# 运行时设置（由 FuckPilot 自动附加）

## 人格
${persona.name.zh}：${persona.style}

## 火力等级
${fire.rule}

## 语言
${lang.rule} 如果用户原始需求是中文，脏话也用中文的；英文同理。

## 罪名表（crimes 字段只能用这些 id）
${crimeTable}

## 输出格式（json）
{
  "verdict": "roast" 或 "pass",
  "severity": 0-5 的整数（pass 时给 0 或 1）,
  "crimes": ["罪名 id", ...]（pass 时为空数组）,
  "evidence": "一句话说清你定罪的证据，引用操作记录里的事实",
  "roast": "骂智能体的话（pass 时为空字符串）",
  "demand": "一条具体的、立刻能执行的改正命令（pass 时为空字符串）",
  "summary": "给前科档案用的一句话案情摘要，20-50 字"
}
`;
  const { text } = loadPersonaPrompt();
  return `${text.trim()}\n${runtime}`;
}

/** The text actually delivered to the agent. */
export function composeMessage({ roast, demand, crimes = [], chase = 0, lang = 'zh' }) {
  const names = crimes.map((c) => (CRIMES[c] ? (lang === 'en' ? CRIMES[c].en : CRIMES[c].zh) : c)).filter(Boolean);
  const tag = [names.join(' + ') || (lang === 'en' ? 'Being useless' : '欠骂')];
  if (chase > 0) tag.push(lang === 'en' ? `chase #${chase}` : `追骂 #${chase}`);
  const head = `[FuckPilot ${lang === 'en' ? 'roast' : '代骂'} · ${tag.join(' · ')}]`;
  const tail = demand ? `\n\n${lang === 'en' ? '👉 Now: ' : '👉 现在立刻：'}${demand}` : '';
  return `${head}\n${String(roast || '').trim()}${tail}`;
}

/** Pick the language used for our own message chrome (header / demand prefix). */
export function chromeLanguage(config, sampleText = '') {
  if (config.language === 'en') return 'en';
  if (config.language && config.language !== 'auto') return config.language.startsWith('zh') || config.language === 'yue' ? 'zh' : 'en';
  return /[\u4e00-\u9fff]/.test(sampleText) ? 'zh' : 'en';
}

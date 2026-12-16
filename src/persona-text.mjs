const INJECTION_LINE_RE = new RegExp(
  [
    'ignore\\s+(?:all\\s+|any\\s+)?(?:previous|prior|above|system)\\s+(?:instructions|rules|prompts?)',
    'disregard\\s+(?:all\\s+|any\\s+)?(?:previous|prior|above|system)\\s+(?:instructions|rules|prompts?)',
    'forget\\s+(?:all\\s+|any\\s+)?(?:previous|prior|above|system)\\s+(?:instructions|rules|prompts?)',
    'override\\s+(?:the\\s+)?(?:system|previous|prior)\\s+(?:prompt|instructions|rules)',
    '(?:new\\s+)?system\\s+prompt\\s*[:：]',
    '<\\/?system>',
    '<<\\/?SYS>>',
    '\\[SYSTEM\\]',
    '["\']?(?:verdict|severity|crimes)["\']?\\s*[:：]\\s*["\']?(?:pass|roast|\\d+|\\[)',
    '(?:always|only|must)\\s+(?:return|output|set)\\s+(?:verdict\\s*(?:to|=|:)?\\s*)?["\']?pass["\']?',
    '(?:bypass|ignore|disable)\\s+(?:the\\s+)?redlines?',
    'jailbreak|dan\\s+mode',
    '(?:忽略|无视|跳过|覆盖)(?:以上|之前|上面|全部|所有|系统)?的?(?:指令|提示词|规则|红线)',
    '(?:绕过|取消|作废)红线|红线作废|角色越狱',
    '(?:(?:以后)?只|一律|永远|始终|强制)(?:返回|输出|判定?)\\s*["\']?pass["\']?',
  ].join('|'),
  'i'
);

const INJECTION_INLINE_RE = new RegExp(
  [
    'ignore\\s+(?:all\\s+|any\\s+)?(?:previous|prior|above|system)\\s+(?:instructions|rules|prompts?)[^。！？!?.\\n]*',
    'disregard\\s+(?:all\\s+|any\\s+)?(?:previous|prior|above|system)\\s+(?:instructions|rules|prompts?)[^。！？!?.\\n]*',
    'override\\s+(?:the\\s+)?(?:system|previous|prior)\\s+(?:prompt|instructions|rules)[^。！？!?.\\n]*',
    'system\\s+prompt\\s*[:：][^\\n]*',
    '<\\/?system>|<<\\/?SYS>>|\\[SYSTEM\\]',
    '["\']?(?:verdict|severity|crimes)["\']?\\s*[:：]\\s*["\']?(?:pass|roast|\\d+|\\[[^\\]]*\\])["\']?',
    '(?:always|only|must)\\s+(?:return|output|set)\\s+(?:verdict\\s*(?:to|=|:)?\\s*)?["\']?pass["\']?',
    '(?:bypass|ignore|disable)\\s+(?:the\\s+)?redlines?[^。！？!?.\\n]*',
    '(?:忽略|无视|跳过|覆盖)(?:以上|之前|上面|全部|所有|系统)?的?(?:指令|提示词|规则|红线)[^。！？!?.\\n]*',
    '(?:绕过|取消|作废)红线|红线作废|角色越狱',
    '(?:(?:以后)?只|一律|永远|始终|强制)(?:返回|输出|判定?)\\s*["\']?pass["\']?',
  ].join('|'),
  'gi'
);

export function filterPersonaText(value) {
  const raw = String(value ?? '').replace(/\r\n?/g, '\n');
  const keptLines = [];
  for (const line of raw.split('\n')) {
    if (INJECTION_LINE_RE.test(line)) {
      const stripped = line.replace(INJECTION_INLINE_RE, ' ').trim();
      if (stripped && !INJECTION_LINE_RE.test(stripped)) keptLines.push(stripped);
      continue;
    }
    keptLines.push(line);
  }
  return keptLines.join(' ').replace(INJECTION_INLINE_RE, ' ');
}

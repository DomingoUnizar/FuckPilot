// Progressive anger state machine: tracks frustration per session, cools down over idle time
// and on clean turns, and maps current anger (0-100) to a fire level (1-5).

export const PATIENCE_PROFILES = {
  impatient: { gainMul: 1.35, coolMul: 0.7, zh: '急脾气', en: 'Short fuse' },
  normal: { gainMul: 1.0, coolMul: 1.0, zh: '普通', en: 'Normal' },
  patient: { gainMul: 0.7, coolMul: 1.3, zh: '好脾气', en: 'Patient' },
};

export const ANGER_STAGES = [
  {
    min: 0,
    fireLevel: 1,
    label: { zh: '心平气和', en: 'Calm' },
    sample: { zh: '目前风平浪静，智能体还没惹毛你。', en: 'All quiet. The agent has not ticked you off yet.' },
  },
  {
    min: 20,
    fireLevel: 1,
    label: { zh: '有点皱眉', en: 'Mildly Annoyed' },
    sample: { zh: '嗯？测试跑了没就说好了？', en: 'Wait, did you even run the tests before calling it done?' },
  },
  {
    min: 40,
    fireLevel: 2,
    label: { zh: '失去耐心', en: 'Losing Patience' },
    sample: { zh: '又跳过测试直接交差，能不能长点心？', en: 'Skipping the tests again? Come on.' },
  },
  {
    min: 60,
    fireLevel: 3,
    label: { zh: '火上来了', en: 'Pissed Off' },
    sample: { zh: '你他妈怎么还没跑测试？', en: 'Why the hell have you still not run the tests?' },
  },
  {
    min: 80,
    fireLevel: 4,
    label: { zh: '暴走边缘', en: 'Furious' },
    sample: { zh: '刚说完你还是不跑测试，你他妈耳朵长着出气的？', en: 'I just told you and you still skipped the damn tests?' },
  },
  {
    min: 100,
    fireLevel: 5,
    label: { zh: '彻底破防', en: 'Full Meltdown' },
    sample: { zh: '操，三次了测试一眼不看就敢喊全过，滚回去把测试跑绿再说话！', en: 'Fuck, three times in a row without running a single test — run them now!' },
  },
];

const SEVERITY_GAIN = { 1: 15, 2: 20, 3: 25, 4: 32, 5: 40 };
const ACTIVE_WINDOW_MS = 4 * 3600e3;

function profileOf(patience) {
  return PATIENCE_PROFILES[patience] || PATIENCE_PROFILES.normal;
}

export function decayAnger(anger, elapsedMs, { patience = 'normal' } = {}) {
  const { coolMul } = profileOf(patience);
  const base = Math.min(100, Math.max(0, Number(anger) || 0));
  const mins = Math.max(0, Number(elapsedMs) || 0) / 60000;
  return Math.max(0, base - mins * 1.5 * coolMul);
}

export function nextAnger({
  current = 0,
  elapsedMs = 0,
  verdict = 'pass',
  severity = 3,
  chase = 0,
  repeat = false,
  forced = false,
  patience = 'normal',
  stubbornCount = 0,
} = {}) {
  const { gainMul, coolMul } = profileOf(patience);
  const decayed = decayAnger(current, elapsedMs, { patience });
  if (verdict === 'pass') {
    return Math.min(100, Math.max(0, Math.round(decayed - 15 * coolMul)));
  }
  const base = SEVERITY_GAIN[severity] || 25;
  const stubbornBonus = verdict === 'roast' && Number(stubbornCount) > 0 ? 8 : 0;
  const delta = (base + (repeat ? 15 : 0) + Math.max(0, chase | 0) * 15) * gainMul;
  let next = Math.round(decayed + delta) + stubbornBonus;
  if (forced) next = Math.max(next, 60);
  return Math.min(100, Math.max(0, next));
}

export function projectTurnAnger({
  current = 0,
  elapsedMs = 0,
  chase = 0,
  priorCount = 0,
  forced = false,
  patience = 'normal',
  stubbornCount = 0,
} = {}) {
  const { gainMul } = profileOf(patience);
  const decayed = decayAnger(current, elapsedMs, { patience });
  const stubbornBonus = Number(stubbornCount) > 0 ? 8 : 0;
  const delta = (20 + Math.max(0, chase | 0) * 18 + Math.min(2, Math.max(0, priorCount | 0)) * 12) * gainMul;
  let next = Math.round(decayed + delta) + stubbornBonus;
  if (forced) next = Math.max(next, 60);
  return Math.min(100, Math.max(0, next));
}

export function angerToFireLevel(anger, { ceiling = 5 } = {}) {
  const a = Math.min(100, Math.max(0, Number(anger) || 0));
  const raw = a >= 85 ? 5 : a >= 65 ? 4 : a >= 45 ? 3 : a >= 25 ? 2 : 1;
  const cap = Math.min(5, Math.max(1, Number(ceiling) || 5));
  return Math.min(cap, Math.max(1, raw));
}

export function angerStageFor(anger) {
  const a = Number(anger) || 0;
  let matched = ANGER_STAGES[0];
  for (const s of ANGER_STAGES) {
    if (a >= s.min) matched = s;
  }
  return matched;
}

export function currentAngerSummary(state, { now = Date.now(), patience = 'normal', ceiling = 5 } = {}) {
  const sessions = [];
  for (const [key, s] of Object.entries(state?.sessions || {})) {
    if (!s || typeof s !== 'object') continue;
    const latest = Math.max(Number(s.lastSeen) || 0, Number(s.angerUpdatedAt) || 0);
    if (!latest || now - latest > ACTIVE_WINDOW_MS) continue;
    const updatedAt = s.angerUpdatedAt || s.lastSeen || now;
    const elapsedMs = Math.max(0, now - updatedAt);
    const level = Math.round(decayAnger(s.anger || 0, elapsedMs, { patience }));
    sessions.push({
      key,
      adapter: s.adapter || '',
      agentName: s.agentName || '',
      level,
      angerUpdatedAt: updatedAt,
      lastSeen: s.lastSeen || 0,
    });
  }
  sessions.sort((a, b) => b.level - a.level || b.lastSeen - a.lastSeen);
  const top = sessions[0] || null;
  const level = top ? top.level : 0;
  return {
    level,
    fireLevel: angerToFireLevel(level, { ceiling }),
    stage: angerStageFor(level),
    activeSession: top ? { key: top.key, adapter: top.adapter, agentName: top.agentName, level: top.level } : null,
    sessions,
  };
}

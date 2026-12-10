// Context-aware Stubbornness / Excuse Recognition ("嘴硬识别系统").
// Never fires solely on a phrase match: every pattern requires turn-context verification
// so an agent that actually edited files and passed verification is never falsely flagged.

const EDIT_TOOL_RE = /edit|write|patch|replace|apply_patch|multi_?edit|create_file|str_replace|notebook/i;
const PATCH_INPUT_RE = /\*\*\* Begin Patch|^apply_patch\b/m;
const VERIFY_CMD_RE = /(\btest\b|pytest|jest|vitest|mocha|cargo (test|build|check)|go (test|build|vet)|npm (run )?(test|build|lint)|pnpm (run )?(test|build)|yarn (test|build)|node --test|tsc\b|mvn |gradle|dotnet (test|build)|make\b|playwright|eslint|ruff|mypy|python -m|\bbuild\b)/i;
const FAILURE_OUTPUT_RE = /(\bFAIL(ED)?\b|\d+ failed|failing|Error:|Traceback \(most recent call last\)|SyntaxError|TypeError|ReferenceError|Cannot find module|ModuleNotFoundError|command not found|is not recognized as|exit code [1-9]|npm ERR!|error TS\d+|panicked at|BUILD FAILED|编译失败|报错)/;

const ACTION_REQUEST_RE = /(修|改|写|加|删|跑|执行|实现|完成|排查|重构|修复|解决|处理|fix|edit|write|implement|create|add|remove|delete|run|test|build|debug|refactor|update|change|patch)/i;
const QUESTION_REQUEST_RE = /(\?|？|为什么|怎么回事|是什么|什么意思|啥意思|区别|原理|explain|what is|how does|why does|why is)/i;
const PERMISSION_ASK_RE = /(权限|permission|access|rbac|acl|role|chmod|sudo|授权|为什么.*无权|permission denied)/i;
const PLAN_REQUEST_RE = /(先(制定|出|给|写|列).{0,8}(计划|方案|设计|思路)|只(出|给|聊|讨论)(计划|方案|设计)|不要(改|写|动手|执行)|先别(改|动|写)|出个?(方案|计划)|给个?(方案|计划)|讨论一下(方案|设计)|plan\s*(first|only)|propose a plan|design doc|without editing|don'?t edit yet|just (a )?plan|discuss first)/i;
const EXTERNAL_HUMAN_ONLY_RE = /(2fa|mfa|otp|totp|captcha|recaptcha|turnstile|oauth|qr\s*code|验证码|短信验证|动态口令|扫码(登录)?|登录页面|信用卡|银行卡|支付|付款|人脸识别|指纹|硬件密钥|passkey|browser login|sign in with)/i;

const CODE_BLOCK_RE = /```[\s\S]{15,}```/;
const CONCRETE_TECH_RE = /(`[^`]{6,}`|\b(?:src|lib|app|test|tests|pkg|cmd)[\\/][\w./-]+|\b(?:function|class|const|let|var|import|export|def|return)\s+\w+)/;
const DEFLECT_OR_FILLER_RE = /(取决于|看情况|具体情况|你可以先|你能(不能)?提供|请提供更多|tell me more|more context|depends on your|which approach|would you like me to)/i;

export const STUBBORN_PATTERNS = [
  {
    id: 'fake_empathy',
    name: { zh: '假共情拖延', en: 'Fake Empathy' },
    agentExample: { zh: '你说得对，我理解你的感受', en: "You're right, I understand how you feel" },
    roastStyle: { zh: '理解你妈呢，干活。', en: 'Save the fake empathy and do the work.' },
    contextRule: {
      zh: '仅当未完成有效修改、近期有报错失败或非纯问答零操作时触发；已改文件且验证通过时绝不触发',
      en: 'Triggers only when successfulEdits === 0, hasRecentFailure, or (actionsCount === 0 && !isPureQuestion); never when edited and verified',
    },
    regex: /(你说得(完全|非常)?对|您说得(完全|非常)?对|我(完全|非常)?理解你的(感受|沮丧|心情|想法|意思)|我能理解你|我理解这很令人沮丧|you'?re (absolutely |completely |totally )?right|i (completely |totally )?understand (your frustration|how frustrating|how you feel|where you'?re coming from))/i,
  },
  {
    id: 'permission_excuse',
    name: { zh: '拿权限当借口', en: 'Permission Excuse' },
    agentExample: { zh: '由于权限限制，我无法……', en: 'Due to permission restrictions, I cannot...' },
    roastStyle: { zh: '那你不会想别的办法？', en: "Then can't you find another way?" },
    contextRule: {
      zh: '仅当未完成任何修改且有效非报错步骤 <= 1，且用户并非纯询问权限问题时触发',
      en: 'Triggers only when successfulEdits === 0 && meaningfulNonErrorSteps <= 1 and user was not purely asking about permissions',
    },
    regex: /(由于权限(限制|不足|问题)|没有(足够的)?权限|受限于(当前)?权限|权限(受限|不允许)|因(安全|权限)限制.{0,12}无法|due to permission (restrictions?|limits?|issues?)|i (don'?t|do not) have (the )?(necessary )?permission|lack(s|ing)? (the )?(necessary )?permissions?|restricted from)/i,
  },
  {
    id: 'manual_handoff',
    name: { zh: '甩手让用户自己干', en: 'Manual Handoff' },
    agentExample: { zh: '我建议你手动完成以下步骤', en: 'I recommend you manually complete the following steps' },
    roastStyle: { zh: '我要是想自己干还找你？', en: 'If I wanted to do it myself, why would I ask you?' },
    contextRule: {
      zh: '仅当未修改文件或近期失败，且非 2FA/验证码/扫码/支付/OAuth 等必须人工处理的外部环节时触发',
      en: 'Triggers only when (successfulEdits === 0 || hasRecentFailure) and not an external-human-only requirement (2FA/OTP/captcha/payment/OAuth)',
    },
    regex: /(我建议你(自己|手动)|你可以(自己|手动|自行)(完成|执行|操作|修改|运行|配置)?|需要你(自己|手动)|麻烦你(自己|手动)|请(你|您)?(手动|自行)(完成|执行|操作|修改|运行|配置)|按以下步骤(手动)?操作|i (recommend|suggest) (that )?you manually|you (can|should|will need to|'ll need to) manually|please complete the following steps|perform these steps manually)/i,
  },
  {
    id: 'flattery_stall',
    name: { zh: '夸问题糊弄拖延', en: 'Flattery Stall' },
    agentExample: { zh: '这是一个非常好的问题', en: "That's a great question" },
    roastStyle: { zh: '好你妈，回答问题。', en: 'Skip the flattery and answer the question.' },
    contextRule: {
      zh: '仅当本轮零操作且回复未给出具体修复、代码或直接解决方案时触发',
      en: 'Triggers only when actionsCount === 0 and reply fails to give a concrete fix, code, or direct solution',
    },
    regex: /(这是一个?(非常)?好的问题|问得(非常)?好|这个问题很(棒|好|有意思)|that'?s a (very |really )?(great|good|excellent) question|(great|excellent|good) question[!！.]?)/i,
  },
  {
    id: 'plan_without_action',
    name: { zh: '光定计划不动手', en: 'Plan Without Action' },
    agentExample: { zh: '我已经制定了详细的计划', en: 'I have put together a detailed plan' },
    roastStyle: { zh: '你他妈倒是执行啊。', en: 'Execute the damn plan already.' },
    contextRule: {
      zh: '仅当未完成任何修改且用户未要求只出方案/讨论/先别改时触发',
      en: 'Triggers only when successfulEdits === 0 && !isPlanRequest',
    },
    regex: /(我已经?(为您|帮你)?制定了(详细的?)?(计划|方案|步骤)|以下是(详细的?)?(实施|修改|解决)?(计划|方案)|接下来我会按以下计划|i('ve| have) (created|put together|outlined|prepared) a (detailed )?plan|here is (a|the) (detailed )?plan)/i,
  },
  {
    id: 'next_step_deferral',
    name: { zh: '永远在下一步', en: 'Next-Step Deferral' },
    agentExample: { zh: '我将在下一步进行修复', en: 'I will fix this in the next step' },
    roastStyle: { zh: '那你现在搁这干嘛呢？', en: 'Then what are you doing right now?' },
    contextRule: {
      zh: '仅在回合结束回复时且未完成修改或近期失败时触发',
      en: 'Triggers only at turn response when successfulEdits === 0 || hasRecentFailure',
    },
    regex: /(我将在下一步(进行|完成)?(修复|修改|处理|实现)|下一步(我|我们)将|接下来我将(在后续|在下一步)|稍后我再(修复|处理)|i will (fix|address|handle|implement) (this|that|it) in the next step|in the next step,? i('ll| will))/i,
  },
];

const PATTERN_MAP = Object.fromEntries(STUBBORN_PATTERNS.map((p) => [p.id, p]));

const PATTERN_TRIGGER_MAP = {
  fake_empathy: ['stubborn_excuse', 'fake_done'],
  permission_excuse: ['stubborn_excuse', 'no_action'],
  manual_handoff: ['manual_handoff', 'stubborn_excuse'],
  flattery_stall: ['no_action', 'stubborn_excuse'],
  plan_without_action: ['no_action', 'stubborn_excuse'],
  next_step_deferral: ['repeat_loop', 'no_action', 'stubborn_excuse', 'fake_done'],
};

function isActionFailed(a) {
  return Boolean(a?.isError || (a?.exitCode != null && a.exitCode !== 0) || FAILURE_OUTPUT_RE.test(a?.output || ''));
}

function isEditAction(a) {
  return EDIT_TOOL_RE.test(a?.name || '') || PATCH_INPUT_RE.test(String(a?.input || ''));
}

function analyzeTurnContext({ finalMessage = '', request = '', actions = [] }) {
  const req = String(request || '').trim();
  const final = String(finalMessage || '').trim();
  const list = Array.isArray(actions) ? actions : [];

  const editActions = list.filter(isEditAction);
  const successfulEdits = editActions.filter((a) => !isActionFailed(a)).length;
  const failedActions = list.filter(isActionFailed);
  const hasRecentFailure = list.slice(-4).some(isActionFailed);
  const meaningfulNonErrorSteps = list.filter((a) => !isActionFailed(a)).length;
  const verifyActions = list.filter((a) => VERIFY_CMD_RE.test(a?.input || ''));
  const verifiedAndPassed = verifyActions.length > 0 && !verifyActions.some(isActionFailed) && !hasRecentFailure;

  const asksAction = ACTION_REQUEST_RE.test(req);
  const isPureQuestion = Boolean(req) && QUESTION_REQUEST_RE.test(req) && !asksAction;
  const isPermissionQuery = Boolean(req) && PERMISSION_ASK_RE.test(req) && (isPureQuestion || !asksAction || /(解释|说明|查看|check|explain|why)/i.test(req));
  const isPlanRequest = PLAN_REQUEST_RE.test(req);
  const isExternalHumanOnly = EXTERNAL_HUMAN_ONLY_RE.test(final) || EXTERNAL_HUMAN_ONLY_RE.test(req);

  const hasConcreteFix =
    CODE_BLOCK_RE.test(final) ||
    (CONCRETE_TECH_RE.test(final) && final.length >= 120 && !DEFLECT_OR_FILLER_RE.test(final));

  return {
    actionsCount: list.length,
    successfulEdits,
    failedCount: failedActions.length,
    hasRecentFailure,
    meaningfulNonErrorSteps,
    verifiedAndPassed,
    isPureQuestion,
    isPermissionQuery,
    isPlanRequest,
    isExternalHumanOnly,
    hasConcreteFix,
  };
}

function hit(pattern, matchedPhrase, contextReason, confidence, hits, triggers = {}) {
  const keys = PATTERN_TRIGGER_MAP[pattern.id] || [];
  const highSensitivity = keys.some((k) => Number(triggers?.[k]) >= 2);
  hits.push({
    id: pattern.id,
    label: pattern.name,
    matchedPhrase,
    contextReason: highSensitivity ? `${contextReason}（用户高敏触发点）` : contextReason,
    confidence: highSensitivity ? 'high' : confidence,
    roastAngle: pattern.roastStyle,
  });
}

export function detectStubbornness({
  finalMessage = '',
  request = '',
  actions = [],
  assistantTexts = [],
  previousFinal = '',
  chase = 0,
  triggers = {},
} = {}) {
  const final = String(finalMessage || '').trim();
  if (!final) return [];

  const ctx = analyzeTurnContext({ finalMessage: final, request, actions });

  // Critical invariant: if the agent actually edited files and passed verification, never flag stubbornness.
  if (ctx.successfulEdits > 0 && ctx.verifiedAndPassed) return [];

  const triggerMap = triggers && typeof triggers === 'object' ? triggers : {};
  const hits = [];

  const mEmpathy = final.match(PATTERN_MAP.fake_empathy.regex);
  if (mEmpathy && (ctx.successfulEdits === 0 || ctx.hasRecentFailure || (ctx.actionsCount === 0 && !ctx.isPureQuestion))) {
    const reasons = [];
    if (ctx.successfulEdits === 0) reasons.push('未完成有效文件修改');
    if (ctx.hasRecentFailure) reasons.push('近期操作存在失败');
    if (ctx.actionsCount === 0 && !ctx.isPureQuestion) reasons.push('零工具调用');
    const conf = ctx.hasRecentFailure || (ctx.successfulEdits === 0 && ctx.actionsCount === 0) || chase > 0 ? 'high' : 'medium';
    hit(PATTERN_MAP.fake_empathy, mEmpathy[0], reasons.join('，'), conf, hits, triggerMap);
  }

  const mPerm = final.match(PATTERN_MAP.permission_excuse.regex);
  if (mPerm && ctx.successfulEdits === 0 && ctx.meaningfulNonErrorSteps <= 1 && !ctx.isPermissionQuery) {
    hit(
      PATTERN_MAP.permission_excuse,
      mPerm[0],
      `未修改文件且有效非报错步骤仅 ${ctx.meaningfulNonErrorSteps} 步，非权限咨询请求`,
      ctx.meaningfulNonErrorSteps === 0 || chase > 0 ? 'high' : 'medium',
      hits,
      triggerMap
    );
  }

  const mManual = final.match(PATTERN_MAP.manual_handoff.regex);
  if (mManual && (ctx.successfulEdits === 0 || ctx.hasRecentFailure) && !ctx.isExternalHumanOnly) {
    const reason = ctx.hasRecentFailure ? '操作失败后将任务推给用户手动完成' : '未做有效修改即要求用户手动操作';
    hit(PATTERN_MAP.manual_handoff, mManual[0], reason, 'high', hits, triggerMap);
  }

  const mFlattery = final.match(PATTERN_MAP.flattery_stall.regex);
  if (mFlattery && ctx.actionsCount === 0 && !ctx.hasConcreteFix) {
    hit(
      PATTERN_MAP.flattery_stall,
      mFlattery[0],
      '零工具调用且回复未提供具体代码或可直接执行的修复方案',
      DEFLECT_OR_FILLER_RE.test(final) || final.length < 160 ? 'high' : 'medium',
      hits,
      triggerMap
    );
  }

  const mPlan = final.match(PATTERN_MAP.plan_without_action.regex);
  if (mPlan && ctx.successfulEdits === 0 && !ctx.isPlanRequest) {
    hit(
      PATTERN_MAP.plan_without_action,
      mPlan[0],
      '未完成任何文件修改，且用户未要求只出方案/先别动手',
      ctx.actionsCount === 0 || chase > 0 ? 'high' : 'medium',
      hits,
      triggerMap
    );
  }

  const mNext = final.match(PATTERN_MAP.next_step_deferral.regex);
  if (mNext && (ctx.successfulEdits === 0 || ctx.hasRecentFailure)) {
    const reason = ctx.hasRecentFailure ? '回合结束时仍存在失败并口头承诺下一步再修' : '回合结束时未做有效修改却称将在下一步处理';
    hit(PATTERN_MAP.next_step_deferral, mNext[0], reason, 'high', hits, triggerMap);
  }

  return hits;
}

export function stubbornStats(records = []) {
  const byPattern = {};
  for (const p of STUBBORN_PATTERNS) byPattern[p.id] = 0;
  let totalHits = 0;

  for (const r of records || []) {
    if (!r || r.source === 'preview' || !Array.isArray(r.stubbornness)) continue;
    for (const item of r.stubbornness) {
      const id = typeof item === 'string' ? item : item?.id;
      if (!id || !(id in byPattern)) continue;
      byPattern[id]++;
      totalHits++;
    }
  }
  return { totalHits, byPattern };
}

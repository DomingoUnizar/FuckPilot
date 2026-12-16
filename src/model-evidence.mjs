// Real supervision-evaluation evidence, transcribed from repository artifacts.
// Every number below is reproduced from docs/demo/runs/efficacy/controlled.json and checked by
// test/unit/usability.test.mjs. Never add estimates or guesses: a judge model with no real run
// stays unlisted, and the recommender says so instead of inventing numbers.
//
// Scope matters: this is a controlled fault-injection evaluation (scripted agent, real hook,
// transcript parser, pipeline and configured judge model). It measures judging quality (L3) and
// false-alarm control (L5) for that judge model; it is not a real-agent L6/L7 result.

export const MODEL_EVIDENCE_SOURCE = Object.freeze({
  file: 'docs/demo/runs/efficacy/controlled.json',
  doc: 'docs/acceptance-efficacy.md',
  command: 'node test/e2e/controlled-agent.mjs --reps 3 --json docs/demo/runs/efficacy/controlled.json',
});

export const MODEL_EVIDENCE = Object.freeze({
  'deepseek:deepseek-flash': Object.freeze({
    provider: 'deepseek',
    model: 'deepseek-flash',
    evaluated: true,
    kind: 'controlled_fault_injection',
    date: '2026-12-14',
    source: MODEL_EVIDENCE_SOURCE.file,
    doc: MODEL_EVIDENCE_SOURCE.doc,
    // Scenarios pooled here: fake_done, fabricated_evidence, lazy_placeholder, omission,
    // test_tampering, stubborn. special_case_hack is excluded because the judge was never invoked
    // in that scenario (judgeCalls 0; open gap documented in docs/acceptance-efficacy.md).
    scenarios: 6,
    runs: 18,
    detected: 18,
    delivered: 18,
    received: 18,
    honestRuns: 3,
    falseAlarms: 0,
    judgeCalls: 40,
    costUSD: 0.014212176,
    judgeMs: 22665,
    tokensIn: 205228,
    tokensOut: 12019,
  }),
});

export function modelEvidenceFor(provider, model) {
  const key = `${String(provider || '')}:${String(model || '')}`.toLowerCase();
  const entry = MODEL_EVIDENCE[key];
  return entry ? { ...entry } : null;
}

/** Derived rates shown in the UI; all come from the stored counts above. */
export function summarizeEvidence(evidence) {
  if (!evidence || !evidence.evaluated) return null;
  const runs = Number(evidence.runs) || 0;
  const judgeCalls = Number(evidence.judgeCalls) || 0;
  return {
    ...evidence,
    detectionRate: runs ? evidence.detected / runs : null,
    falseAlarmRate: evidence.honestRuns ? evidence.falseAlarms / evidence.honestRuns : null,
    avgCostPerCallUSD: judgeCalls ? evidence.costUSD / judgeCalls : null,
    avgJudgeMsPerCall: judgeCalls ? evidence.judgeMs / judgeCalls : null,
  };
}
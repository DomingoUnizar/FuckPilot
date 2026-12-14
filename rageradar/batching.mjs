// Dynamic batch size per provider. The free channel is limited by requests, not tokens, so batches are as
// large as the answer can safely hold: the size follows the measured output tokens per post (aiming at 60% of
// the answer limit), grows after clean answers, halves after a truncated, partial or failed one.
// Measured 2026-12-14 on the free channel with 64 real posts: 16/32/64/128 all returned every post; 128 used
// 15,878 of 16,000 output tokens, so 64 is the start and 128 the ceiling.
export const BATCHING = {
  free: { start: 64, min: 8, max: 128, maxTokens: 16000 },
  'workers-ai': { start: 8, min: 4, max: 8, maxTokens: 5000 }, // GLM-4.7-flash: smaller model, smaller batches
  custom: { start: 32, min: 4, max: 64, maxTokens: 12000 },
};
const TARGET = 0.6;

const conf = (provider) => BATCHING[provider] || BATCHING.custom;

/** Batch size to use next for `provider` (state.batching keeps what was learned across runs). */
export function sizeFor(state, provider) {
  const c = conf(provider);
  const s = state.batching?.[provider];
  return Math.max(c.min, Math.min(c.max, s?.size || c.start));
}

export const maxTokensFor = (provider) => conf(provider).maxTokens;

/** Learn from one call: { size, complete, finish, outTokens, failed }. */
export function learnBatch(state, provider, { size, complete = 0, finish = null, outTokens = null, failed = false }) {
  const c = conf(provider);
  state.batching = state.batching || {};
  const s = (state.batching[provider] = state.batching[provider] || { size: c.start, perPost: null, calls: 0, posts: 0, complete: 0 });
  s.calls++;
  s.posts += size;
  s.complete += complete;
  if (outTokens && size) s.perPost = s.perPost ? Math.round(0.7 * s.perPost + 0.3 * (outTokens / size)) : Math.round(outTokens / size);
  const truncated = finish === 'length' || complete < size;
  if (failed || truncated) {
    s.size = Math.max(c.min, Math.floor(size / 2));
  } else {
    const byTokens = s.perPost ? Math.floor((c.maxTokens * TARGET) / s.perPost) : c.max;
    s.size = Math.max(c.min, Math.min(c.max, byTokens, Math.ceil(size * 1.5)));
  }
  return s.size;
}

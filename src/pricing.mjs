// Provider-aware usage pricing. Unknown prices stay explicit instead of pretending a call was free.
import { estimateCostUSD } from './deepseek.mjs';

// USD per 1M tokens for the catalog's built-in model aliases. Other models use a
// caller-supplied profile price or provider-reported actual cost.
const DEFAULT_MODEL_PRICES = {
  openai: {
    // https://openai.com/api/pricing/
    'gpt-4.1-mini': { input: 0.4, output: 1.6 },
  },
  anthropic: {
    // https://www.anthropic.com/pricing
    'claude-sonnet-4-5': { input: 3, output: 15 },
  },
  gemini: {
    // https://ai.google.dev/gemini-api/docs/pricing
    'gemini-2.5-flash': { input: 0.3, output: 2.5 },
  },
};

export function sanitizePricing(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const input = Number(value.inputPerMillion ?? value.input);
  const output = Number(value.outputPerMillion ?? value.output);
  if (!Number.isFinite(input) || !Number.isFinite(output) || input < 0 || output < 0 || input > 1e6 || output > 1e6) return null;
  return { inputPerMillion: input, outputPerMillion: output };
}

export function priceUsage({ provider, model, usage, profile, reportedCostUSD, date = new Date() }) {
  if (provider === 'deepseek') return { costUSD: estimateCostUSD(usage, date), costEstimated: true, pricingSource: 'deepseek_tariff' };
  const reported = reportedCostUSD === null || reportedCostUSD === undefined || reportedCostUSD === '' ? NaN : Number(reportedCostUSD);
  if (Number.isFinite(reported) && reported >= 0) return { costUSD: reported, costEstimated: false, pricingSource: 'provider_reported' };
  if (provider === 'ollama' || provider === 'lmstudio') return { costUSD: 0, costEstimated: true, pricingSource: 'local_no_api_charge' };
  const custom = sanitizePricing(profile?.pricing);
  const table = DEFAULT_MODEL_PRICES[provider];
  const id = String(model || '').replace(/^models\//, '');
  const builtin = table && Object.hasOwn(table, id) ? table[id] : null;
  const price = custom || builtin;
  if (!price || !usage) return { costUSD: 0, costEstimated: false, pricingSource: 'unpriced' };
  const input = Number(usage?.prompt_tokens) || 0;
  const output = Number(usage?.completion_tokens) || 0;
  const costUSD = ((input * (price.inputPerMillion ?? price.input)) + (output * (price.outputPerMillion ?? price.output))) / 1e6;
  return { costUSD, costEstimated: true, pricingSource: custom ? 'profile_tariff' : 'catalog_tariff' };
}

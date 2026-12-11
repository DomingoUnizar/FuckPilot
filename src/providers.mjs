// Static, secret-free model provider catalog. Transport and live discovery are separate concerns.
export const DEFAULT_PROVIDER = 'deepseek';

export const PROVIDER_CATALOG = Object.freeze({
  deepseek: Object.freeze({
    id: 'deepseek', label: 'DeepSeek', transport: 'openai',
    baseUrl: 'https://api.deepseek.com', defaultModel: 'deepseek-flash',
    recommended: true, keyRequired: true,
    runtimeEnvVars: Object.freeze(['DEEPSEEK_API_KEY']),
    envVars: Object.freeze(['DEEPSEEK_API_KEY', 'CODEX_DEEPSEEK_OFFICIAL_API_KEY', 'DEEPSEEK_OFFICIAL_API_KEY']),
  }),
  openai: Object.freeze({
    id: 'openai', label: 'OpenAI', transport: 'openai',
    baseUrl: 'https://api.openai.com/v1', defaultModel: 'gpt-4.1-mini',
    recommended: false, keyRequired: true, envVars: Object.freeze(['OPENAI_API_KEY']),
  }),
  anthropic: Object.freeze({
    id: 'anthropic', label: 'Anthropic', transport: 'anthropic',
    baseUrl: 'https://api.anthropic.com', defaultModel: 'claude-sonnet-4-5',
    recommended: false, keyRequired: true, envVars: Object.freeze(['ANTHROPIC_API_KEY']),
  }),
  gemini: Object.freeze({
    id: 'gemini', label: 'Google Gemini', transport: 'gemini',
    baseUrl: 'https://generativelanguage.googleapis.com', defaultModel: 'gemini-2.5-flash',
    recommended: false, keyRequired: true, envVars: Object.freeze(['GEMINI_API_KEY', 'GOOGLE_API_KEY']),
  }),
  openrouter: Object.freeze({
    id: 'openrouter', label: 'OpenRouter', transport: 'openai',
    baseUrl: 'https://openrouter.ai/api/v1', defaultModel: 'deepseek/deepseek-chat',
    recommended: false, keyRequired: true, envVars: Object.freeze(['OPENROUTER_API_KEY']),
  }),
  ollama: Object.freeze({
    id: 'ollama', label: 'Ollama', transport: 'openai',
    baseUrl: 'http://127.0.0.1:11434/v1', defaultModel: '',
    recommended: false, keyRequired: false, envVars: Object.freeze([]),
  }),
  lmstudio: Object.freeze({
    id: 'lmstudio', label: 'LM Studio', transport: 'openai',
    baseUrl: 'http://127.0.0.1:1234/v1', defaultModel: '',
    recommended: false, keyRequired: false, envVars: Object.freeze([]),
  }),
  custom: Object.freeze({
    id: 'custom', label: 'Custom OpenAI-compatible', transport: 'openai',
    baseUrl: '', defaultModel: '',
    recommended: false, keyRequired: false, envVars: Object.freeze(['FUCKPILOT_CUSTOM_API_KEY']),
  }),
});

export const PROVIDER_IDS = Object.freeze(Object.keys(PROVIDER_CATALOG));

export function isProviderId(value) {
  return typeof value === 'string' && Object.hasOwn(PROVIDER_CATALOG, value);
}

export function providerInfo(value) {
  return PROVIDER_CATALOG[isProviderId(value) ? value : DEFAULT_PROVIDER];
}

export function defaultProviderProfiles() {
  return Object.fromEntries(PROVIDER_IDS.map((id) => [id, {
    baseUrl: PROVIDER_CATALOG[id].baseUrl,
    model: PROVIDER_CATALOG[id].defaultModel,
  }]));
}

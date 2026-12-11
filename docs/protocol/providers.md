# Model provider transport and probe API

Configuration v2 defines eight provider IDs: `deepseek`, `openai`, `anthropic`, `gemini`, `openrouter`, `ollama`, `lmstudio`, and `custom`. DeepSeek Flash remains the recommended default.

## Transports

| Providers | Wire protocol |
| --- | --- |
| DeepSeek, OpenAI, OpenRouter, Ollama, LM Studio, custom | OpenAI-compatible `/chat/completions` and `/models` |
| Anthropic | `/v1/messages` and `/v1/models` |
| Gemini | `/v1beta/models/:model:generateContent` and `/v1beta/models` |

The judge and voice-learning paths use this transport selector. Provider responses are normalized to the existing verdict, usage, model, latency, and error contracts. Local providers do not require an API key; cloud providers still fail closed before a request when their key is missing.

All provider URLs must be HTTP(S) and must not contain credentials, query strings, or fragments. Redirects are rejected rather than forwarding authentication material.

## Authenticated discovery

The existing loopback daemon token is required.

### `GET /api/v1/providers`

Returns the catalog, active provider, connection profiles, and only boolean/source key status. It never returns raw or masked key material.

### `POST /api/v1/providers/probe`

```json
{
  "provider": "openai",
  "baseUrl": "https://api.openai.com/v1",
  "model": "gpt-4.1-mini",
  "apiKey": "optional caller-supplied key",
  "timeoutMs": 15000
}
```

The supplied key is used only for this request. If omitted, the daemon uses the selected provider's stored or environment key only for its configured endpoint. Changing that endpoint requires an explicit key when credentials are already present. The endpoint does not save a key, profile, or model selection.

A probe performs model discovery, not a paid chat request. `ok` reports whether the endpoint responded successfully. `ready` additionally requires models, a selected model, and evidence that the selected model is in the discovered list. Possible non-ready reasons are `no_models`, `model_required`, `selected_model_unavailable`, and `selected_model_unverified` for a truncated list. Authentication and transport failures return `ok: false` with a structured code and status; secrets are removed from error text.

### `POST /api/v1/providers/select`

Saves an explicit provider, model, endpoint, optional per-profile tariff, and ordered `fallbackProviders`. Endpoints are validated before persistence; URLs with credentials, query strings, or fragments are rejected without changing the active configuration. The active provider is removed from the fallback chain, duplicates and unknown IDs are discarded, and at most three fallbacks are retained. Omitting `apiKey` leaves the existing credential untouched. The dashboard can include a replacement `apiKey` in the same request so invalid model or URL input is rejected before the credential changes. A changed endpoint with an existing key requires explicit re-entry (`endpoint_key_required`). Importing a backup cannot redirect stored credentials. Configure the new endpoint first. Selection alone provides no evidence of connectivity.

The authenticated `/api/config` patch also accepts `dailyTokenLimit` and `fallbackProviders`. A zero token limit disables that limit. The engine, previews and model-assisted voice learning reserve each HTTP attempt under the same lock, including retries, rewrites and fallbacks. Usage and spend can only be checked after a response arrives. A single response or concurrent calls may cross those limits. Legacy DeepSeek key verification is a separate short chat request.

### `POST /api/v1/providers/key`

Stores a non-empty API key for one explicit provider using the existing atomic, owner-only local secret store. The response contains only `{ ok, provider, keyPresent }`, never the raw or masked key. Saving a credential does not probe a connection, change the active provider, or select a model. The endpoint uses the same daemon authentication as the other provider APIs; rejected requests must not modify stored secrets.

## Dashboard setup

The **Ecosystem & settings → Model provider** panel exposes all eight providers, editable endpoints and models, model discovery, connection status, credential state, an ordered three-hop fallback editor, the latest redacted route/cost source, and daily call/token/dollar budgets. It is implemented with the existing static dashboard and requires no terminal commands or manual JSON edits.

Discovery never sends a paid chat. Editing an endpoint, model, credential, or fallback invalidates the previous probe presentation. Saving without a successful probe is allowed for offline/local setup but is explicitly reported as untested; the UI does not turn a selection into a compatibility or connectivity claim. Ollama and LM Studio use `configured` rather than `hasKey` so a keyless local model is not blocked by the dashboard, preview, or browser extension.

## Routing and cost controls

The judge and personal-voice learner share one provider-chain builder. Candidates without a required cloud key are excluded before a request. If the active cloud provider has no key but an explicit fallback is usable, the fallback becomes the first actual attempt rather than generating a known `missing_api_key` failure.

Failover is limited to network failures, request timeouts, HTTP 408/429, and server failures. Authentication, permission, billing, invalid-model, and other configuration 4xx responses are not blindly retried or routed to another account. Cooldowns are local to the current process and scoped to the endpoint, model, provider and credential. Skipping a route on cooldown emits no HTTP request and does not consume the daily call budget. Provider-internal retries and fallback requests are included in the recorded call count. Judgment records retain ordered, redacted `providerAttempts` with per-attempt HTTP counts and successful-response usage/cost metadata, plus the aggregate pricing source; credentials, request headers, URLs, and error bodies are not added to that audit trail.

Pricing is deliberately explicit:

- DeepSeek keeps its existing cache- and time-aware estimate.
- Known built-in OpenAI, Anthropic, and Gemini catalog models have built-in tariffs and are marked as estimates, not live billing quotes.
- OpenRouter can return actual usage cost; a provider-reported charge takes precedence over an estimate.
- Ollama and LM Studio are marked `local_no_api_charge` for the model API call. This does not claim that hardware or electricity is free.
- A custom profile may provide `inputPerMillion` and `outputPerMillion` USD tariffs.
- Unknown models are `unpriced`: `costUSD: 0` and `costEstimated: false` mean unknown dollar cost, never a free commercial call. Call and token budgets still apply, but a dollar budget cannot fully protect unpriced usage.

## Validation and cost boundary

Transport and endpoint behavior is tested against controlled local HTTP servers, including native request envelopes, authentication headers, retries, explicit failover, cooldown skips, exact HTTP-attempt accounting, shared voice-learning failover, keyless local engine execution, daemon authentication, credential/selection persistence, token limits, and secret redaction. `npm run test:dashboard` drives the real dashboard in headless Chromium through discovery, credential save, fallback selection, budgets, Chinese/English/Spanish rendering, reload persistence, and a keyless local preview; `npm run test:browser` separately covers the extension flows. These tests are not live certification of commercial provider availability, account access, model naming, or current prices. No paid provider call is part of the test suite.

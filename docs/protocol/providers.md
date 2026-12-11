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

The supplied key is used only for this request. If omitted, the daemon resolves the selected provider's locally stored key or standard runtime environment fallback. The endpoint does not save a key, profile, or model selection.

A probe performs model discovery, not a paid chat request. `ok` reports whether the endpoint responded successfully. `ready` additionally requires models, a selected model, and evidence that the selected model is in the discovered list. Possible non-ready reasons are `no_models`, `model_required`, `selected_model_unavailable`, and `selected_model_unverified` for a truncated list. Authentication and transport failures return `ok: false` with a structured code and status; secrets are removed from error text.

## Validation and cost boundary

Transport and endpoint behavior is tested against controlled local HTTP servers, including native request envelopes, authentication headers, retries, keyless local engine execution, ACK-independent daemon authentication, and secret redaction. These tests are not live certification of commercial provider availability, account access, or model naming.

DeepSeek retains its existing cost estimate. Other providers currently report token usage with `costEstimated: false` and `costUSD: 0`; this means **not yet priced**, not that the provider is free. Provider-aware pricing, failover, and budget routing are a separate implementation stage.

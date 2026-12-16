# @fuckpilot/agent

Zero-dependency TypeScript/JavaScript client for `fuckpilot.adapter.v1`.

- Node.js 20+ runs `index.js` directly; no transpilation or runtime dependencies.
- TypeScript consumers get types from `index.d.ts` through the package export map.
- The client uses standard `fetch`, `URL`, `AbortSignal`, and `crypto.randomUUID`, so bundlers can package it for trusted Node/Electron plugin hosts.
- It connects only to a loopback HTTP daemon. Remote daemon URLs and embedded URL credentials are rejected.

This package is a transport SDK. It does not claim that a host supports automatic feedback until that host has real end-to-end evidence. See [Adapter Protocol v1](https://github.com/DomingoUnizar/FuckPilot/blob/main/docs/protocol/adapter-v1.md).

## Create a client

```ts
import { FuckPilotClient } from '@fuckpilot/agent';

type LocalConnection = { baseUrl: string; token: string };

export function createAgentPilot(connection: LocalConnection) {
  return new FuckPilotClient({
    baseUrl: connection.baseUrl,
    token: connection.token,
    adapter: 'my-agent',
    sessionId: 'project-42',
    agentName: 'My Agent',
    timeoutMs: 30_000,
  });
}
```

The default port is 2333. Read the actual port and token from the local `daemon.json` under `FUCKPILOT_HOME` (default `~/.fuckpilot`) and use `http://127.0.0.1` with that port. Never hard-code it, commit it, send it to another service, or expose it in a public web page.

## Submit a turn

```ts
const result = await client.submitTurn({
  turnId: hostTurn.id, // stable across retries of the same host turn
  delivery: 'queue',
  items: [
    { kind: 'user', text: hostTurn.request, human: true },
    ...hostTurn.tools.map((tool) => ({
      kind: 'tool' as const,
      name: tool.name,
      input: tool.input,
      output: tool.output,
      isError: tool.failed,
      exitCode: tool.exitCode,
    })),
    { kind: 'assistant', text: hostTurn.finalMessage },
  ],
});

if (result.notify && result.guidance) {
  // Show result.guidance to the operator through the host's normal UI.
  // Do not send the blocker guidance as a roast.
}
```

Use `delivery: 'sync'` only when the host can immediately deliver `result.message`. Queue mode is recommended for unattended operation.

## Deliver feedback reliably

```ts
const abort = new AbortController();

const loop = client.startFeedbackLoop({
  signal: abort.signal,
  pollIntervalMs: 1_000,
  via: 'my-agent-user-input',
  deliver: async (text, feedback) => {
    const receipt = await myAgent.sendUserInstruction(text, { id: feedback.id });
    return receipt.confirmed === true;
  },
  onError: async (error, feedback) => {
    myHost.logDeliveryFailure(feedback.id, error);
    // The host deduplicates resubmissions by feedback.id.
  },
});

// Later: stop this FuckPilot session, then stop the local polling loop.
await client.stopSession();
abort.abort();
await loop;

// Interventions remain stopped until this explicit operation:
await client.resumeSession();
```

`stopSession()` clears pending feedback and invalidates in-flight judgements. It does not stop the user's agent, delete records, alter other sessions, or shut down the daemon. The host remains responsible for stopping its own running agent work when its UI offers a combined stop button.

## Other methods

```ts
await client.protocol();
await client.pollFeedback();
await client.acknowledge(['q_opaque_id'], { delivered: true, via: 'my-agent' });
await client.getSessionStatus();
```

All methods throw `FuckPilotError` for transport, authentication, timeout, and non-2xx failures. Inspect `error.code` and `error.status`; do not log request headers or the client token. A valid turn that returns an objective execution blocker is a normal `TurnResult`, not a transport exception.

## Browser and bundler boundary

The module has no Node-only imports and can be processed by modern bundlers. However:

- **Public browser applications are intentionally unsupported.** A daemon token in shipped browser code is a compromised token.
- Browser extensions supported by FuckPilot use the dedicated `/api/web` bridge, not this generic SDK.
- Trusted Node or Electron plugin hosts may bundle the SDK as long as the token remains in a non-public, permission-restricted context.

## Support maturity

The delivery callback must return `true` after the host confirms input. A missing or false result leaves the message unacknowledged. With an error handler the loop stops with `delivery_paused` after an ambiguous receipt or three consecutive failures. Without a handler, errors propagate. Inspect the host before resuming the loop.

The SDK's contract tests run against the real local daemon with a controlled model transport. Those tests prove SDK/daemon behavior, not compatibility with any third-party agent. Host adapters must separately verify listening, automatic roast, user-role feedback, and safe stop before declaring `full` support.

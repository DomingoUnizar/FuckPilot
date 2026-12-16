# FuckPilot Adapter Protocol v1

Status: **implemented for generic API adapters**. A transport implementation does not, by itself, make a host agent fully supported.

The daemon listens on `127.0.0.1` only. Every request requires the existing `x-fuckpilot-token` header. The daemon writes its actual port and token to `daemon.json` under `FUCKPILOT_HOME` (default `~/.fuckpilot`). Supply both to the SDK. Port 2333 is the default and may be occupied. Never place it in source code, logs, or a public web application.

- Schema identifier: `fuckpilot.adapter.v1`
- Machine-readable schema: [`schema/adapter-v1.schema.json`](../../schema/adapter-v1.schema.json)
- Discovery: `GET /api/v1/protocol`
- Legacy compatibility: `POST /api/adapter/turn` remains unchanged.

## Turn envelope

`POST /api/v1/turns` accepts a versioned envelope:

```json
{
  "schema": "fuckpilot.adapter.v1",
  "adapter": "my-agent",
  "sessionId": "project-42",
  "turnId": "host-turn-173",
  "agentName": "My Agent",
  "delivery": "queue",
  "items": [
    { "kind": "user", "text": "Fix login and run the tests", "human": true },
    {
      "kind": "tool",
      "name": "Bash",
      "input": "npm test",
      "output": "1 failed",
      "isError": true,
      "exitCode": 1
    },
    { "kind": "assistant", "text": "All tests pass." }
  ]
}
```

The four item families are `user`, `assistant`/`system`, `tool`, and `runtime`. Runtime status is restricted to workspace initialization and quota lifecycle events so a host can report an objective blocker before producing a final message. Unknown fields and unsupported protocol versions are rejected instead of being silently misread.

`delivery` has two modes:

- `sync`: the response contains `message` when the verdict is `roast`. The host delivers that exact message as a user-role instruction.
- `queue`: a roast is placed in the session queue; the host polls and acknowledges it. Queue mode is recommended for unattended adapters.

Responses use a small stable surface: `action`, `message`, `reason`, `recordId`, and, when applicable, `blocker`, `notify`, `guidance` and review status (`reviewed`, `strict`, `kind`). Show guidance when `notify` is true, including notices without a blocker. Keep notices out of the agent's prompt. A turn with `reviewed: false` did not pass review. Internal prompt and case-file fields are not exposed. The last 800 deduplication entries across sessions are retained locally. A supplied `turnId` identifies the turn within an adapter and session even for forced turns. Keep the same ID on retries. Within this window a processed turn cannot create another roast, and a client that lost the original response can recover a queued roast by polling.

## Reliable feedback

### Poll without consuming

`POST /api/v1/feedback/poll`

```json
{
  "schema": "fuckpilot.adapter.v1",
  "adapter": "my-agent",
  "sessionId": "project-42"
}
```

Returns `items`, `stopped`, and `stoppedAt`. Each item has an opaque `id`, `text`, `recordId`, `lang`, and `createdAt`. Polling does **not** remove feedback. Delivery is at least once: a host may see the same item again until it acknowledges it, so it must deduplicate by `id`.

Poll returns up to 20 items. Feedback expires after six hours. An explicit stop or a confirmed execution blocker discards stale feedback. No feedback is returned while the session is stopped or has an objective execution blocker. In the latter case the host must resolve the blocker through its native runtime; it must not keep polling as a substitute for fixing the agent.

### Acknowledge terminal delivery

`POST /api/v1/feedback/ack`

```json
{
  "schema": "fuckpilot.adapter.v1",
  "adapter": "my-agent",
  "sessionId": "project-42",
  "feedbackIds": ["q_example"],
  "delivered": true,
  "via": "my-agent-user-input"
}
```

An ACK must explicitly carry a boolean `delivered`. In queue mode, first poll the item and then acknowledge its queue ID. In sync mode, use the returned `recordId` in `feedbackIds`. A successful HTTP response alone leaves delivery unconfirmed. Verify that `acknowledged` includes the requested ID before counting it. Legacy `/api/adapter/turn` ignores optimistic `delivered` and `markDelivered` flags. Use v1 for receipts.

Acknowledgement removes the listed items and updates their verdict records. Use `delivered: false` with a short `error` only for terminal delivery failure. If the host intends to retry, it should not acknowledge yet. Repeating an acknowledgement is safe; already absent IDs are reported in `missing`.

The feedback text is a user-role instruction, not content to display only in a side panel. An adapter that can only display it must declare `listen-only` rather than full support.

## Session status and safe stop

- Status: `GET /api/v1/session?schema=fuckpilot.adapter.v1&adapter=my-agent&sessionId=project-42`
- Stop: `POST /api/v1/session/stop`
- Resume: `POST /api/v1/session/resume`

Stop and resume use the same session envelope as polling.

Stopping a session:

1. clears all queued feedback for that session;
2. prevents new queue entries and hook queue drains;
3. prevents new model calls for that session;
4. invalidates an in-flight judgement so a late response cannot enqueue feedback;
5. leaves configuration, records, and other sessions untouched.

A stopped session remains stopped after a new host turn. Only explicit resume re-enables intervention. Existing objective blockers are not cleared by resume. This is deliberately different from shutting down the daemon: it is a local, reversible safety control for one agent session.

## Support levels and evidence

| Level | Meaning |
|---|---|
| `full` | Real host verification covers listening, automatic judgement/roast, user-role feedback delivery, and safe stop. |
| `listen-only` | Real host listening is verified, but at least one automatic feedback capability is unavailable. |
| `experimental` | Discovery, installation, parsing, or contracts may work, but the required real-host loop has not been verified. |

A `full` declaration must include evidence for `listen`, `roast`, `feedback`, and `safeStop`. Each entry requires `status: verified`, `kind: host-e2e`, a timestamp, and a link to the verification record. Unit tests, mocks, screenshots of a settings page, or a successful HTTP call are useful contract evidence but are **not** host-level proof. `validateSupportDeclaration()` in `src/adapter-protocol.mjs` rejects unsupported declarations.

The schema root validates turn requests. Its `$defs` include `sessionEnvelope`, `ackEnvelope`, `turnResult`, `pollResult`, `ackResult`, `sessionStatus`, and `sessionControlResult`.

The protocol itself does not grant permission to control a host. Install only through documented host extension points, preserve existing user configuration, and surface any required platform authorization to the user.

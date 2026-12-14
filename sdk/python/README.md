# fuckpilot-agent

Zero-runtime-dependency Python 3.9+ client for `fuckpilot.adapter.v1`.

It submits agent turns, polls reliable feedback, acknowledges host delivery, reports session status, and stops or resumes interventions for one session. Network calls use only the Python standard library.

## Install for development

```sh
python -m pip install ./sdk/python
```

The import package is `fuckpilot_agent`; the distribution is `fuckpilot-agent`.

## Automatic user-role feedback

```python
import json
import os
from pathlib import Path
from fuckpilot_agent import FuckPilotClient

home = Path(os.environ.get("FUCKPILOT_HOME", Path.home() / ".fuckpilot"))
connection = json.loads((home / "daemon.json").read_text(encoding="utf-8"))
client = FuckPilotClient(
    base_url=f"http://127.0.0.1:{connection['port']}",
    token=connection["token"],
    adapter="my-agent",
    session_id="project-42",
    agent_name="My Agent",
)

result = client.submit_turn({
    "items": [
        {"kind": "user", "text": "Fix login and run tests", "human": True},
        {"kind": "assistant", "text": "Done; all tests pass."},
    ]
})

# This callback must put text into the agent as a user-role instruction.
# Displaying it only in a sidebar does not count as automatic feedback.
def deliver(text, item):
    receipt = my_agent.submit_user_message(text, deduplication_key=item["id"])
    return receipt.confirmed is True

loop = client.start_feedback_loop(deliver, via="my-python-host")
# ... host continues running ...
loop.stop()       # Stop this polling thread only.
loop.join(5)
# client.stop_session() separately disables interventions for this session.
```

`deliver(text, item)` runs in a background daemon thread. Return `True` only after the host confirms input. With an error handler, an ambiguous receipt or three consecutive failures stop the loop with `delivery_paused`. Verify the original conversation before resuming. Do not block it on the host UI thread. `on_error(exc, item)` may handle delivery failures; without it, `loop.join()` re-raises the failure.

The default port is 2333. Use the actual port in the local daemon file when the default is occupied. A `with FuckPilotClient(...) as client:` block stops its local background loops on exit. Use `loop.join()` to retrieve errors and `stop_session()` for a persistent stop.

## Manual polling and ACK

```python
pending = client.poll_feedback()
for item in pending.get("items", []):
    try:
        my_agent.submit_user_message(item["text"], deduplication_key=item["id"])
    except Exception:
        # Do not ACK: the item remains available for at-least-once retry.
        raise
    client.acknowledge([item["id"]], delivered=True, via="my-python-host")
```

Polling does not consume feedback. ACK only after user-role delivery succeeds. A host must deduplicate by feedback ID because a successful delivery followed by a lost ACK can be delivered again. Use `delivered=False` only for a terminal delivery failure that will not be retried.

Synchronous mode remains available with `submit_turn({"delivery": "sync", ...})`, but unattended integrations should use the default queue mode.

## Status and safe stop

```python
status = client.get_session_status()
client.stop_session()   # Discard this session's queue and invalidate in-flight judgements.
client.resume_session() # Explicitly allow new judgements; does not clear objective blockers.
```

Stopping one session does not stop the daemon or other sessions. A runtime blocker is a normal `action="pass"`, `reason="objective_blocker"` result, not an HTTP transport exception.

## Security boundary

- Only HTTP loopback URLs (`127.0.0.1`, `localhost`, or `::1`) are accepted.
- URL credentials, queries, fragments, non-HTTP schemes, and remote hosts are rejected.
- Redirects and environment proxies are disabled; daemon authentication is not forwarded elsewhere.
- The token is excluded from `repr(client)` and the client has no `__dict__` serialization of secrets.
- Never embed a daemon token in a public web page or distribute it to untrusted clients.

MIT licensed. The SDK and existing local protocol remain part of the open-source core.

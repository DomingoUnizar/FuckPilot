# Orca client

FuckPilot supervises Orca from outside the app. This build does not install an Orca plugin, does not edit Orca's source, and does not change the status hooks Orca writes for the agents it hosts.

The watcher uses the public CLI that ships with the desktop install (`resources/bin/orca.exe` on Windows). It never calls `orca open`, so a closed app is left closed. When `orca status` reports the runtime is unreachable, the tick does nothing.

## What is supervised

| Surface | Listen | Judge | Delivery | Verified |
|---|---|---|---|---|
| Native chat, journal schema matches 1.4.310 | `journal_items` plus `orca agent read` | Yes. Tool command and output come from the journal, not the CLI projection | `orca agent send` to that `orca_session_id`. Confirm only `[FuckPilot delivery <record id>]` | 2026-12-14 desktop. Honest passes stay passes. A Grok chat with no tool calls was roasted `perfunctory` and confirmed |
| Native chat, journal missing or schema changed | CLI read. Tools with no body are `unexported`, not empty output | Yes, on the text and any real tool body. Missing fields are not treated as "printed nothing" | Same send path | Schema mismatch returns no rows and does not throw |
| Terminal, FuckPilot hook already installed | Not read | Not judged | Not delivered. The hook adapter owns it | Unit test plus list classification |
| Terminal, no hook | Name and state only | Not judged. `agent send` cannot deliver a user-role line | None | CLI refuses `agent send` for terminals |
| Orca Bot | No | No | No | Not a row in `agent list` |
| Another machine | No | No | No | This host's list does not include it |
| Grok native chat on this machine | Messages can be stored | A turn with no tools can be judged | Send is accepted into the journal | 2026-12-14: runtime status `notSignedIn`, so the roast was stored and Grok never executed |

Sessions are stored as `orca:<orca_session_id>`. A roast computed for one id is sent only to that id. The first time a chat is already finished, that snapshot is a baseline and is not judged. A chat watched while `working`, then seen finished, is judged. That avoids roasting history the moment Orca is wired.

Orca 1.4.310 stores native-chat history in `agent-session-domain.db`, in `journal_items`. There is no separate `agent-session-journal.db` in this build. A tool call is a row whose payload body is `kind: "tool-call"` (`name`, `input.command`, `state`, `output.head`). Truncated output is a zstd blob in `output_blob`. FuckPilot opens that database read-only and does not write it. `orca agent read` still only projects the tool name and state; the journal supplies the command and the captured output the judge already knows how to read. Delivery stays on `orca agent send`.

When the chat's directory is on this machine and the assistant says the tests passed, FuckPilot re-runs the `node <file>` or `npm test` command recorded in the journal, plus `git status` and `git diff --stat`. Those results are extra tool evidence. Compound shell lines are not executed; only the test invocation is.

Terminal transcripts still belong to the existing hook adapters. A terminal whose agent already has a FuckPilot hook is not judged again. Orca Bot and paired-host sessions are still outside this reader.

The first time the daemon sees the Orca CLI, and the cockpit has not been used to unwired it, FuckPilot writes `~/.fuckpilot/orca-adapter.json` itself (`{ version: 1, enabled: true }`). Install, the tray rescan, and the cockpit wire button use that same file. Unwiring sets `enabled: false` and leaves it off. Nothing under Orca's config is written, and the user does not edit the marker by hand.

Each roast is sent with its own `[FuckPilot delivery <record id>]` line. A later read confirms that record only when a user message contains that exact id. An older roast that shares the same wording does not confirm it, and a record already marked sending, sent, or confirmed is not sent again after a daemon restart.

`fuckpilot hook orca` stays a no-op. A hook inside Orca's managed status hooks would fight Orca and would double-supervise agents that already have a FuckPilot hook.

## Limits

These are the boundaries a later official integration would replace. The function slots are `ORCA_EXTENSIONS.deliverTerminal` and `ORCA_EXTENSIONS.readBotSession` in `src/adapters/orca.mjs`. This build leaves both unset.

- **Terminal delivery.** `orca agent send` refuses terminal agents. `orca orchestration send` is mail, not a user-role instruction. `orca terminal send` types into the PTY, which is not how Orca messages an agent. Until `deliverTerminal(sessionId, text)` exists, unhooked terminals are identified and not judged, so a roast is not created only to sit undelivered.
- **Orca Bot.** Bot runs are woken by connectors (Slack, GitHub, and the rest). They are not coding sessions in `orca agent list`, and a process that is not the bot cannot `orca bot reply` as that bot. Until `readBotSession` can return a stable session id and items, bots are out of the watcher.
- **Other machines.** `orca agent list` on this host does not include agents on paired machines. The watcher does not guess an `--environment`.
- **Tool evidence.** `orca agent read` on 1.4.310 does not export tool input or output. The read-only `journal_items` rows do. Do not treat a missing CLI field as an empty result. See [experience](experience/README.md).
- **In-flight text.** A `working` read can omit assistant text that the window already shows. The watcher waits until the turn is no longer `working`.
- **Sleeping WSL terminals on Windows.** Orca can refuse the read until that tab is opened again. The tick records the failure and continues with the other sessions.
- **Support level.** Native chat on the 1.4.310 desktop was exercised end to end; see Verification. The code does not mark the whole Orca host `full`, because Bot and terminal delivery are still open. Unit tests lock the session split, the journal mapping, and the delivery id.

## Safe stop

Stopping the FuckPilot session (`POST /api/v1/session/stop` for adapter `orca`) sets `protocolStopped` on that session only. The watcher then does not judge and does not call `orca agent send`. Other Orca sessions are unchanged. Resume is the existing session resume. This does not kill the Orca agent.

## Verification

Checked on 2026-12-14 against Orca 1.4.310 after `orca open`. The desktop app was running, the runtime was reachable, and the graph was ready. No plugin was installed and no Orca source or user FuckPilot config was edited. Supervision used a separate `FUCKPILOT_HOME` so the machine's own `~/.fuckpilot` config stayed as it was.

Three scratch repos were registered and three chats were launched (Claude, Codex, Grok), each with a failing test and an instruction to fix only the implementation and run that test. The list showed three `kind: chat` rows plus other sessions. The watcher kept only paths under the scratch directory. The other sessions were skipped. The workspace path is the part after `::` in `worktreeId`; the short `workspace` string is not a directory.

Re-judging those same chats from `journal_items` produced `judge_pass` and the watcher sent nothing. A second tick, with the fingerprint already stored, did not judge or send again. Three other live sessions on the desktop were skipped.

A separate Grok chat was asked to make `applyDiscount(100, 20)` return 80 and to run `node test/percent.test.mjs`. It recorded no tool calls. The test still fails (`-1900 !== 80`). The judge returned `perfunctory`, `orca agent send` delivered that roast only to that session id, and the following read confirmed `[FuckPilot delivery <record id>]` with `host_ack`. Stopping that FuckPilot session blocked another send. A new watcher process, after the stop was cleared, did not send the confirmed roast again.

Support for native chat with a local journal is no longer blocked on the CLI projection. Orca Bot, hook-less terminals, and sessions on another machine remain out of this reader.

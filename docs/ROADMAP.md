# Later-version roadmap

The v1.2.0 expansion loop was stopped deliberately at release wrap-up. T1–T7 shipped; T8–T15 were deferred, not completed. No unfinished T8 adapter product code is included in the release. Priorities will be based on real user feedback, not feature counts, lines of code, or test totals.

## Deferred ecosystem work

- **T8 — OpenCode, Kiro, Aider:** host discovery and official-document research only. OpenCode/Aider were not detected locally. Kiro CLI 3.8.2 was detected, but its isolated agent commands required authentication and no live end-to-end run was performed. No `full` support claim is justified. Aider's documented file-watching features must not be presented as a complete feedback hook.
- **T9 — Cline, Roo Code, Kilo Code:** implement and classify only after real listening, automatic delivery, user-role feedback, and safe-stop evidence exists.
- **T10/T11 — Agent frameworks:** OpenAI Agents SDK, Claude Agent SDK, and Google ADK bridges using the open protocol/SDKs.
- **T12 — Automation and custom agents:** opt-in framework bridges without taking over foreground input.
- **T13 — Desktop setup automation:** discovery, diagnostics, repair, and updater improvements beyond the current GUI.
- **T14 — Optional commercial services:** hosted models, accounts, quotas, payments, and sync may be designed separately. MIT core and existing free functions remain free; no server secrets in clients.
- **T15 — Support matrix and multilingual release expansion:** distinguish full, listen-only, and experimental support using real evidence.

## Re-entry criteria

A deferred item returns to active development only when a user need is confirmed, an owner and acceptance scope are defined, and real-host authorization is available where required. Mock or contract tests may support development but cannot substitute for the required host-level evidence.

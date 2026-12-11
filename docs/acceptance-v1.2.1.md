# Independent acceptance for FuckPilot v1.2.1

**2026-12-11 · Local source accepted. Cross-platform release checks remain open.**

The review compared the seven completed work items and release preparation in `7cab25e..d8578f5` with the running product. It also checked the preceding execution-blocker changes on the updated model path. The separate website work and the deferred T8–T15 roadmap stay outside this patch. The remote installer repair branch had the same tree as the v1.2.0 tag.

## What failed and what changed

Nine independent end-to-end checks failed on the original code. They exercised the local daemon and controlled HTTP providers with disposable configuration. These checks and four additional cases are in [acceptance-v12.test.mjs](../test/unit/acceptance-v12.test.mjs).

| Area | Finding | Correction and evidence |
|---|---|---|
| Configuration and backup | A first provider switch could replace a legacy proxy and model with defaults. A changed address could receive a previously stored credential. | Migrate before merging. Validate the complete selection before saving. Require explicit credentials for a changed authenticated endpoint. Reject backup redirects before changing personas, pins or configuration. |
| Privacy | A fallback key could occur in a case file, provider error bodies could enter diagnostics, and shared dashboards retained credential hints and model URLs. | Filter route credentials, restrict usage metadata, omit remote error bodies and remove key hints and addresses from redacted exports. |
| Failover | A fallback built from a saved profile lost the system and user messages. The previous mock responded even to empty messages. | Pass the same job and stop checks across routes. Compare both actual HTTP request bodies and verify separate credentials. Invalid content and authentication failures do not switch providers. |
| Spending | One slot could fund multiple retries. Failed previews and voice requests escaped accounting. A token limit of zero blocked preview only. | Reserve each attempt under the state lock. Count successful usage, reported usage on malformed responses, and concurrent previews. Zero disables the token limit. |
| Setup | The tray, onboarding and diagnostics demanded a key for local models. An unconfigured fallback could prevent a usable route from running. Changing providers broke keyboard focus. | Share route eligibility, skip incomplete profiles, show actionable setup and probe results, preserve focus, and keep the active tab visible after language changes. |
| Protocol | The fourth queued message evicted the first. Forced turn retries could produce duplicate calls. Ordinary session cleanup undid a persistent stop. | Separate reliable items from the hotkey cap and hook drains. Enforce turn identity, expiry and explicit resume. Add machine-readable response definitions and test late results. |
| SDKs | Both clients defaulted to port 3333 while the daemon uses 2333. The TypeScript client followed redirects. The Python context manager was missing. Both clients could deliver stale items after stop. | Validate loopback responses, reject redirects, stop local Python pollers on context exit and poll again after delivery. Verify with a multi-item batch and a stop inside the first callback. |
| Packaging | The staging test rewrote the normal desktop build directory. The installed-hook test mistook a quoted Node executable for a script. | Give tests a fresh stage. Run the actual configured executable and script. Check both the runtime resource tree and the installed copy. |

## Evidence from this revision

| Check | Result and scope |
|---|---|
| Windows x64, Node 24.22 | `npm test` passed 284 tests with zero skips. Tests include subprocess hooks, configuration recovery, redaction, cost limits, legacy REST, protocol and SDK contracts. |
| Node 20.20.2 | The installed npm archive printed 1.2.1. All 59 minimum-major checks passed after the fixture fix. They cover installation, staging, providers, protocol, SDK and desktop localization. The first run exposed the quoted-executable test error described above. |
| SDK distribution | TypeScript 5.9.3 compiled a consumer of the installed tarball in strict NodeNext mode. Python 3.14.2 imported the separately built and installed wheel and its type marker. |
| Packaged application | A Windows x64 NSIS build completed. All 93 core files and the three checked shell sources matched the checkout byte for byte. The unpacked resources' Node 24.24 installed the CLI in an isolated home. The installed daemon and doctor ran, the Claude Stop hook returned feedback, and a project opt-out sent no request. A packed TypeScript client submitted a queued turn. The installed Python wheel acknowledged and stopped it. TypeScript then verified the stop and resumed it. Ajv validated the turn and six response shapes against the shipped schema. |
| Dashboard | The prescribed headless Chromium runner completed 21 desktop and 18 mobile steps on a static copy replaying actual handler responses. Both read-only snapshot runs completed 11 steps, including Spanish UI and disabled write controls. No page errors or document overflow. |
| Web adapters | Real background and content scripts on four local DOM replicas completed seven steps per viewport on desktop and mobile. Each checked detection, user-role insertion, delivery confirmation and a passing follow-up. The harness simulated Chrome messaging and replayed local handler responses. |
| Distribution checks | The npm dry run and packed archive contained 112 entries, including the schema, both SDKs, protocol documentation and dashboard provider module. The working-tree and history scan passed. |

## Remaining risks and release checks

- The Windows installer is unsigned. The checks above used its build resources. Interactive NSIS installation, upgrade and removal, Electron tray behavior, and macOS and Linux packages still require the release matrix and platform testing.
- The web runner serves static files. Loading an actual unpacked extension, live signed-in sites, desktop foreground behavior, and paid model endpoints were outside this run. No host support level was promoted.
- Discovery checks model listings. It cannot certify paid generation, live model availability or current prices. The Anthropic transport omits optional sampling parameters and Gemini accounting includes reported thought tokens. See the [Claude API migration reference](https://platform.claude.com/docs/en/api/migration-2026-10-21) and [Gemini usage metadata](https://aistudio.google.com/api-reference/generate-content).
- Token and cost limits depend on completed responses. A single response or concurrent in-flight requests can exceed a limit. Unknown tariffs remain unpriced. The legacy DeepSeek key verification call is separate from the model budget.
- Route cooldowns live in one process. Independent short-lived hooks do not share that cache. The turn deduplication window holds 800 entries across sessions. A host should retain feedback IDs and handle lost acknowledgements. A stop cannot retract an instruction already submitted to the host.
- Python 3.9 through 3.13 and additional operating systems were not exercised here. The local package build did not publish a tag, a GitHub Release or either SDK to a registry.

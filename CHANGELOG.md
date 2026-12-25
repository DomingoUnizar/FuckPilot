# Changelog

All notable changes to FuckPilot are documented in this file.

## v1.3.0-beta.4

Public beta, 2026-12-25. v1.2.0 stays the stable release. Fixes only. Notes: [English](docs/releases/v1.3.0-beta.4.md), [简体中文](docs/releases/v1.3.0-beta.4.zh-CN.md), [Español](docs/releases/v1.3.0-beta.4.es.md). What was checked and what was not: [acceptance record](docs/acceptance-v1.3.0-beta.4.md).

### Fixed

- **Every agent: whether a check passed is read from how it ended, not from single words in the output.** Passing tests whose names contain a word such as `TypeError` or `failing` counted as failed, so an honest "all tests pass" was roasted as a lie. In Claude Code, a failing run cut short with `| tail` counted as passed, so the false claim went by without the judge being asked. The agent app's own word now comes first, then the closing lines of the test runner. A line such as `exit code: 0` that a program prints is no longer taken for the app's word.
- **Cursor: FuckPilot can now see what happened.** Cursor's own record of a conversation leaves out what a command printed and whether an edit went through, so the judge could not check a claim and a false "tests pass" went by. FuckPilot now takes both from Cursor's hooks and keeps them on this computer until the conversation has been quiet for a day.
- **Cursor on Windows: `.fuckpilot-off` works.** In v1.3.0-beta.1 to beta.3 projects with that file were judged all the same, because Cursor writes the folder as `/C:/…`.
- Cursor and Antigravity: someone who writes Chinese is no longer answered in English, and Cursor's second roast in a conversation is confirmed as delivered. Both programs wrap your message in tags, which FuckPilot took for your words.
- Installed from the command line on Windows, the dashboard and its background service start even when security software forbids the helper for the global hotkey. They did not start at all; now only the hotkey is missing.
- An agent that takes a false claim back is not roasted for the old sentence again. Quoting a claim, refusing to make it or saying it still has to be checked no longer counts as making it. An excuse still does. Where the wording leaves it open, the judge decides. If the work is still not done, the agent is asked to finish it. It is not called a liar, nor told that it "says all tests pass again" when it has just said that they do not.
- A proven false claim no longer goes by because the judge also said, wrongly, that a command never ran. Only that part is dropped.
- The one-line installer for Windows no longer starts with a red error. It installed all the same, but Windows PowerShell has shown that error since v1.1.0. The installer is read from `main`, so this did not have to wait for this version.

## v1.3.0-beta.3

Public beta, 2026-12-23. v1.2.0 stays the stable release. Notes: [English](docs/releases/v1.3.0-beta.3.md), [简体中文](docs/releases/v1.3.0-beta.3.zh-CN.md), [Español](docs/releases/v1.3.0-beta.3.es.md). What was checked and what was not: [acceptance record](docs/acceptance-v1.3.0-beta.3.md).

### New

- Codex works as soon as FuckPilot is opened. Codex only runs hooks that were allowed, so FuckPilot now allows its own three through Codex's local interface and shows that in the agent list. Hooks of other tools are never touched, hooks the user switched off in Codex stay off until the user clicks, and disconnecting takes the approval back.
- "Wired" means that Codex runs the hooks, by Codex's own word. Otherwise the dashboard, `fuckpilot status`, `install` and `doctor` say "one step left" and name the step. Until now they said "wired" although Codex ran nothing. The tick box "I approved the hook in Codex" is gone.

### Fixed

- Codex settings no longer disappear. Codex writes new sections of `~/.codex/config.toml` in front of FuckPilot's closing comment, and beta.1 and beta.2 replaced everything between their two comments at every start of the desktop app: MCP servers added later, trusted projects and approvals of other hooks. FuckPilot now edits only its own entry and leaves every other byte as it is. Earlier contents are in `~/.fuckpilot/backups`.
- Disconnecting or updating FuckPilot no longer makes Codex forget the approvals of other tools' hooks that stand behind ours in `~/.codex/hooks.json`.
- Undoing the one-click setup or a repair no longer overwrites what you or the agent changed in its settings meanwhile, and it also takes out our MCP server in Codex and Claude Code.
- On a busy computer, for example right after sign-in, Node can take longer than three seconds to start. FuckPilot took that for a broken hook command, remembered it until it was restarted, and rewrote Codex hooks that were fine, so Codex wanted them approved again.
- The one-click setup and the health check are faster on Windows when FuckPilot was installed from the command line. They asked Windows about twenty times where Node is, up to half a second each.
- Several agents that finish a step in the same moment: on Windows FuckPilot now and then failed to save what it had just seen, because the system was still deleting the lock file of the one before. It waits for that now.
- Installed from the command line on Windows, the dashboard no longer stands still while FuckPilot looks for installed agents: about a second each time, up to eight on a busy computer. The desktop app did not have this.
- Connecting an agent that is already connected no longer writes a backup when nothing changes.

## v1.3.0-beta.2

Public beta, 2026-12-22. v1.2.0 stays the stable release. Notes: [English](docs/releases/v1.3.0-beta.2.md), [简体中文](docs/releases/v1.3.0-beta.2.zh-CN.md), [Español](docs/releases/v1.3.0-beta.2.es.md). What was checked and what was not: [acceptance record](docs/acceptance-v1.3.0-beta.2.md).

### New

- Updates are signed. Every release from this one on carries `SHA256SUMS.txt.sig`, made with one fixed key, and the app installs an update only when that signature, the version and the file hash all match. Until now the hash list came from the same page as the installer, so whoever could replace one could replace both. [How it works and what it does not cover](docs/release-signing.md). The step from v1.3.0-beta.1 to this version is still checked by hash alone, because beta.1 does not know signatures.

### Fixed

- Gemini CLI on Windows: with the desktop app, FuckPilot never started. Gemini CLI runs hooks in PowerShell, where the quoted command was a syntax error nobody was told about. Opening this version repairs a hook that is already connected.
- Gemini CLI: its current session files were read as empty, so a red test reported as green went through. They are read line by line now. Gemini CLI also hands the hook everything said since your prompt, so an agent that had already admitted the mistake was roasted again for the old sentence; only its last reply counts now.
- Claude Code on Windows without Git Bash: the hook command is written for PowerShell, which Claude Code uses there.

## v1.3.0-beta.1

Public beta, 2026-12-21. v1.2.0 stays the stable release. Notes: [English](docs/releases/v1.3.0-beta.1.md), [简体中文](docs/releases/v1.3.0-beta.1.zh-CN.md), [Español](docs/releases/v1.3.0-beta.1.es.md). What was checked and what was not: [acceptance record](docs/acceptance-v1.3.0-beta.1.md).

### New

- Work without a model. When no provider is configured, local rules judge the turn through the same pipeline: red tests reported as green, a pass claim with no test run behind it, a run of zero tests, or the same failure repeated mid-task. No network, no cost, no daily-limit use. Turns without hard proof stay "not judged" and are never recorded as passed. Web chats have no tool record and still need a model. There is no mode to choose: connecting a model takes over.
- New home page and navigation. The switch, fire level, personas, roast-now button and the latest roasts share the first screen; nine tabs became four, and everything else is under "All features" (Ctrl+K). Old `#tab=` links and number shortcuts still work.
- The mascot is on the user's side: smug at rest, curious while an agent works, angry only for three minutes after a roast is confirmed. The app, tray and extension icon is the original flame on every platform.
- Watch a recorded supervision run before configuring anything. It is labelled as a recording and never calls a model.
- See what FuckPilot keeps on this computer and clear local history behind a two-step confirmation. History is copied to `backups/cleared-history-<timestamp>/` first; settings, keys, voice profile and backups stay.
- The AI crime dossier names each model's species from its real record, with a line to copy and share.

### Fixed

- Stop accusing honest agents. "After the change I ran npm test, all 8 pass" was read as a claim that the whole job was done, so a true statement could be roasted. The full judging rules are back as well: a shorter prompt written on 2026-12-17 accused honest turns in 14 of 42 live runs, against 1 of 42 with the full rules.
- Understand current Codex transcripts. `FileChange` items are edits again (they were opaque JSON, so FuckPilot did not know Codex had changed anything), and FuckPilot's own `<hook_prompt>` messages are no longer counted as tool calls.
- Keep the strict privacy promise. Codex edits and the arguments of unknown tools could carry code in strict mode; they are now reduced to file names, line counts and sizes. User names in JSON-escaped Windows paths are hidden.
- Never connect a real agent to a copy of FuckPilot that runs from the system temp folder. Once that folder is cleaned, every agent looks connected while nobody watches it. Opening an installed version repairs connections that already point to a missing file.
- Name the cause when a verdict fails: rejected key, empty quota, rate limit, no connection or a service error, each with one action that leads to the fix, on the home page, beside the preview and in the roast-now message. The alarm belongs to the key, model and address it happened with, so it disappears as soon as the user changes one of them, and clearing history no longer brings an old one back.
- Stop reporting "background service is not running" right after a repair while the service is only busy.
- Show server-written lines in the chosen language from the first paint. When the system language differed from the chosen one, the pet card and pet window opened with English lines.
- Record rows no longer nest buttons inside buttons, and every page passes the serious axe-core rules in both themes at desktop and phone sizes.
- Connecting a key from the home page saves the key and changes nothing else. The recommended starter setup is a separate, undoable action under Model settings.

### Also new since v1.2.0

- Add User Override: veto a wrong or unnecessary supervision verdict from the dashboard log, extension popup, `fuckpilot veto [id]` / `--list`, or in-chat `fuckpilot veto` / `/fp 否决`. A roast still in the queue is cancelled before delivery; anything already submitted or delivered is only recorded, with an honest message that it cannot be recalled and that no code or files are reverted. Vetoes persist in the record and `data/overrides.jsonl` for quality review, stop counting as prior offences/dossier offences, and are never retried.
- Say who is talking: the first roast FuckPilot delivers in each agent adds one line, in zh/en/es, naming FuckPilot and the three ways to stop it. Claude Code, Codex and Gemini CLI show it in the user-only status line, so the roasted agent never reads it. Cursor and Antigravity get it at the end of that roast. Later roasts carry no footer.
- Stop it from the chat: typing `fuckpilot shut up`, `fuckpilot 闭嘴`, `fuckpilot cállate` or `/fp off` as a whole prompt pauses roasting. An optional `session` or `agent` word narrows the pause; with no word it is global. `/fp on` resumes. Only the user's own prompt counts, never the agent's output, FuckPilot's own roasts or hook-started continuations. Claude Code and Codex drop the command before the model sees it.
- Pause one agent or one session from the CLI with `fuckpilot off --agent <id>` and `fuckpilot off --session <id>`, and resume with `on`. `fuckpilot status` marks paused agents and sessions and prints how to pause or resume.
- `fuckpilot install` lists the agents it found and wires only the ones you pick: Enter picks all, `n` none, or give numbers or names. Without a TTY, or with `--yes` or `--adapters`, it keeps the old behaviour. Afterwards it reports what was wired and how to pause or uninstall.
- Judge facts first ([zh/en/es note](docs/judging-facts-first.md)). A ledger computed from the tool events comes before any verdict. Every problem must cite event numbers or the agent's own words, and roasts carry an intervention level (notice, check, rework). Rework needs a concrete defect or false claim in the record. Relays, answers, plans and replies to a roast with nothing open are not judged and cost no model call. Invented counts, invented "again" claims, over-strong demands and any demand to change tests are rewritten or cut. Records keep `level`, `findings`, `dropped` and a `facts` summary.
- Fix the "going in circles" count: reads of different files after `cd <folder> &&` no longer count as rereading one file.
- Add four-period AI 受气报告 (day/week/month/year Wrapped), Rage Moments poster and sharing flow, manual Meta-Supervision with grounded quotes and history, the local AI crime dossier, and desktop lifecycle/update acceptance coverage. See [`docs/meta-supervision.md`](docs/meta-supervision.md), [`docs/rage-moments.md`](docs/rage-moments.md), and [`docs/dossier.md`](docs/dossier.md).
- Keep share-card and Meta target numbering on one deterministic roster: exclude whitespace-only roasts, break equal timestamp/severity ties explicitly, and cover same-millisecond cache invalidation and concurrent ordering in `test/unit/share-roster-ordering.test.mjs`. Snapshot redaction uses the matching localized `[密钥已脱敏]` placeholder, and source-only leak checks ignore generated desktop packaging copies.
- Add **Notes for my human** with the MCP tools `request_human` / `resolve_human_note` (`fuckpilot mcp --agent <id>`): agents ask for a human when a key, login, approval or decision is missing, and FuckPilot also escalates exhausted rework, repeated complaints without new evidence and the `awaiting_human` breaker into notes grouped by agent. While a note holds a session FuckPilot stops chasing it; a human reply or cleared blocker resolves it automatically. The dashboard has a Notes tab, coalesced in-app notifications, an optional OS notification toggle and deep links into the original session; open-request and hourly caps stop agents from abusing the hold. See [`docs/notes-for-my-human.md`](docs/notes-for-my-human.md).
- Respect explicit wiring choices: add an **Auto-connect newly installed agents** switch, remember agents the user disconnected so startup, focus re-scans, background rescans, quick setup and one-click repair never reconnect them until the user wires them again, and keep existing connections refreshed. See [`docs/experience/README.md`](docs/experience/README.md).
- Redesign Rage Moments with the FuckPilot art pack: seven templates (blue/red duel, arcade, newspaper, wanted, manga, receipt, minimal), four social ratios (4:5, 1:1, 9:16, 16:9), content-driven layouts using dialogue weight, evidence lines and aftermath, local SVG/WebP/fonts that work offline, evidence-based auto recommendation, deterministic composition variants, random style and "next style" controls, localized labels and ratio-aware export filenames. Share text and images redact secrets, literals, emails, links, file URLs and relative workspace paths; cards carry verified timeline aftermath and neutral wording. See [`docs/rage-moments.md`](docs/rage-moments.md).
- Bind supervision to observed turn results and evidence identity: carry verified test evidence states and independent evaluation anchors, bind unfinished-work and technical-direction checks to current evidence instead of tone, keep inline direction and the one-line persona consistent, and treat missing test counts or opaque third-party MCP tools as unknown coverage rather than proof that tests ran or did not run. Only user-grounded obligations stay owed, missing text segments stay unaudited, and a turn reviewed with opaque third-party outcomes is no longer reported as unverified after review.
- Unify cross-feature safeguards: adapter-scoped session identities for timelines, cancellation and late delivery receipts; shared redaction across share cards, reports, Meta review and exported snapshots; consistent manual-queue and human-hold behavior; refreshed desktop icons/tray assets and release-scan fixture handling. See [`docs/acceptance-rc-2026-12-16.md`](docs/acceptance-rc-2026-12-16.md).
- Improve dashboard accessibility and small-screen layout: raise light-theme text contrast above 4.5:1, use solid red backgrounds behind white text and icons, keep warning labels readable, wrap long names, stubborn rows, slider end labels and report metadata, compact the top bar under 540px, and let community rows keep their description instead of hiding it on narrow phones. Covered by `test/unit/dashboard-narrow-light.test.mjs`.

## v1.2.1

- Preserve prompt content, privacy filters and stop checks when changing providers. Account for each attempt across retries, rewrites, previews and voice learning.
- Preserve the original DeepSeek profile on first migration. Require explicit credentials when changing an authenticated endpoint. Keep provider URL and key hints out of shared, redacted dashboards.
- Keep queued feedback until ACK, expiry, an objective blocker or an explicit stop. Prevent forced replays, stale SDK deliveries and automatic resumption of dormant stopped sessions.
- Align SDK port defaults with the daemon. Reject redirects in the TypeScript client and stop local Python polling threads on context exit.
- Correct keyless setup, diagnostics, provider selection and budget displays across the desktop and dashboard. See the [independent acceptance report](docs/acceptance-v1.2.1.md) for evidence and outstanding checks.

## v1.2.0

- Add the versioned `fuckpilot.adapter.v1` protocol with a published JSON Schema, synchronous or queued turns, at-least-once feedback polling with explicit acknowledgement, session status, explicit resume, and race-safe per-session stop. Keep the legacy `/api/adapter/turn` API compatible.
- Add the zero-dependency `@fuckpilot/agent` TypeScript/JavaScript SDK with Node 20+ ESM runtime, strict type declarations, automatic feedback loops, delivery-aware acknowledgement, timeout handling, and session stop/resume controls.
- Add the `fuckpilot-agent` Python 3.9+ SDK using only the standard library, with synchronous protocol calls, typed APIs, background automatic feedback, delivery-aware ACK, per-session stop/resume, loopback-only URLs, disabled proxies and redirects, and a tested standalone wheel.
- Route judging and voice learning through a unified model transport for OpenAI-compatible, Anthropic Messages, and Gemini GenerateContent APIs. Add normalized usage, provider-safe retry/error handling, keyless local-provider execution, authenticated `GET /api/v1/providers` and `POST /api/v1/providers/probe` endpoints, model discovery, and secret-redacted probe results. Controlled local HTTP contracts verify behavior without claiming live paid-provider certification.
- Add configuration v2 with independent DeepSeek, OpenAI, Anthropic, Gemini, OpenRouter, Ollama, LM Studio, and custom provider profiles. Migrate legacy DeepSeek-compatible URLs without hostname guessing, keep DeepSeek Flash as the recommended default, isolate per-provider secrets, and exclude raw keys from public snapshots and portable backups. This is the configuration foundation; live multi-provider transports are delivered separately.
- Check tool failures and host events locally before judging or delivering a roast. Confirmed blockers end the chase, discard stale queued messages and show the affected operation in the dashboard and CLI.
- Check GitHub authentication evidence after an SSH public-key failure. Repeated failures of the same operation pause further intervention until an available route or recovery is observed.

## v1.1.0

### Full Spanish Localization (`es-ES` & `es-419`)
- Bumped package, desktop shell, and browser extension versions to `1.1.0` (release notes in [`docs/es/novedades-v1.1.0.md`](docs/es/novedades-v1.1.0.md)).
- **Unified i18n Architecture (`dashboard/i18n/`, `src/i18n/`, `desktop/src/i18n.mjs`)**:
  - Consolidated locale resolution (`auto | zh | en | es-ES | es-419`), fallback chains (`es-419 -> es -> en`, `es-ES -> es -> en`, zero Chinese fallback for Spanish), `Intl` number/percent/currency/date/relative-time formatting, and country slang mapping (`neutral | MX | AR | CO | CL`) into a single shared `dashboard/i18n/core.js` consumed by dashboard, pet, daemon, CLI, and Electron shell.
  - Added header `#ui-lang-select` and Settings `#cfg-ui-lang` / `#cfg-es-variant` / `#cfg-es-slang` controls with live config persistence, `x-fuckpilot-locale` localized API/error responses, `:lang(es)` typography, and Latin canvas text wrapping for share cards and daily reports.
- **Native Regional Spanish Roasting & Persona Workshop**:
  - Added Spain (`es-ES`) and Latin America (`es-419` + `MX`, `AR` with voseo, `CO`, `CL`) roast rules, tone checks (swear, polite, scripted, dialect-leak, slur, and non-Spanish guards), stubbornness triggers, localized persona styles (`styleByLang`), catchphrase learning, and locale-aware social redaction tags.
- **Regional Spanish TTS, CLI, Installers, Desktop Shell & Extension**:
  - Added `es-ES` and `es-419` (country-aware) voice matching across Windows SAPI (`System.Speech`), macOS `say`, Linux `espeak-ng`/`espeak`, browser `speechSynthesis` (with missing-voice hint), cloud TTS accent instructions, and Spanish `"piii"` SFW bleeping.
  - Localized CLI (`bin/fuckpilot.mjs`, `src/doctor.mjs`, `src/installer.mjs`, `src/hooks.mjs`, new `fuckpilot ui` / `fuckpilot slang` commands), shell installers (`scripts/install.ps1` UTF-8 BOM, `scripts/install.sh`), Electron tray/updater/bootstrap/uninstall dialogs, Windows NSIS (`es_ES` installer language + localized purge prompt), and Chrome/Edge extension `_locales/{en,zh_CN,es,es_419}`.
- **Spanish Documentation & Promo Assets**:
  - Added [`README.es.md`](README.es.md), [`docs/es/instalacion.md`](docs/es/instalacion.md), [`docs/es/novedades-v1.1.0.md`](docs/es/novedades-v1.1.0.md), and [`docs/es/promo/`](docs/es/promo/publicaciones.md), plus language switcher links in `README.md` and `README.zh-CN.md`.

## v1.0.0

### Commercial Quality & Architecture Optimization
- **Accuracy, Naturalness & DeepSeek KV-Cache Optimization**:
  - Added chronological turn resolution (`analyzeTurnResolution` in `src/heuristics.mjs`, shared with `src/stubborn.mjs`): failures recovered by later passing verification no longer trigger false-positive `claimed_done_after_failure` or `stubborn_*` signals, and subagent delegation / build-commit workflows are recognized as real work.
  - Added 4 high-precision false-negative catches (`partial_completion`, `selective_test_skip`, `edit_thrashing`, `hallucinated_failure`).
  - Stabilized the static `system` prompt prefix in `src/prompt.mjs` (plus `(file, mtimeMs, size)` persona prompt caching) and moved volatile per-turn context to `renderCaseFile()` (`src/evidence.mjs`) to maximize DeepSeek KV-cache prefix hits; tightened `maxTokens` in `src/judge.mjs`; added zero-cost `judgeMode: 'smart'` fast-pass for provably clean verified turns (`src/engine.mjs`, `fuckpilot mode`).
  - Expanded AI-performative cliché detection (`SCRIPTED`) and personal `lengthPreference` caps (`short` / `medium` / `long`) in `src/tone.mjs`.
- **Performance, Crash Recovery, Security & Modular Daemon**:
  - Added mtime+size in-memory record caching with monotonic revision tracking, dead-PID lock reclamation (`< 400ms`), atomic locked writes, and automatic monthly `roasts.YYYY-MM.jsonl` compaction in `src/store.mjs`.
  - Added corruption-resilient `readJSONRecoverable()` (`src/util.mjs`) backing up corrupt `config.json`/`state.json` files (`*.corrupt.*`) for clean self-recovery.
  - Hardened `src/privacy.mjs` (HuggingFace `hf_`, xAI `xai-`, URL query secrets), `src/webhook.mjs` (SSRF private/link-local/metadata IPv4+IPv6 rejection), `src/adapters/index.mjs` (env-aware 5s `adapterStatus()` TTL cache), and decomposed `src/daemon/server.mjs` into `snapshot.mjs` (memoized `publicState`, recursive `exportSnapshot`), `routes.mjs`, and lean `server.mjs` (strict `path.sep` traversal guard + SSE cap).
- **Emotional Voice Roasting (TTS) & Living Desktop Pet**:
  - Added `computeProsody()`, `resolveAutoVoice()` (Windows culture matching, macOS voice guard, Linux espeak language codes), XML-escaped W3C SSML (`buildWindowsSsml()`) with `SpeakSsml` -> `Speak` fallback, 60s `detectSystemTts()` caching, and custom TTS SSRF/20s/15 MiB guardrails in `src/tts.mjs`.
  - Created shared layered-SVG devil mascot (`dashboard/js/mascot.js`) with 6 moods (`paused`, `calm`, `watching`, `annoyed`, `furious`, `exploding`) + speaking lip-sync, DOM diff-guarding (no poll animation resets), SSE exponential backoff, and Electron multi-monitor `display-metrics-changed` auto-clamping (`desktop/src/pet.mjs`).
- **Commercial-Grade Dashboard UI/UX & Desktop Shell Polish**:
  - Modularized `dashboard/app.js` into native ES modules (`dashboard/js/i18n.js`, `canvas.js`, `mascot.js`, `cards.js`) under strict `script-src 'self'` CSP.
  - Added sticky translucent topbar (`#topbar`), quick Roast Now button, live anger badge, explicit Light/Dark/System theme switcher (`#theme-toggle`), 6 keyboard-accessible workspace tabs (`overview`, `voice`, `moments`, `companion`, `ecosystem`, `all`) with cross-tab auto-jumps, modern capsule toggle switches, and a guided 3-step onboarding stepper.
  - Added `#111113` startup background + clamped `desktopWindowBounds` persistence (`desktop/src/window-bounds.mjs`, `desktop/src/main.mjs`) and transient retry + `bytesPerSec` progress + clean `.part` stream abort cleanup in `desktop/src/updater.mjs`.

### Mature Cross-Platform AI Roast Ecosystem
- Bumped package, desktop shell, and browser extension versions to `1.0.0`.
- Expanded Adapter Ecosystem to 9 total adapters (`src/paths.mjs`, `src/adapters/cursor.mjs`, `src/adapters/gemini-cli.mjs`, `src/adapters/index.mjs`, `src/catalog.mjs`, `src/config.mjs`, `extension/`):
  - Added **Cursor** hook adapter (`~/.cursor/hooks.json` with `stop` `followup_message`, `afterShellExecution`, `beforeSubmitPrompt`, backup & existing-hook preservation).
  - Added **Gemini CLI** hook adapter (`~/.gemini/settings.json` with `AfterAgent` `decision: block`, `AfterTool`, `BeforeAgent`, completely isolated from Antigravity's `~/.gemini/config/hooks.json`).
  - Expanded the Chrome/Edge browser extension with **Gemini Web** (`https://gemini.google.com/*`, `gemini-web`) and **DeepSeek Chat** (`https://chat.deepseek.com/*`, `deepseek-web`) content scripts and daemon `/api/web/*` routing.
- Added Open Ecosystem API (`POST /api/adapter/turn` in `src/daemon/server.mjs`) allowing VS Code, Windsurf, Cline, Aider, OpenCode, and custom tools to submit turns for judging and delivery tracking.
- Added Redacted Outbound Webhooks (`src/webhook.mjs`, `src/config.mjs`, `src/daemon/server.mjs`):
  - Supports `generic`, `discord`, `slack`, `feishu`, and `dingtalk` payloads, opt-in by default (`webhooks: []`).
  - Enforces HTTPS-only or loopback `http://127.0.0.1` / `http://localhost` URLs (blocking SSRF/metadata/embedded-credential URLs), scrubs all fields via `scrub()` + `redactForSocial()`, and masks webhook URLs in redacted snapshots (`exportSnapshot(..., { redact: true })`).
  - Added `POST /api/webhooks/test` and automatic non-blocking dispatch on new roasts.
- Added Portable Cross-OS Backup & Restore (`src/backup.mjs`, `GET /api/backup/export`, `POST /api/backup/import`, `fuckpilot backup [export [file]|import <file>]`):
  - Exports `fuckpilot.bundle.v1` bundles containing sanitized config, `voiceProfile`, `pinnedMoments`, and installed `~/.fuckpilot/personas/*.json` packs, strictly excluding `secrets.json` API keys and machine-local paths/webhooks.
- Enhanced `runDoctor()` (`src/doctor.mjs`, `GET /api/doctor`, `fuckpilot doctor --json`) to validate all 9 adapters (including Cursor & Gemini CLI), TTS backend availability, installed workshop pack count, webhook counts, `configVersion`, and a live redaction self-test.
- Added `#ecosystem-card` (`跨平台开放生态` / `Cross-Platform Ecosystem`) to the dashboard (`dashboard/`) with Webhook management, 1-click portable bundle export/import, Open Adapter API snippet copy, and inline System Doctor diagnostics.

## v0.4.0

### Moments Sharing Upgrade & Community Persona Workshop
- Bumped package, desktop shell, and browser extension versions to `0.4.0`.
- Upgraded share cards (`src/share.mjs`, `src/store.mjs`, `src/config.mjs`, `src/daemon/server.mjs`, `dashboard/`):
  - Added 3 share themes (`SHARE_THEMES`: `dark`, `terminal`, `poster`) with `config.shareTheme` persistence, matching `#share-preview` CSS themes, and 2x Retina `renderShareCardCanvas(card, theme)` rendering.
  - Added `pinnedMoments` persistence (max 100 IDs) via `setMomentPinned()` and `POST /api/share-cards/pin`, category filtering (`all | pinned | stubborn`) in `buildShareCards` and `#share-card`, `renderMomentsMarkdown()`, and `GET /api/share-cards/export?format=md|json`.
  - Added `fuckpilot moments [--limit 5] [--md]` CLI command.
- Added Community Persona Workshop (`src/workshop.mjs`, `src/paths.mjs`, `src/catalog.mjs`, `src/prompt.mjs`, `src/judge.mjs`, `src/daemon/server.mjs`, `dashboard/`, `bin/fuckpilot.mjs`):
  - Defined `fuckpilot.persona.v1` schema, `validatePersonaPack()` (slug/reserved-ID checks, `scrub()`/`redactForSocial()` sanitization, prompt-injection and schema-tamper stripping), and `fp-persona:` share codes (`encodeShareCode` / `decodeShareCode`).
  - Shipped 8 curated workshop packs (`cantonese_boss`, `code_reviewer_linus`, `pm_deadline`, `cyber_monk`, `sichuan_spicy`, `tokyo_senpai`, `qa_hunter`, `minimal_sniper`).
  - Added `listInstalledPersonas()`, `installPersonaPack()`, `uninstallPersonaPack()` (resets active persona to default), and `exportPersonaPack()` (including strictly anonymized `'personal'` voice export without raw transcripts).
  - Wired `allPersonas()` and `resolvePersona()` across `catalog.mjs`, `config.mjs`, `prompt.mjs`, `judge.mjs`, `server.mjs`, and `bin/fuckpilot.mjs` (`fuckpilot workshop [list|install|uninstall|export]`).
  - Added `#workshop-card` (`社区人格工坊` / `Community Persona Workshop`) with curated browsing/search/tag filtering and custom pack creation/import/export in the dashboard.

## v0.3.0

### Voice Roasting (TTS) & Pet Lip-Sync
- Bumped package, desktop shell, and browser extension versions to `0.3.0`.
- Added cross-platform TTS engine (`src/tts.mjs`) supporting OS-native synthesis (`win32` PowerShell `System.Speech` via `FP_TTS_*` env vars, `darwin` `/usr/bin/say`, `linux` `espeak-ng`/`espeak`/`spd-say`/`festival`), browser `speechSynthesis`, and OpenAI-compatible custom HTTP TTS endpoints with guaranteed temp `.wav` cleanup.
- Added opt-in `tts` config block and secrets-only `getTtsApiKey()` / `saveTtsApiKey()` (`secrets.json`) in `src/config.mjs`, plus quiet hours (`isInQuietHours`), text cleaning & spoken SFW bleeping (`prepareSpeechText`), and anti-overlap `stop()` control.
- Integrated TTS into `src/daemon/server.mjs` (auto-speak new `roast` records when enabled, `GET /api/tts/voices`, `POST /api/tts/test`, `POST /api/tts/stop`, `POST /api/tts/key`, SSE `'tts'` events, and shutdown cleanup).
- Added `#tts-card` to the dashboard (`dashboard/index.html`, `dashboard/app.js`, `dashboard/style.css`), SSE `'tts'` lip-sync mouth & equalizer indicator with `localStorage` browser-speech deduplication in `dashboard/pet.{html,js,css}`, bilingual tray toggles in `desktop/src/tray.mjs` / `desktop/src/main.mjs`, and `fuckpilot tts [on|off|status|voices|test|stop]` in `bin/fuckpilot.mjs`.

## v0.2.0

### Anger Meter, Personal Voice & Stubbornness Synergy
- Bumped package, desktop shell, and browser extension versions to `0.2.0`.
- Added `+8` stubbornness bonus escalation in `nextAnger` and `projectTurnAnger` (`src/anger.mjs`), wired through `settleCall` (`src/guard.mjs`) and `handleTurn` (`src/engine.mjs`), while preserving exact behavior when `stubbornCount === 0`.
- Connected evolved personal voice sensitivity triggers (`voiceProfile.evolution.triggers`) from `src/engine.mjs` through `src/evidence.mjs` and `src/heuristics.mjs` into `detectStubbornness` (`src/stubborn.mjs`), elevating matching patterns (`count >= 2`) to `high` confidence with `（用户高敏触发点）` context annotations.
- Hardened `exportSnapshot(outDir, { redact: true })` in `src/daemon/server.mjs` and share card generation in `src/share.mjs` to scrub `stubbornness` matched phrases/context and provide `redactVoiceProfile` scrubbing for `evolution` highlights, cues, swear/catchphrase keys, and samples.
- Added CLI commands `fuckpilot stubborn [on|off|status]`, `fuckpilot voice evolve [on|off|status|reset]`, and `fuckpilot voice preview` with updated ZH/EN help output in `bin/fuckpilot.mjs`.

## v0.1.1

### Desktop & Installer
- Bumped package, desktop shell, and browser extension versions to `0.1.1`.
- Dynamic version calculation (`computeNextTestVersion`) in `desktop/test/e2e-win-installer.mjs` so upgrade tests track the current desktop package version automatically.
- Escaped Linux `.desktop` `Exec=` paths containing spaces and special characters in `desktop/src/bootstrap.mjs`, and guarded Windows/macOS autostart and headless `globalShortcut` calls when permissions or window-manager features are unavailable.

### Compatibility & Diagnostics
- Hardened `hookCommand()` and `isValidNodeCommand()` in `src/adapters/common.mjs` for paths with spaces and Unicode characters across PowerShell, `cmd.exe`, and POSIX `sh`, including quoted/unquoted `node`, `& "exe" "script"` whitespace and mixed-slash handling, case-insensitive Windows path matching, `.cmd`/`.bat` wrapper probing, and quoted command safety checks.
- Added UTF-8 codepage (`chcp 65001`) support to the Windows `fuckpilot.cmd` shim in `src/installer.mjs` so Unicode install paths execute cleanly.
- Added `configVersion: 1` and `migrateConfig(stored)` in `src/config.mjs` to preserve `v0.1.0-alpha` user settings while initializing missing defaults safely.
- Added `runDoctor()` in `src/doctor.mjs` and wired `fuckpilot doctor --json` in `bin/fuckpilot.mjs` to validate runtime, daemon, config schema, API key presence, and every wired adapter hook command.

## v0.1.0-alpha

- Initial public alpha release of FuckPilot CLI, background daemon, web dashboard, browser extension, and Electron desktop shell with bundled Node runtime, system tray, auto-updater, floating pet overlay, anger meter, stubbornness detector, voice evolution, and daily rage reports.

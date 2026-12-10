# Changelog

All notable changes to FuckPilot are documented in this file.

## v1.0.0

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

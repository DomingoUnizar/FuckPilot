# Changelog

All notable changes to FuckPilot are documented in this file.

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

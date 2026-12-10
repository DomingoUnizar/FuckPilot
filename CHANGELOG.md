# Changelog

All notable changes to FuckPilot are documented in this file.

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

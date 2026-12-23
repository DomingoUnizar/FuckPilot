#!/usr/bin/env bash
# Runs the macOS/Linux one-liner the way users do (script piped into bash) against a clean export of the
# repo and throwaway agent folders.   bash test/e2e/install-oneliner.sh
set -euo pipefail
repo="$(cd "$(dirname "$0")/../.." && pwd)"
root="$(mktemp -d)"
trap 'rm -rf "$root"' EXIT
git -C "$repo" archive --format=tar --prefix=fuckpilot-main/ HEAD | tar -x -C "$root"
src="$root/fuckpilot-main"
mkdir -p "$root/fp" "$root/claude" "$root/codex" "$root/gemini/antigravity" "$root/gemini/config"
echo '{"theme":"dark"}' > "$root/claude/settings.json"
export FUCKPILOT_HOME="$root/fp" CLAUDE_CONFIG_DIR="$root/claude" CODEX_HOME="$root/codex" FUCKPILOT_GEMINI_DIR="$root/gemini" FUCKPILOT_CURSOR_DIR="$root/cursor"
export FUCKPILOT_CODEX_PROGRAM="$repo/test/fake-codex.mjs"
export FUCKPILOT_SOURCE="$src" FUCKPILOT_INSTALL_ARGS="--no-autostart --no-start --no-key-prompt" FUCKPILOT_NO_PATH=1

bash < "$src/scripts/install.sh"

fail=0
check() { if eval "$2"; then echo "  PASS $1"; else echo "  FAIL $1"; fail=1; fi; }
check 'app copied' '[ -f "$root/fp/app/bin/fuckpilot.mjs" ]'
check 'Claude Code hooks written' 'grep -q "hook claude-code" "$root/claude/settings.json"'
check 'Claude settings kept' 'grep -q theme "$root/claude/settings.json"'
check 'Codex hooks written' 'grep -q "hook codex" "$root/codex/hooks.json"'
check 'Codex allows them' '[ "$(grep -c "^trusted_hash" "$root/codex/config.toml")" = 3 ]'
check 'Antigravity hook written' 'grep -q "hook antigravity" "$root/gemini/config/hooks.json"'
check 'install.sh has LF line endings' '! grep -q $'"'"'\r'"'"' "$src/scripts/install.sh"'
[ "$fail" = 0 ] && echo 'one-liner install (sh): all checks passed'
exit "$fail"

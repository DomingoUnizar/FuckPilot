#!/usr/bin/env bash
# FuckPilot installer for macOS and Linux.
#   curl -fsSL https://raw.githubusercontent.com/DomingoUnizar/fuckpilot/main/scripts/install.sh | bash
# Downloads the latest source, wires every AI agent it finds, starts the background daemon and asks for
# your DeepSeek API key once. Undo with: fuckpilot uninstall
#
# Optional environment variables: FUCKPILOT_REPO, FUCKPILOT_REF, FUCKPILOT_SOURCE (local folder),
# FUCKPILOT_INSTALL_ARGS (extra flags for `fuckpilot install`), FUCKPILOT_NO_PATH=1.
set -euo pipefail
REPO="${FUCKPILOT_REPO:-DomingoUnizar/fuckpilot}"
REF="${FUCKPILOT_REF:-main}"

printf '\n  FuckPilot  -  Automate everything. Even your rage.\n               You code. AI fucks up. We handle the rest.\n\n'

if ! command -v node >/dev/null 2>&1 || [ "$(node -p 'process.versions.node.split(".")[0]')" -lt 20 ]; then
  echo "FuckPilot needs Node.js 20 or newer: https://nodejs.org (or: brew install node / nvm install --lts)" >&2
  exit 1
fi

if [ -n "${FUCKPILOT_SOURCE:-}" ]; then
  src="$(cd "$FUCKPILOT_SOURCE" && pwd)"
else
  tmp="$(mktemp -d)"
  trap 'rm -rf "$tmp"' EXIT
  echo "Downloading $REPO@$REF ..."
  curl -fsSL "https://codeload.github.com/$REPO/tar.gz/refs/heads/$REF" | tar -xz -C "$tmp"
  src="$(find "$tmp" -mindepth 1 -maxdepth 1 -type d | head -n 1)"
fi

# shellcheck disable=SC2086
if [ -r /dev/tty ] && [ -t 1 ]; then
  # the key prompt needs a terminal even when this script arrives through a pipe
  node "$src/bin/fuckpilot.mjs" install ${FUCKPILOT_INSTALL_ARGS:-} < /dev/tty
else
  node "$src/bin/fuckpilot.mjs" install --no-key-prompt ${FUCKPILOT_INSTALL_ARGS:-}
fi

if [ -z "${FUCKPILOT_NO_PATH:-}" ]; then
  mkdir -p "$HOME/.local/bin"
  ln -sf "${FUCKPILOT_HOME:-$HOME/.fuckpilot}/bin/fuckpilot" "$HOME/.local/bin/fuckpilot"
  case ":$PATH:" in
    *":$HOME/.local/bin:"*) ;;
    *) echo "Add ~/.local/bin to your PATH to use the \`fuckpilot\` command." ;;
  esac
fi

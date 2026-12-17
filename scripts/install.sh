#!/usr/bin/env bash
# FuckPilot installer for macOS and Linux.
#   curl -fsSL https://raw.githubusercontent.com/DomingoUnizar/FuckPilot/main/scripts/install.sh | bash
# Downloads the latest source, wires every AI agent it finds, starts the background daemon and asks for
# your DeepSeek API key once. Undo with: fuckpilot uninstall
#
# Optional environment variables: FUCKPILOT_REPO, FUCKPILOT_REF, FUCKPILOT_SOURCE (local folder),
# FUCKPILOT_INSTALL_ARGS (extra flags for `fuckpilot install`), FUCKPILOT_NO_PATH=1, FUCKPILOT_UI_LANG.
set -euo pipefail
REPO="${FUCKPILOT_REPO:-DomingoUnizar/FuckPilot}"
REF="${FUCKPILOT_REF:-main}"

fp_normalize_locale() {
  local raw="${1:-}"
  raw="${raw%%.*}"
  raw="${raw%%@*}"
  raw="${raw//_/-}"
  raw="$(printf '%s' "$raw" | tr '[:upper:]' '[:lower:]')"
  case "$raw" in
    ''|c|posix) return 1 ;;
    zh|zh-*) printf 'zh\n'; return 0 ;;
    en|en-*) printf 'en\n'; return 0 ;;
    es|es-es|ca|ca-*|gl|gl-*|eu|eu-*) printf 'es-ES\n'; return 0 ;;
    es-*) printf 'es-419\n'; return 0 ;;
    *) return 1 ;;
  esac
}

fp_detect_locale() {
  local tag
  for tag in "${FUCKPILOT_UI_LANG:-}" "${LC_ALL:-}" "${LC_MESSAGES:-}" "${LANG:-}"; do
    if [ -n "$tag" ] && fp_normalize_locale "$tag"; then
      return 0
    fi
  done
  printf 'en\n'
}

UI_LOCALE="$(fp_detect_locale)"

case "$UI_LOCALE" in
  zh)
    MSG_BANNER_1="  FuckPilot  -  自动化一切，包括你的愤怒。"
    MSG_BANNER_2="               你负责写需求，AI 负责掉链子，剩下的交给我们。"
    MSG_NODE_REQ="FuckPilot 需要 Node.js 20 或更高版本：https://nodejs.org（或：brew install node / nvm install --lts）"
    MSG_DOWNLOADING="正在下载 ${REPO}@${REF} ..."
    MSG_DOWNLOAD_FAILED="下载 FuckPilot 失败，请检查网络或代理后重试"
    MSG_PATH_HINT="请将 ~/.local/bin 加入你的 PATH，之后即可使用 \`fuckpilot\` 命令。"
    ;;
  es-ES)
    MSG_BANNER_1="  FuckPilot  -  Automatiza todo. Incluso tu rabia."
    MSG_BANNER_2="               Tú programas. La IA mete la pata. Nosotros hacemos el resto."
    MSG_NODE_REQ="FuckPilot necesita Node.js 20 o superior: https://nodejs.org (o: brew install node / nvm install --lts)"
    MSG_DOWNLOADING="Descargando ${REPO}@${REF} ..."
    MSG_DOWNLOAD_FAILED="No se pudo descargar FuckPilot. Revisa la conexión o el proxy e inténtalo de nuevo."
    MSG_PATH_HINT="Añade ~/.local/bin a tu PATH para usar el comando \`fuckpilot\`."
    ;;
  es-419)
    MSG_BANNER_1="  FuckPilot  -  Automatiza todo. Incluso tu rabia."
    MSG_BANNER_2="               Tú programas. La IA mete la pata. Nosotros hacemos el resto."
    MSG_NODE_REQ="FuckPilot necesita Node.js 20 o superior: https://nodejs.org (o: brew install node / nvm install --lts)"
    MSG_DOWNLOADING="Descargando ${REPO}@${REF} ..."
    MSG_DOWNLOAD_FAILED="No se pudo descargar FuckPilot. Revisa la conexión o el proxy e inténtalo de nuevo."
    MSG_PATH_HINT="Agrega ~/.local/bin a tu PATH para usar el comando \`fuckpilot\`."
    ;;
  *)
    MSG_BANNER_1="  FuckPilot  -  Automate everything. Even your rage."
    MSG_BANNER_2="               You code. AI fucks up. We handle the rest."
    MSG_NODE_REQ="FuckPilot needs Node.js 20 or newer: https://nodejs.org (or: brew install node / nvm install --lts)"
    MSG_DOWNLOADING="Downloading ${REPO}@${REF} ..."
    MSG_DOWNLOAD_FAILED="Could not download FuckPilot. Check your network or proxy and try again."
    MSG_PATH_HINT="Add ~/.local/bin to your PATH to use the \`fuckpilot\` command."
    ;;
esac

printf '\n%s\n%s\n\n' "$MSG_BANNER_1" "$MSG_BANNER_2"

if ! command -v node >/dev/null 2>&1 || [ "$(node -p 'process.versions.node.split(".")[0]')" -lt 20 ]; then
  echo "$MSG_NODE_REQ" >&2
  exit 1
fi

if [ -n "${FUCKPILOT_SOURCE:-}" ]; then
  src="$(cd "$FUCKPILOT_SOURCE" && pwd)"
else
  tmp="$(mktemp -d)"
  trap 'rm -rf "$tmp"' EXIT
  echo "$MSG_DOWNLOADING"
  downloaded=""
  for ref_path in "refs/heads/$REF" "refs/tags/$REF"; do
    if curl -fsSL "https://codeload.github.com/$REPO/tar.gz/$ref_path" -o "$tmp/src.tar.gz" 2>/dev/null \
      && tar -xzf "$tmp/src.tar.gz" -C "$tmp" 2>/dev/null; then
      downloaded="1"
      break
    fi
  done
  if [ -z "$downloaded" ]; then
    echo "$MSG_DOWNLOAD_FAILED" >&2
    exit 1
  fi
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
    *) echo "$MSG_PATH_HINT" ;;
  esac
fi

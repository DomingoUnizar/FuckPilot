#!/bin/bash
set -e

case "${1:-}" in
  upgrade|failed-upgrade|deconfigure)
    exit 0
    ;;
  remove|purge)
    ;;
  *)
    exit 0
    ;;
esac

NODE_BIN="/opt/FuckPilot/resources/runtime/node"
CLI_JS="/opt/FuckPilot/resources/core/bin/fuckpilot.mjs"
[ -x "$NODE_BIN" ] && [ -f "$CLI_JS" ] || exit 0

PURGE_FLAG=""
if [ "$1" = "purge" ]; then
  PURGE_FLAG="--purge"
fi

if [ -n "${FUCKPILOT_HOME:-}" ]; then
  "$NODE_BIN" "$CLI_JS" uninstall --desktop $PURGE_FLAG || true
  exit 0
fi

TARGET_USER="${SUDO_USER:-}"
if [ -z "$TARGET_USER" ] || [ "$TARGET_USER" = "root" ]; then
  for d in /home/*/.fuckpilot; do
    if [ -d "$d" ]; then
      TARGET_USER="$(stat -c '%U' "$d" 2>/dev/null || true)"
      [ -n "$TARGET_USER" ] && [ "$TARGET_USER" != "root" ] && break
    fi
  done
fi

if [ -n "$TARGET_USER" ] && [ "$TARGET_USER" != "root" ]; then
  su -s /bin/sh "$TARGET_USER" -c "\"$NODE_BIN\" \"$CLI_JS\" uninstall --desktop $PURGE_FLAG" || true
else
  "$NODE_BIN" "$CLI_JS" uninstall --desktop $PURGE_FLAG || true
fi

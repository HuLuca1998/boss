#!/bin/zsh
set -euo pipefail
SCRIPT_DIR=${0:A:h}
if [[ ${1:-} == --encrypted-signing ]]; then
  shift
  exec python3 "$SCRIPT_DIR/with-signing.py" --prompt-password python3 "$SCRIPT_DIR/release.py" "$@"
fi
exec python3 "$SCRIPT_DIR/release.py" "$@"

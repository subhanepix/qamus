#!/bin/bash
# Builds the eval runner from the Mac app's own sources (minus the SwiftUI app shell) and runs it.
#   sh macos/eval/run-eval.sh [--model gemma4:26b] [--camel] [--only id,id] [--out results.json] [--dump-prompts dir]
#   sh macos/eval/run-eval.sh --selftest      # offline checks of the deterministic guards
# Needs Ollama on 127.0.0.1:11434. Lookups are captured from the Desk with capture-lookups.js
# (served by `node tests/serve.js 8000`); a cached lookups.json is reused when present.
set -e
EVAL_DIR="$(cd "$(dirname "$0")" && pwd)"
MAC_DIR="$(cd "$EVAL_DIR/.." && pwd)"
REPO="$(cd "$MAC_DIR/.." && pwd)"
BUILD="$MAC_DIR/.build/eval"
mkdir -p "$BUILD"
# Relative paths: the repo folder name may contain spaces.
cd "$MAC_DIR"
FILES=$(find Sources/QamusMac -name '*.swift' ! -name QamusApp.swift ! -name ContentView.swift ! -name ScholarInspectorView.swift ! -name ScanDockView.swift)
swiftc -O -parse-as-library -module-name QamusEval $FILES eval/main.swift eval/selftest.swift -o .build/eval/qeval
if [ "${1:-}" = "--selftest" ]; then exec .build/eval/qeval --selftest; fi
LOOKUPS="${LOOKUPS:-$EVAL_DIR/lookups.json}"
if [ ! -f "$LOOKUPS" ]; then
  node "$EVAL_DIR/capture-lookups.js" "${QAMUS_BASE:-http://127.0.0.1:8000}" "$LOOKUPS"
fi
cd "$MAC_DIR"
"$BUILD/qeval" "$REPO" "$EVAL_DIR/cases.json" "$LOOKUPS" "$@"

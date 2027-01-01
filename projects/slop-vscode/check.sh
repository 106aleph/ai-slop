#!/usr/bin/env bash
# 型を確かめ、テストして、.vsix を作る。CI では、本物の VS Code の中でも動かす
set -euo pipefail
cd "$(dirname "$0")"
npm ci --no-audit --no-fund --silent
npm run --silent check
npm test --silent
npm run --silent build
python3 -m zipfile -t dist/slop-vscode.vsix
if [ "${CI:-}" = true ]; then
  xvfb-run -a npm run --silent test:vscode
else
  echo "本物の VS Code の中のテストは、CI=true のときだけ動きます（初回に VS Code をダウンロードします）"
fi

#!/usr/bin/env bash
# F# を JavaScript にして、形を確かめて、1 枚の画面にまとめる
set -euo pipefail
cd "$(dirname "$0")"
export DOTNET_CLI_TELEMETRY_OPTOUT=1 DOTNET_NOLOGO=1 DOTNET_ROLL_FORWARD=Major
npm ci --silent --no-audit --no-fund
dotnet tool restore > /dev/null
dotnet fable src -o _build/js --noCache
node --test test.mjs
node page/build.mjs
node slopcad.mjs models/yunomi.txt _build/yunomi.stl

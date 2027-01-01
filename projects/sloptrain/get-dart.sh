#!/usr/bin/env bash
# Dart の道具を、公式の置き場から _build/ に取ってくる。中身が変わっていたら止まる
set -euo pipefail
cd "$(dirname "$0")"
mkdir -p _build
file=dartsdk-linux-x64-release.zip
curl -fsSL --retry 3 -o "_build/$file" "https://storage.googleapis.com/dart-archive/channels/stable/release/3.14.5/sdk/$file"
echo "a3adc63537fd9b84a3cc53bd3efff002f9360afb73ca9da6c43e1295e1b1051c  _build/$file" | sha256sum -c - > /dev/null
unzip -q -o "_build/$file" -d _build
rm "_build/$file"

#!/usr/bin/env bash
# テストして、本物の端末の中で動かす
set -euo pipefail
cd "$(dirname "$0")"
cargo fmt --check
cargo clippy --quiet --all-targets --locked -- -D warnings
cargo test --quiet --release --locked
cargo build --quiet --release --locked
python3 tests/drive.py

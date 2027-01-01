#!/usr/bin/env bash
# Verilog を確かめて、部品に分けて、1 枚の画面にまとめて、動かす
set -euo pipefail
cd "$(dirname "$0")"
mkdir -p _build
verilator --lint-only -Wall --top-module cpu src/{cpu,alu,shelf,reader,counter}.v
iverilog -g2005 -o _build/bench.vvp src/*.v
yosys -q tools/build.ys
node tools/netlist.mjs _build/cpu.json _build/netlist.json
node page/build.mjs
node --test test.mjs
node slopcpu.mjs run programs/keijiban.txt 9000 | tail -17

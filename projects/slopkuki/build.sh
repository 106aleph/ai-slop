#!/usr/bin/env bash
# FORTRAN を C にして、C を WebAssembly にする
set -euo pipefail
cd "$(dirname "$0")"
mkdir -p _build
f2c -a -A -d_build kuki.f 2> /dev/null
cp /usr/include/f2c.h _build/
echo '#include <stdint.h>' > _build/inttypes.h
sed -i -E 's:double sqrt\(doublereal\);::; s:\bsqrt\(:__builtin_sqrt(:g' _build/kuki.c
clang --target=wasm32 -ffreestanding -O3 -ffast-math -fno-math-errno -nostdlib -w -I_build \
  -Wl,--no-entry,--strip-all,-z,stack-size=1048576 \
  -Wl,--export=ready_,--export=walls_,--export=step_,--export=room_ \
  -o _build/kuki.wasm _build/kuki.c

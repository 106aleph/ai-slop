#!/usr/bin/env bash
# 組み立てて、テストして、本当に対局させてみる
set -euo pipefail
cd "$(dirname "$0")"
java_major=$(java -XshowSettings:properties -version 2>&1 | sed -n 's/.*java.specification.version = //p')
if [ "$java_major" -lt 21 ]; then
  # GitHub のマシンには、いくつもの Java が入っている
  export JAVA_HOME=${JAVA_HOME_21_X64:?Java 21 が要ります}
  export PATH=$JAVA_HOME/bin:$PATH
fi
rm -rf out
mkdir -p out
javac -Xlint:all -Werror -d out/main src/slopreversi/*.java
javac -Xlint:all -Werror -cp out/main -d out/test test/*.java
java -Dstdout.encoding=UTF-8 -cp out/main:out/test ReversiTest web/index.html
./slopreversi watch 5 2 | tail -11
printf 'd3\nz9\nquit\n' | ./slopreversi play 2 | grep -q 'AI は'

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
# 助言をもらって、1 手打って、戻ると、最初の盤になる
printf 'hint\nd3\nundo\nundo\nquit\n' | ./slopreversi play 2 > out/play.txt
grep -q 'がよさそうです' out/play.txt
grep -q '最初の盤です' out/play.txt
diff <(sed -n 3,11p out/play.txt) <(tail -10 out/play.txt | head -9)
# 後手でも遊べる。接待は、強さを言わない
printf 'quit\n' | ./slopreversi play 0 white | grep -q 'いやあ、お強い'
./slopreversi review d3c3c4c5b3 > out/review.txt
test "$(grep -c '█' out/review.txt)" = 5
grep -q '個の損\|大きな間違いはありません' out/review.txt

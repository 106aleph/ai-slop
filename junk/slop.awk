# 不要な awk スクリプト。`awk -f junk/slop.awk slop/*.md` で動きます。
# 見出しと箇条書きと表の割合から、文書の「それっぽさ」を測ります。根拠はありません。

# コードブロックの中は、コメントが見出しに見えるので数えない
/^ *```/ { fenced = !fenced; next }
fenced { next }

/^#+ / { decorated++ }
/^ *([-*]|[0-9]+\.) / { decorated++ }
/^\|/ { decorated++ }
NF { lines++ }

END {
  if (lines == 0) {
    print "何も書かれていません。スロップとしては理想形です。"
    exit
  }
  ratio = int(decorated * 100 / lines)
  printf "%d 行中 %d 行が見出し・箇条書き・表でした。\n", lines, decorated
  printf "それっぽさ: %d%%\n", ratio
  if (ratio >= 60) print "判定: ほぼ骨組みです。中身は各自でご用意ください"
  else if (ratio >= 30) print "判定: 立派な資料に見えます"
  else print "判定: 文章です。人間が書いた疑いがあります"
}

## 文を、拍（かな 1 つぶん）の並びにする。知らない漢字は読めないので、ほにゃと読む
import std/[strutils, tables, unicode]

type
  Mora* = object
    kana*: string
    cons*: string ## 子音。なければ空
    vowel*: char ## a i u e o。N は「ん」、Q は「っ」、_ は休み
    pitch*: float ## 声の高さ。ふだんの声から、半音でいくつ上か
    length*: float ## 拍の長さ。ふつうは 1
    whisper*: bool ## 「です」の「す」のように、母音の声を出さない

const
  rows = {
    "": "あいうえお", "k": "かきくけこ", "g": "がぎぐげご", "s": "さすぃすせそ", "z": "ざずぃずぜぞ", "t": "たてぃとぅてと", "d": "だでぃどぅでど",
    "n": "なにぬねの", "h": "はひふへほ", "b": "ばびぶべぼ", "p": "ぱぴぷぺぽ", "m": "まみむめも", "r": "らりるれろ"}.toTable
  vowels = "aiueo"
  ## 読み。' のうしろで、声が下がる
  words = {
    "念のため": "ねんのため", "一旦": "いったん", "後日": "ご'じつ", "対応": "たいおう", "確認": "かくにん", "本番": "ほんばん", "障害": "しょうがい", "原因": "げんいん", "不明": "ふめい",
    "再起動": "さいき'どう", "様子": "ようす", "見": "み'", "作業": "さ'ぎょう", "皇紀": "こ'うき", "年": "ねん", "月": "がつ", "日": "にち", "人類": "じ'んるい", "犬": "いぬ'", "私": "わたし", "今日": "きょ'う", "明日": "あした'",
    "電車": "でんしゃ", "遅": "おく", "参": "まい", "黄色": "きいろ", "線": "せん", "内側": "うちがわ", "下": "さ", "待": "ま'", "次": "つぎ'", "発車": "はっしゃ", "番": "ばん", "駅": "えき", "間": "ま", "声": "こ'え", "機械": "きか'い",
    "仕様": "しよう", "問題": "もんだい", "以上": "い'じょう", "会議": "か'いぎ", "中": "ちゅう", "終": "お", "部屋": "へや'", "東京": "とうきょう", "日本": "にほ'ん", "世界": "せ'かい", "言": "い", "思": "おも", "話": "はな'し", "時": "じ", "分": "ふん"}.toTable
  digits = ["ぜろ", "いち", "に", "さん", "よん", "ご", "ろく", "なな", "はち", "きゅう"]
  signs = {"%": "ぱーせんと", "円": "えん", "+": "ぷらす", "&": "あんど", "=": "いこーる"}.toTable

proc hundreds(n: int): string =
  ## 9999 まで。三百、六百、八百と、三千、八千は、読みが変わる
  let (a, b, c, d) = (n div 1000, n div 100 mod 10, n div 10 mod 10, n mod 10)
  if a > 0: result.add(case a
    of 1: "せん"
    of 3: "さんぜん"
    of 8: "はっせん"
    else: digits[a] & "せん")
  if b > 0: result.add(case b
    of 1: "ひゃく"
    of 3: "さんびゃく"
    of 6: "ろっぴゃく"
    of 8: "はっぴゃく"
    else: digits[b] & "ひゃく")
  if c > 0: result.add((if c > 1: digits[c] else: "") & "じゅう")
  if d > 0: result.add(digits[d])

proc number*(text: string): string =
  ## 数を読む。長すぎるものは、1 けたずつ
  if text.len > 12 or (text.len > 1 and text[0] == '0'):
    for c in text: result.add(digits[ord(c) - 48])
    return
  let n = parseBiggestInt(text)
  if n == 0: return digits[0]
  for (size, name) in [(100_000_000'i64, "おく"), (10_000'i64, "まん"), (1'i64, "")]:
    let part = int(n div size mod 10_000)
    if part > 0: result.add(hundreds(part) & name)

proc hira(r: Rune): Rune =
  let c = int(r)
  if c in 0x30a1..0x30f6: Rune(c - 0x60) elif c in 0xff10..0xff19: Rune(c - 0xff10 + 48) else: r

proc kana*(text: string): string =
  ## 漢字と数字を、かなにする。「|」は、声の上がり下がりの切れめ
  var runes: seq[Rune]
  for r in text.runes: runes.add(hira(r))
  var i = 0
  while i < runes.len:
    var hit = false
    for size in countdown(min(4, runes.len - i), 1):
      let word = $runes[i ..< i + size]
      if word in words:
        result.add("|" & words[word])
        i += size
        # 漢字のすぐ後ろの「は」は、助詞なので「わ」と読む
        if i < runes.len and $runes[i] == "は":
          result.add("わ")
          inc i
        hit = true
        break
    if hit: continue
    let c = int(runes[i])
    if c in 48..57:
      var run = ""
      while i < runes.len and int(runes[i]) in 48..57:
        run.add(char(int(runes[i])))
        inc i
      result.add("|" & number(run))
      continue
    let one = $runes[i]
    if one in signs: result.add(signs[one])
    elif c in 0x4e00..0x9fff: result.add("ほにゃ")
    else: result.add(one)
    inc i

proc split(one: string): (string, int) =
  ## かな 1 つの、子音と、母音の番号
  case one
  of "し": return ("sh", 1)
  of "じ", "ぢ": return ("j", 1)
  of "ち": return ("ch", 1)
  of "つ": return ("ts", 2)
  of "づ": return ("z", 2)
  of "ふ": return ("f", 2)
  of "ひ": return ("hy", 1)
  of "や": return ("y", 0)
  of "ゆ": return ("y", 2)
  of "よ": return ("y", 4)
  of "わ": return ("w", 0)
  of "を": return ("", 4)
  of "ゔ": return ("b", 2)
  else: discard
  for cons, row in rows:
    if cons in ["s", "z", "t", "d"]: continue
    var n = 0
    for r in row.runes:
      if $r == one: return (cons, n)
      inc n
  for (cons, row) in {"s": "さ すせそ", "z": "ざ ずぜぞ", "t": "た  てと", "d": "だ  でど"}:
    var n = 0
    for r in row.runes:
      if $r == one: return (cons, n)
      inc n
  ("", -1)

const quiet = ["k", "ky", "s", "sh", "t", "ch", "ts", "h", "hy", "f", "p", "py"]

proc read*(text: string): seq[Mora] =
  var runes: seq[Rune]
  for r in kana(text).runes: runes.add(r)
  var
    fresh = true ## 句の 1 つめの拍か
    fallen = false
    count = 0 ## いまの句の、何拍めか
    spoken = 0 ## 休みから、何拍しゃべったか。だんだん下がる
  template rest(size: float, sign: string) =
    if result.len > 0 and result[^1].vowel != '_':
      result.add(Mora(kana: sign, vowel: '_', length: size))
    fresh = true
    fallen = false
    count = 0
    spoken = 0
  var i = 0
  while i < runes.len:
    let one = $runes[i]
    inc i
    case one
    of "|":
      if count > 1 and fallen or count > 4:
        fresh = true
        fallen = false
        count = 0
      continue
    of "'":
      fallen = true
      continue
    of "、", ",", "・", " ", "　":
      rest((if one in [" ", "　", "・"]: 0.6 else: 1.6), "、")
      continue
    of "。", ".", "!", "！", "\n":
      rest(3, "。")
      continue
    of "?", "？":
      # 終わりの拍を、上げて、のばす
      if result.len > 0 and result[^1].vowel != '_':
        result[^1].whisper = false
        result[^1].length = 1.5
        result[^1].pitch += 7
      rest(3, "？")
      continue
    of "[":
      # [5] は、すぐ前の拍の高さを決める。歌わせるときに使う
      var number = ""
      while i < runes.len and $runes[i] != "]":
        number.add($runes[i])
        inc i
      inc i
      try:
        if result.len > 0: result[^1].pitch = clamp(parseFloat(number), -12, 19)
      except ValueError: discard
      continue
    else: discard
    var mora = Mora(kana: one, length: 1)
    case one
    of "ん": mora.vowel = 'N'
    of "っ": mora.vowel = 'Q'
    of "ー", "〜", "～":
      if result.len == 0 or result[^1].vowel in {'_', 'Q'}: continue
      mora.vowel = result[^1].vowel
    else:
      var (cons, v) = split(one)
      if v < 0:
        # 小さい字が、前に何もないところに来たとき
        let small = find("ぁぃぅぇぉ", one)
        if small < 0: continue
        v = small div 3
      if i < runes.len:
        let next = $runes[i]
        let y = find("ゃゅょ", next)
        let small = find("ぁぃぅぇぉ", next)
        if y >= 0 and v == 1:
          if cons notin ["sh", "j", "ch", "hy"]: cons = (if cons == "": "y" else: cons & "y")
          v = [0, 2, 4][y div 3]
          mora.kana.add(next)
          inc i
        elif small >= 0 and (cons in ["f", "sh", "j", "ch", "ts"] or one in ["う", "て", "で", "と", "ど"]):
          if one == "う": cons = "w"
          v = small div 3
          mora.kana.add(next)
          inc i
      mora.cons = cons
      mora.vowel = vowels[v]
      # 「えい」「おう」は、のばして読む
      if cons == "" and result.len > 0 and count > 0 and ((one == "い" and result[^1].vowel == 'e') or (one == "う" and result[^1].vowel == 'o')): mora.vowel = result[^1].vowel
    let high = not fallen and not fresh
    mora.pitch = (if high: 4.0 else: 0.0) - min(3.0, float(spoken) * 0.14)
    fresh = false
    inc count
    inc spoken
    result.add(mora)
  while result.len > 0 and result[^1].vowel == '_': result.setLen(result.len - 1)
  # 「は」は、ほとんど助詞なので、文の中で前に言葉があり、後ろが切れるときだけ「わ」と読む
  for i in 0 ..< result.len:
    let last = i == result.high or result[i + 1].vowel == '_'
    if last and i > 1 and result[i].kana == "は": result[i].cons = "w"
    if result[i].vowel in {'i', 'u'} and result[i].cons in quiet and result[i].length == 1:
      let after = if last: (if result[i].cons in ["s"]: "k" else: "") else: result[i + 1].cons
      if after in quiet and not (i > 0 and result[i - 1].whisper): result[i].whisper = true

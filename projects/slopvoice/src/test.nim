## 読み方と、できた音を確かめる。音は、高さ、響き、息の音を、波から測る
import std/[math, unittest]
import yomi, koe, voices

proc told(text: string): string =
  for mora in read(text): result.add(mora.kana)

proc power(wave: seq[float], start, size: int, hz: float): float =
  ## その高さの音が、どれだけ入っているか
  var re, im = 0.0
  for n in 0 ..< size:
    let x = wave[start + n] * (0.5 - 0.5 * cos(2 * PI * float(n) / float(size)))
    re += x * cos(2 * PI * hz * float(n) / rate)
    im += x * sin(2 * PI * hz * float(n) / rate)
  re * re + im * im

proc peak(wave: seq[float], start: int, low, high: int): float =
  ## いちばん強いところを、倍音でならして探す
  var best = -1.0
  for hz in countup(low, high, 20):
    var sum = 0.0
    for near in countup(-60, 60, 20): sum += power(wave, start, 1600, float(hz + near))
    if sum > best:
      best = sum
      result = float(hz)

suite "読み方":
  test "数":
    for (text, want) in [("2687", "にせんろっぴゃくはちじゅうなな"), ("10000", "いちまん"), ("300", "さんびゃく"), ("0", "ぜろ"), ("8600", "はっせんろっぴゃく"), ("007", "ぜろぜろなな"), ("99999999999999", "きゅうきゅうきゅうきゅうきゅうきゅうきゅうきゅうきゅうきゅうきゅうきゅうきゅうきゅう")]:
      check told(text) == want
  test "漢字、カタカナ、知らない漢字":
    check told("念のため、一旦確認") == "ねんのため、いったんかくにん"
    check told("コーヒー") == "こーひー"
    check told("鬱") == "ほにゃ"
    check told("私は犬") == "わたしわいぬ"
  test "小さい字は、前の字といっしょに 1 拍":
    check read("しょうちょう").len == 4
    check read("がっこう").len == 4
    check read("ファイル").len == 3
  test "「です」の「す」は、息だけ":
    check read("です。")[1].whisper
    check not read("ですか")[0].whisper
  test "変なものを渡しても、落ちない":
    for text in ["", "ー", "っ", "ゃ", "ぁ", "[", "あ[", "あ[x]", "？", "|'|'", "abc", "🐶", "ーっーっ", "んんん", "。。。"]:
      let moras = read(text)
      if moras.len > 0:
        for x in speak(moras, named("")).wave: check abs(x) <= 1

suite "声":
  test "母音の響きが、ねらった高さにある":
    for (text, one, two) in [("ああ", 740.0, 1180.0), ("いい", 290.0, 2250.0), ("ええ", 490.0, 1900.0), ("おお", 470.0, 820.0)]:
      let speech = speak(read(text), named("", 4))
      let start = int((speech.starts[1] + 0.06) * rate)
      let middle = int((one + two) / 2)
      check abs(speech.wave.peak(start, 180, min(middle, 900)) - one) < 150
      check abs(speech.wave.peak(start, middle, 2700) - two) < 220
  test "声の高さが、決めたとおり":
    for hz in [0.0, 7.0, 12.0]:
      var moras = read("ああああ")
      for mora in moras.mitems: mora.pitch = hz
      let speech = speak(moras, named("", 4))
      let start = int(speech.starts[2] * rate)
      # ずらして重ねて、いちばん似るところが 1 周期
      var best = 0.0
      var found = 0
      for lag in 60 .. 260:
        var sum = 0.0
        for n in 0 ..< 1500: sum += speech.wave[start + n] * speech.wave[start + n + lag]
        if sum > best * 1.02: (best, found) = (sum, lag)
      let want = 118 * pow(2, hz / 12)
      check abs(rate / found - want) / want < 0.06
  test "「す」は高い息の音、「し」はそれより低い":
    proc bright(text: string): float =
      let speech = speak(read(text), named("", 5))
      let start = int((speech.starts[1] + 0.03) * rate)
      var high, all = 0.0
      for hz in countup(200, 9000, 100):
        let p = speech.wave.power(start, 900, float(hz))
        all += p
        high += p * float(hz)
      high / all
    check bright("あす") > 4500
    check bright("あし") in 2200.0 .. 4200.0
    check bright("ああ") < 1500
  test "速さを倍にすると、長さは半分":
    let (slow, fast) = (speak(read("いかがでしたか"), named("", 5)).wave.len, speak(read("いかがでしたか"), named("", 10)).wave.len)
    check abs(slow / fast - 2) < 0.25

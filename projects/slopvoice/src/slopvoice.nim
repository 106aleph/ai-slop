## 端末から使うところ
import std/[os, strutils]
import yomi, koe, voices

proc wav(path: string, wave: seq[float]) =
  var body = ""
  template number(x: uint32, size: int) =
    for k in 0 ..< size: body.add(char(x shr (8 * k) and 0xff))
  let bytes = uint32(wave.len * 2)
  body.add("RIFF"); number(36 + bytes, 4)
  body.add("WAVEfmt "); number(16, 4); number(1, 2); number(1, 2)
  number(rate, 4); number(rate * 2, 4); number(2, 2); number(16, 2)
  body.add("data"); number(bytes, 4)
  for x in wave: number(cast[uint32](int32(x * 32767)), 2)
  writeFile(path, body)

when isMainModule:
  if paramCount() < 2 or paramStr(1).strip == "":
    quit("使い方: slopvoice 文 できるファイル.wav [" & names.join("|") & "] [1 秒に何拍か]", 2)
  var speed = 7.2
  if paramCount() > 3:
    try: speed = parseFloat(paramStr(4))
    except ValueError: quit("速さは、数で書いてください", 2)
  let moras = read(paramStr(1))
  if moras.len == 0: quit("読めるところが、ありません", 1)
  for mora in moras: stdout.write(mora.kana, if mora.whisper: "°" else: "", " ")
  echo ""
  let speech = speak(moras, named(if paramCount() > 2: paramStr(3) else: names[0], speed))
  wav(paramStr(2), speech.wave)
  echo paramStr(2), "（", formatFloat(speech.wave.len / rate, ffDecimal, 1), " 秒）"

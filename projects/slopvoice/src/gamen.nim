## 画面から呼ぶところ
import std/[json, sequtils]
import yomi, koe, voices

var
  moras: seq[Mora]
  speech: Speech

proc yomu(text: cstring): cstring {.exportc.} =
  ## 文を読んで、拍の並びを返す
  moras = read($text)
  cstring($(%moras.mapIt(%*{"kana": it.kana, "rest": it.vowel == '_', "pitch": it.pitch, "length": it.length, "whisper": it.whisper})))

proc hanasu(pitches: seq[float], voice: cstring, speed: float): seq[float] {.exportc.} =
  ## 画面で直した高さで、音の波を作る
  for i in 0 ..< min(pitches.len, moras.len): moras[i].pitch = pitches[i]
  speech = speak(moras, named($voice, speed))
  speech.wave

proc hajimari(): seq[float] {.exportc.} = speech.starts
proc kao(): seq[float] {.exportc.} = speech.shapes

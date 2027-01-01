## 拍の並びを、音の波にする。録音は使わない。
## のどのブザーと、息の雑音を作って、口の形のフィルターに通す
import std/math
import yomi

const rate* = 22050

type
  Kind* = enum
    f1, f2, f3, buzz, breath, hiss, hissAt, hissWide, nose
  Shape* = array[Kind, float] ## ある瞬間の、口とのどのようす
  Key = tuple[at: float, shape: Shape]
  Voice* = object
    base*: float ## ふだんの声の高さ（Hz）
    size*: float ## 口の大きさ。大人の男の人を 1 として、小さい口ほど大きい数
    speed*: float ## 1 秒に何拍か
    whisper*: bool
    robot*: bool ## 高さを変えない
  Speech* = object
    wave*: seq[float]
    starts*: seq[float] ## 拍の始まりの秒
    keys: seq[Key]
  Ring = object ## 1 つの高さだけ、よく響く箱
    a, b, c, y1, y2: float

proc tune(ring: var Ring, at, wide: float) =
  let r = exp(-PI * wide / rate)
  ring.c = -r * r
  ring.b = 2 * r * cos(2 * PI * at / rate)
  ring.a = 1 - ring.b - ring.c

proc pass(ring: var Ring, x: float): float {.inline.} =
  result = ring.a * x + ring.b * ring.y1 + ring.c * ring.y2
  ring.y2 = ring.y1
  ring.y1 = result

proc mouth(vowel: char): array[3, float] =
  ## 母音ごとの、よく響く高さ 3 つ
  case vowel
  of 'a': [740.0, 1180, 2600]
  of 'i': [290.0, 2250, 3050]
  of 'u': [340.0, 1280, 2350]
  of 'e': [490.0, 1900, 2600]
  of 'o': [470.0, 820, 2550]
  else: [300.0, 1300, 2400]

proc at*(keys: seq[Key], t: float, hint: var int): Shape =
  while hint + 1 < keys.len and keys[hint + 1].at <= t: inc hint
  if hint + 1 >= keys.len: return keys[^1].shape
  let (a, b) = (keys[hint], keys[hint + 1])
  let part = clamp((t - a.at) / max(1e-6, b.at - a.at), 0, 1)
  for k in Kind: result[k] = a.shape[k] + (b.shape[k] - a.shape[k]) * part

proc plan(moras: seq[Mora], voice: Voice): (seq[Key], seq[float], float) =
  ## 拍を、口の形の移り変わりにする
  let beat = 1 / voice.speed
  var
    keys: seq[Key]
    starts: seq[float]
    t = 0.04
    now: Shape
  let first = mouth(if moras.len > 0: moras[0].vowel else: 'a')
  now[f1] = first[0]
  now[f2] = first[1]
  now[f3] = first[2]
  now[hissAt] = 4000
  now[hissWide] = 1000
  keys.add((0.0, now))
  template put(time: float) = keys.add((max(time, keys[^1].at + 0.0005), now))
  template sound(b, h, s: float) =
    now[buzz] = b
    now[breath] = h
    now[hiss] = s

  for i, mora in moras:
    starts.add(t)
    let size = beat * mora.length
    let goal = mouth(mora.vowel)
    case mora.vowel
    of '_':
      put(t)
      sound(0, 0, 0)
      put(t + min(0.06, size / 3))
      put(t + size)
      t += size
      continue
    of 'Q':
      put(t)
      sound(0, 0, 0)
      put(t + 0.02)
      # 「っさ」「っし」は、息を出したまま待つ
      if i + 1 < moras.len and moras[i + 1].cons in ["s", "sh"]:
        let sh = moras[i + 1].cons == "sh"
        now[hissAt] = (if sh: 3000.0 else: 5600)
        now[hissWide] = (if sh: 900.0 else: 1800)
        now[hiss] = 0.3
      put(t + size)
      t += size
      continue
    of 'N':
      # 次の音に合わせて、口の閉じ方が変わる
      let lips = i + 1 < moras.len and moras[i + 1].cons in ["b", "p", "m", "by", "py", "my"]
      put(t)
      now[f1] = 270
      now[f2] = (if lips: 1000.0 else: 1350)
      now[f3] = 2300
      now[nose] = 1
      sound(0.62, 0, 0)
      put(t + 0.05)
      put(t + size - 0.01)
      t += size
      continue
    else: discard

    var cons = mora.cons
    let soft = cons.len > 1 and cons[^1] == 'y' and cons != "hy" # きゃ、りゃ など
    if soft: cons = cons[0 .. ^2]
    # 子音が終わったときの、2 つめの響き。ここから母音へすべる
    let locus = case cons
      of "p", "b", "m", "f": 900.0
      of "t", "d", "s", "z", "n", "ts", "r": 1700.0
      of "k", "g": clamp(goal[1] * 1.22, 1250, 2500)
      of "sh", "ch", "j", "y", "hy": 2200.0
      of "w": 700.0
      else: goal[1]
    let onset = if soft: 2200.0 else: goal[1] * 0.35 + locus * 0.65
    let low = 250 + (goal[0] - 250) * 0.3
    template close(nasal: float) =
      now[f1] = low
      now[f2] = onset
      now[f3] = (if cons == "r": 1900.0 else: goal[2])
      now[nose] = nasal
    var long = 0.0 ## 子音の長さ
    put(t)
    case cons
    of "k", "t", "p", "ch", "ts":
      # 口を閉じて、はじく
      let stop = (if i == 0 or moras[i - 1].vowel in {'_', 'Q'}: 0.012 else: 0.06) * min(1, beat / 0.14) + 0.006
      sound(0, 0, 0)
      close(0)
      put(t + 0.012)
      put(t + stop)
      (now[hissAt], now[hissWide]) = case cons
        of "k": (clamp(goal[1] * 1.35, 1300, 3000), 350.0)
        of "p": (900.0, 1500.0)
        of "ch": (3000.0, 900.0)
        else: (5200.0, 1800.0)
      now[hiss] = (case cons
        of "k": 1.1
        of "p": 0.3
        of "ts": 0.5
        else: 0.6)
      put(t + stop + 0.003)
      let tail = case cons
        of "ch": 0.06
        of "ts": 0.055
        of "k": 0.022
        else: 0.01
      put(t + stop + tail)
      sound(0, 0.35, 0)
      long = stop + tail + (if cons == "k": 0.028 else: 0.01)
      put(t + long)
    of "s", "sh", "f", "h", "hy":
      long = min(0.085, beat * 0.55)
      close(0)
      case cons
      of "s":
        (now[hissAt], now[hissWide]) = (5600.0, 1800.0)
        sound(0, 0, 0.34)
      of "sh":
        (now[hissAt], now[hissWide]) = (3000.0, 900.0)
        sound(0, 0, 0.42)
      of "hy":
        (now[hissAt], now[hissWide]) = (3100.0, 700.0)
        sound(0, 0.4, 0.12)
      of "f":
        (now[hissAt], now[hissWide]) = (1500.0, 2500.0)
        sound(0, 0.2, 0.14)
      else:
        # 「は」は、母音の口のまま、息だけ出す
        now[f1] = goal[0]
        now[f2] = goal[1]
        now[f3] = goal[2]
        sound(0, 0.75, 0)
      put(t + 0.025)
      put(t + long)
      long += 0.01
    of "b", "d", "g":
      close(0)
      now[f1] = 220
      sound(0.16, 0, 0)
      put(t + 0.012)
      long = min(0.05, beat * 0.4)
      put(t + long)
      (now[hissAt], now[hissWide]) = case cons
        of "b": (900.0, 1500.0)
        of "d": (4500.0, 1800.0)
        else: (clamp(goal[1] * 1.35, 1300, 3000), 400.0)
      now[hiss] = (if cons == "g": 0.55 else: 0.35)
      put(t + long + 0.003)
      long += 0.01
    of "z", "j":
      close(0)
      now[f1] = 230
      sound(0.16, 0, 0)
      put(t + 0.012)
      put(t + 0.03)
      (now[hissAt], now[hissWide]) = if cons == "z": (5400.0, 1800.0) else: (3000.0, 900.0)
      sound(0.24, 0, 0.24)
      put(t + 0.036)
      long = min(0.075, beat * 0.5)
      put(t + long)
    of "n", "m":
      close(1)
      now[f1] = 270
      now[f2] = (if cons == "m": 1000.0 else: 1450)
      sound(0.6, 0, 0)
      put(t + 0.014)
      long = min(0.075, beat * 0.5)
      put(t + long)
      close(0.4)
      sound(0.85, 0, 0)
      put(t + long + 0.006)
    of "r":
      # 舌で、一瞬だけはじく
      close(0)
      sound(0.3, 0, 0)
      put(t + 0.014)
      long = 0.03
      put(t + long)
    of "y", "w":
      now[f1] = (if cons == "y": 290.0 else: 330)
      now[f2] = locus
      now[f3] = (if cons == "y": 2900.0 else: 2300)
      now[nose] = 0
      sound(0.75, 0, 0)
      put(t + 0.03)
      long = 0.045
      put(t + long)
    else: discard

    if soft:
      now[f1] = 290
      now[f2] = 2200
      now[f3] = 2850
      sound((if cons in ["k", "p"]: 0.3 else: 0.7), 0.2, 0)
      put(t + long + 0.02)
      long += 0.02
    # 母音
    now[f1] = goal[0]
    now[f2] = goal[1]
    now[f3] = goal[2]
    now[nose] = 0
    if mora.whisper:
      if cons in ["s", "sh", "ch", "ts", "hy"]: sound(0, 0.06, now[hiss] * 0.6) else: sound(0, 0.3, 0)
      put(t + long + 0.02)
      sound(0, 0.02, 0)
      put(max(t + long + 0.03, t + size * 0.85))
    else:
      let loud = if mora.vowel in {'i', 'u'}: 0.85 else: 1.0
      if long > 0:
        # 声を先に出して、口の形はあとから追いつく
        let (x, y, z) = (now[f1], now[f2], now[f3])
        let was = keys[^1].shape
        now[f1] = was[f1] + (x - was[f1]) * 0.45
        now[f2] = was[f2] + (y - was[f2]) * 0.3
        now[f3] = was[f3] + (z - was[f3]) * 0.3
        sound(loud * 0.9, 0.02, 0)
        put(t + long + 0.012)
        (now[f1], now[f2], now[f3]) = (x, y, z)
      sound(loud, 0.015, 0)
      put(min(t + size - 0.01, t + long + 0.055))
      if i == moras.high or moras[i + 1].vowel == '_': now[buzz] = loud * 0.7
      put(t + size - 0.008)
    t += size
  put(t)
  sound(0, 0, 0)
  put(t + 0.06)
  (keys, starts, t + 0.12)

proc speak*(moras: seq[Mora], voice: Voice, seed = 2687): Speech =
  let (keys, starts, size) = plan(moras, voice)
  result.keys = keys
  result.starts = starts
  # 高さの線。拍のまん中を通る
  var line: seq[(float, float)]
  for i, mora in moras:
    let middle = starts[i] + mora.length / voice.speed * 0.55
    if mora.vowel == '_':
      if i + 1 < moras.len: line.add((middle, moras[i + 1].pitch))
    else: line.add((middle, mora.pitch))
  if line.len == 0: line.add((0.0, 0.0))
  var
    dice = uint32(seed)
    rings: array[5, Ring]
    hisser, noser, flat: Ring
    hint, corner = 0
    phase, before, wander, older1, older2 = 0.0
    shape: Shape
    f0 = voice.base
  flat.tune(0, 2600)
  noser.tune(280, 90)
  let total = int(size * rate)
  result.wave = newSeq[float](total)
  var top = 1e-9
  for n in 0 ..< total:
    let t = n / rate
    if n mod 32 == 0:
      shape = keys.at(t, hint)
      let k = voice.size
      rings[0].tune(shape[f1] * k, 65 + shape[nose] * 60)
      rings[1].tune(shape[f2] * k, 90 + shape[nose] * 120)
      rings[2].tune(shape[f3] * k, 140 + shape[nose] * 150)
      rings[3].tune(min(3500 * k, 8000), 260)
      rings[4].tune(min(4600 * k, 9500), 320)
      hisser.tune(min(shape[hissAt] * sqrt(k), 9000), shape[hissWide])
      while corner + 1 < line.len and line[corner + 1][0] <= t: inc corner
      var pitch = line[corner][1]
      if corner + 1 < line.len and t > line[corner][0]:
        let part = (t - line[corner][0]) / (line[corner + 1][0] - line[corner][0])
        # まっすぐではなく、なめらかに
        pitch += (line[corner + 1][1] - pitch) * (0.5 - 0.5 * cos(PI * part))
      wander += (-wander * 0.02) + (float(dice shr 16 and 0xff) / 255 - 0.5) * 0.06
      if voice.robot: f0 = voice.base else: f0 = voice.base * pow(2, (pitch + wander * 0.5) / 12)
    dice = dice xor (dice shl 13)
    dice = dice xor (dice shr 17)
    dice = dice xor (dice shl 5)
    let noise = float(dice) / 2147483648.0 - 1
    # 声帯。ゆっくり開いて、急に閉じる。その変化ぶんを使う
    phase += f0 / rate
    if phase >= 1: phase -= 1
    let open = phase / 0.62
    let flow = if open < 1: open * open * (1 - open) * 6.75 else: 0.0
    var glottis = (flow - before) * rate / f0 * 0.16
    before = flow
    glottis = flat.pass(glottis)
    let source = if voice.whisper: noise * 0.09 * (shape[buzz] + shape[breath]) else: glottis * shape[buzz] + noise * (0.09 * shape[breath] + 0.006 * shape[buzz] * flow)
    var x = source
    for ring in rings.mitems: x = ring.pass(x)
    let hum = noser.pass(source) * shape[nose] * 0.5
    let sharp = hisser.pass((noise - older2) * shape[hiss])
    older2 = older1
    older1 = noise
    result.wave[n] = x * (1 - 0.35 * shape[nose]) + hum + sharp * 0.11
    top = max(top, abs(result.wave[n]))
  for x in result.wave.mitems: x = x / top * 0.85

proc shapes*(speech: Speech, every = 0.02): seq[float] =
  ## 顔の絵を動かすために、口の開きぐあい、横の広さ、声の大きさを、少しずつ返す
  var hint = 0
  for n in 0 .. int(speech.wave.len / rate / every):
    let s = speech.keys.at(float(n) * every, hint)
    result.add(clamp((s[f1] - 220) / 520, 0, 1) * (1 - s[nose]) * (if s[buzz] + s[breath] > 0.25: 1.0 else: 0.15))
    result.add(clamp((s[f2] - 700) / 1500, 0, 1))
    result.add(s[buzz] + s[hiss])

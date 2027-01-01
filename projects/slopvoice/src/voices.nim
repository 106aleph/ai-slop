## 声の見本。画面と端末で、同じものを使う
import koe

proc named*(name: string, speed = 7.2): Voice =
  result = case name
    of "高い声": Voice(base: 225, size: 1.17)
    of "こども": Voice(base: 300, size: 1.32)
    of "ささやき": Voice(base: 120, size: 1.05, whisper: true)
    of "ロボット": Voice(base: 110, size: 1.0, robot: true)
    else: Voice(base: 118, size: 1.0)
  result.speed = clamp(speed, 2, 16)

const names* = ["低い声", "高い声", "こども", "ささやき", "ロボット"]

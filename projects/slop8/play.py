"""端末のふりをして slop8 を動かし、キーで自分が動き、戻せるか確かめる。"""
import os
import pty
import re
import select
import struct
import time
import fcntl
import termios

def look(screen, seconds):
    """その間に出た絵の、自分がいる行と、いちばん下の説明"""
    end, out = time.time() + seconds, b""
    while time.time() < end:
        if select.select([screen], [], [], 0.05)[0]:
            try:
                out += os.read(screen, 65536)
            except OSError:
                break
    frames = out.decode("utf-8", "replace").split("\x1b[H")
    clean = [re.sub(r"\x1b\[[0-9;?]*[a-zA-Z]|\r", "", frame).split("\n") for frame in frames]
    lines = clean[-2] if len(clean) > 2 else clean[-1]
    return (lines[14], clean[-1][-1]) if len(lines) > 14 else ("", "")


def middle(seen):
    line = seen[0]
    spots = [i for i, c in enumerate(line) if c != " "]
    return sum(spots) / len(spots) if spots else -1


def play():
    child, screen = pty.fork()
    if child == 0:
        os.execv("./slop8", ["./slop8", "run", "games/yoke.asm", "60", "build/play.gif"])
    fcntl.ioctl(screen, termios.TIOCSWINSZ, struct.pack("HHHH", 24, 80, 0, 0))
    before = middle(look(screen, 0.3))
    for _ in range(4):
        os.write(screen, b"\x1b[C")
        after = middle(look(screen, 0.1))
    for _ in range(2):
        os.write(screen, b"\x7f")
        undone = middle(look(screen, 0.1))
    os.write(screen, b"p")
    paused = "止めています" in look(screen, 0.4)[1]
    os.write(screen, b"\x1b")
    _, status = os.waitpid(child, 0)
    assert status == 0, status
    print(f"{before:.0f} → {after:.0f} → {undone:.0f}", paused)
    return after > before + 3 and 0 <= undone < after and paused and os.path.getsize("build/play.gif") > 500


# 運が悪いと、動く前にスロップに当たる。5 回のうち 1 回でも動けばよい
assert any(play() for _ in range(5)), "動いていない"
print("右に動いて、戻りました")

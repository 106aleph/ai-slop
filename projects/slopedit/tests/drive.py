"""本物の端末（pty）の中で slopedit を動かし、キーを打って、保存されたものを見る。"""

import fcntl
import os
import pty
import select
import signal
import struct
import sys
import tempfile
import termios
import time


class Session:
    def __init__(self, *args):
        self.pid, self.fd = pty.fork()
        if self.pid == 0:
            os.execv("target/release/slopedit", ["slopedit", *args])
        self.resize(60, 12)
        self.out = b""

    def resize(self, columns, rows):
        fcntl.ioctl(self.fd, termios.TIOCSWINSZ, struct.pack("HHHH", rows, columns, 0, 0))

    def read(self, seconds=0.3):
        end = time.time() + seconds
        while time.time() < end:
            if select.select([self.fd], [], [], 0.05)[0]:
                try:
                    self.out += os.read(self.fd, 65536)
                except OSError:
                    break
        return self.out.decode(errors="replace")

    def type(self, keys):
        os.write(self.fd, keys.encode() if isinstance(keys, str) else keys)
        return self.read()

    def finish(self):
        for _ in range(50):
            pid, status = os.waitpid(self.pid, os.WNOHANG)
            if pid:
                return os.waitstatus_to_exitcode(status)
            self.read(0.1)
        os.kill(self.pid, signal.SIGKILL)
        raise AssertionError("終わらない")


with tempfile.TemporaryDirectory() as folder:
    memo = os.path.join(folder, "メモ.txt")
    link = os.path.join(folder, "link.txt")
    with open(memo, "w") as f:
        f.write("一行目\n三行目\n")
    os.chmod(memo, 0o640)
    os.symlink(memo, link)

    s = Session(link)
    assert "一行目" in s.read(0.6)
    s.type("\x1b[F\r二行目、たぶん\x1b[200~（はった\x11もの）\x1b[201~")
    s.resize(30, 6)
    assert "\x1b[0;33;4m" in s.read(0.3), "スロップに色がつく"
    assert "保存しました" in s.type("\x13")
    s.type("\x11")
    assert s.finish() == 0
    assert "\x1b[?1049l" in s.out.decode(errors="replace"), "元の画面に戻す"
    with open(memo) as f:
        assert f.read() == "一行目\n二行目、たぶん（はった\x11もの）\n三行目\n"
    assert os.path.islink(link) and os.stat(memo).st_mode & 0o777 == 0o640, "リンクと、読める人は変えない"
    assert sorted(os.listdir(folder)) == sorted(["メモ.txt", "link.txt"]), "途中のファイルを残さない"

    s = Session()
    s.read(0.5)
    s.type("新しい\x13")
    s.type(os.path.join(folder, "new.txt") + "\r")
    s.type("\x11")
    assert s.finish() == 0
    with open(os.path.join(folder, "new.txt")) as f:
        assert f.read() == "新しい"

    # 2 つ開いて、マウスで選んで消し、次のファイルへ
    s = Session(memo, os.path.join(folder, "new.txt"))
    assert "ほか 1 つ" in s.read(0.5)
    s.type("\x1b[<0;5;1M\x1b[<32;9;1M\x1b[<0;9;1m\x7f\x13")
    s.type("\x14\x1b[1;5F！\x13\x11")
    assert s.finish() == 0
    assert "\x1b[?1002l" in s.out.decode(errors="replace"), "マウスを返す"
    with open(memo) as f:
        assert f.read().startswith("目\n二行目")
    with open(os.path.join(folder, "new.txt")) as f:
        assert f.read() == "新しい！"

    bad = os.path.join(folder, "sjis.txt")
    with open(bad, "wb") as f:
        f.write("日本".encode("shift_jis"))
    s = Session(bad)
    assert "UTF-8 ではない" in s.read(0.5)
    assert s.finish() == 1

print("端末の中で、書いて、保存して、終われました")
sys.exit(0)

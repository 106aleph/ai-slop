"""本当につないで、何人かで話してみる。使い方: talk.py サーバーの起動コマンド..."""
import os
import re
import socket
import ssl
import subprocess
import sys
import tempfile
import time
import unittest

COMMAND = []


class Person:
    def __init__(self, port, nick=None, password=None):
        self.socket = socket.create_connection(("127.0.0.1", port), 5)
        self.file = self.socket.makefile("r", encoding="utf-8", newline="\r\n")
        self.nick = nick
        if nick:
            if password:
                self.say(f"PASS {password}")
            self.say(f"NICK {nick}", f"USER {nick} 0 * :{nick} さん")
            self.hear(r" 376 ")

    def say(self, *lines):
        self.socket.sendall("".join(line + "\r\n" for line in lines).encode())

    def hear(self, pattern, timeout=5):
        """合う行が来るまで読む。途中の行は捨てる。"""
        self.socket.settimeout(timeout)
        seen = []
        while True:
            line = self.file.readline()
            if not line:
                raise AssertionError(f"{pattern} が来ないまま切れた: {seen}")
            seen.append(line.rstrip("\r\n"))
            if re.search(pattern, seen[-1]):
                return seen[-1]

    def silent(self):
        """これまでに来た行を全部返す。"""
        token = f"ここまで{time.time_ns()}"
        self.say(f"PING {token}")
        seen = []
        while True:
            line = self.file.readline().rstrip("\r\n")
            if token in line:
                return seen
            seen.append(line)

    def close(self):
        self.file.close()
        self.socket.close()


class TalkTest(unittest.TestCase):
    options = []

    def setUp(self):
        self.server = subprocess.Popen([*COMMAND, "--port", "0", *self.options], stderr=subprocess.PIPE, text=True)
        while True:
            line = self.server.stderr.readline()
            if found := re.search(r":(\d+) で待っています", line):
                self.port = int(found[1])
                break
        self.people = []

    def tearDown(self):
        for person in self.people:
            person.close()
        self.server.terminate()
        self.server.wait(10)
        self.server.stderr.close()

    def join(self, *names, room="#slop"):
        out = []
        for name in names:
            person = Person(self.port, name)
            self.people.append(person)
            person.say(f"JOIN {room}")
            person.hear(f" 366 {name} {room}")
            out.append(person)
        for person in out:
            person.silent()
        return out

    def test_talking(self):
        a, b, c = self.join("太郎", "bob", "carol")
        a.say("PRIVMSG #slop :たぶん、こんにちは")
        for person in (b, c):
            self.assertEqual(person.hear("PRIVMSG"), ":太郎!太郎@127.0.0.1 PRIVMSG #slop たぶん、こんにちは")
        self.assertEqual(a.silent(), [])
        b.say("PRIVMSG TARO,太郎 :ないしょ 話")
        self.assertIn(" 401 bob TARO ", b.hear("401"))
        self.assertTrue(a.hear("PRIVMSG").endswith("PRIVMSG 太郎 :ないしょ 話"))
        self.assertEqual(c.silent(), [])
        b.say("PRIVMSG #SLOP !slop")
        self.assertIn("1 位 太郎（1 回）", a.hear("NOTICE"))
        b.say("NICK BOB2")
        self.assertEqual(c.hear("NICK"), ":bob!bob@127.0.0.1 NICK BOB2")
        c.say("QUIT :また明日")
        self.assertIn("QUIT :終了: また明日", a.hear("QUIT"))

    def test_before(self):
        a, b = self.join("太郎", "花子")
        a.say("PRIVMSG #slop :!さっき")
        self.assertIn("覚えている話はありません", a.hear("NOTICE"))
        for n in range(22):
            a.say(f"PRIVMSG #slop :話 {n}")
            time.sleep(0.3)
        b.silent()
        (late,) = self.join("遅刻")
        late.say("PRIVMSG #slop :!さっき")
        lines = [line for line in late.silent() if "NOTICE" in line]
        self.assertEqual(len(lines), 20, lines)
        self.assertTrue(lines[-1].endswith("太郎: 話 21"), lines)
        self.assertRegex(lines[0], r"NOTICE #slop :\d\d:\d\d 太郎: 話 2$")
        self.assertFalse([line for line in b.silent() if "NOTICE" in line], "ほかの人には見えない")
        # 鍵をかけたら、忘れる
        a.say("MODE #slop +k himitsu", "PRIVMSG #slop :ないしょ", "PRIVMSG #slop :!さっき")
        self.assertIn("覚えている話はありません", a.hear("NOTICE"))

    def test_registration(self):
        a = Person(self.port)
        self.people.append(a)
        a.say("JOIN #x", "NICK 1abc", "NICK", "NICK ok")
        for code in ("451", "432", "431"):
            a.hear(f" {code} ")
        a.say("CAP LS 302", "USER ok 0 * :本名")
        a.hear("CAP ok LS")
        # 相談が終わるまでは、入れない
        self.assertEqual(a.silent(), [])
        a.say("CAP REQ :sasl", "CAP END")
        a.hear("NAK sasl")
        a.hear(" 001 ok ")
        b = Person(self.port)
        self.people.append(b)
        b.say("NICK OK")
        b.hear(" 433 ")
        a.say("NICK a[", "FOO", "MODE")
        a.hear(" 421 ")
        a.hear(" 461 ")
        b.say("NICK A{")
        b.hear(" 433 ")

    def test_channel_rules(self):
        op, b = self.join("op", "bob")
        b.say("MODE #slop +m", "KICK #slop op", "TOPIC #slop :乗っ取り")
        for _ in range(3):
            b.hear(" 482 ")
        op.say("MODE #slop +mk-t+v 鍵 bob", "TOPIC #slop :今日の話題")
        self.assertTrue(b.hear("MODE").endswith("MODE #slop +mk-t+v 鍵 bob"))
        b.hear("TOPIC #slop 今日の話題")
        c = Person(self.port, "carol")
        self.people.append(c)
        c.say("JOIN #slop", "JOIN #slop 鍵", "PRIVMSG #slop 話せる？")
        c.hear(" 475 ")
        c.hear(" 332 carol #slop 今日の話題")
        self.assertRegex(c.hear(" 353 "), "@op \\+bob carol$")
        c.hear(" 404 ")
        b.say("PRIVMSG #slop 話せる")
        c.hear("話せる")
        op.say("MODE #slop -k+bi x CAR*", "KICK #slop carol :さようなら")
        self.assertTrue(c.hear("KICK").endswith("KICK #slop carol さようなら"))
        c.say("JOIN #slop")
        c.hear(" 474 ")
        op.say("INVITE carol #slop")
        c.hear("INVITE carol #slop")
        c.say("JOIN #slop")
        c.hear(" 366 ")
        op.say("MODE #slop", "MODE #slop +b", "MODE #slop +lX 2")
        self.assertTrue(op.hear(" 324 ").endswith("#slop +imn"))
        self.assertTrue(op.hear(" 367 ").endswith("#slop CAR*!*@*"))
        op.hear(" 472 ")
        # 誰もいなくなった部屋は消えて、次の人が管理人になる
        for person in (op, b, c):
            person.say("PART #slop")
            person.hear(f":{person.nick}!.* PART")
        b.say("JOIN #slop")
        self.assertTrue(b.hear(" 353 ").endswith(" @bob"))

    def test_looking(self):
        a, b = self.join("a", "bob", room="#秘密")
        a.say("MODE #秘密 +s", "AWAY :お昼")
        a.hear(" 306 ")
        c = Person(self.port, "carol")
        self.people.append(c)
        c.say("LIST", "WHO #秘密", "WHOIS a", "PRIVMSG a :いる？", "ISON a x carol", "USERHOST a")
        seen = c.silent()
        self.assertFalse([line for line in seen if "#秘密" in line and " 315 " not in line], seen)
        self.assertEqual(sum(" 301 " in line for line in seen), 2)
        self.assertTrue(any(line.endswith(" 303 carol :a carol") for line in seen), seen)
        b.say("WHOIS a")
        self.assertTrue(b.hear(" 319 ").endswith("@#秘密"))

    def test_rough_handling(self):
        a, b = self.join("a", "bob")
        # 長い行は、文字の途中で切れずに短くなる
        a.say("PRIVMSG #slop :" + "卵" * 2000)
        line = b.hear("PRIVMSG")
        self.assertLessEqual(len(line.encode()), 510)
        self.assertTrue(line.endswith("卵"))
        a.socket.sendall(b"\xff\xfe\x00 \r\n\r\n:\r\n: \r\n@tag\r\nPRIVMSG #slop :\xe5\r\nJOIN ,,,\r\n")
        self.assertIsNotNone(a.silent())
        # しゃべりすぎると切られる
        b.say(*["PRIVMSG a :うるさい"] * 200)
        try:
            b.hear("話すのが速すぎます")
        except (ConnectionError, AssertionError):
            pass
        a.hear(":bob!.* QUIT")
        c = Person(self.port, "bob")
        self.people.append(c)


    def test_orders(self):
        a, b = self.join("太郎", "花子")
        a.say("PRIVMSG #slop !さいころ", "PRIVMSG #slop :!さいころ 3d6", "PRIVMSG #slop :!さいころ 99d1")
        self.assertRegex(b.hear("NOTICE"), "太郎さん: [1-6]$")
        self.assertRegex(b.hear("NOTICE"), r"太郎さん: \d+（\d、\d、\d）$")
        a.hear("20 個まで")
        a.say("PRIVMSG #slop !おみくじ")
        b.hear("太郎さんは、.*吉")
        # しりとり
        a.say("PRIVMSG #slop !しりとり", "PRIVMSG #slop ごりら")
        b.hear("「り」から始めてください")
        a.say("PRIVMSG #slop リンゴジュース", "PRIVMSG #slop :今日は ひま")
        b.hear("1 個目「リンゴジュース」。次は「す」")
        b.say("PRIVMSG #slop すし", "PRIVMSG #slop しゃっちょ")
        b.hear("次は「よ」")
        b.say("PRIVMSG #slop よる", "PRIVMSG #slop るす", "PRIVMSG #slop すし", "PRIVMSG #slop すいとん")
        b.hear("もう出ました")
        b.hear("花子さんの負けです。5 個続きました")
        # 投票。1 人 1 票で、入れ直せる
        a.say("PRIVMSG #slop :!投票 昼 / そば / うどん", "PRIVMSG #slop !1", "PRIVMSG #slop !2", "PRIVMSG #slop !9")
        a.hear("1 から 2 で")
        b.say("PRIVMSG #slop !2", "PRIVMSG #slop !締切")
        b.hear("!1 そば +0$")
        b.hear("!2 うどん ■■ 2$")
        b.hear("「うどん」に、たぶん決まり")
        # 伝言は、来たときに 1 回だけ
        a.say("PRIVMSG #slop :!伝言 花子 いる？", "PRIVMSG #slop :!伝言 次郎 あとで 直して", "PRIVMSG #slop :!あとで 1秒 お茶")
        a.hear("いまいます")
        a.hear("預かりました")
        b.hear("太郎さん、1秒たちました: お茶")
        late = Person(self.port)
        self.people.append(late)
        late.say("NICK 次郎", "USER j 0 * :j")
        late.hear("NOTICE 次郎 :伝言です。太郎さんから: あとで 直して")
        late.say("NICK x", "NICK 次郎")
        self.assertFalse([line for line in late.silent() if "伝言" in line])

    def test_extras(self):
        a, b = self.join("a", "bob")
        b.say("CAP LS 302", "CAP REQ :server-time echo-message away-notify")
        b.hear("LS :server-time echo-message away-notify")
        b.hear("ACK :server-time")
        a.say("AWAY :お昼", "PRIVMSG #slop こんにちは", "AWAY")
        stamp = r"^@time=\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?Z "
        b.hear(stamp + r":a!a@127.0.0.1 AWAY お昼$")
        said = b.hear(stamp + r":a!a@127.0.0.1 PRIVMSG #slop こんにちは$")
        b.hear(stamp + r":a!a@127.0.0.1 AWAY$")
        b.say("PRIVMSG #slop !さっき")
        b.hear(":bob!bob@127.0.0.1 PRIVMSG #slop !さっき")
        again = b.hear("こんにちは")
        self.assertEqual(again.split(" :a!")[1], said.split(" :a!")[1])
        b.say("CAP REQ -echo-message", "PRIVMSG a x")
        b.hear("ACK -echo-message")
        self.assertFalse([line for line in b.silent() if "PRIVMSG" in line])
        b.say("QUIT")
        a.hear("QUIT")
        a.say("WHOWAS BOB", "WHOWAS だれか")
        a.hear(r" 314 a bob bob 127.0.0.1 \* :bob さん")
        a.hear(" 406 ")


class MemoryTest(TalkTest):
    """止めて、また始める。TLS でつなぐ。"""
    test_talking = test_before = test_registration = test_channel_rules = test_looking = test_rough_handling = test_orders = test_extras = None

    def setUp(self):
        self.folder = tempfile.TemporaryDirectory()
        self.options = ["--data", f"{self.folder.name}/data"]
        super().setUp()

    def tearDown(self):
        super().tearDown()
        self.folder.cleanup()

    def restart(self, *options):
        TalkTest.tearDown(self)
        self.options = ["--data", f"{self.folder.name}/data", *options]
        TalkTest.setUp(self)

    def test_memory(self):
        (a,) = self.join("太郎")
        a.say("TOPIC #slop :今日の 話題=\\n", "PRIVMSG #slop たぶん", "PRIVMSG #slop :!伝言 花子 また明日")
        a.hear("預かりました")
        a.say("JOIN #秘密", "TOPIC #秘密 :ないしょ", "MODE #秘密 +s")
        a.hear("MODE #秘密 \\+s")
        self.restart()
        b = Person(self.port)
        self.people.append(b)
        b.say("NICK 花子", "USER h 0 * :h", "JOIN #slop")
        b.hear("伝言です。太郎さんから: また明日")
        self.assertTrue(b.hear(" 332 ").endswith("#slop :今日の 話題=\\n"))
        b.say("PRIVMSG #slop !slop", "JOIN #秘密")
        b.hear("1 位 太郎（1 回）")
        self.assertFalse([line for line in b.silent() if "ないしょ" in line])

    def test_tls(self):
        store = f"{self.folder.name}/cert.p12"
        subprocess.run(["keytool", "-genkeypair", "-keyalg", "EC", "-alias", "slop", "-dname", "CN=localhost", "-validity", "2", "-storetype", "PKCS12", "-keystore", store, "-storepass", "tamago"], check=True, capture_output=True)
        os.environ["SLOPIRC_TLS_PASSWORD"] = "tamago"
        self.restart("--tls", store)
        # 暗号を知らない人がいても、ほかの人は待たない
        plain = socket.create_connection(("127.0.0.1", self.port), 5)
        silent = socket.create_connection(("127.0.0.1", self.port), 5)
        plain.sendall(b"NICK a\r\n\r\n")
        context = ssl._create_unverified_context()
        raw = socket.create_connection
        socket.create_connection = lambda *args: context.wrap_socket(raw(*args))
        try:
            a, b = self.join("a", "b")
        finally:
            socket.create_connection = raw
        a.say("PRIVMSG #slop ないしょ")
        b.hear("PRIVMSG #slop ないしょ")
        plain.close()
        silent.close()


class PasswordTest(TalkTest):
    options = ["--password", "卵", "--patience", "1"]
    test_talking = test_before = test_registration = test_channel_rules = test_looking = test_rough_handling = test_orders = test_extras = None

    def test_password_and_ping(self):
        a = Person(self.port)
        self.people.append(a)
        a.say("PASS 違う", "NICK a", "USER a 0 * :a")
        a.hear(" 464 ")
        a.hear("ERROR")
        b = Person(self.port, "bob", "卵")
        self.people.append(b)
        b.hear("PING irc.slop.test")
        b.hear("ERROR .*返事がありません")


if __name__ == "__main__":
    COMMAND = sys.argv[1:]
    unittest.main(argv=["talk.py"])

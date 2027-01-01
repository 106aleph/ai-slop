"""でたらめな問い合わせを 800 個作り、slopsql と本物の SQLite の答えを比べる。"""
import random
import re
import sqlite3
import subprocess
import sys

dice = random.Random(2687)
SETUP = ["CREATE TABLE a (id INTEGER PRIMARY KEY, x INTEGER, y REAL, s TEXT)", "CREATE TABLE b (id INTEGER PRIMARY KEY, a_id INTEGER, n INTEGER)"]


def literal(value):
    return "NULL" if value is None else "'" + value + "'" if isinstance(value, str) else str(value)


rows = [(i, dice.choice([None, *range(-3, 6)]), dice.choice([None, 0.5, 1.25, -2.0, 3.0]), dice.choice([None, "卵", "牛乳", "パン", "a%b", ""])) for i in range(1, 41)]
SETUP.append("INSERT INTO a VALUES " + ", ".join("(" + ", ".join(map(literal, row)) + ")" for row in rows))
SETUP.append("INSERT INTO b VALUES " + ", ".join(f"({i}, {dice.randint(1, 50)}, {dice.randint(0, 9)})" for i in range(1, 61)))
SETUP += ["CREATE INDEX a_x ON a (x)", "CREATE INDEX b_a ON b (a_id)", "CREATE VIEW v AS SELECT x AS k, COUNT(*) AS c, 'it''s' AS memo FROM a GROUP BY x HAVING COUNT(*) > 1"]


def number(depth=2):
    if depth == 0 or dice.random() < 0.3:
        return dice.choice(["x", "y", "a.id", str(dice.randint(-3, 9)), "0.5"])
    return f"({number(depth - 1)} {dice.choice(['+', '-', '*'])} {number(depth - 1)})"


def test(depth=2):
    if depth and dice.random() < 0.55:
        return f"({test(depth - 1)} {dice.choice(['AND', 'OR'])} {test(depth - 1)})" if dice.random() < 0.8 else f"(NOT {test(depth - 1)})"
    return dice.choice([
        lambda: f"{number(1)} {dice.choice(['<', '>', '=', '<>', '<=', '>='])} {number(1)}",
        lambda: f"s {dice.choice(['', 'NOT '])}LIKE '{dice.choice(['%', '牛%', '_', '%ン', 'a%', ''])}'",
        lambda: f"{dice.choice(['x', 'y', 's'])} IS {dice.choice(['', 'NOT '])}NULL",
        lambda: f"x {dice.choice(['', 'NOT '])}IN ({dice.randint(-3, 5)}, {dice.choice(['1', 'NULL', 'x'])})",
        lambda: f"x {dice.choice(['', 'NOT '])}IN (SELECT n FROM b WHERE {dice.choice(['n > 2', 'b.a_id = a.id', 'n > 99', 'n < x'])})",
        lambda: f"{dice.choice(['', 'NOT '])}EXISTS (SELECT 1 FROM b WHERE b.a_id = a.id{dice.choice(['', ' AND n > y', ' AND n IN (SELECT x FROM a)'])})",
        lambda: f"x {dice.choice(['<', '>', '='])} (SELECT {dice.choice(['MAX', 'MIN', 'AVG'])}(n) FROM b WHERE {dice.choice(['b.a_id = a.id', 'b.a_id > a.id', 'TRUE', '(SELECT COUNT(*) FROM a AS z WHERE z.x = b.n AND z.id > a.id) > 1'])})",
        lambda: f"x BETWEEN {dice.randint(-3, 2)} AND {dice.randint(0, 5)}",
    ])()


def question():
    kind = dice.randrange(7)
    if kind == 0:
        return f"SELECT a.id, {number()}, s FROM a WHERE {test()} ORDER BY 0 + {number(1)} {dice.choice(['', 'DESC'])}, a.id LIMIT {dice.randint(1, 30)} OFFSET {dice.randint(0, 5)}"
    if kind == 1:
        return f"SELECT s, COUNT(*), COUNT(x), SUM(x), MIN(y), MAX({number(1)}), AVG(x) FROM a WHERE {test()} GROUP BY s HAVING COUNT(*) > {dice.randint(0, 3)} ORDER BY s"
    if kind == 2:
        return f"SELECT a.id, b.id, n FROM a {dice.choice(['', 'LEFT '])}JOIN b ON a.id = b.a_id{dice.choice(['', ' AND n > 3'])} WHERE {test(1)} ORDER BY a.id, b.id"
    if kind == 3:
        first, second = (f"SELECT {dice.choice(['x', 'x + 1', 'id'])} AS k, s FROM a WHERE {test(1)}" for _ in range(2))
        return f"{first} {dice.choice(['UNION', 'UNION ALL', 'INTERSECT', 'EXCEPT'])} {second} ORDER BY k, 2 LIMIT 20"
    if kind == 4:
        return f"SELECT a.id, v.c, memo, (SELECT SUM(n) FROM b WHERE b.a_id = a.id) FROM a {dice.choice(['', 'LEFT '])}JOIN v ON a.x = v.k WHERE {test(1)} ORDER BY a.id"
    if kind == 5:
        return f"SELECT t.s, t.c, (SELECT COUNT(*) FROM a WHERE a.s = t.s AND x > {dice.randint(-3, 5)}) FROM (SELECT s, COUNT(*) AS c FROM a WHERE {test(1)} GROUP BY s) AS t WHERE c > {dice.randint(0, 3)} ORDER BY 1"
    return f"SELECT DISTINCT x, CASE WHEN {test(1)} THEN 1 ELSE 0 END FROM a ORDER BY 1, 2"


def same(left, right):
    if left == "NULL" or right is None:
        return left == "NULL" and right is None
    if isinstance(right, str):
        return left == right
    return abs(float(left) - right) < 1e-9


questions = [question() for _ in range(800)]
real = sqlite3.connect(":memory:")
real.execute("PRAGMA case_sensitive_like = ON")
for line in SETUP:
    real.execute(line)
# 区切りの行を出させて、答えを 1 つずつに分ける
text = ";\n".join([*SETUP, *(f"SELECT '＝＝＝';\n{q}" for q in questions)]) + ";\n"
done = subprocess.run([sys.argv[1]], input=text, capture_output=True, text=True, check=False)
if done.returncode:
    sys.exit(done.stderr)
answers = done.stdout.split("＝＝＝\n------\n＝＝＝\n（1 行）\n")[1:]
assert len(answers) == len(questions), f"{len(answers)} と {len(questions)}"
for asked, answer in zip(questions, answers):
    got = [[cell.strip() for cell in re.split(r" \|(?: |$)", line)] for line in answer.splitlines()[2:-1]]
    want = real.execute(asked).fetchall()
    if len(got) != len(want) or not all(len(g) <= len(w) and all(same(*pair) for pair in zip(g + [""] * (len(w) - len(g)), w)) for g, w in zip(got, want)):
        sys.exit(f"SQLite と違います\n{asked}\n{got}\n{want}")
print(f"{len(questions)} 個の問い合わせで、本物の SQLite と同じ答えになりました")

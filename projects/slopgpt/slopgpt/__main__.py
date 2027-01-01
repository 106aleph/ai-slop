"""使い方: python -m slopgpt train 文章.txt、python -m slopgpt write "書き出し"。ほかは --help"""

from __future__ import annotations

import argparse
import codecs
import html
import random
import sys
import time
from collections.abc import Iterator
from pathlib import Path

import numpy as np

from .bpe import Tokenizer
from .model import Adam, Model, Shape


def train(args: argparse.Namespace) -> None:
    text = Path(args.text).read_text(encoding="utf-8")
    model: Model | None = None
    if args.resume:
        model, tokenizer = load(args.model)
        # 大きさは、前に決めたもののまま
        args.context = model.shape.context
    else:
        tokenizer = Tokenizer.learn(text, args.words)
    tokens = np.array(tokenizer.encode(text))
    # 最後の 1 割は見せずに取っておき、丸暗記していないか確かめる
    cut = int(len(tokens) * 0.9)
    parts = {"練習": tokens[:cut], "本番": tokens[cut:]}
    if min(len(part) for part in parts.values()) <= args.context + 1:
        raise SystemExit("文章が短すぎます。もっと書いてください")
    model = model or Model(Shape(len(tokenizer), args.context, args.width, args.heads, args.layers), args.seed)
    print(f"文章 {len(text):,} 字 → {len(tokens):,} 語、重み {len(model):,} 個", flush=True)
    rng = np.random.default_rng(args.seed)

    def batch(name: str) -> np.ndarray:
        part = parts[name]
        starts = rng.integers(0, len(part) - args.context, args.batch)
        return np.stack([part[start : start + args.context + 1] for start in starts])

    def grade(name: str) -> float:
        return float(np.mean([model.loss(batch(name)).data for _ in range(5)]))

    adam, start = Adam(model.weights), time.time()
    best = grade("本番") if args.resume else float("inf")
    if args.resume:
        print(f"    前の続きから　本番 {best:.3f}", flush=True)
    for step in range(1, args.steps + 1):
        loss = model.loss(batch("練習"))
        loss.backward()
        # 最初はゆっくり、山を越えたら、だんだんゆっくり
        warm = min(1.0, step / 40)
        adam.step(args.rate * warm * (0.1 + 0.45 * (1 + np.cos(np.pi * step / args.steps))))
        if step % args.every == 0 or step == args.steps:
            now = grade("本番")
            kept = now < best
            if kept:
                best = now
                model.save(Path(args.model), tokenizer)
            print(f"{step:5} 回目　練習 {grade('練習'):.3f}　本番 {now:.3f}{'　保存' if kept else ''}　{time.time() - start:.0f} 秒", flush=True)
    print(f"{args.model} に保存しました（本番 {best:.3f}）")


def write(args: argparse.Namespace) -> None:
    model, tokenizer = load(args.model)
    for turn in range(args.many):
        print(args.start, end="", flush=True)
        seed = None if args.seed is None else args.seed + turn
        for letters in letter_by_letter(model, tokenizer, args.start, args.count, heat=args.heat, top=args.top, again=args.again, seed=seed):
            # until の字が出たら、そこまで
            found = [at for stop in args.until if (at := letters.find(stop)) >= 0]
            sys.stdout.write(letters[: min(found) + 1] if found else letters)
            sys.stdout.flush()
            if found:
                break
        print()


def load(path: str) -> tuple[Model, Tokenizer]:
    if not Path(path).exists():
        raise SystemExit(f"{path} がありません。先に train してください")
    return Model.load(Path(path))


def letter_by_letter(model: Model, tokenizer: Tokenizer, start: str, count: int, **how: object) -> Iterator[str]:
    """1 文字が何語かに分かれていることがあるので、そろってから出す。"""
    decoder = codecs.getincrementaldecoder("utf-8")("replace")
    for token in model.write(tokenizer.encode(start or "\n"), count, possible=tokenizer.possible, **how):
        yield decoder.decode(tokenizer.parts[token])


def smell(args: argparse.Namespace) -> None:
    """1 行ずつ、どのくらいスロップらしいかを調べる。次の言葉を当てやすいほど、読んで育ったスロップに似ている。"""
    model, tokenizer = load(args.model)
    text = sys.stdin.read() if args.text == "-" else Path(args.text).read_text(encoding="utf-8")
    for line in text.splitlines():
        if line.strip():
            guess = model.surprise(tokenizer.encode("\n" + line))
            # 長さの違う言葉を比べられるように、1 文字あたりにする
            bits = guess / len(line)
            bar = "█" * max(0, min(10, round(10 - bits)))
            print(f"{bits:5.2f} {bar:<10} {line}")


def quiz(args: argparse.Namespace) -> None:
    """本物のスロップと、このモデルが書いたスロップ。本物はどちらか。"""
    model, tokenizer = load(args.model)
    lines = [line.rstrip("\\").strip() for line in Path(args.text).read_text(encoding="utf-8").splitlines()]
    lines = sorted({line for line in lines if 12 <= len(line) <= 60})
    if len(lines) < args.count:
        raise SystemExit("問題にできる行が足りません")
    rng = random.Random(args.seed)
    right = 0
    for number, real in enumerate(rng.sample(lines, args.count), 1):
        # 同じ書き出しの続きを、同じくらいの長さまで書かせる
        fake = real[:4]
        for letters in letter_by_letter(model, tokenizer, fake, 60, heat=0.8, seed=rng.randrange(1 << 30)):
            fake = (fake + letters).split("\n")[0].rstrip("\\")
            if "\n" in letters or len(fake) >= len(real):
                break
        sides = [real, fake]
        rng.shuffle(sides)
        print(f"第 {number} 問。本物は？\n  1. {sides[0]}\n  2. {sides[1]}")
        try:
            said = input("> ").strip()
        except EOFError:
            raise SystemExit("\n途中で帰りました") from None
        good = said in ("1", "2") and sides[int(said) - 1] == real
        right += good
        print("正解です" if good else f"ちがいます。本物は {sides.index(real) + 1}", end="\n\n")
    print(f"{args.count} 問中 {right} 問。" + ("見分けられています。いまのうちだけです" if right > args.count * 0.7 else "もう、見分けがつきません"))


STYLE = """
:root { color-scheme: light dark; --ink: light-dark(#1d2b24, #e3ebe5); --paper: light-dark(#fbfcf8, #141a17); --line: light-dark(#b9c6bc, #3c4a42); --heat: light-dark(#e07a3f, #b3541e); }
* { box-sizing: border-box; }
body { margin: auto; max-width: 52rem; padding: 1rem 1.2rem 8rem; color: var(--ink); background: var(--paper); font: 1.05rem/2.1 "Hiragino Sans", "Noto Sans JP", sans-serif; overflow-wrap: anywhere; }
h1 { border-bottom: 4px double var(--line); margin: 0 0 1rem; font-size: 1.4rem; }
h2 { font-size: 1.1rem; margin: 2.2rem 0 .4rem; }
p { margin: 0 0 .4rem; }
.w { position: relative; padding: .15rem 0; border-radius: 3px; cursor: help; }
.w:focus { outline: 2px solid var(--ink); }
.w > span { display: none; position: fixed; left: 50%; bottom: 1rem; translate: -50%; width: min(22rem, calc(100vw - 2rem)); padding: .6rem .9rem; background: var(--paper); border: 2px solid var(--line); line-height: 1.6; font-size: .9rem; z-index: 1; }
.w:hover > span, .w:focus > span { display: block; }
.w i { display: flex; gap: .6rem; font-style: normal; }
.w i b { min-width: 5rem; }
.w i u { align-self: center; height: .6rem; background: var(--heat); }
.key { display: inline-flex; align-items: center; gap: .4rem; font-size: .9rem; white-space: nowrap; }
.key span { width: 1.6rem; height: 1rem; outline: 1px solid var(--line); }
.maps { display: grid; grid-template-columns: repeat(auto-fill, minmax(9rem, 1fr)); gap: .8rem; }
figure { margin: 0; font-size: .8rem; line-height: 1.5; }
svg { width: 100%; border: 1px solid var(--line); display: block; }
rect { fill: var(--heat); }
""" + "".join(f".h{i} {{ background: color-mix(in oklab, var(--heat) {i * 12}%, transparent); }}\n" for i in range(9))


def show(args: argparse.Namespace) -> None:
    """読んでいる頭の中を、1 枚のページにする。"""
    model, tokenizer = load(args.model)
    text = sys.stdin.read() if args.text == "-" else Path(args.text).read_text(encoding="utf-8")
    lines = [line for line in text.splitlines() if line.strip()][:200]
    if not lines:
        raise SystemExit("読むものがありません")
    name = lambda token: html.escape(tokenizer.parts[token].decode(errors="replace").replace("\n", "⏎").replace("\ufffd", "□"))
    body = []
    for line in lines:
        tokens = tokenizer.encode("\n" + line)
        # 最初の部品に改行が混ざっていることがあるので、そこは当てさせない
        out, waiting, bits, best = [tokenizer.parts[tokens[0]].lstrip(b"\n")], b"", 0.0, None
        words = [f"<span>{html.escape(out[0].decode(errors='replace'))}</span>"]
        for token, (cost, likely) in zip(tokens[1:], model.guesses(tokens)):
            # 1 文字が何語かに分かれていたら、そろうまで足す
            waiting, bits, best = waiting + tokenizer.parts[token], bits + cost, best or likely
            try:
                letters = waiting.decode()
            except UnicodeDecodeError:
                continue
            level = min(8, round(bits / max(1, len(letters))))
            rows = "".join(f'<i><b>{name(i)}</b><u style="width:{chance * 100:.0f}%"></u>{chance:.0%}</i>' for i, chance in best)
            words.append(f'<span class="w h{level}" tabindex="0">{html.escape(letters)}<span>「{html.escape(letters)}」の前に思っていたこと（{bits:.1f} ビット外した）{rows}</span></span>')
            waiting, bits, best = b"", 0.0, None
        body.append(f"<p>{''.join(words)}</p>")
    tokens = tokenizer.encode("\n" + lines[0])[: min(24, model.shape.context)]
    seen: list[np.ndarray] = []
    model.forward(np.array([tokens]), seen=seen)
    maps, size = [], len(tokens)
    for layer, heads in enumerate(seen, 1):
        for head, grid in enumerate(heads[0], 1):
            cells = "".join(f'<rect x="{x}" y="{y}" width="1" height="1" opacity="{grid[y, x]:.2f}"/>' for y in range(size) for x in range(y + 1) if grid[y, x] > 0.02)
            maps.append(f'<figure><svg viewBox="0 0 {size} {size}" role="img" aria-label="{layer} 階の {head} 人目">{cells}</svg>{layer} 階の {head} 人目</figure>')
    key = "".join(f'<span class="h{i}"></span>' for i in range(0, 9, 2))
    page = (
        f'<!doctype html><html lang="ja"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>slopgpt の頭の中</title><style>{STYLE}</style></head><body>'
        f'<h1>slopgpt の頭の中</h1><p class="key">思ったとおり {key} 思ってもみない</p>{"".join(body)}'
        f'<h2>どこを見ていたか</h2><p>1 行目。縦は読んでいる言葉、横は見ていた言葉。</p><div class="maps">{"".join(maps)}</div></body></html>\n'
    )
    Path(args.out).write_text(page, encoding="utf-8")
    print(f"{args.out} に書きました")


def main() -> None:
    parser = argparse.ArgumentParser(prog="slopgpt", description="スロップだけを読んで育つ、小さな言語モデル")
    commands = parser.add_subparsers(required=True)
    one = commands.add_parser("train", help="文章を読ませて育てる")
    one.add_argument("text")
    one.add_argument("--model", default="slop.npz")
    for name, value in {"steps": 600, "batch": 16, "context": 64, "width": 96, "heads": 4, "layers": 3, "words": 512, "every": 100, "seed": 2687}.items():
        one.add_argument(f"--{name}", type=int, default=value)
    one.add_argument("--rate", type=float, default=3e-3)
    one.add_argument("--resume", action="store_true", help="前に育てたものの続きから")
    one.set_defaults(run=train)
    two = commands.add_parser("write", help="続きを書かせる")
    two.add_argument("start", nargs="?", default="")
    two.add_argument("--model", default="slop.npz")
    two.add_argument("--count", type=int, default=120)
    two.add_argument("--top", type=int, default=40)
    two.add_argument("--heat", type=float, default=0.8)
    two.add_argument("--again", type=float, default=1.0, help="1 より大きいほど、同じ言葉をくり返さない")
    two.add_argument("--until", default="", help="この中のどれかの字が出たら、やめる")
    two.add_argument("--many", type=int, default=1, help="何通り書くか")
    two.add_argument("--seed", type=int)
    two.set_defaults(run=write)
    three = commands.add_parser("smell", help="1 行ずつ、どのくらいスロップらしいか調べる。数が小さいほど、スロップ")
    three.add_argument("text", help="ファイル。- なら標準入力")
    three.add_argument("--model", default="slop.npz")
    three.set_defaults(run=smell)
    four = commands.add_parser("show", help="何を思いながら読んだかを、1 枚のページにする")
    four.add_argument("text", help="ファイル。- なら標準入力")
    four.add_argument("--out", default="slop.html")
    four.add_argument("--model", default="slop.npz")
    four.set_defaults(run=show)
    five = commands.add_parser("quiz", help="本物のスロップと、このモデルが書いたスロップを見分ける")
    five.add_argument("text", nargs="?", default="data/slop.txt")
    five.add_argument("--count", type=int, default=5)
    five.add_argument("--seed", type=int)
    five.add_argument("--model", default="slop.npz")
    five.set_defaults(run=quiz)
    args = parser.parse_args()
    if getattr(args, "again", 1) <= 0:
        raise SystemExit("--again は 0 より大きい数にしてください")
    args.run(args)


if __name__ == "__main__":
    main()

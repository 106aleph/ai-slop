"""使い方: python -m slopgpt train 文章.txt、python -m slopgpt write "書き出し"、python -m slopgpt smell 文章.txt"""

from __future__ import annotations

import argparse
import codecs
import sys
import time
from pathlib import Path

import numpy as np

from .bpe import Tokenizer
from .model import Adam, Model, Shape


def train(args: argparse.Namespace) -> None:
    text = Path(args.text).read_text(encoding="utf-8")
    tokenizer = Tokenizer.learn(text, args.words)
    tokens = np.array(tokenizer.encode(text))
    # 最後の 1 割は見せずに取っておき、丸暗記していないか確かめる
    cut = int(len(tokens) * 0.9)
    parts = {"練習": tokens[:cut], "本番": tokens[cut:]}
    if min(len(part) for part in parts.values()) <= args.context + 1:
        raise SystemExit("文章が短すぎます。もっと書いてください")
    model = Model(Shape(len(tokenizer), args.context, args.width, args.heads, args.layers), args.seed)
    print(f"文章 {len(text):,} 字 → {len(tokens):,} 語、重み {len(model):,} 個", flush=True)
    rng = np.random.default_rng(args.seed)

    def batch(name: str) -> np.ndarray:
        part = parts[name]
        starts = rng.integers(0, len(part) - args.context, args.batch)
        return np.stack([part[start : start + args.context + 1] for start in starts])

    def grade(name: str) -> float:
        return float(np.mean([model.loss(batch(name)).data for _ in range(5)]))

    adam, start = Adam(model.weights), time.time()
    best = float("inf")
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
    if not Path(args.model).exists():
        raise SystemExit(f"{args.model} がありません。先に train してください")
    model, tokenizer = Model.load(Path(args.model))
    print(args.start, end="", flush=True)
    # 1 文字が何語かに分かれていることがあるので、そろってから出す
    decoder = codecs.getincrementaldecoder("utf-8")("replace")
    for token in model.write(tokenizer.encode(args.start or "\n"), args.count, heat=args.heat, top=args.top, seed=args.seed, possible=tokenizer.possible):
        sys.stdout.write(decoder.decode(tokenizer.parts[token]))
        sys.stdout.flush()
    print()


def smell(args: argparse.Namespace) -> None:
    """1 行ずつ、どのくらいスロップらしいかを調べる。次の言葉を当てやすいほど、読んで育ったスロップに似ている。"""
    if not Path(args.model).exists():
        raise SystemExit(f"{args.model} がありません。先に train してください")
    model, tokenizer = Model.load(Path(args.model))
    text = sys.stdin.read() if args.text == "-" else Path(args.text).read_text(encoding="utf-8")
    for line in text.splitlines():
        if line.strip():
            guess = model.surprise(tokenizer.encode("\n" + line))
            # 長さの違う言葉を比べられるように、1 文字あたりにする
            bits = guess / len(line)
            bar = "█" * max(0, min(10, round(10 - bits)))
            print(f"{bits:5.2f} {bar:<10} {line}")


def main() -> None:
    parser = argparse.ArgumentParser(prog="slopgpt", description="スロップだけを読んで育つ、小さな言語モデル")
    commands = parser.add_subparsers(required=True)
    one = commands.add_parser("train", help="文章を読ませて育てる")
    one.add_argument("text")
    one.add_argument("--model", default="slop.npz")
    for name, value in {"steps": 600, "batch": 16, "context": 64, "width": 96, "heads": 4, "layers": 3, "words": 512, "every": 100, "seed": 2687}.items():
        one.add_argument(f"--{name}", type=int, default=value)
    one.add_argument("--rate", type=float, default=3e-3)
    one.set_defaults(run=train)
    two = commands.add_parser("write", help="続きを書かせる")
    two.add_argument("start", nargs="?", default="")
    two.add_argument("--model", default="slop.npz")
    two.add_argument("--count", type=int, default=120)
    two.add_argument("--top", type=int, default=40)
    two.add_argument("--heat", type=float, default=0.8)
    two.add_argument("--seed", type=int)
    two.set_defaults(run=write)
    three = commands.add_parser("smell", help="1 行ずつ、どのくらいスロップらしいか調べる。数が小さいほど、スロップ")
    three.add_argument("text", help="ファイル。- なら標準入力")
    three.add_argument("--model", default="slop.npz")
    three.set_defaults(run=smell)
    args = parser.parse_args()
    args.run(args)


if __name__ == "__main__":
    main()

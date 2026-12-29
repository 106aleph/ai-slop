#!/usr/bin/env python3
"""AI スロップ指数を計算するだけのスクリプト。"""

from __future__ import annotations

import argparse
import json
import re

KEYWORDS = {
    "AI": 1,
    "スロップ": 2,
    "TODO": 2,
    "念のため": 2,
    "なんか": 1,
    "たぶん": 1,
}

DEFAULT_TEXT = "AI が書いたスロップです。念のため TODO を残します。なんかすみません。"


def count_keywords(text: str) -> dict[str, int]:
    counts = {}
    for word in KEYWORDS:
        # 英字のキーワードは単語単位で数える（EMAIL の中の AI は数えない）
        pattern = rf"(?<![A-Za-z]){word}(?![A-Za-z])" if word.isascii() else word
        if found := len(re.findall(pattern, text)):
            counts[word] = found
    return counts


def slop_index(counts: dict[str, int]) -> int:
    return sum(KEYWORDS[word] * count for word, count in counts.items())


def verdict(score: int) -> str:
    if score >= 15:
        return "もはや AI そのものです"
    if score >= 7:
        return "立派なスロップです"
    if score >= 3:
        return "ちょっとしたスロップです"
    return "まだ人間くさいです"


def main() -> None:
    parser = argparse.ArgumentParser(description="AI スロップ指数を計算します。")
    parser.add_argument("text", nargs="?", default=DEFAULT_TEXT, help="診断する文章")
    parser.add_argument("--json", action="store_true", help="JSON で出力する")
    parser.add_argument("--verbose", action="store_true", help="内訳を公表する")
    args = parser.parse_args()

    counts = count_keywords(args.text)
    score = slop_index(counts)
    result = {"score": score, "verdict": verdict(score), "counts": counts}

    if args.json:
        print(json.dumps(result, ensure_ascii=False, indent=2))
        return

    print(f"AI スロップ指数: {score}")
    print(f"判定: {verdict(score)}")
    if args.verbose:
        print("内訳:")
        for word, count in counts.items():
            print(f"  {word}: {count} 回 × {KEYWORDS[word]} 点")
    else:
        print("内訳は公表しません（--verbose で公表します）。")


if __name__ == "__main__":
    main()

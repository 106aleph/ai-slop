#!/usr/bin/env python3
"""AI スロップ指数を計算するだけのスクリプト。"""

from __future__ import annotations


def slop_index(text: str) -> int:
    keywords = ("AI", "スロップ", "TODO", "念のため", "なんか")
    return sum(text.count(word) for word in keywords)


def main() -> None:
    text = "AI が書いたスロップです。念のため TODO を残します。なんかすみません。"
    print(f"AI スロップ指数: {slop_index(text)}")
    print("内訳は公表しません。")


if __name__ == "__main__":
    main()

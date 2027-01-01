"""よく隣り合うものをくっつけて、言葉の部品を作る（BPE）。"""

from __future__ import annotations

import codecs
from collections import Counter


class Tokenizer:
    """0 から 255 はバイトそのもの。256 からは、くっつけて作った部品。"""

    def __init__(self, merges: list[tuple[int, int]]) -> None:
        self.merges = merges
        self.ranks = {pair: 256 + i for i, pair in enumerate(merges)}
        self.known: dict[bytes, list[bool]] = {}
        self.parts = [bytes([i]) for i in range(256)]
        for left, right in merges:
            self.parts.append(self.parts[left] + self.parts[right])

    def __len__(self) -> int:
        return len(self.parts)

    @classmethod
    def learn(cls, text: str, size: int) -> Tokenizer:
        """size 種類になるまで、いちばんよく出る隣どうしを順にくっつける。"""
        if size < 256:
            raise ValueError("部品は 256 種類より減らせません")
        tokens = list(text.encode())
        merges: list[tuple[int, int]] = []
        while 256 + len(merges) < size:
            counts = Counter(zip(tokens, tokens[1:]))
            # 同じ回数なら、番号の小さいほう。いつ作っても同じ部品になる
            pair, count = min(counts.items(), key=lambda item: (-item[1], item[0]), default=((0, 0), 0))
            if count < 2:
                break
            tokens = _join(tokens, pair, 256 + len(merges))
            merges.append(pair)
        return cls(merges)

    def encode(self, text: str) -> list[int]:
        tokens = list(text.encode())
        while len(tokens) > 1:
            pair = min(zip(tokens, tokens[1:]), key=lambda p: self.ranks.get(p, 1 << 30))
            if pair not in self.ranks:
                break
            tokens = _join(tokens, pair, self.ranks[pair])
        return tokens

    def possible(self, before: list[int]) -> list[bool]:
        """before のあとに続けても、文字が壊れない部品はどれか。1 文字が何語かに分かれているので要る。"""
        tail = b"".join(self.parts[token] for token in before[-4:])[-4:]
        # 書きかけの文字の、頭から
        start = next((i for i in range(1, min(4, len(tail)) + 1) if tail[-i] & 0xC0 != 0x80), 0)
        half = tail[-start:] if start and _valid(tail[-start:]) and not _whole(tail[-start:]) else b""
        if half not in self.known:
            self.known[half] = [_valid(half + part) for part in self.parts]
        return self.known[half]

    def decode(self, tokens: list[int]) -> str:
        return b"".join(self.parts[token] for token in tokens).decode(errors="replace")


def _valid(data: bytes) -> bool:
    """続きを待てば、正しい UTF-8 になるか"""
    decoder = codecs.getincrementaldecoder("utf-8")()
    try:
        decoder.decode(data)
    except UnicodeDecodeError:
        return False
    # デコーダーは、もう正しくなりようのない 2 バイト目でも待ってしまうので、自分で断る
    half = decoder.getstate()[0]
    low, high = {0xE0: (0xA0, 0xBF), 0xED: (0x80, 0x9F), 0xF0: (0x90, 0xBF), 0xF4: (0x80, 0x8F)}.get(half[0] if half else 0, (0x80, 0xBF))
    return len(half) < 2 or low <= half[1] <= high


def _whole(data: bytes) -> bool:
    try:
        data.decode()
    except UnicodeDecodeError:
        return False
    return True


def _join(tokens: list[int], pair: tuple[int, int], new: int) -> list[int]:
    out: list[int] = []
    i = 0
    while i < len(tokens):
        if i + 1 < len(tokens) and (tokens[i], tokens[i + 1]) == pair:
            out.append(new)
            i += 2
        else:
            out.append(tokens[i])
            i += 1
    return out

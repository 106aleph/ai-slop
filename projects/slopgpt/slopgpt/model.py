"""GPT 本体。前の言葉だけを見て、次の言葉を当てる。"""

from __future__ import annotations

import json
from collections.abc import Callable, Iterator
from dataclasses import asdict, dataclass
from pathlib import Path

import numpy as np

from .bpe import Tokenizer
from .tensor import Array, Tensor, attention_weights, cross_entropy, gelu, normalize, softmax


@dataclass(frozen=True)
class Shape:
    """モデルの大きさ。"""

    words: int
    context: int = 64
    width: int = 96
    heads: int = 4
    layers: int = 3

    def __post_init__(self) -> None:
        if self.width % self.heads:
            raise ValueError("width は heads で割り切れる数にしてください")


class Model:
    """重みは名前付きの Tensor として持つ。"""

    def __init__(self, shape: Shape, seed: int = 2687, dtype: type = np.float32) -> None:
        self.shape = shape
        rng = np.random.default_rng(seed)

        def weight(*size: int, scale: float = 0.02) -> Tensor:
            return Tensor(rng.normal(0, scale, size).astype(dtype))

        # 足し合わせる回数が増えるほど、1 回分を小さくしておく
        small = 0.02 / np.sqrt(2 * shape.layers)
        self.weights: dict[str, Tensor] = {"word": weight(shape.words, shape.width), "place": weight(shape.context, shape.width)}
        for i in range(shape.layers):
            self.weights |= {
                f"{i}.norm1": Tensor(np.ones(shape.width, dtype)),
                f"{i}.look": weight(shape.width, shape.width * 3),
                f"{i}.join": weight(shape.width, shape.width, scale=small),
                f"{i}.norm2": Tensor(np.ones(shape.width, dtype)),
                f"{i}.wide": weight(shape.width, shape.width * 4),
                f"{i}.narrow": weight(shape.width * 4, shape.width, scale=small),
            }
        self.weights["norm"] = Tensor(np.ones(shape.width, dtype))

    def __len__(self) -> int:
        return sum(weight.data.size for weight in self.weights.values())

    def forward(self, tokens: Array, past: list[tuple[Array, Array]] | None = None, seen: list[Array] | None = None) -> Tensor:
        """
        tokens は (何本, 何語)。どの場所でも、次に来る言葉の点数を返す。

        past は、前に読んだ分の控え。渡すと、続きの分だけを計算して、控えを足す。傾きは求められない。
        seen を渡すと、どの言葉がどの言葉を見ていたかを、層ごとに入れる。
        """
        w, s = self.weights, self.shape
        count, length = tokens.shape
        before = past[0][0].shape[2] if past else 0
        if before + length > s.context:
            raise ValueError(f"一度に見られるのは {s.context} 語までです")
        mask = np.tril(np.ones((length, before + length), bool), before)
        x = w["word"][tokens] + w["place"][np.arange(before, before + length)]
        size = s.width // s.heads
        for i in range(s.layers):
            mixed = (normalize(x, w[f"{i}.norm1"]) @ w[f"{i}.look"]).reshape(count, length, 3, s.heads, size).transpose(2, 0, 3, 1, 4)
            query, key, value = mixed[0], mixed[1], mixed[2]
            if past is not None:
                if i < len(past):
                    key, value = (Tensor(np.concatenate([old, new.data], axis=2)) for old, new in zip(past[i], (key, value)))
                    past[i] = (key.data, value.data)
                else:
                    past.append((key.data, value.data))
            weights = attention_weights(query @ key.transpose(0, 1, 3, 2) * size**-0.5, mask)
            if seen is not None:
                seen.append(weights.data)
            x = x + (weights @ value).transpose(0, 2, 1, 3).reshape(count, length, s.width) @ w[f"{i}.join"]
            x = x + gelu(normalize(x, w[f"{i}.norm2"]) @ w[f"{i}.wide"]) @ w[f"{i}.narrow"]
        # 出口は、入口の表を使い回す
        return normalize(x, w["norm"]) @ w["word"].transpose(1, 0)

    def loss(self, tokens: Array) -> Tensor:
        return cross_entropy(self.forward(tokens[:, :-1]), tokens[:, 1:])

    def surprise(self, tokens: list[int]) -> float:
        """並びの 2 つ目から後ろを当てるのに、合わせて何ビットいるか。よく知っている並びほど、小さい。"""
        total, context = 0.0, self.shape.context
        for start in range(0, len(tokens) - 1, context):
            part = np.array([tokens[start : start + context + 1]])
            chance = _logs(self.forward(part[:, :-1]).data[0])
            total -= float(chance[np.arange(part.shape[1] - 1), part[0, 1:]].sum())
        return total / float(np.log(2))

    def guesses(self, tokens: list[int], top: int = 5) -> list[tuple[float, list[tuple[int, float]]]]:
        """2 つ目から後ろの言葉ごとに、当てるのに何ビットいったかと、代わりに思っていた言葉（と、その確かさ）。"""
        out = []
        for start in range(0, len(tokens) - 1, self.shape.context):
            part = tokens[start : start + self.shape.context + 1]
            for chance, token in zip(_logs(self.forward(np.array([part[:-1]])).data[0].astype(np.float64)), part[1:]):
                best = np.argsort(-chance)[:top]
                out.append((float(-chance[token] / np.log(2)), [(int(i), float(np.exp(chance[i]))) for i in best]))
        return out

    def write(self, tokens: list[int], count: int, *, heat: float = 0.8, top: int = 40, again: float = 1.0, seed: int | None = None, possible: Callable[[list[int]], list[bool]] | None = None) -> Iterator[int]:
        """続きを 1 語ずつ書く。heat が低いほど無難で、0 ならいつも同じ。again が 1 より大きいほど、さっき書いた言葉を避ける。possible は、続けてよい言葉を選ぶ。"""
        rng = np.random.default_rng(seed)
        tokens = list(tokens)
        context = self.shape.context
        past: list[tuple[Array, Array]] = []
        fresh = tokens[-context:]
        for _ in range(count):
            if past and past[0][0].shape[2] + len(fresh) > context:
                # 控えがいっぱいになったら、新しいほうの半分から読み直す
                past, fresh = [], tokens[-(context // 2 + 1) :]
            scores = self.forward(np.array([fresh]), past).data[0, -1].astype(np.float64)
            if again != 1:
                used = np.array(sorted(set(tokens[-context:])))
                scores[used] -= np.log(again)
            if possible:
                scores[~np.array(possible(tokens))] = -np.inf
            if heat <= 0:
                token = int(scores.argmax())
            else:
                floor = np.sort(scores)[-min(top, scores.size)]
                token = int(rng.choice(scores.size, p=softmax(np.where(scores >= floor, scores / heat, -np.inf))))
            tokens.append(token)
            fresh = [token]
            yield token

    def save(self, path: Path, tokenizer: Tokenizer) -> None:
        about = json.dumps({"shape": asdict(self.shape), "merges": tokenizer.merges})
        with path.open("wb") as file:
            np.savez_compressed(file, about=np.array(about), **{name: weight.data.astype(np.float16) for name, weight in self.weights.items()})

    @classmethod
    def load(cls, path: Path) -> tuple[Model, Tokenizer]:
        # allow_pickle は False のまま。よそのファイルを開いても、プログラムは動かない
        with np.load(path, allow_pickle=False) as saved:
            about = json.loads(str(saved["about"]))
            model = cls(Shape(**about["shape"]))
            for name, weight in model.weights.items():
                data = saved[name].astype(weight.data.dtype)
                if data.shape != weight.shape:
                    raise ValueError(f"{path} の {name} の大きさが合いません")
                weight.data = data
        return model, Tokenizer([(left, right) for left, right in about["merges"]])


def _logs(scores: Array) -> Array:
    """点数を、確かさの対数にする。"""
    scores = scores - scores.max(axis=-1, keepdims=True)
    return scores - np.log(np.exp(scores).sum(axis=-1, keepdims=True))


class Adam:
    """AdamW。よく動く重みは小さく、あまり動かない重みは大きく直す。"""

    def __init__(self, weights: dict[str, Tensor], decay: float = 0.05) -> None:
        self.weights = weights
        self.decay = decay
        self.turn = 0
        self.mean = {name: np.zeros_like(weight.data) for name, weight in weights.items()}
        self.power = {name: np.zeros_like(weight.data) for name, weight in weights.items()}

    def step(self, rate: float, limit: float = 1.0) -> float:
        """傾きの大きさを返す。大きすぎれば、limit まで縮めて使う。"""
        self.turn += 1
        size = float(np.sqrt(sum(float((weight.grad**2).sum()) for weight in self.weights.values() if weight.grad is not None)))
        shrink = min(1.0, limit / (size + 1e-6))
        for name, weight in self.weights.items():
            if weight.grad is None:
                continue
            grad = weight.grad * shrink
            self.mean[name] += 0.1 * (grad - self.mean[name])
            self.power[name] += 0.01 * (grad**2 - self.power[name])
            mean = self.mean[name] / (1 - 0.9**self.turn)
            power = self.power[name] / (1 - 0.99**self.turn)
            if weight.data.ndim > 1:
                weight.data -= rate * self.decay * weight.data
            weight.data -= (rate * mean / (np.sqrt(power) + 1e-8)).astype(weight.data.dtype)
            weight.grad = None
        return size

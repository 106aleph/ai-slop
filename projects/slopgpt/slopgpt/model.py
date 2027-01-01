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

    def forward(self, tokens: Array) -> Tensor:
        """tokens は (何本, 何語)。どの場所でも、次に来る言葉の点数を返す。"""
        w, s = self.weights, self.shape
        count, length = tokens.shape
        if length > s.context:
            raise ValueError(f"一度に見られるのは {s.context} 語までです")
        mask = np.tril(np.ones((length, length), bool))
        x = w["word"][tokens] + w["place"][np.arange(length)]
        size = s.width // s.heads
        for i in range(s.layers):
            mixed = (normalize(x, w[f"{i}.norm1"]) @ w[f"{i}.look"]).reshape(count, length, 3, s.heads, size).transpose(2, 0, 3, 1, 4)
            query, key, value = mixed[0], mixed[1], mixed[2]
            weights = attention_weights(query @ key.transpose(0, 1, 3, 2) * size**-0.5, mask)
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
            scores = self.forward(part[:, :-1]).data[0]
            scores = scores - scores.max(axis=-1, keepdims=True)
            chance = scores - np.log(np.exp(scores).sum(axis=-1, keepdims=True))
            total -= float(chance[np.arange(part.shape[1] - 1), part[0, 1:]].sum())
        return total / float(np.log(2))

    def write(self, tokens: list[int], count: int, *, heat: float = 0.8, top: int = 40, seed: int | None = None, possible: Callable[[list[int]], list[bool]] | None = None) -> Iterator[int]:
        """続きを 1 語ずつ書く。heat が低いほど無難で、0 ならいつも同じ。possible は、続けてよい言葉を選ぶ。"""
        rng = np.random.default_rng(seed)
        tokens = list(tokens)
        for _ in range(count):
            scores = self.forward(np.array([tokens[-self.shape.context :]])).data[0, -1].astype(np.float64)
            if possible:
                scores[~np.array(possible(tokens))] = -np.inf
            if heat <= 0:
                token = int(scores.argmax())
            else:
                floor = np.sort(scores)[-min(top, scores.size)]
                token = int(rng.choice(scores.size, p=softmax(np.where(scores >= floor, scores / heat, -np.inf))))
            tokens.append(token)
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

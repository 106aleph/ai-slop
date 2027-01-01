"""計算をしながら、逆にたどる道を覚えておく配列（自動微分）。"""

from __future__ import annotations

from collections.abc import Callable

import numpy as np

Array = np.ndarray


def _shrink(grad: Array, shape: tuple[int, ...]) -> Array:
    """足し算などで広がった分を、元の形にまとめる。"""
    while grad.ndim > len(shape):
        grad = grad.sum(0)
    for axis, size in enumerate(shape):
        if size == 1 and grad.shape[axis] != 1:
            grad = grad.sum(axis, keepdims=True)
    return grad


class Tensor:
    """値と、その傾き。"""

    def __init__(self, data: Array, parents: tuple[Tensor, ...] = (), back: Callable[[Array], tuple[Array | None, ...]] | None = None) -> None:
        self.data = data
        self.grad: Array | None = None
        self._parents = parents
        self._back = back

    @property
    def shape(self) -> tuple[int, ...]:
        return self.data.shape

    def backward(self) -> None:
        """ここから逆にたどって、全部の傾きを求める。"""
        order: list[Tensor] = []
        seen: set[int] = set()
        stack: list[tuple[Tensor, bool]] = [(self, False)]
        while stack:
            node, done = stack.pop()
            if done:
                order.append(node)
            elif id(node) not in seen:
                seen.add(id(node))
                stack.append((node, True))
                stack.extend((parent, False) for parent in node._parents)
        self.grad = np.ones_like(self.data)
        for node in reversed(order):
            if node._back is None or node.grad is None:
                continue
            for parent, grad in zip(node._parents, node._back(node.grad)):
                if grad is not None:
                    parent.grad = grad if parent.grad is None else parent.grad + grad
            # 途中の傾きは、もう使わない
            node.grad = None

    def __add__(self, other: Tensor) -> Tensor:
        return Tensor(self.data + other.data, (self, other), lambda g: (_shrink(g, self.shape), _shrink(g, other.shape)))

    def __mul__(self, other: Tensor | float) -> Tensor:
        if not isinstance(other, Tensor):
            return Tensor(self.data * other, (self,), lambda g: (g * other,))
        return Tensor(self.data * other.data, (self, other), lambda g: (_shrink(g * other.data, self.shape), _shrink(g * self.data, other.shape)))

    def __matmul__(self, other: Tensor) -> Tensor:
        def back(g: Array) -> tuple[Array, Array]:
            left, right = np.swapaxes(self.data, -1, -2), np.swapaxes(other.data, -1, -2)
            return _shrink(g @ right, self.shape), _shrink(left @ g, other.shape)

        return Tensor(self.data @ other.data, (self, other), back)

    def reshape(self, *shape: int) -> Tensor:
        return Tensor(self.data.reshape(shape), (self,), lambda g: (g.reshape(self.shape),))

    def transpose(self, *axes: int) -> Tensor:
        return Tensor(self.data.transpose(axes), (self,), lambda g: (g.transpose(np.argsort(axes)),))

    def __getitem__(self, index: object) -> Tensor:
        def back(g: Array) -> tuple[Array]:
            out = np.zeros_like(self.data)
            np.add.at(out, index, g)
            return (out,)

        return Tensor(self.data[index], (self,), back)

    def sum(self) -> Tensor:
        return Tensor(self.data.sum(keepdims=True).reshape(()), (self,), lambda g: (np.broadcast_to(g, self.shape).copy(),))


def gelu(x: Tensor) -> Tensor:
    """なめらかな ReLU（tanh での近似）。"""
    scale = np.sqrt(2 / np.pi).astype(x.data.dtype)
    inner = scale * (x.data + 0.044715 * x.data**3)
    squash = np.tanh(inner)

    def back(g: Array) -> tuple[Array]:
        slope = scale * (1 + 3 * 0.044715 * x.data**2)
        return (g * (0.5 * (1 + squash) + 0.5 * x.data * (1 - squash**2) * slope),)

    return Tensor(0.5 * x.data * (1 + squash), (x,), back)


def softmax(x: Array) -> Array:
    top = np.exp(x - x.max(-1, keepdims=True))
    return top / top.sum(-1, keepdims=True)


def attention_weights(scores: Tensor, mask: Array) -> Tensor:
    """見てはいけない場所（先の言葉）を 0 にして、合計を 1 にする。"""
    weights = softmax(np.where(mask, scores.data, np.asarray(-1e9, scores.data.dtype)))

    def back(g: Array) -> tuple[Array]:
        return (weights * (g - (g * weights).sum(-1, keepdims=True)),)

    return Tensor(weights, (scores,), back)


def normalize(x: Tensor, gain: Tensor, eps: float = 1e-5) -> Tensor:
    """RMSNorm。大きさだけをそろえる。"""
    scale = 1 / np.sqrt((x.data**2).mean(-1, keepdims=True) + eps)
    unit = x.data * scale

    def back(g: Array) -> tuple[Array, Array]:
        inner = g * gain.data
        return scale * (inner - unit * (inner * unit).mean(-1, keepdims=True)), _shrink(g * unit, gain.shape)

    return Tensor(unit * gain.data, (x, gain), back)


def cross_entropy(logits: Tensor, targets: Array) -> Tensor:
    """次の言葉を、どれくらい外したか（平均）。"""
    chance = softmax(logits.data)
    flat = targets.reshape(-1)
    rows = np.arange(flat.size)
    picked = chance.reshape(flat.size, -1)[rows, flat]

    def back(g: Array) -> tuple[Array]:
        slope = chance.reshape(flat.size, -1).copy()
        slope[rows, flat] -= 1
        return ((slope / flat.size * g).reshape(logits.shape),)

    return Tensor(np.asarray(-np.log(picked + 1e-12).mean(), logits.data.dtype), (logits,), back)

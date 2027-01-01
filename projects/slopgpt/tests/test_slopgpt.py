"""傾きは、値を少し動かして数えた本当の傾きと比べる。"""

from __future__ import annotations

import tempfile
import unittest
from pathlib import Path

import numpy as np

from slopgpt.bpe import Tokenizer
from slopgpt.model import Adam, Model, Shape
from slopgpt.tensor import Tensor, attention_weights, gelu, normalize

TEXT = "念のため、もう一度確認します。たぶん大丈夫です。🎉\n" * 30
SMALL = Shape(words=30, context=8, width=12, heads=3, layers=2)


class TensorTest(unittest.TestCase):
    def slope(self, build, *inputs: np.ndarray) -> None:
        """build の答えの合計を、全部の入力について 1 つずつ確かめる。"""
        rng = np.random.default_rng(1)
        tensors = [Tensor(x.astype(np.float64)) for x in inputs]
        weights = rng.normal(size=build(*tensors).shape)
        (build(*tensors) * Tensor(weights)).sum().backward()
        for tensor in tensors:
            grad = tensor.grad.copy()
            for at in np.ndindex(tensor.shape):
                keep, sides = tensor.data[at], []
                for move in (1e-6, -1e-6):
                    tensor.data[at] = keep + move
                    sides.append(float((build(*tensors).data * weights).sum()))
                tensor.data[at] = keep
                self.assertAlmostEqual(grad[at], (sides[0] - sides[1]) / 2e-6, places=5)

    def test_slopes(self) -> None:
        rng = np.random.default_rng(0)
        a, b = rng.normal(size=(2, 3, 4)), rng.normal(size=(4,))
        self.slope(lambda x, y: x + y, a, b)
        self.slope(lambda x, y: x * y, a, b)
        self.slope(lambda x, y: x @ y, a, rng.normal(size=(4, 2)))
        self.slope(lambda x, y: x @ y, rng.normal(size=(2, 2, 3, 4)), rng.normal(size=(2, 2, 4, 3)))
        self.slope(lambda x: x.reshape(6, 4).transpose(1, 0)[np.array([0, 2, 2])], a)
        self.slope(gelu, a)
        self.slope(normalize, a, b)
        self.slope(lambda x: attention_weights(x, np.tril(np.ones((3, 3), bool))), rng.normal(size=(2, 3, 3)))

    def test_used_twice(self) -> None:
        x = Tensor(np.array([3.0]))
        (x * x + x).sum().backward()
        self.assertEqual(x.grad[0], 7)


class ModelTest(unittest.TestCase):
    def test_whole_slope(self) -> None:
        model = Model(SMALL, dtype=np.float64)
        rng = np.random.default_rng(3)
        tokens = rng.integers(0, 30, (2, 9))
        model.loss(tokens).backward()
        for name, weight in model.weights.items():
            for _ in range(3):
                at = tuple(rng.integers(0, size) for size in weight.shape)
                keep, sides = weight.data[at], []
                for move in (1e-5, -1e-5):
                    weight.data[at] = keep + move
                    sides.append(float(model.loss(tokens).data))
                weight.data[at] = keep
                self.assertAlmostEqual(weight.grad[at], (sides[0] - sides[1]) / 2e-5, places=7, msg=name)

    def test_never_looks_ahead(self) -> None:
        model = Model(SMALL)
        tokens = np.arange(8)[None]
        changed = tokens.copy()
        changed[0, 5] = 20
        before, after = model.forward(tokens).data, model.forward(changed).data
        np.testing.assert_array_equal(before[0, :5], after[0, :5])
        self.assertFalse(np.allclose(before[0, 5:], after[0, 5:]))
        with self.assertRaises(ValueError):
            model.forward(np.zeros((1, 9), int))

    def test_learns_and_survives_saving(self) -> None:
        tokenizer = Tokenizer.learn(TEXT, 300)
        line = tokenizer.encode(TEXT[: len(TEXT) // 30])
        model = Model(Shape(len(tokenizer), 16, 32, 2, 1))
        tokens = np.array(tokenizer.encode(TEXT))
        adam = Adam(model.weights)
        first = float(model.loss(tokens[None, :17]).data)
        for step in range(150):
            start = step * 7 % (len(tokens) - 17)
            loss = model.loss(tokens[None, start : start + 17])
            loss.backward()
            adam.step(3e-3)
        self.assertAlmostEqual(first, np.log(len(tokenizer)), delta=0.4, msg="最初は、でたらめに当てるのと同じくらい")
        self.assertLess(float(model.loss(tokens[None, :17]).data), 0.3)
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder, "m.npz")
            model.save(path, tokenizer)
            loaded, words = Model.load(path)
        self.assertEqual(words.merges, tokenizer.merges)
        written = list(loaded.write(line[:4], 12, heat=0))
        self.assertEqual(written, list(loaded.write(line[:4], 12, heat=0)))
        self.assertIn(tokenizer.decode(line[:4] + written)[:12], TEXT, "覚えた文の続きを書ける")
        self.assertEqual(list(loaded.write(line[:4], 9, seed=1)), list(loaded.write(line[:4], 9, seed=1)))

    def test_surprise(self) -> None:
        model = Model(Shape(words=300, context=8, width=16, heads=2, layers=1), dtype=np.float64)
        tokens = [1, 2, 3, 4, 5]
        # loss は、1 語あたりの自然対数。合計のビット数と、合うはず
        loss = float(model.loss(np.array([tokens])).data)
        self.assertAlmostEqual(model.surprise(tokens), loss * 4 / np.log(2), places=6)
        # 長くても、1 語につき 1 回ずつ
        self.assertAlmostEqual(model.surprise(list(range(20))) / 19, np.log2(300), delta=0.5)
        self.assertEqual(model.surprise([1]), 0.0)

    def test_notes_give_the_same_answer(self) -> None:
        model = Model(SMALL, dtype=np.float64)
        tokens = np.random.default_rng(5).integers(0, 30, (2, 8))
        whole = model.forward(tokens).data
        past: list = []
        parts = [model.forward(tokens[:, a:b], past).data for a, b in [(0, 3), (3, 4), (4, 8)]]
        np.testing.assert_allclose(np.concatenate(parts, axis=1), whole, atol=1e-12)
        with self.assertRaises(ValueError):
            model.forward(tokens[:, :1], past)
        # 控えを使っても、使わなくても、同じものを書く
        said, slow = list(model.write([1, 2], 6, heat=0)), [1, 2]
        for _ in range(6):
            slow.append(int(model.forward(np.array([slow])).data[0, -1].argmax()))
        self.assertEqual(said, slow[2:])
        # いっぱいになっても、止まらない
        self.assertEqual(len(list(model.write([1] * 20, 50))), 50)

    def test_guesses(self) -> None:
        model = Model(SMALL, dtype=np.float64)
        tokens = list(range(20))
        found = model.guesses(tokens, 30)
        self.assertAlmostEqual(sum(bits for bits, _ in found), model.surprise(tokens), places=6)
        for _, likely in found:
            self.assertAlmostEqual(sum(chance for _, chance in likely), 1)
            self.assertEqual(likely, sorted(likely, key=lambda one: -one[1]))

    def test_again(self) -> None:
        model = Model(Shape(words=30, context=8, width=12, heads=3, layers=1))
        # 育っていないので、同じ言葉を言い続ける。強く避けさせれば、くり返さない
        self.assertEqual(len(set(model.write([1], 7, heat=0, again=1e9))), 7)

    def test_bad_shape(self) -> None:
        with self.assertRaises(ValueError):
            Shape(words=10, width=10, heads=3)


class TokenizerTest(unittest.TestCase):
    def test_round_trip(self) -> None:
        tokenizer = Tokenizer.learn(TEXT, 320)
        for text in [TEXT, "", "a", "見たことのない文字 𠮷 🀄\n\0", "念のため" * 3]:
            self.assertEqual(tokenizer.decode(tokenizer.encode(text)), text)
        self.assertLess(len(tokenizer.encode(TEXT)), len(TEXT.encode()) / 8)
        # 育っていないモデルに書かせても、文字は壊れない
        model = Model(Shape(len(tokenizer), 8, 8, 2, 1))
        for seed in range(5):
            tokens = list(model.write(tokenizer.encode("卵🎉"), 200, heat=2, top=999, seed=seed, possible=tokenizer.possible))
            self.assertNotIn("\ufffd", tokenizer.decode(tokens).rstrip("\ufffd"))
        self.assertEqual(Tokenizer.learn("aaaa", 999).merges, [(97, 97)])
        with self.assertRaises(ValueError):
            Tokenizer.learn("a", 100)


if __name__ == "__main__":
    unittest.main()

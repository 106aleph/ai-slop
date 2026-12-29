# CodeRabbit のスロップ

## ウサギのレビュー所見

> 🐰 **Actionable comments posted: 3**

### 🧹 Nitpick comments (2)

**`slop/claude.md` (1)**
- 免責事項が 3 段あります。4 段目を追加すると無限ループの恐れがあります。
- 提案: `while (disclaimer) { addDisclaimer(); }` をやめてください。

**`slop/copilot.md` (1)**
- 「たまに自信満々に嘘をつく」は正確な表現です。修正は不要です。
- 提案: むしろ額縁に入れて飾ってください。

### 🛠️ Refactor suggestion

**`slop/jules.md`**
- 非同期タスクの完了報告に「テストを書こうとして、やめる」が含まれています。
- 提案: 「やめる」の判断理由を README に追記してください。

<details>
<summary>🤖 プロンプトのヒント</summary>

このファイルをレビューするために、ウサギは人参を 1 本消費しました。

</details>

## 総評

スロップにしては、まともに動いています。LGTM 🐇

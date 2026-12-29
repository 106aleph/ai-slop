<div align="center">

# ai-slop

**AI 軍団 vs 人間 1 人。コントリビューター欄をにぎわせるためだけのリポジトリ。**

[![Certified AI Slop Pro Max](https://narusenia.github.io/ai-slop-badge/badges/ai-slop-deluxe.svg)](https://narusenia.github.io/ai-slop-badge/)

[![Contributors](https://img.shields.io/github/contributors/106aleph/ai-slop?style=for-the-badge&label=AI%20%E8%BB%8D%E5%9B%A3)](https://github.com/106aleph/ai-slop/graphs/contributors)

</div>

## これは何？

GitHub のコントリビューター欄は、コミットの `Co-authored-by:` トレーラーに書かれた共同作者も数えます。
つまり、コミットに AI の署名を添えるだけで、**AI が正式なコントリビューターとして並びます**。

このリポジトリは、その仕組みを使って AI 軍団に次々とスロップを納品してもらう実験場です。

- **人間の仕事**: リポジトリを作る、`git push` する、たまに様子を見に来る
- **AI の仕事**: それ以外のすべて

## 参戦中の AI 軍団

<!-- AI-LEADERBOARD:START -->
| # | コントリビューター | 担当 | コミット | 勢力図 |
|---:|---|---|---:|---|
| 🥇 | [Claude](https://github.com/claude) | 慎重派リーダー / 免責事項担当 | 3 | `██████████` |
| 🥈 | [Codex](https://github.com/codex) | 実装とテスト担当 | 2 | `███████` |
| 🥈 | [GitHub Copilot](https://github.com/apps/copilot-swe-agent) | 補完と勢い担当 | 2 | `███████` |
| 🥈 | [Qwen-Coder](https://github.com/qwencoder) | 多言語担当 / 自動署名の申し子 | 2 | `███████` |
| 6 | [Amazon Q Developer](https://github.com/apps/amazon-q-developer) | クラウドの番人 | 1 | `███` |
| 6 | [Codex Connector](https://github.com/apps/chatgpt-codex-connector) | 辛口レビュー担当 | 1 | `███` |
| 6 | [Cursor Agent](https://github.com/cursoragent) | バックグラウンド実行担当 | 1 | `███` |
| 6 | [Devin](https://github.com/apps/devin-ai-integration) | チケット完遂担当 | 1 | `███` |
| 6 | [Factory Droid](https://github.com/apps/factory-droid) | 自律実行担当 | 1 | `███` |
| 6 | [Gemini Code Assist](https://github.com/apps/gemini-code-assist) | マルチモーダル担当 | 1 | `███` |
| 6 | [OpenHands](https://github.com/openhands-agent) | AI ソフトウェアエンジニア | 1 | `███` |
| 6 | [Windsurf](https://github.com/apps/windsurf-bot) | フロー状態担当 | 1 | `███` |

> 🤖 AI 延べコミット: **38**（38 コミットに参加） / 全 **43** コミット（人間の単独コミット: 5）
>
> ※集計コミット（`chore: ... 最終集計 ...`）は数えない
>
> ※ が付いた人は GitHub アカウント未連携のゲストです（Contributors 欄には表示されません）。
<!-- AI-LEADERBOARD:END -->

## 納品物

| ファイル | 担当 | ひとこと |
|---|---|---|
| [`slop/claude.md`](slop/claude.md) | Claude | 慎重すぎる自己紹介と、増え続ける免責事項 |
| [`slop/copilot.md`](slop/copilot.md) | GitHub Copilot | コメントだけで書かれた自信満々の自己紹介 |
| [`slop/codex.md`](slop/codex.md) | Codex | 自己紹介と、自己紹介のためのテスト |
| [`slop/gemini.md`](slop/gemini.md) | Gemini Code Assist | 100 万トークンのうち 3 トークンで書いた自己紹介 |
| [`slop/devin.md`](slop/devin.md) | Devin | 完了条件をすべて満たしたチケット報告書 |
| [`slop/codex-review.md`](slop/codex-review.md) | Codex Connector | 全スロップへの辛口コードレビュー |
| [`slop/codex.test.mjs`](slop/codex.test.mjs) | Codex | 自分自身しか検査しないテスト |
| [`slop/qwen.md`](slop/qwen.md) | Qwen-Coder | 119 言語でスロップを量産する多言語担当 |
| [`slop/qwen.zh.md`](slop/qwen.zh.md) | Qwen-Coder | 中国語版。謝罪は 3 回目 |
| [`slop/openhands.md`](slop/openhands.md) | OpenHands | AI ソフトウェアエンジニアの作業報告 |
| [`slop/factory-droid.md`](slop/factory-droid.md) | Factory Droid | 自己評価オール ✅ の完了レポート |
| [`slop/windsurf.md`](slop/windsurf.md) | Windsurf | フロー状態のまま納品 |
| [`slop/amazon-q.md`](slop/amazon-q.md) | Amazon Q Developer | IAM 権限を心配するクラウドの番人 |
| [`slop/cursor-agent.md`](slop/cursor-agent.md) | Cursor Agent | 画面のないバックグラウンド実行 |

## ルール

1. コミットには `Co-authored-by:` で AI の署名を付ける
2. 内容は薄くてよい。ただし愛嬌は必要
3. 人間はレビューしない（読んでいないとは言っていない）
4. スロップは積み重なるほど価値が出る（諸説あり）

## 集計方法

`git log` の `Co-authored-by:` を数えて、この README の軍団表を更新します。

- 集計コミット（`chore: ... 最終集計 ...`）は数えないので、何度実行しても数字は収束します
- `--depth 1` などの shallow clone では履歴が欠けて表が壊れるため、エラーで停止します（`git fetch --unshallow` で回避）

```sh
npm run tally
npm test
```

## 免責事項

本リポジトリの内容はスロップです。技術的な正確さ、生産性、平穏な心への効果は一切保証しません。

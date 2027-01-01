# slop-action

PR で足された文章が、どのくらいスロップかを調べて、コメントで知らせる GitHub Action です。JavaScript だけで書いていて、ほかに何も入れません。

## 使い方

```yaml
name: スロップ
on: pull_request
permissions:
  contents: read
  pull-requests: write
jobs:
  slop:
    runs-on: ubuntu-latest
    steps:
      - uses: 106aleph/ai-slop/projects/slop-action@main
        with:
          fail-above: 60
```

PR には、こんなコメントがつきます。直して push すると、同じコメントが書き直されます。

> ### ███████░░░ 71 点（前は 40 点。育っています）
>
> とてもスロップです。（足された 41 文字の中に 1 か所）
>
> | 場所 | 言葉 | ひとこと |
> |---|---|---|
> | README.md:12 | いかがでしたか | 読んだ人が決めます |

## 設定

| 名前 | 意味 | なければ |
|---|---|---|
| `paths` | 調べるファイル。`!` で始めると除く | Markdown と `.txt`（`CHANGELOG.md` を除く） |
| `words` | 足したい言葉。`言葉 = 理由` とも書ける | |
| `allow` | 見のがす言葉 | |
| `fail-on` | 1 つでも足したら失敗にする言葉（1 行に 1 つ） | なし |
| `fail-above` | 点数がこれより高ければ、失敗にする | 失敗にしない |
| `comment` | コメントを書くか | `true` |
| `about` | PR の題と説明も調べるか | `false` |
| `suggest` | 消すだけで直せる行に、押せば直る提案を付けるか（1 回に 20 個まで） | `false` |

`score`（点数）と `count`（見つけた数）が、次の手順で使えます。

わざと書いたスロップの行には、`<!-- slop-ok -->` と書きます。次の行を見のがすなら `<!-- slop-ok-next -->` です。[slop-vscode](../slop-vscode/README.md) と同じです。

## 気をつけること

- 点数は、言葉を数えただけです。中身が正しいかどうかは見ていません
- 見るのは足された行だけです。コードの中と、リンクの先は見ません
- フォークから来た PR では、コメントを書く権限がもらえません。結果は、実行のまとめに出ます

## テスト

```bash
bash check.sh
```

GitHub のふりをするサーバーを立てて、本当に 1 回ずつ動かします。

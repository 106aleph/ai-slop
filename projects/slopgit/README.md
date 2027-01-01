# slopgit

本物の git と同じ場所に、同じ形で書く、小さな git です。Go の標準ライブラリだけで書いています。
途中で本物の git に替えても、そのまま続けられます。逆もできます。

## 使い方

```bash
go build -o slopgit .
./slopgit init
./slopgit add .
./slopgit commit -m "最初のスロップ"
./slopgit log
```

| やること | できること |
|---|---|
| `init`、`add`、`commit`、`status` | 記録する。`.gitignore` も見ます |
| `log`、`show`、`diff` | 履歴と違いを見る。差分は `patch` にそのまま渡せます |
| `tag` | 印を付ける。`log --oneline` に、名前が出ます |
| `branch`、`checkout` | 枝分かれする。消えてしまう変更があれば、切り替えずに断ります |
| `cat-file` | オブジェクトをそのまま見る |
| `blame` | 誰が悪いか調べる |

コミットする人の名前は、`GIT_AUTHOR_NAME` と `GIT_AUTHOR_EMAIL` で決まります。

## 中身

| ファイル | 役目 |
|---|---|
| `object.go` | blob、tree、commit を、SHA-1 の名前で置いて、読む |
| `index.go` | 次のコミットの下書き（index v2）を読み書きする |
| `refs.go` | ブランチと HEAD。`HEAD~2` や、名前の頭だけでも探す |
| `diff.go` | Myers の方法で、いちばん少ない変更を探す |
| `work.go` | 作業フォルダとのやりとり |

## できないこと

- マージ、リベース、リモートとのやりとり
- pack にまとめたオブジェクトを読むこと（`git gc` のあとは読めません）
- `blame` で、本当に誰が悪いか調べること

## テスト

```bash
bash check.sh
```

作ったリポジトリを本物の `git fsck --strict` に見せて、出した差分を `patch` に当てて確かめます。

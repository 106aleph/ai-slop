# junk/ の注意書

このディレクトリには、**不要なスクリプト**が入っています。
本番環境で使用しないでください。ステージング環境でも使用しないでください。
開発環境でも、できれば使用しないでください。使用する場合は、自己責任でお願いします。

## 収録スクリプト一覧

| ファイル | 言語 | 内容 | 必要性 |
|---|---|---|---|
| `slop.go` | Go | goroutine でスロップを並列生成 | 不要 |
| `slop.py` | Python | スロップ指数を計算 | 不要 |
| `excuses/` | Rust / SQLite | 言い訳の在庫を管理 | 不要（ただし在庫は減る） |
| `iikanji/` | PostgreSQL | 「いい感じ」を 1 つだけ管理 | 不要（いい感じではある） |
| `slop.rs` | Rust | 所有権を確認しながらスロップを出力 | 不要 |
| `slop.sh` | shell | スロップを指定回数出力 | 不要 |
| `kouki.sh` | shell | 皇紀何年かを、1 年ずつ数える | 不要（660 を足せばよい） |
| `slop.awk` | awk | 文書の「それっぽさ」を計測 | 不要 |
| `slop.sql` | SQL | 正規化しすぎて中身を失う | 不要 |
| `slop.bf` | Brainfuck | 読む気をなくさせる | 不要 |
| `bf.mjs` | Node.js | `slop.bf` を動かすためだけのインタプリタ | 不要の付き添い |
| `Makefile` | make | 何も作らない | とても不要 |
| `Dockerfile` | Docker | `slop.sh` を Alpine コンテナで実行 | 不要 |
| `compose.yaml` | Docker Compose | スクリプト 4 つと、賑やかし 10 個をコンテナで実行 | 不要 |

必要性の欄はすべて「不要」です。これは意図的なものです。

## なぜ存在するのか

「なぜ存在するのか」という問いは、このディレクトリにおいて最もよくある質問です。
答えは簡単です。**書いたから**です。

もう少し詳しく説明します。書いたから存在します。存在するから書けるのです。
この説明は循環していますが、スロップなので問題ありません。

## 実行方法（通常）

```sh
go run junk/slop.go
python3 junk/slop.py
cargo run --manifest-path junk/excuses/Cargo.toml -- use
rustc --edition 2021 junk/slop.rs -o /tmp/slop && /tmp/slop
bash junk/slop.sh
bash junk/kouki.sh        # 今年。bash junk/kouki.sh 1940 のように指定もできる
awk -f junk/slop.awk slop/*.md
sqlite3 < junk/slop.sql
node junk/bf.mjs junk/slop.bf
make -C junk
docker build -t slop junk && docker run --rm slop
```

## 実行方法（Docker）

ローカルに Go や Rust が入っていなくても、Docker があれば実行できます。

```sh
docker compose -f junk/compose.yaml run --rm go
docker compose -f junk/compose.yaml run --rm python
docker compose -f junk/compose.yaml run --rm rust
docker compose -f junk/compose.yaml run --rm shell
```

ビルドすら面倒な場合は、配布済みの不要なイメージがあります。

```sh
docker run --rm ghcr.io/106aleph/ai-slop
```

全部まとめて Kubernetes で動かすこともできます。Kubernetes は Docker コンテナの中で動きます。

```sh
bash k8s/run.sh
bash k8s/run.sh down
```

スクリプトごとに別のコンテナへ分散するので、手元で直接動かすより確実に遅くなります。
特権コンテナを使うため、信用できる環境でだけ動かしてください。

コンテナでは軽すぎるという方のために、MicroVM（Firecracker）も用意しました。

```sh
bash microvm/run.sh
```

`slop.sh` を 1 回動かすためだけに VM を立て、終わったら電源を切ります。
`/dev/kvm` が使える x86_64 の Linux が必要です。

「いい感じ」の管理には、PostgreSQL が必要です。

```sh
docker compose up -d --wait slop-db
docker compose exec slop-db psql -U slop -c "SELECT いい感じにして('README')"
docker compose exec slop-db psql -U slop -c "SELECT まだいい感じ('README')"
docker compose exec slop-db psql -U slop -c "SELECT * FROM いい感じの歴史"
```

いい感じのものは同時に 1 つしか存在できません。15 分で切れます。

## 皇紀について

皇紀は、神武天皇が即位したとされる年を 1 年目とする数え方です。西暦に 660 を足すと求められます。
始まりの年は日本書紀の記述から決めたもので、史実だと確かめられたわけではありません。

普段はほとんど使いませんが、日本のうるう年は、今も皇紀で決めることになっています（明治 31 年勅令第 90 号）。
答えは西暦で決めた場合と同じです。

## よくある質問

**Q. 何か役に立つことはありますか？**
A. ありません。強いて言えば、時間が少し消費できます。

**Q. なぜこんなに丁寧に作られているのですか？**
A. スロップだからです。スロップは丁寧に作るほどスロップらしくなります。

**Q. 削除してもいいですか？**
A. いいですよ。ただし、削除する場合は履歴ごと消してください。中途半端は一番よくありません。

**Q. ベンチマークはありますか？**
A. あります（自己申告）。

| スクリプト | 実行時間（体感） | 有用性 |
|---|---:|---:|
| `slop.go` | 速い | 0 |
| `slop.py` | 普通 | 0 |
| `slop.rs` | コンパイルが長い | 0 |
| `slop.sh` | 最速 | 0 |
| `slop.awk` | 測る前に終わる | 0 |

## トラブルシューティング

- **動かない**: たぶん動いています。出力を確認してください。
- **出力がおかしい**: それは仕様です。
- **エラーが出る**: エラーメッセージを読んでください。読んでも分からない場合は、諦めてください。
- **何も出力されない**: 引数を確認してください。それでもだめなら、それはスロップです。

## 今後の展望

- 不要なスクリプトをさらに追加する
- 不要な言語をさらに追加する（した。まだ足りない）
- 不要な Docker イメージをさらに追加する（配布まで始めた）
- 不要なドキュメントを追加する（この文書のように）

## 免責事項

本ディレクトリの内容はスロップです。
いかなる保証もありません。いかなる責任も負いません。
何か問題が起きた場合は、問題が起きたことにしてください。

以上です。ここまで読んでいただき、ありがとうございました。
（読んでいない方にも、ありがとうございました。）

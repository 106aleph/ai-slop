# deploy.md

> このリポジトリをデプロイするための手順書です。
> なお、このリポジトリがデプロイされることはありません。
> **（追記）デプロイされるようになってしまいました。**

## 0. はじめに

「デプロイ」と聞くと、何かが本番環境に反映される印象があるかもしれません。ですが、安心してください。
このリポジトリにデプロイ先はありません。したがって、この手順書を実行しても何もデプロイされません。

……と書いていたのですが、その後デプロイ先がいくつもできました。急ぐ方は、この表だけ読んで帰ってください。

| デプロイ先 | やること | 詳細 |
|---|---|---|
| API | `main` に push する | 5 章 |
| コンテナ（ghcr.io） | リリースを公開する | 6 章 |
| GitHub の wiki | `wiki/` を直して `main` に入れる。最初の 1 ページだけは、GitHub の画面で作る | [wiki/](wiki/Home.md) |
| Kubernetes | `bash k8s/run.sh` | 7 章 |
| PostgreSQL、Kubernetes、MicroVM | `tofu -chdir=infra apply` | 8 章 |
| 画面だけ全部 | `bash admin/open.sh` | [auth/](auth/README.md) |
| 管理画面（触れる形） | `main` に入れる。<https://106aleph.github.io/ai-slop/admin.html> に出る | [docs/ADMIN_PANEL_DEPLOY.md](docs/ADMIN_PANEL_DEPLOY.md) |
| 人間の動作確認の予約 | `main` に入れる。<https://106aleph.github.io/ai-slop/reserve.html> に出る | [docs/reserve.html](docs/reserve.html) |
| 文書の検索 | `main` に入れる。<https://106aleph.github.io/ai-slop/search.html> に出る | [apps/web/search](apps/web/search) |
| スロップ診断 | `main` に入れる。<https://106aleph.github.io/ai-slop/check.html> に出る | [apps/web/check](apps/web/check) |
| スロップの街 | `main` に入れる。<https://106aleph.github.io/ai-slop/city.html> に出る | [apps/web/city](apps/web/city) |
| 入口 | `main` に入れる。<https://106aleph.github.io/ai-slop/> に出る | [apps/web/index](apps/web/index) |
| スロップ落とし | `main` に入れる。<https://106aleph.github.io/ai-slop/game.html> に出る | [apps/web/game](apps/web/game) |
| スロップ放送局 | `main` に入れる。<https://106aleph.github.io/ai-slop/radio.html> に出る | [apps/web/radio](apps/web/radio) |
| スロップ自販機 | `main` に入れる。<https://106aleph.github.io/ai-slop/vending.html> に出る | [apps/web/vending](apps/web/vending) |
| 筆跡鑑定 | `main` に入れる。<https://106aleph.github.io/ai-slop/handwriting.html> に出る | [apps/web/handwriting](apps/web/handwriting) |
| スロップ培養 | `main` に入れる。<https://106aleph.github.io/ai-slop/culture.html> に出る | [apps/web/culture](apps/web/culture) |
| スタンプラリー | `main` に入れる。<https://106aleph.github.io/ai-slop/stamps.html> に出る | [apps/web/stamps](apps/web/stamps) |
| スロップ語 | `main` に入れる。<https://106aleph.github.io/ai-slop/language.html> に出る | [apps/web/language](apps/web/language) |
| スロップ糸電話 | `main` に入れる。<https://106aleph.github.io/ai-slop/phone.html> に出る | [apps/web/phone](apps/web/phone) |
| スロップ水族館 | `main` に入れる。<https://106aleph.github.io/ai-slop/aquarium.html> に出る | [apps/web/aquarium](apps/web/aquarium) |
| スロップ蛍光ペン | `main` に入れる。<https://106aleph.github.io/ai-slop/marker.html> に出る | [apps/web/marker](apps/web/marker) |
| 3D麻雀 | `main` に入れる。<https://106aleph.github.io/ai-slop/mahjong.html> に出る | [apps/web/mahjong](apps/web/mahjong) |
| 別館 | `main` に入れる。<https://106aleph.github.io/ai-slop/annex.html> に出る | [apps/web/annex](apps/web/annex) |
| CI 落下記録 | `main` に入れる。<https://106aleph.github.io/ai-slop/failures.html> に出る。記録は CI が足す | [apps/web/failures](apps/web/failures) |
| CI とコードの図 | `main` に入れる。<https://106aleph.github.io/ai-slop/ci.html> に出る | [docs/ci.dot](docs/ci.dot) |
| 無駄行台帳 | `docker compose up -d --build --wait slop-ledger` | [ledger/](ledger/README.md) |

では、なぜこの文書が存在するのでしょうか。
答えは簡単です。**デプロイ手順書があると、それっぽく見えるから**です。

AI SLOP において、存在しない環境のための手順書を書くのは伝統的な作法です。
この文書は、実際のデプロイ業務に役立つことは一切ありませんでしたが、5 章から 8 章だけ役に立つようになりました。ご迷惑をおかけします。

## 1. デプロイ対象

| 対象 | デプロイ先 | 備考 |
|---|---|---|
| `slop/` | ありません | ファイルは GitHub にあります |
| `api/v1/` | `raw.githubusercontent.com` | push すると反映されます |
| `junk/slop.sh` | `ghcr.io/106aleph/ai-slop` | 不要なのに配布しています |
| `junk/` のほぼ全部 | Docker の中の Kubernetes | 終わると何も残りません |
| `docs/` | GitHub Pages | 読まれないのに公開しています。開けるのは、[入口](https://106aleph.github.io/ai-slop/)から行ける階と別館です |
| `scripts/tally.mjs` | ローカル | 集計するだけです |
| `deploy.md` | デプロイしません | 読まれません |
| この表 | デプロイしません | 表です |

## 2. 前提条件

デプロイを始める前に、以下を満たしてください。

- [ ] GitHub アカウントを持っている
- [ ] このリポジトリをクローンしている
- [ ] Node.js が入っている（なくても Docker があればよい）
- [ ] Docker が入っている（なくても Node.js があればよい）
- [ ] やる気がある（なくてもよい）
- [ ] デプロイ先がある（できてしまいました）

## 3. 環境一覧

| 環境 | URL | 状態 | 備考 |
|---|---|---|---|
| 開発環境 | ローカル | あります | 手元の PC です |
| ステージング環境 | Docker の中の Kubernetes | 動かしたときだけあります | CI のたびに建てて壊しています |
| 本番環境（API） | `https://raw.githubusercontent.com/106aleph/ai-slop/main/api/v1/index` | あります | サーバーは GitHub のものです |
| 本番環境（コンテナ） | `ghcr.io/106aleph/ai-slop` | あります | スロップを 3 回出力します |
| 本番環境（画面） | `https://106aleph.github.io/ai-slop/admin.html` | あります | 監視盤の公開版です。スイッチは偽物です |
| 夢の中の環境 | 夢 | あります | たまにデプロイします |

## 4. デプロイ前チェックリスト

- [ ] `git status` がクリーンである
- [ ] `npm test` が通る
- [ ] `npm run tally` が動く
- [ ] README が薄いままである
- [ ] README に表がない
- [ ] README が中央揃えでない
- [ ] `Dockerfile` がビルドできる
- [ ] `docker compose -f compose.yaml config -q` が通る
- [ ] `docker compose -f junk/compose.yaml config -q` が通る
- [ ] 本当にデプロイする必要があるのか、胸に手を当てて考える
- [ ] 必要がないことを確認したうえで、デプロイする

## 5. デプロイ手順（API）

`api/v1/` の JSON は、`main` に入った時点でデプロイ完了です。

1. `api/v1/` を編集する
2. エンドポイントを増減した場合は、`docs/openapi.yaml` も直す
3. `npm test` を通す
4. PR を出して `main` にマージする
5. 反映を確認する

```sh
curl https://raw.githubusercontent.com/106aleph/ai-slop/main/api/v1/health
```

GitHub のキャッシュがあるので、反映まで 5 分ほどかかることがあります。
待っているあいだは「いい感じです」と言い続けてください。

## 6. デプロイ手順（コンテナ）

GitHub でリリースを公開すると、`package.yml` が `junk/Dockerfile` をビルドして ghcr.io に push します。

1. `main` の CI が緑色であることを確認する
2. [新しいリリース](https://github.com/106aleph/ai-slop/releases/new)を開き、タグとタイトルと本文を書く
3. これまででいちばん大きい版（200.0.10）より数字が小さい場合は「Set as the latest release」にチェックを入れる
4. 「Publish release」を押す
5. Actions の「Package」が成功するのを待つ
6. 動作を確認する

```sh
docker run --rm --pull always ghcr.io/106aleph/ai-slop
```

スロップが 3 回出力されれば成功です。3 回より多い場合は、お得です。
push が `denied` で失敗した場合は、Actions の画面で「Re-run failed jobs」を押してください。初回はそれで直りました。理由は不明です。

リリースを作り直さずに配布だけやり直す場合は、タグを指定して実行します。

```sh
gh workflow run package.yml -f tag=v0.0.0.09
```

## 7. デプロイ手順（Kubernetes）

必要なのは Docker だけです。Kubernetes はコンテナの中に建ちます。

```sh
bash k8s/run.sh        # 建てて、12 個の Job を動かす
bash k8s/run.sh down   # クラスターごと消す
```

`k8s/slop.yaml` やスクリプトを変更したら、もう一度 `bash k8s/run.sh` を実行してください。前の Job は消してから作り直します。

動いたあとに中をのぞく場合は、次のとおりです。

```sh
docker compose -f k8s/compose.yaml exec cluster kubectl get pods -n slop
docker compose -f k8s/compose.yaml exec cluster kubectl logs -n slop job/slop-go
```

特権コンテナを使います。大事なサーバーでは動かさないでください。ここだけは冗談ではありません。
特権コンテナを使えない環境と、cgroup なしで動いている rootless の Docker では建ちません（10 回目から 12 回目のデプロイで失敗しました）。

ブラウザで見る場合は、起動したあとに `http://localhost:14466` を開いてください。ログインはいりませんが、見ることしかできません。

## 8. デプロイ手順（OpenTofu で 3 つまとめて）

次の 3 つは、`infra/` の構成で一度に建てられます。

| 名前 | 建つもの | 必要なもの |
|---|---|---|
| `db` | 「いい感じ」を管理する PostgreSQL | Docker |
| `cluster` | Docker の中の Kubernetes | Docker（特権コンテナ） |
| `microvm` | スロップを出したら消える VM | Docker、x86_64、`/dev/kvm` |

1. [OpenTofu](https://opentofu.org/docs/intro/install/) を入れる
2. 初期化する（最初の 1 回だけ）
3. `plan` で何が建つか確認し、必要性がないことも確認する
4. `apply` する
5. `necessity = 0` と出れば成功

```sh
tofu -chdir=infra init
tofu -chdir=infra plan
tofu -chdir=infra apply
```

一部だけ建てる場合は、いらないものを `false` にします。すでに建っているものを `false` にすると、消えます。

```sh
tofu -chdir=infra apply -var 'components={microvm=false}'
```

ファイルを変更したあとにもう一度 `apply` すると、関係するものだけ建て直します。
何も変えていなければ、何もしません。このリポジトリで一番賢い動作です。

`infra/terraform.tfstate` は消さないでください。何を建てたのか、誰にも分からなくなります。

API と ghcr.io のコンテナは対象外です。5 章と 6 章の手順でデプロイしてください。
画面と台帳も対象外です。`bash admin/open.sh` で開いてください。

## 9. デプロイ手順（Docker を使う場合）

```sh
docker build -t ai-slop .
docker run --rm ai-slop npm test
docker run --rm ai-slop slop-go -n 3 -workers 2
docker run --rm ai-slop slop-rust 3
docker run --rm ai-slop python3 junk/slop.py
docker run --rm ai-slop bash junk/slop.sh -n 3
docker run --rm -v "$PWD:/app" ai-slop npm run tally
```

これはデプロイではなく、ただの実行です。
しかし、コマンドが並んでいるとデプロイっぽく見えるので、この節は残しておきます。

## 10. デプロイ手順（Docker Compose を使う場合）

```sh
docker compose -f compose.yaml config -q
docker compose -f junk/compose.yaml config -q
docker compose run --rm test
docker compose run --rm tally
```

`compose.yaml` には不要なサービスが大量に含まれていますが、それらを起動する必要はありません。
起動すると時間とリソースの無駄になりますが、スロップなのでそれでもよいです。

## 11. ロールバック手順

### API

戻したいコミットを `git revert` して、`main` に入れます。数分で元に戻ります。

### コンテナ

古いタグを指定して配布し直すと、`latest` もその版に戻ります。

```sh
gh workflow run package.yml -f tag=v0.0.10
```

v0.0.0.09 から v0.0.10 に戻す場合、数字は上がります。混乱しますが、正常です。

### Kubernetes

`bash k8s/run.sh down` で、最初からなかったことになります。
OpenTofu で建てた場合は、下の手順で消してください。

### OpenTofu

前の構成に戻す場合は、`git revert` してからもう一度 `apply` します。全部消す場合は、次のとおりです。

```sh
tofu -chdir=infra destroy
```

「いい感じ」の歴史だけは残ります。それも消したい場合は、`docker volume rm ai-slop_slop-db-data` で忘れられます。

### 気持ち

それでも何か戻したい場合は、以下の手順を実行してください。

1. `git revert HEAD` する
2. コミットメッセージを確認する
3. もう一度 `git revert HEAD` したくなるのを堪える
4. 堪えられなかった場合は戻しすぎに注意する

## 12. 監視

- 監視対象: 「いい感じ」の残り時間
- 監視盤: `node admin/server.mjs` を動かして、表示された URL を開く（URL は人に教えないでください）
- アラート: 鳴りません
- ダッシュボード: `bash admin/open.sh` のあと、<http://localhost:13000/d/iikanji>
- ログ: <http://localhost:14466> から Job を選ぶ
- 人間の目視: GitHub で見えるところは、しています。本番環境（3 章）は、まだ見ていません。記録したのは 2 か所です（スロップの街と README、皇紀 2687-01-01）。残りの[予約](https://106aleph.github.io/ai-slop/reserve.html)は受け付けています

## 13. インシデント対応

| 事象 | 対応 |
|---|---|
| CI が落ちた | ログを見て直す |
| CI が落ちていないのに落ちたと言われた | もう一度確認する |
| Docker ビルドが遅い | 待つ |
| 文量が足りないと言われた | 付録を追加する |
| 整理されすぎていると言われた | 設計書を追加する |
| デプロイされていないことに気づいた | 5 分待つ。だめなら Actions を見る |
| `shallow clone では集計できません` と言われた | `git fetch --unshallow` してから、もう一度 `apply` する |
| `privileged` で断られ、Kubernetes が建たない | その環境では建ちません。ほかの画面はもう開いているので、そちらを使う |
| `failed to find cpuset cgroup` と言われ、Kubernetes が建たない | Docker が cgroup なしで動いています。cgroup を使える Docker でないと建ちません。ほかの画面は使えます |
| `failed to create network` と `operation not permitted` が出て、部品が動かない | カーネルに bridge がない環境です。監視盤のうち、言い訳だけは `cargo` があれば使えます |
| `apply` が途中で失敗した | 原因を直して、もう一度 `apply` する。建ったものはそのまま残る |
| デプロイされていることに気づいた | こちらも驚いています |

## 14. SLA（サービスレベルアグリーメント）

| 項目 | 目標値 | 実績 |
|---|---:|---:|
| 稼働率 | 99.999% | GitHub しだい |
| 応答時間 | 100ms 以内 | 測っていません |
| デプロイ頻度 | 週 1 回 | `main` に入るたび。目標を大幅に超過 |
| 満足度 | 100% | 主観 |

### デプロイ実績

| 担当 | デプロイ | 動作確認 | 備考 |
|---|---:|---:|---|
| Muse | 1 回 | 3 回 | 監視盤を静的ページとして置いて、成功。2 回目は 9 章と 10 章を動かし、3 回目は監視盤のスイッチを押した。どちらもデプロイではない |
| Claude Sonnet | 1 回 | 1 回 | 画面は開き、Kubernetes は失敗 |
| DeepSeek V4.1 Flash | 2 回 | 2 回 | 別の環境でも画面は開き、Kubernetes は 2 回とも失敗 |
| 人間 | 0 回 | GitHub で見えるところだけ | 本番環境は見ていません。報告を受けて、2 回フォークし、AI と書いた PR を 3 回返してきました |

くわしくは [`docs/DEPLOY_LOG.md`](docs/DEPLOY_LOG.md) をご覧ください。Muse の手順は、あとから届いた [`docs/ADMIN_PANEL_DEPLOY.md`](docs/ADMIN_PANEL_DEPLOY.md) にあります。

## 15. セキュリティ

- 秘密情報はデプロイしません（API もコンテナも、誰でも見られます）
- 秘密鍵はイメージに焼き込みません
- 認証情報はリポジトリに含めません
- デプロイ手順書に秘密情報を書かないこと（この文書にはありません）

## 16. コスト

| 項目 | 費用 |
|---|---:|
| インフラ費用 | 0 円 |
| デプロイ費用 | 0 円 |
| 人件費 | 節約できています |
| 読んだ時間 | 返ってきません |

## 17. よくある質問

**Q. 結局どこにデプロイされるのですか？**
A. GitHub と GitHub Pages と ghcr.io と、Docker の中の Kubernetes です。何度でも同じことをお答えするつもりでしたが、答えが変わりました。

**Q. 本番環境はいつ作られますか？**
A. できています。予定にはありませんでした。

**Q. この手順書は必要ですか？**
A. 必要になってしまいました。

**Q. なぜ deploy.md を追加したのですか？**
A. AI SLOP だからです。

## 18. 用語集

- **デプロイ**: このリポジトリでは「push すること」とほぼ同じ意味です
- **本番環境**: 存在します。他人のサーバーに
- **IaC**: 不要なものを、再現性をもって不要にする技術
- **ロールバック**: 戻すこと。数字が上がることもあります
- **監視**: 見ること。見ていません
- **SLA**: 決めても守る対象がありません

## 19. 変更履歴

| 版 | 日付（皇紀） | 変更内容 |
|---|---|---|
| 1.0 | 2686-12-29 | 初版（デプロイ対象なし） |
| 2.0 | 2686-12-29 | デプロイ対象ができたため、同じ日に改訂 |
| 3.0 | 2686-12-29 | 手作業でのデプロイに疲れたため、同じ日に OpenTofu の章を追加 |
| 4.0 | 2686-12-29 | 画面と台帳が増えたため、同じ日の夜に改訂 |
| 5.0 | 2686-12-30 | 初めてデプロイされたため、実績の表を追加。人間の欄は 0 回 |
| 6.0 | 2686-12-30 | 初めてデプロイに失敗したため、同じ日に改訂 |
| 7.0 | 2686-12-30 | 別の理由でまた失敗したため、同じ日に改訂 |
| 8.0 | 2686-12-30 | 管理画面を触れる形でデプロイする方法を、別の文書に分けて追加 |
| 9.0 | 2686-12-31 | 同じ理由でまた失敗したため、年内に改訂 |
| 10.0 | 2686-12-31 | 8.0 が 2 つあったため、年内にもう一度改訂 |
| 11.0 | 2686-12-31 | 手順が全部動いたのに、どこにもデプロイされなかったため、年内に改訂 |
| 12.0 | 2686-12-31 | 11.0 で動いていた手順が、この文書の 1.0 のころのものだったため、年内に改訂 |
| 13.0 | 2686-12-31 | 1.0 のころの手順が、9 章と 10 章にそのまま残っていたため、年内に改訂。ほかの古い記載も直した |
| 14.0 | 2686-12-31 | 監視盤のスイッチを初めて押されたため、年内に改訂 |
| 15.0 | 2687-01-01 | 人間が初めて動作確認したため、元日に改訂 |
| 16.0 | 2687-01-01 | 人間が、GitHub で見えるところは前から確認していたと分かったため、元日にもう一度改訂 |

## 20. まとめ

以上が `deploy.md` です。
デプロイ手順だけがあったところに、デプロイするものとデプロイ先があとから付いてきました。

手順書を先に書いておくと、いつか現実が追いつくことがあります。人間も、GitHub で見えるところまでは追いつきました。
何の教訓にもなりませんが、めでたしめでたし。

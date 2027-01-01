# deploy.md

> このリポジトリをデプロイするための手順書です。
> なお、このリポジトリがデプロイされることはありません。
> **（追記）デプロイされるようになってしまいました。**

## 0. はじめに

「デプロイ」と聞くと、何かが本番環境に反映される印象があるかもしれません。ですが、安心してください。
このリポジトリにデプロイ先はありません。したがって、この手順書を実行しても何もデプロイされません。

……と書いていたのですが、その後デプロイ先がいくつもできました。急ぐ方は、この表だけ読んで帰ってください。
`https://106aleph.github.io/` に出るものは、全部 11 章の手順です。

| デプロイ先 | やること | 詳細 |
|---|---|---|
| API | `main` に push する | 5 章 |
| コンテナ（ghcr.io）、組み立て済みの道具と部屋 | リリースを公開する | 6 章 |
| GitHub の wiki | `wiki/` を直して `main` に入れる | 12 章 |
| Kubernetes | `bash k8s/run.sh` | 7 章 |
| PostgreSQL、Kubernetes、MicroVM | `tofu -chdir=infra apply` | 8 章 |
| 画面だけ全部 | `bash admin/open.sh` | 13 章 |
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
| 無駄行台帳 | `docker compose up -d --build --wait slop-ledger` | 13 章と [ledger/](ledger/README.md) |
| 行数のグラフ、落下記録、麻雀の重み | `main` ではないブランチに置く | 14 章 |

では、なぜこの文書が存在するのでしょうか。
答えは簡単です。**デプロイ手順書があると、それっぽく見えるから**です。

AI SLOP において、存在しない環境のための手順書を書くのは伝統的な作法です。
この文書は、実際のデプロイ業務に役立つことは一切ありませんでしたが、5 章から 8 章と、11 章から 15 章だけ役に立つようになりました。ご迷惑をおかけします。

## 1. デプロイ対象

| 対象 | デプロイ先 | 備考 |
|---|---|---|
| `slop/` | ありません | ファイルは GitHub にあります |
| `api/v1/` | `raw.githubusercontent.com` | push すると反映されます |
| `junk/slop.sh` | `ghcr.io/106aleph/ai-slop` | 不要なのに配布しています |
| `hall/` と `docs/` | `ghcr.io/106aleph/ai-slop:hall` | 館内を丸ごと配っています |
| `projects/` の道具と、本館の部屋 | リリースに付くファイル | 組み立て済みです |
| `junk/` のほぼ全部 | Docker の中の Kubernetes | 終わると何も残りません |
| `docs/` | GitHub Pages | 読まれないのに公開しています。開けるのは、[入口](https://106aleph.github.io/ai-slop/)から行ける階と別館です |
| `wiki/` | GitHub の wiki | `main` に入ると写ります |
| `scripts/tally.mjs` | ローカル | 集計するだけです |
| `deploy.md` | デプロイしません | 読まれません |
| この表 | デプロイしません | 表です |

## 2. 前提条件

デプロイを始める前に、以下を満たしてください。

- [ ] GitHub アカウントを持っている
- [ ] このリポジトリを、履歴ごとクローンしている（`--depth` を付けると、集計が断ります）
- [ ] Node.js 22.18 以上と Python 3 が入っている（なくても Docker があればよい。公開ページを作り直すなら要る）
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
| 本番環境（館内のコンテナ） | `ghcr.io/106aleph/ai-slop:hall` | v2687.1.1.1 より後のリリースから | 館内が丸ごと、手元で開きます |
| 本番環境（リリースのファイル） | `https://github.com/106aleph/ai-slop/releases` | v2687.1.1.1 より後のリリースから | 道具と部屋を、1 つずつ持って帰れます |
| 本番環境（画面） | `https://106aleph.github.io/ai-slop/admin.html` | あります | 監視盤の公開版です。スイッチは偽物です |
| 本番環境（公開ページ） | `https://106aleph.github.io/ai-slop/` | あります | 入口です。ほかの階と別館へ行けます |
| 本番環境（wiki） | `https://github.com/106aleph/ai-slop/wiki` | あります | `wiki/` の写しです |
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
- [ ] PR のチェックが全部通っている（下の表）
- [ ] 本当にデプロイする必要があるのか、胸に手を当てて考える
- [ ] 必要がないことを確認したうえで、デプロイする

ブランチの保護はないので、チェックが落ちていてもマージできてしまいます。自分の目で見てください。

| 変えたもの | 見るチェック |
|---|---|
| 何でも | CI、CodeQL、Compose、Lint、Policy、Slop Report |
| `apps/`、`docs/` の公開ページ | Web |
| `projects/` | Projects |
| `relay/` | Relay |
| `junk/` | Infra（`slop.sh` は Package と MicroVM、`Dockerfile` は Package と Images、`iikanji/` と `excuses/` は Panel も） |
| `hall/` | Package（`Dockerfile` は Images も） |
| `scripts/pack.sh`、`scripts/pack-check.sh`、`apps/web/takeout.ts` | Build |
| `compose.yaml` | Images、Infra、Panel、Screens |
| `Dockerfile` | Images、Infra、Panel |
| `admin/`、`grafana/`、`ledger/` | Panel、Screens |
| `k8s/` | Infra、Screens（`compose.yaml` と `run.sh` は Panel も） |
| `infra/` | Infra |
| `microvm/` | Infra、MicroVM、Panel |
| `bulk/` | Screens |

Lines、Wiki、Failures と「pages build and deployment」は、`main` に入ってから動きます。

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

GitHub でリリースを公開すると、次の 3 つが自動で配られます。

| 配るもの | 配るワークフロー | 中身 |
|---|---|---|
| `ghcr.io/106aleph/ai-slop`（`latest` とタグ名） | `package.yml` | `junk/slop.sh` |
| `ghcr.io/106aleph/ai-slop:hall`（`hall` と `hall-タグ名`） | `package.yml` | 本館と別館のページ全部（`hall/Dockerfile`） |
| リリースに付くファイル | `build.yml` | 別館の道具と、本館の部屋（`scripts/pack.sh`） |

1. `main` の CI が緑色であることを確認する
2. [新しいリリース](https://github.com/106aleph/ai-slop/releases/new)を開き、タグとタイトルと本文を書く
3. これまででいちばん大きい版（2687.1.2.1）より数字が小さい場合は「Set as the latest release」にチェックを入れる
4. 「Publish release」を押す
5. Actions の「Package」と「Build」が成功するのを待つ
6. 動作を確認する

```sh
docker run --rm --pull always ghcr.io/106aleph/ai-slop
```

スロップが 3 回出力されれば成功です。3 回より多い場合は、お得です。
push が `denied` で失敗した場合は、Actions の画面で「Re-run failed jobs」を押してください。初回はそれで直りました。理由は不明です。

リリースを作り直さずに配布だけやり直す場合は、最新リリースのタグを指定して実行します。

```sh
gh workflow run package.yml -f tag="$(gh release view --json tagName -q .tagName)"
gh workflow run build.yml -f tag="$(gh release view --json tagName -q .tagName)"
```

どのタグを指定しても、`latest` はその版に付け替わります。前の版のタグを指定すると、前の版が `latest` になります。
ここの例は、17.0 に改訂するまで `v0.0.0.09` でした。そのとおりに動かすと、いちばん小さい数字に戻ります。
`build.yml` は、v2687.1.1.1 以前のタグでは動きません。組み立てる元が、そのタグに入っていないためです。館内のコンテナも、そのタグでは作らずに飛ばします。

### 館内のコンテナ

```sh
docker run --rm --pull always -p 127.0.0.1:8080:80 ghcr.io/106aleph/ai-slop:hall
```

<http://localhost:8080/> に館内案内が出れば成功です。ふつうのマシン（amd64）と、Apple の Mac や Raspberry Pi（arm64）で動きます。
街や水族館のように GitHub を読みに行く部屋と、麻雀の強い相手は、手元で開いてもネットにつながっていないと動きません。
手元で組み立てるなら、`docker build -f hall/Dockerfile -t hall .` です。`bash hall/check.sh hall` で、全部のページが届くか確かめられます。

### リリースに付くファイル

- 別館の道具: `slopzip-linux-x64.tar.gz` のような名前です。`linux-x64`、`linux-arm64`、`macos-arm64`、`windows-x64` のうち、動くものだけを付けます
- どのマシンでも動くもの: `slopirc.tar.gz`、`slopreversi.tar.gz`（どちらも Java がいります）、`slopsheet.tar.gz`、`slop-vscode.vsix`
- 本館の部屋: `room-game.tar.gz` のような名前です。開き方は、中の `README.md` にあります
- `SHA256SUMS`: 壊れずに届いたか確かめるためのものです。`sha256sum -c --ignore-missing SHA256SUMS` で確かめます

Mac で「開発元を確認できない」と止められたら、`xattr -d com.apple.quarantine ファイル` で外せます。署名はしていません。する理由がないためです。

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

## 11. デプロイ手順（公開ページ）

GitHub Pages は、`main` の `docs/` をそのまま公開します。ビルドはしてくれません。
そのため、作り直した `docs/` も一緒にコミットします。忘れると、CI の Web が落ちて教えてくれます。

1. `apps/web/` のソースを直す
2. 作り直す

   ```sh
   cd apps
   npm ci
   npm run build
   ```

3. 型とテストを通す

   ```sh
   npm run check
   npm test
   ```

4. リポジトリのいちばん上に戻って `npm test` を通し、`docs/` もコミットする
5. PR を出して `main` にマージする
6. Actions の「pages build and deployment」が成功するのを待ち、ページを開いて確かめる

公開まで数分、キャッシュが切れるまで 10 分ほどかかることがあります。
「pages build and deployment」が取り消されていても、慌てなくて大丈夫です。続けてマージすると、古いほうは止まり、新しいほうがまとめて公開します。

### 直すところと、作り直し方

`docs/` には、手で直してよいものと、直しても上書きされるものが混ざっています。見た目では区別できません。

| 公開されるもの | 直すところ | 作り直すコマンド |
|---|---|---|
| 下に書いていない `docs/*.html` | `apps/web/` | `cd apps && npm run build` |
| `docs/admin.html` | `admin/index.html`、`admin/replica.html` | `node scripts/public-panel.mjs` |
| `docs/reserve.html`、`docs/ci.html` | そのファイル | 上の帯だけ `npm run build` が入れる |
| `docs/annex/slopsheet.html` | `projects/slopsheet/` | `apps/web/annex/live/build.sh` |
| `docs/licenses/index.html` | `apps/web/licenses/`、`apps/web/shared/licenses.ts` | `cd apps && npm run build` |
| `docs/slop-marker.zip` | `apps/extension/` | `cd apps && npm run build` |
| `docs/sw.js`、`docs/miai/worker.js` | `apps/web/offline/`、`apps/web/mahjong/miai/` | `cd apps && npm run build` |
| `docs/ci.svg` | `docs/ci.dot` | `scripts/ci-figure.mjs` の先頭に書いてある |
| `docs/deps.svg` | コードそのもの | `node scripts/deps.mjs` のあと、`scripts/ci-figure.mjs` に `deps` を付ける |

### ページを増やすとき

`apps/web/名前/index.html` を置くと、`npm run build` が `docs/名前.html` を作ります。作っただけでは、誰もたどり着けません。

- [ ] `apps/web/shared/rooms.ts` に階を足す（入口、上の帯、wiki の館内案内に出る）
- [ ] この文書の 0 章の表、`AGENTS.md`、`docs/DETAILED_DESIGN.md` に足す（忘れるとテストが落ちる）
- [ ] `docs/ci.dot` に箱を足して、図を作り直す

### 一度開いた人の手元

どのページも、一度開くと Service Worker が残りのページまで手元に置きます。つながらないときのためです。
つながっているときは先に新しいほうを取りに行くので、古いページが残り続けることはありません。ただし、6 秒待っても届かないときは、手元の古いほうを出します。

## 12. デプロイ手順（GitHub の wiki）

`wiki/` を直して `main` に入れると、`wiki.yml` が GitHub の wiki に写します。

1. `wiki/` の文書を直す。部屋の一覧は自動で入るので、書かない
2. 写る前の形を、手元で確かめる

   ```sh
   node scripts/wiki.mjs /tmp/ai-slop-wiki
   ```

3. PR を出して `main` にマージする
4. Actions の「Wiki」が成功したら、[wiki](https://github.com/106aleph/ai-slop/wiki) を開いて確かめる

- wiki の画面では直さないでください。次に写すとき、同じ名前のページは `wiki/` の中身に戻ります
- `wiki/` からファイルを消しても、wiki のページは残ります。消すときは、wiki の画面でも消してください
- 最初の 1 ページだけは、GitHub の画面で作ります。ここではもう作ってあるので、フォークした人だけの作業です

写すだけやり直す場合は、次のとおりです。

```sh
gh workflow run wiki.yml
```

## 13. デプロイ手順（画面と台帳）

手元のマシンに、画面を全部建てます。必要なのは Docker です。

```sh
bash admin/open.sh        # 全部開く
bash admin/open.sh down   # 全部閉じる（データは残る）
```

| 画面 | URL | ログイン |
|---|---|---|
| Kubernetes | <http://localhost:14466> | いりません |
| いい感じの監視（Grafana） | <http://localhost:13000/d/iikanji> | 見るだけなら、いりません |
| 無駄行台帳 | <http://localhost:18000> | `slop` / `slop` |
| PostgreSQL（Adminer） | <http://localhost:18081/?pgsql=slop-db&username=slop&db=slop> | パスワードは `slop` |
| Prometheus | <http://localhost:19090> | いりません |
| RabbitMQ | <http://localhost:15672> | `slop` / `slop` |
| SeaweedFS | <http://localhost:19001> | いりません |
| メール | <http://localhost:18025> | いりません |
| OpenTofu | `admin/infra.html` | `tofu apply` したあとに `open.sh` を動かすと、できる |

Kubernetes だけ建たない環境でも、ほかの画面は開きます。終了コードで見分けられます。

| 終了コード | 意味 |
|---:|---|
| 0 | 全部開いた |
| 3 | Kubernetes だけ建たなかった |
| 4 | Kubernetes は建ったが、スロップを分散できなかった |
| それ以外 | 開けなかった |

台帳だけでよければ、次で足ります。

```sh
docker compose up -d --build --wait slop-ledger
```

監視盤のスイッチを本物にする場合は、別に動かします。18888 番が使われていたら、`SLOP_PANEL_PORT` で変えられます。

```sh
node admin/server.mjs
```

**どの画面も、外には公開しないでください。** パスワードが簡単で、監視盤のスイッチは Docker を動かせます。ここも冗談ではありません。

## 14. `main` ではないブランチに置いているもの

`main` に入れると重くなるものと、CI が書くものは、別のブランチに置いています。公開ページや README は、ここを直接読みに来ます。

| ブランチ | 中身 | 置く人 | 使う人 |
|---|---|---|---|
| `stats` | README の行数グラフ | `lines.yml`（`main` に入るたび） | README |
| `ci-failures` | CI が落ちた理由のデータベース | `failures.yml`（CI が落ちるか止まったときと、1 日 1 回） | CI 落下記録 |
| `models` | 麻雀の AI「Miai」の重みと許諾文 | 人の手 | 3D麻雀 |

- `stats` と `ci-failures` は、毎回 1 コミットで上書きされます。手で直しても、次の実行で消えます
- どれも `main` には混ぜないでください
- `models` のファイルを、同じ名前のまま入れ替えないでください。ページは中身を確かめてから使うので、合わなくなると、Miai が来なくなります。新しい重みは別の名前で足し、`apps/web/mahjong/miai/client.ts` の名前とハッシュを一緒に直します
- `models` の許諾文と作者名は消さないでください

作り直すだけなら、次のとおりです。

```sh
gh workflow run lines.yml
gh workflow run failures.yml
```

## 15. ロールバック手順

### API

戻したいコミットを `git revert` して、`main` に入れます。数分で元に戻ります。

### 公開ページ

戻したいコミットを `git revert` します。`docs/` の生成物がぶつかったら、手で直さずに、`cd apps && npm run build` で作り直してください。
マージしたあとは、11 章と同じように待ちます。

### wiki

`wiki/` を `git revert` して `main` に入れると、写し直されます。足したページは残るので、画面で消してください。

### `main` ではないブランチ

`stats` と `ci-failures` は履歴を持たないので、戻せません。`stats` は `main` から作り直せます。`ci-failures` は、GitHub に残っている実行の分しか集め直せません。

### コンテナ

古いタグを指定して配布し直すと、`latest` もその版に戻ります。

```sh
gh workflow run package.yml -f tag=v0.0.10
```

v0.0.0.09 から v0.0.10 に戻す場合、数字は上がります。混乱しますが、正常です。使うだけなら、戻さなくても `ghcr.io/106aleph/ai-slop:v0.0.10` のように版を指定できます。館内のコンテナも、`hall-タグ名` で版を指定できます。
リリースに付いたファイルは、リリースごとに別々なので、戻すものはありません。前のリリースから取ってください。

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

## 16. 監視

- 監視対象: 「いい感じ」の残り時間
- 監視盤: `node admin/server.mjs` を動かして、表示された URL を開く（URL は人に教えないでください）
- アラート: 鳴りません
- ダッシュボード: `bash admin/open.sh` のあと、<http://localhost:13000/d/iikanji>
- ログ: <http://localhost:14466> から Job を選ぶ
- 人間の目視: GitHub で見えるところは、しています。本番環境（3 章）は、まだ見ていません。記録したのは 2 か所です（スロップの街と README、皇紀 2687-01-01）。残りの[予約](https://106aleph.github.io/ai-slop/reserve.html)は受け付けています

## 17. インシデント対応

| 事象 | 対応 |
|---|---|
| CI が落ちた | ログを見て直す |
| CI が落ちていないのに落ちたと言われた | もう一度確認する |
| Docker ビルドが遅い | 待つ |
| 文量が足りないと言われた | 付録を追加する |
| 整理されすぎていると言われた | 設計書を追加する |
| デプロイされていないことに気づいた | 5 分待つ。だめなら Actions を見る |
| `docs/ もコミットしてください` と出て、Web が落ちた | `cd apps && npm ci && npm run build` を動かして、変わった `docs/` もコミットする |
| 公開ページが古いまま | 「pages build and deployment」を見る。成功していたら 10 分待って、開き直す |
| `docs/deps.dot が古いです` と言われた | 足したファイルを `git add` してから `node scripts/deps.mjs` を動かし、`docs/deps.svg` も作り直す（11 章） |
| `wiki がまだありません` と言われた | フォークした先に wiki がない。画面で最初の 1 ページを作って、「Wiki」をやり直す |
| リリースにファイルが付いていない | Actions の「Build」を見る。落ちていたら「Re-run failed jobs」を押す。だめなら、タグを指定してやり直す（6 章） |
| 古い版が `latest` になった | 最新リリースのタグを指定して、配布し直す（6 章） |
| `port is already allocated` と言われた | 同じポートを使っているものを止める。ポートの一覧は 13 章 |
| `shallow clone では集計できません` と言われた | `git fetch --unshallow` してから、もう一度 `apply` する |
| `privileged` で断られ、Kubernetes が建たない | その環境では建ちません。ほかの画面はもう開いているので、そちらを使う |
| `failed to find cpuset cgroup` と言われ、Kubernetes が建たない | Docker が cgroup なしで動いています。cgroup を使える Docker でないと建ちません。ほかの画面は使えます |
| `failed to create network` と `operation not permitted` が出て、部品が動かない | カーネルに bridge がない環境です。監視盤のうち、言い訳だけは `cargo` があれば使えます |
| `apply` が途中で失敗した | 原因を直して、もう一度 `apply` する。建ったものはそのまま残る |
| デプロイされていることに気づいた | こちらも驚いています |

## 18. SLA（サービスレベルアグリーメント）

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

## 19. セキュリティ

- 秘密情報はデプロイしません（API もコンテナも、誰でも見られます）
- 秘密鍵はイメージに焼き込みません
- 手元の画面と `admin/server.mjs` は、外に公開しません（13 章）
- 認証情報はリポジトリに含めません。手元の画面の `slop` / `slop` は、隠すほどのものではないので書いてあります
- デプロイ手順書に秘密情報を書かないこと（この文書にはありません）

## 20. コスト

| 項目 | 費用 |
|---|---:|
| インフラ費用 | 0 円 |
| デプロイ費用 | 0 円 |
| 人件費 | 節約できています |
| 読んだ時間 | 返ってきません |

## 21. よくある質問

**Q. 結局どこにデプロイされるのですか？**
A. GitHub と GitHub Pages と wiki と ghcr.io と、Docker の中の Kubernetes です。何度でも同じことをお答えするつもりでしたが、答えが変わりました。

**Q. 本番環境はいつ作られますか？**
A. できています。予定にはありませんでした。

**Q. この手順書は必要ですか？**
A. 必要になってしまいました。

**Q. なぜ deploy.md を追加したのですか？**
A. AI SLOP だからです。

## 22. 用語集

- **デプロイ**: このリポジトリでは「push すること」とほぼ同じ意味です
- **本番環境**: 存在します。他人のサーバーに
- **IaC**: 不要なものを、再現性をもって不要にする技術
- **ロールバック**: 戻すこと。数字が上がることもあります
- **監視**: 見ること。見ていません
- **SLA**: 決めても守る対象がありません

## 23. 変更履歴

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
| 17.0 | 2687-01-01 | いちばん多いデプロイ先の手順が 1 行しかなかったため、4 章分を追加。元日に 3 回目の改訂 |
| 18.0 | 2687-01-01 | 組み立て済みのものも配ることになったため、6 章に追加。元日に 4 回目の改訂 |

## 24. まとめ

以上が `deploy.md` です。
デプロイ手順だけがあったところに、デプロイするものとデプロイ先があとから付いてきました。

手順書を先に書いておくと、いつか現実が追いつくことがあります。人間も、GitHub で見えるところまでは追いつきました。
何の教訓にもなりませんが、めでたしめでたし。

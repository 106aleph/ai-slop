# 認証

守るものがないので認証は不要ですが、不要だからこそ充実させました。

```sh
node auth/cli.mjs login aleph
node auth/cli.mjs verify 123456   # 画面に出た確認コード
node auth/cli.mjs whoami
node auth/cli.mjs can deploy
node auth/cli.mjs can delete
node auth/cli.mjs logout
```

## 認証の流れ

1. 名前を聞きます。信じます
2. 確認コードを、聞いた本人の画面に送ります
3. 本人が画面を見ながら入力します
4. 本人であることが、本人によって確認されました
5. Ed25519 で署名したトークンを発行します。15 分有効です

## 認証したあと、何が見えるのか

管理画面が見えます。`admin/index.html` をブラウザで開いてください。サーバーは要りません。
スイッチはどこにもつながっていないので、安心して操作できます。インストールもしたくない場合は、[公開版](https://106aleph.github.io/ai-slop/admin.html)があります。

本当に動かしたい場合は `node admin/server.mjs` を動かして、表示された URL を開いてください。
こちらのスイッチは本物で、Docker を動かします。URL は人に教えないでください。

本物の画面も開けます。Kubernetes、OpenTofu、Grafana など、9 つあります。監視盤からでも開けます。

```sh
bash admin/open.sh
bash admin/open.sh down
```

どれも `localhost` にだけ公開します。パスワードが簡単なので、外には出さないでください。

## 本物の部分

- 確認コードは RFC 6238 の TOTP です。3 回間違えるとやり直しです
- トークンは JWT（EdDSA）です。改ざん、期限切れ、`alg: none` は断ります
- 秘密鍵はログインのたびに作り、本人だけが読めるファイルに置きます

## 本物ではない部分

- 本人確認
- 守っているもの

## パスワードについて

聞きません。聞いても正しいか確認できず、預かる責任だけが増えるためです。
本物のパスワードを、どこにも入力しないでください。

## ほかの用途に使ってよいですか

いけません。二要素のうち二要素とも同じ画面にあります。

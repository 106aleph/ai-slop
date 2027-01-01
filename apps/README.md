# 本当に動くもの

npm の道具で作ったものを置いています。Node 22.18 以上が必要です。

```bash
cd apps
npm ci
npm test
```

一部の機能は、わざとスパゲティにしてあります。`行き先` という変数と、`web/shared/noodle.ts` の `鍋` が目印です。ほどいても動きますが、ほどかないでください。
直すときは、番号をたどってください。たどり終わったら、テストを動かしてください。

公開ページのソースは `web/` です。直したら `npm run build` を動かして、`docs/` もコミットしてください。

## 1 部屋だけ持って帰る

本館の部屋は、1 つずつ取り出せます。その部屋に要るものだけが入っていて、`npm ci` をしていなくても取り出せます。

```bash
node apps/web/takeout.ts         # 部屋の一覧
node apps/web/takeout.ts game    # いまいる場所に game/ を作る
```

続きは、できたフォルダの `README.md` にあります。全部の部屋が館の外で動くかは、`npm run takeout` で確かめます。

## MCP サーバー

AI が、スロップを読む、探す、自分の文章を診断する、消せるスロップを消す、直す前と後を比べる、年を皇紀に直す、の道具を使えるようになります。
読むだけなので、何も書き換えません。

Claude Code で使うには、リポジトリのいちばん上で次を動かします。

```bash
claude mcp add ai-slop -- node "$PWD/apps/mcp/server.ts"
```

ほかのアプリでは、設定ファイルに次のように書きます。

```json
{
  "mcpServers": {
    "ai-slop": { "command": "node", "args": ["/どこか/ai-slop/apps/mcp/server.ts"] }
  }
}
```

「ai-slop でいちばんスロップなファイルを探して」のように頼んでください。

## GraphQL の API

```bash
node apps/graphql/server.ts
```

表示された URL を開くと、ブラウザーで問い合わせを試せます。自分のマシンからしか使えません。

- `slops`、`slop`、`search`、`examine`、`kouki`: 読む、探す、診断する、皇紀に直す
- `ranking`: スロップ度の高い順に並べる
- `orderSlop`、`cancelOrder`: スロップを注文する、取り消す
- `delivery`: 注文したスロップが、1 つずつ届くのを見る

## 端末版

```bash
node apps/terminal/main.ts
```

端末の中で、スロップを選んで読めます。上下で選び、Enter で読み、`/` で探し、`s` でスロップ度の高い順に並べ、`q` で終わります。読んでいる途中でも `/` で探せて、`n` と `N` で次と前へ飛びます。

## スロップ語

```bash
node apps/language/main.ts ファイル.slop
```

日本語で書いたプログラムを動かします。書き方は <https://106aleph.github.io/ai-slop/language.html> の「書き方」にあります。

## ブラウザーの拡張機能

<https://106aleph.github.io/ai-slop/marker.html> で配っています。`npm run build` で `docs/slop-marker.zip` を作り直します。

## 言語サーバー

エディターで文章を書いていると、スロップに波線が付きます。「たぶん」「念のため」などは、その場で消せます。
目次には、見出しごとのスロップ度が出ます。
コードの中は指摘しません。標準入出力で話すので、LSP に対応したエディターなら使えます。

Neovim（0.11 以上）:

```lua
vim.lsp.config('ai_slop', { cmd = { 'node', '/どこか/ai-slop/apps/lsp/server.ts' }, filetypes = { 'markdown', 'text' } })
vim.lsp.enable('ai_slop')
```

Helix（`languages.toml`）:

```toml
[language-server.ai-slop]
command = "node"
args = ["/どこか/ai-slop/apps/lsp/server.ts"]

[[language]]
name = "markdown"
language-servers = ["ai-slop"]
```

VS Code には、[別に作った拡張機能](../projects/slop-vscode/README.md)があります。

## 寄せ書き

```bash
node apps/yosegaki/server.ts
```

表示された URL を、ブラウザーの窓を 2 つ開いて試してください。片方に書くと、もう片方に出ます。
止めても、`apps/yosegaki/saved.bin` に残ります。「元に戻す」は、自分が書いたことだけを戻します。「絵にして保存」で、色紙を 1 枚の絵にできます。

家のほかのマシンからも書けるようにするには、`HOST=0.0.0.0` を付けて動かします。ログインはないので、URL を知っている人は誰でも書けます。

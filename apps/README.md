# 本当に動くもの

npm の道具で作ったものを置いています。Node 22.18 以上が必要です。

```bash
cd apps
npm ci
npm test
```

公開ページのソースは `web/` です。直したら `npm run build` を動かして、`docs/` もコミットしてください。

## MCP サーバー

AI が、スロップを読む、探す、自分の文章を診断する、年を皇紀に直す、の道具を使えるようになります。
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
- `orderSlop`: スロップを注文する
- `delivery`: 注文したスロップが、1 つずつ届くのを見る

## 端末版

```bash
node apps/terminal/main.ts
```

端末の中で、スロップを選んで読めます。上下で選び、Enter で読み、`/` で探し、`q` で終わります。

## スロップ語

```bash
node apps/language/main.ts ファイル.slop
```

日本語で書いたプログラムを動かします。書き方は <https://106aleph.github.io/ai-slop/language.html> の「書き方」にあります。

## ブラウザーの拡張機能

<https://106aleph.github.io/ai-slop/marker.html> で配っています。`npm run build` で `docs/slop-marker.zip` を作り直します。

## 言語サーバー

エディターで文章を書いていると、スロップに波線が付きます。「たぶん」「念のため」などは、その場で消せます。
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

VS Code で使うには、別に拡張機能が必要です。まだありません。

## 寄せ書き

```bash
node apps/yosegaki/server.ts
```

表示された URL を、ブラウザーの窓を 2 つ開いて試してください。片方に書くと、もう片方に出ます。
止めても、`apps/yosegaki/saved.bin` に残ります。

家のほかのマシンからも書けるようにするには、`HOST=0.0.0.0` を付けて動かします。ログインはないので、URL を知っている人は誰でも書けます。

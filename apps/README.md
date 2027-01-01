# 本当に動くもの

npm の道具で作ったものを置いています。Node 22.18 以上が必要です。

```bash
cd apps
npm ci
npm test
```

公開ページのソースは `web/` です。直したら `npm run build` を動かして、`docs/` もコミットしてください。

## MCP サーバー

AI が、スロップを読む、探す、自分の文章を診断する、年を皇紀に直す、の 道具を使えるようになります。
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

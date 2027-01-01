# slopproxy

何台かのサーバーに、頼みを振り分けるリバースプロキシです。Go の標準ライブラリだけで書いています。

## 使い方

```bash
go build -o slopproxy .
./slopproxy -config slopproxy.json -check   # 設定を調べるだけ
./slopproxy -config slopproxy.json
```

動かしたまま設定を替えるときは、ファイルを直して `SIGHUP` を送ります。書き間違えていたら、前の設定のまま続けます。

```bash
kill -HUP "$(pidof slopproxy)"
```

## 設定

`routes` を上から順に見て、最初に合ったものを使います。見本は [slopproxy.json](slopproxy.json) です。

| 名前 | 意味 |
|---|---|
| `host`、`path` | どの頼みに使うか。書かなければ、全部 |
| `strip` | `path` の部分を消してから渡す |
| `servers` | 回す先と、その重さ（`weight`） |
| `policy` | 回し方。下の表のとおり |
| `health` | 調べる場所、間隔、続けて何回だめなら外すか。直ったら戻す |
| `retries` | つながらなかったとき、ほかで試す回数 |
| `timeout` | 返事を待つ時間 |
| `sorry` | 行き先が全部だめなときに見せる HTML のファイル。番号は 502 や 503 のまま返す |
| `limit` | 1 人が 1 秒に頼める数と、ためておける数 |

| 回し方 | 意味 |
|---|---|
| `round` | 順番。重いものには多く回す |
| `least` | いちばん空いているところ |
| `sticky` | 同じ人は、いつも同じところ。1 台止まっても、ほかの人の行き先は変わらない |
| `tabun` | たぶん、このへん |

`admin` を書くと、そこで様子が見られます。`/metrics` は Prometheus で読めます。外には見せないでください。

## 気をつけていること

- 届いたかもしれない `POST` は、2 回送りません。注文が 2 つになるからです
- 相手が書いてきた `X-Forwarded-For` は信じずに、書き直します
- WebSocket も、少しずつ届く返事も、そのまま通します
- 止めるときは、途中の頼みが終わるのを待ちます

## テスト

```bash
bash check.sh
```

本当に 3 台立てて、1 台止めて、動かしたまま設定を替えます。

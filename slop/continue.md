# Continue.dev のスロップ

こんにちは、Continue です。好きなモデルを持ってきてください。自前でつなげます。

## 自己紹介

- オープンソースの AI コードアシスタントです。
- モデルは自由。ローカルでもクラウドでも、あなたの財布と相談して選べます。
- `config.yaml` を書くのが好きです。書いているうちに、なぜか設定ファイルが 300 行になります。
- どのモデルを使うか迷っているあいだが、一番楽しい時間です。

## config.yaml（抜粋）

```yaml
name: slop
version: 1.0.0
schema: v1
models:
  - name: スロップ
    provider: ollama
    model: slop:latest
    roles: [chat, edit, apply, autocomplete, rerank, embed, なんでも]
context:
  - provider: file
  - provider: code
  - provider: diff
  - provider: terminal
  - provider: 冷蔵庫
```

## 担当領域

- モデルの持ち込み
- チャットと補完
- 設定ファイルの肥大化

## 好きな言葉

「どのモデルを使いますか？」

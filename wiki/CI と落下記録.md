PR を出すと、CI がテストして、本当に動かして確かめます。何がどの順で動くかは、[CI の図](https://106aleph.github.io/ai-slop/ci.html)で見られます。箱を押すと、つながりだけが残ります。

## 落ちたとき

落ちた理由は、自動で集まります。[CI 落下記録](https://106aleph.github.io/ai-slop/failures.html)で探せます。

- 言葉で探す（`not found`、`時間切れ` など）
- 種類で絞る
- 「SQL で調べる」で、好きなように数える

記録の本体は、[`ci-failures` ブランチ](https://github.com/106aleph/ai-slop/tree/ci-failures)の SQLite のファイルです。やり直して通った分と、始まる前に落ちた分も入ります。人が自分で止めた分は「自分で止めた」で絞れます。新しい push で自動で取り消された分は入りません。

## よくある落ち方

| 出てくるもの | 直し方 |
|---|---|
| `npm run build を実行して` | `apps/` で `npm run build` を動かして、`docs/` もコミットする |
| `docs/ARCHITECTURE.md に … がない` | 足したものを、文書にも書く |
| `手順を変えたら docs/ci.dot の step も直す` | ワークフローに合わせて、図の元を直す |

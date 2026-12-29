# 無駄行台帳

無駄に追加した約 9 万行を、[Django](https://www.djangoproject.com/) と PostgreSQL で管理します。

```sh
docker compose up -d --build --wait slop-ledger
```

<http://localhost:18000> を開いて、`slop` / `slop` でログインしてください。

- 検索、出どころでの絞り込み、内容の編集ができます
- 削除はできません。スロップは減らせないためです
- 「必要」にすることもできません。データベースの制約で断ります

## ファイルとの同期

編集した内容は、書き戻すまでファイルに反映されません。

```sh
docker compose exec slop-ledger python manage.py export_lines --check   # 違いを確認
docker compose exec -u "$(id -u)" slop-ledger python manage.py export_lines   # ファイルに書き戻す
docker compose exec slop-ledger python manage.py import_lines   # ファイルから取り込み直す
```

`git pull` などで、取り込んだあとにファイルのほうが変わっていた場合、`export_lines` は何も書かずに止まります。
新しい内容を古い台帳で上書きしないためです。`import_lines` で取り込み直してください。

取り込み直すと、書き戻していない編集は消えます。手元で眺めるための設定なので、外には公開しないでください。

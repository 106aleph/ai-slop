# インフラのコード化

不要なインフラを [OpenTofu](https://opentofu.org/) で管理します。Terraform でも動くはずですが、試していません。

```sh
tofu -chdir=infra init
tofu -chdir=infra plan      # 建てる前に、必要性を考え直す最後の機会
tofu -chdir=infra apply     # 全部建てる
tofu -chdir=infra destroy   # 全部消す（いい感じの歴史だけは残る）
```

必要なのは Docker と、MicroVM 用の `/dev/kvm` です。Kubernetes は、特権コンテナと cgroup を使えない環境では建ちません。
ないものは外せます。

```sh
tofu -chdir=infra apply -var 'components={microvm=false}'
tofu -chdir=infra apply -var 'components={microvm=false,cluster=false}'
```

## 管理しているもの

- **db**: 「いい感じ」を管理する PostgreSQL
- **cluster**: Docker の中の Kubernetes
- **microvm**: スロップを出したら消える VM。管理台帳にだけ残ります

ファイルが変わったものだけ、次の `apply` で建て直します。

## 管理していないもの

- API と ghcr.io のコンテナ（`deploy.md` をご覧ください）
- このリポジトリの方向性

状態ファイル（`terraform.tfstate`）は手元に置きます。チームで共有する仕組みはありません。チームがないためです。

# 不要なインフラを、宣言的に管理する。
# プロバイダーは使いません。管理するほどのものがないためです。

terraform {
  required_version = ">= 1.6"
}

locals {
  root = abspath("${path.module}/..")

  # 中身が変わったものだけ建て直すための指紋
  fingerprint = {
    for name, patterns in {
      db      = ["compose.yaml", "junk/iikanji/schema.sql"]
      cluster = ["Dockerfile", "package.json", "k8s/*", "junk/**", "slop/*", "scripts/*"]
      microvm = ["microvm/*", "junk/slop.sh"]
      } : name => sha256(join("\n", [
        for file in sort(setunion([for pattern in patterns : fileset(local.root, pattern)]...)) :
        "${file} ${filesha256("${local.root}/${file}")}"
        if !strcontains(file, "/target/") && !endswith(file, ".db")
    ]))
  }
}

# 「いい感じ」を管理する PostgreSQL
resource "terraform_data" "db" {
  count = var.components.db ? 1 : 0

  input            = { root = local.root }
  triggers_replace = [local.fingerprint.db]

  provisioner "local-exec" {
    working_dir = self.input.root
    command     = <<-EOT
      docker compose up -d --wait slop-db &&
      docker compose exec -T slop-db psql -q -U slop -v ON_ERROR_STOP=1 < junk/iikanji/schema.sql
    EOT
  }

  # データは残す。いい感じだった歴史まで消すのは忍びない
  provisioner "local-exec" {
    when        = destroy
    working_dir = self.input.root
    command     = "docker compose rm -sf slop-db"
  }
}

# Docker の中の Kubernetes
resource "terraform_data" "cluster" {
  count = var.components.cluster ? 1 : 0

  input            = { root = local.root }
  triggers_replace = [local.fingerprint.cluster]

  provisioner "local-exec" {
    working_dir = self.input.root
    command     = "bash k8s/run.sh"
  }

  provisioner "local-exec" {
    when        = destroy
    working_dir = self.input.root
    command     = "bash k8s/run.sh down"
  }
}

# スロップを出したら自分で電源を切る VM。
# 管理下に入った時点で、もう存在しない。
resource "terraform_data" "microvm" {
  count = var.components.microvm ? 1 : 0

  input            = { root = local.root, slops = var.slops }
  triggers_replace = [local.fingerprint.microvm, var.slops]

  provisioner "local-exec" {
    working_dir = self.input.root
    command     = "bash microvm/run.sh ${self.input.slops}"
  }

  provisioner "local-exec" {
    when    = destroy
    command = "echo 'この VM は、もういません'"
  }
}

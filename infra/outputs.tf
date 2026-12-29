output "components" {
  description = "建っているもの"
  value = {
    db      = var.components.db ? "127.0.0.1:15432" : "ありません"
    cluster = var.components.cluster ? "コンテナの中" : "ありません"
    microvm = var.components.microvm ? "建てましたが、もうありません" : "ありません"
  }
}

output "necessity" {
  description = "必要性"
  value       = 0
}

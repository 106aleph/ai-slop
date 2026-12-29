# plan だけで確認する試験。何も建ちません。

run "全部建てても必要性はゼロ" {
  command = plan

  assert {
    condition     = length(terraform_data.db) + length(terraform_data.cluster) + length(terraform_data.microvm) == 3
    error_message = "3 つとも建つはずです"
  }

  assert {
    condition     = output.necessity == 0
    error_message = "必要になってしまいました"
  }
}

run "何も建てないこともできる" {
  command = plan

  variables {
    components = { db = false, cluster = false, microvm = false }
  }

  assert {
    condition     = length(terraform_data.db) + length(terraform_data.cluster) + length(terraform_data.microvm) == 0
    error_message = "何も建たないはずです"
  }
}

run "半分のスロップは断る" {
  command = plan

  variables {
    slops = 1.5
  }

  expect_failures = [var.slops]
}

run "いい感じではない構成は断る" {
  command = plan

  variables {
    iikanji = false
  }

  expect_failures = [var.iikanji]
}

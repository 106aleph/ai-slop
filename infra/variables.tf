variable "components" {
  description = "建てるもの。全部不要ですが、選べます。"
  type = object({
    db      = optional(bool, true)
    cluster = optional(bool, true)
    microvm = optional(bool, true)
  })
  default = {}
}

variable "slops" {
  description = "MicroVM が生涯に出力するスロップの回数。"
  type        = number
  default     = 3

  validation {
    condition     = var.slops >= 0 && floor(var.slops) == var.slops
    error_message = "スロップの回数は 0 以上の整数で指定してください。半分のスロップは扱っていません。"
  }
}

variable "iikanji" {
  description = "いい感じかどうか。"
  type        = bool
  default     = true

  validation {
    condition     = var.iikanji
    error_message = "いい感じではない構成は受け付けていません。いい感じにしてから出直してください。"
  }
}

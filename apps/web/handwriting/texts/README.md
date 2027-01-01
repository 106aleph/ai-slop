# 筆跡鑑定の文

筆跡鑑定のモデルが学習して、問題にも出す文です。どれも、その AI が本当に書いた文です。1 行が 1 文で、`# ` の行が、その下の文の出どころと、元のリポジトリのライセンスです。

`slop/` の自己紹介は使いません。あれは、まとめて 1 つの AI に書かせたネタです。

| ファイル | 書いたもの | 集め方 |
|---|---|---|
| `claude.txt` | Claude Code が出した PR の説明 | AIDev |
| `codex.txt` | Codex が出した PR の説明 | AIDev |
| `copilot.txt` | GitHub Copilot が出した PR の説明 | AIDev |
| `gemini.txt` | Gemini Code Assist が書いた PR のレビュー | AIDev |
| `qwen.txt` | Qwen3.5 9B（Q4_K_M）が書いた PR の説明とレビュー | 手元で動かして書かせた |

## AIDev から選んだ文

[AIDev](https://huggingface.co/datasets/hao-li/AIDev) は、AI が GitHub に出した PR を集めた研究用のデータです（Hao Li、Haoxiang Zhang、Ahmed E. Hassan、[論文](https://arxiv.org/abs/2507.15003)、CC BY 4.0）。元の文のライセンスは、それぞれのリポジトリのままです。

- MIT、Apache-2.0、BSD、CC0、CC BY、Unlicense のリポジトリに出た PR だけを使う
- 日本語の文だけを、1 つの PR から 4 文まで、1 つのリポジトリから 4 文まで、くじで選ぶ
- Gemini は合う PR が少ないので、全部使う
- 見出し、表、コード、リンク、名指しのある文は使わない、`.github/workflows/policy.yml` で書かないと決めた名前が入る文と出どころは使わない。記号（`` ` `` と `*`）は外す
- PR の説明に引用された、人間の頼みごとは使わない。「ください」のある文も、見分けられないので使わない（Gemini のレビューは別）
- 2 つ以上の PR に同じ文があれば、人間が作ったひな形とみなして使わない

PR を出した人が、あとから文を直しているかもしれません。そこまでは分かりません。

## Qwen の文

AIDev に Qwen の PR はないので、公開されている重み（Apache-2.0）を動かして書かせました。見せたのは、次の PR の差分の一部です。「この変更の PR に付ける説明文を、日本語で書いてください。」と「この変更をレビューして、コメントを日本語で書いてください。」を、交互に頼みました。答えは選び直していません。

- <https://github.com/openclaw/openclaw/pull/9026>（MIT）
- <https://github.com/dotnet/runtime/pull/125795>（MIT）
- <https://github.com/iota-uz/iota-sdk/pull/593>（Apache-2.0）
- <https://github.com/Musheer360/SwiftSlate/pull/7>（MIT）
- <https://github.com/microsoft/typespec/pull/8770>（MIT）
- <https://github.com/rustfs/rustfs/pull/1061>（Apache-2.0）
- <https://github.com/hyperlight-dev/hyperlight/pull/823>（Apache-2.0）
- <https://github.com/openshift/release/pull/76132>（Apache-2.0）
- <https://github.com/dotnet/efcore/pull/37999>（MIT）
- <https://github.com/github/gh-aw/pull/20708>（MIT）

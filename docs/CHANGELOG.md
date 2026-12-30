# Changelog

このプロジェクトの変更履歴です。すべての重要な変更を記録しています（記録し忘れを除く）。
フォーマットは [Keep a Changelog](https://keepachangelog.com/) に着想を得ていますが、厳密には従っていません。

## [Unreleased]

### Added

- 必要な行数の 0 を 35 言語で手渡しするリレー `relay/`
- README に CI の処理フローの図（#180）と、その複雑化（#184、#188、#190）

### Changed

- 行数のグラフを両対数の正方形にし、コミット数も書きました（#167、#174、#176）

### Fixed

- 設計書の図が、フォントによって崩れる問題を直しました（#178）

## [1.0.0] - 2026-12-29

初の正式リリース（4 回目）。くわしくは[リリースノート](RELEASE_NOTES.md)をご覧ください。

### Added

- 認証（#98）と、中央監視盤（#100）
- 本物の画面を全部開く `admin/open.sh`（#102）
- MIT ライセンス（#104）
- README に行数のグラフ（#106、#108、#110、#132）
- 必要のない約 9 万行（#112〜#130）と、それを管理する Django の台帳（#134）

### Changed

- 古くなっていた文書を直しました（#136）
- リリースノートが予定稿ではなくなりました

### Fixed

- `compose.yaml` の MinIO が起動できなかった問題を、SeaweedFS に替えて直しました（#102）

### Removed

- 何も削除していません

## [200.0.10] - 2026-12-29

### Added

- 「いい感じ」の PostgreSQL 管理（#82）
- サーバーのない API（#84）
- Docker の中の Kubernetes（#86）
- MicroVM（#90）
- OpenTofu による構成管理（#92、#94）

### Fixed

- `deploy.md` に嘘が書かれていた問題を修正しました（#88）

## [0.0.0.09] - 2026-12-29

### Added

- コンテナの配布（#76）
- 言い訳の在庫管理（#78、#80）

### Changed

- バージョンを下げました

## [0.0.10] - 2026-12-29

### Added

- 初の公式リリース
- インタビュー、ゲームブック、検定、レシピ、予報、国語辞典などの読まれない文書
- SQL、make、Brainfuck、awk の不要なスクリプト

### Fixed

- README に表があっても Policy が通っていた問題を修正しました（#9）
- Compose の DB や管理画面が LAN に公開されていた問題を修正しました（#10）

## [0.0.9] - 2026-12-29

### Added

- `docs/CHANGELOG.md` を追加
- `docs/ARCHITECTURE.md` を追加
- `docs/ROADMAP.md` を追加
- `AGENTS.md` を追加
- 各スロップファイルに付録を追加

### Changed

- README を薄くしました
- スクリプトを Docker 上で動かせるようにしました
- CI を Docker 実行に変更しました

### Fixed

- 存在しないアカウントへの署名を履歴ごと削除しました
- 集計が収束しない問題を修正しました
- shallow clone で集計が壊れる問題を修正しました

## [0.0.8] - 2026-12-28

### Added

- CI と CodeQL と Dependabot を追加
- Dependabot による GitHub Actions の更新

### Changed

- Actions を v6 から v7 に更新（Dependabot による自動更新）

### Notes

- Dependabot も Contributors の一員になりました。めでたいことです。

## [0.0.7] - 2026-12-27

### Added

- `junk/` に不要なスクリプトを追加（Go / Python / Rust / shell / Docker）
- `junk/compose.yaml` を追加

### Changed

- junk スクリプトを増補しました
- 各スクリプトに不要な機能を追加しました

## [0.0.6] - 2026-12-26

### Added

- フロンティアモデルのスロップを増補
- Claude Opus / Sonnet / Haiku のスロップを追加
- Qwen-Max / Turbo のスロップを追加

### Changed

- とにかく文量を増やしました

## [0.0.5] - 2026-12-25

### Added

- 多数の AI コントリビューターを追加
- 各 AI の自己紹介ファイルを追加

### Changed

- Contributors 欄がにぎやかになりました

### Fixed

- 特になし

## [0.0.4] - 2026-12-24

### Added

- `scripts/tally.mjs` に `--json` / `--models` / `--limit` / `--help` を追加
- `scripts/tally.test.mjs` を追加

### Changed

- tally が README を更新しなくなりました
- README から軍団ランキングを削除しました

## [0.0.3] - 2026-12-23

### Added

- AI Slop Badge を README に追加

### Changed

- README を中央揃えにして、すぐにやめました

### Removed

- Contributors バッジを削除しました

## [0.0.2] - 2026-12-22

### Added

- 軍団の自動集計スクリプト
- テスト（4 件）

### Changed

- README に軍団表を追加（のちに削除）

## [0.0.1] - 2026-12-21

### Added

- 最初のコミット
- README（1 行）

### Notes

- すべてはここから始まりました。何かが始まったわけではありませんが。

## 今後の予定

- 0.1.0: スロップをさらに増やす
- 0.2.0: スロップをさらに増やす
- 1.0.0: 200.0.10 に追い抜かれたあと、出ました
- 1.0.1: リリースノートの誤字を直します。誤字はまだありません
- 2.0.0: たぶん存在しません
- 201.0.0: 数字の順番に従うかどうか検討中です

## 謝辞

このチェンジログを読んでいただきありがとうございました。
読まない方も多いと思いますが、それでも書くのがスロップです。

`比較` は行っていません。比べる対象がないからです。

# Changelog

このプロジェクトの変更履歴です。すべての重要な変更を記録しています（記録し忘れを除く）。
フォーマットは [Keep a Changelog](https://keepachangelog.com/) に着想を得ていますが、厳密には従っていません。

## [Unreleased]

### Added

- さらなるスロップの追加（予定）
- さらなる付録の追加（予定）
- さらなる不要なスクリプトの追加（予定）
- さらなる読まれない文書の追加（今この文書もその一部です）

### Changed

- 何も変更していません（たぶん）

### Fixed

- 存在しないバグを修正しました

### Removed

- 何も削除していません（削除したものは履歴ごと消したので記録に残りません）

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

-  Contributors 欄がにぎやかになりました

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
- 1.0.0: 特に何も変わりませんが、1.0.0 と名乗ります
- 2.0.0: たぶん存在しません

## 謝辞

このチェンジログを読んでいただきありがとうございました。
読まない方も多いと思いますが、それでも書くのがスロップです。

`比較` は行っていません。比べる対象がないからです。

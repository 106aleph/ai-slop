# 不要な Makefile。`make -C junk` で動きます。
# 依存関係だけは立派ですが、何も作りません。

.PHONY: all plan review approve build clean

all: build
	@echo "完成しました。成果物はありません。"

plan:
	@echo "計画: 何も作らない"

review: plan
	@echo "レビュー: 計画どおり、何も見当たりません"

approve: review
	@echo "承認: 読んでいませんが、よいと思います"

build: approve
	@echo "ビルド: 何もない状態から、何もない状態を生成しました"

clean:
	@echo "掃除: 最初からきれいでした"

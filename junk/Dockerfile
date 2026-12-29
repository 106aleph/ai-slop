# syntax=docker/dockerfile:1
# 不要な Dockerfile。`docker build -t slop junk && docker run --rm slop` で動きます。

FROM alpine:3.25 AS builder

WORKDIR /build
RUN apk add --no-cache bash
COPY slop.sh ./slop.sh
RUN chmod +x slop.sh && ./slop.sh -n 1 -w "ビルド確認" > /dev/null

FROM alpine:3.25

LABEL org.opencontainers.image.title="ai-slop-junk" \
      org.opencontainers.image.description="不要なスロップを表示するだけのコンテナ" \
      org.opencontainers.image.licenses="MIT"

RUN apk add --no-cache bash \
    && adduser -D -H slop

COPY --from=builder --chmod=755 /build/slop.sh /usr/local/bin/slop.sh

USER slop

ENTRYPOINT ["/usr/local/bin/slop.sh"]
CMD ["-n", "3", "-w", "スロップ"]

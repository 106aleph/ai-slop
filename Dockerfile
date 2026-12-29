# syntax=docker/dockerfile:1

# Go のビルド環境（不要なスクリプトをビルドするためだけに存在します）
FROM golang:1.27-alpine AS go-build
WORKDIR /src
COPY junk/slop.go ./slop.go
RUN CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o /usr/local/bin/slop-go slop.go

# Rust のビルド環境（不要なスクリプトをビルドするためだけに存在します）
FROM rust:1.100-alpine AS rust-build
WORKDIR /src
COPY junk/slop.rs ./slop.rs
RUN rustc --edition 2021 -C opt-level=2 -C strip=symbols slop.rs -o /usr/local/bin/slop-rust

# 言い訳のビルド環境（SQLite ごとビルドします。言い訳のために）
FROM rust:1.100-alpine AS excuses-build
WORKDIR /src
RUN apk add --no-cache musl-dev
COPY junk/excuses ./
RUN cargo test --release --locked && cargo build --release --locked

# 実行環境
FROM node:26-alpine AS runtime

RUN apk add --no-cache bash git make python3 sqlite \
    && git config --system --add safe.directory /app

WORKDIR /app

COPY . .

COPY --from=go-build /usr/local/bin/slop-go /usr/local/bin/slop-go
COPY --from=rust-build /usr/local/bin/slop-rust /usr/local/bin/slop-rust
COPY --from=excuses-build /src/target/release/excuses /usr/local/bin/excuses

CMD ["npm", "test"]

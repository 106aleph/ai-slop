# syntax=docker/dockerfile:1
# スロップを 3 回出力するためだけに、VM を 1 台立てるイメージ。
# `bash microvm/run.sh` で動きます。

# VM の中身（ゲスト）
FROM alpine:3.22 AS guest
RUN apk add --no-cache bash
COPY --chmod=755 junk/slop.sh /usr/local/bin/slop.sh
COPY --chmod=755 microvm/init /init

# カーネルと initramfs を用意する
FROM alpine:3.22 AS build
RUN apk add --no-cache cpio linux-virt python3 zstd
ADD --checksum=sha256:400ed33374acad0ab938d0462bfcc4b86a972ea0ae36c8caaab2cf9dc9df5d4a \
    https://github.com/firecracker-microvm/firecracker/releases/download/v1.19.0/firecracker-v1.19.0-x86_64.tgz /tmp/firecracker.tgz
RUN tar -xzf /tmp/firecracker.tgz -C /tmp \
    && install -m 755 /tmp/release-v1.19.0-x86_64/firecracker-v1.19.0-x86_64 /usr/local/bin/firecracker
COPY microvm/extract-vmlinux.py /tmp/
RUN python3 /tmp/extract-vmlinux.py /boot/vmlinuz-virt /vmlinux
COPY --from=guest / /guest
RUN cd /guest && find . | cpio --quiet -o -H newc | gzip -9 > /initramfs.gz

# VM を立てるコンテナ
FROM alpine:3.22
COPY --from=build /usr/local/bin/firecracker /usr/local/bin/firecracker
COPY --from=build /vmlinux /initramfs.gz /vm/
COPY --chmod=755 microvm/boot.sh /usr/local/bin/boot.sh
ENTRYPOINT ["boot.sh"]
CMD ["3"]

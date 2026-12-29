# 不要な Dockerfile。`docker build -t slop junk && docker run --rm slop` で動きます。
FROM alpine:3.20

COPY slop.sh /usr/local/bin/slop.sh
RUN chmod +x /usr/local/bin/slop.sh

ENTRYPOINT ["/usr/local/bin/slop.sh"]

# 本館と別館のページを丸ごと入れた、館内のコンテナ。リポジトリのいちばん上で組み立てる:
#   docker build -f hall/Dockerfile -t hall .
#   docker run --rm -p 127.0.0.1:8080:80 hall    → http://localhost:8080/
FROM nginx:1.31-alpine
LABEL org.opencontainers.image.licenses="MIT"
COPY hall/hall.conf /etc/nginx/conf.d/default.conf
COPY LICENSE docs/*.html docs/*.js docs/*.svg docs/*.png docs/*.webmanifest docs/*.zip /usr/share/nginx/html/
COPY docs/annex /usr/share/nginx/html/annex
COPY docs/band /usr/share/nginx/html/band
COPY docs/licenses /usr/share/nginx/html/licenses
COPY docs/miai /usr/share/nginx/html/miai

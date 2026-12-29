FROM node:22-alpine

RUN apk add --no-cache bash git python3 \
    && git config --system --add safe.directory /app

WORKDIR /app

COPY package.json ./
COPY scripts ./scripts
COPY slop ./slop
COPY junk ./junk

CMD ["npm", "test"]

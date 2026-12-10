# Portal Smart — imagem de produção
FROM node:22-alpine

ENV NODE_ENV=production \
    DATA_DIR=/data \
    PORTA=3000 \
    NODE_OPTIONS=--disable-warning=ExperimentalWarning \
    TZ=America/Sao_Paulo

WORKDIR /app

# ping (ICMP sem privilégio de root — o Docker libera via net.ipv4.ping_group_range)
RUN apk add --no-cache iputils

# dependências primeiro (aproveita cache de camadas)
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund && npm cache clean --force

COPY src ./src
COPY public ./public

# roda sem root; /data é o único lugar gravável (volume)
RUN mkdir -p /data && chown node:node /data
USER node

EXPOSE 3000
VOLUME ["/data"]

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD wget -q -O /dev/null http://127.0.0.1:3000/api/saude || exit 1

CMD ["node", "src/server.js"]

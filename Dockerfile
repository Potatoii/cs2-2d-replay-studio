# syntax=docker/dockerfile:1

FROM node:22-bookworm-slim AS builder
WORKDIR /app

# 分别安装依赖以充分利用构建缓存
COPY server/package*.json ./server/
COPY client/package*.json ./client/
RUN npm --prefix server ci && npm --prefix client ci

# 拷贝源码并编译前后端
COPY server ./server
COPY client ./client
RUN npm --prefix server run build && npm --prefix client run build

# ============================================================
# Production Runtime Image (Debian glibc for @laihoe/demoparser2)
# ============================================================
FROM node:22-bookworm-slim AS runner
WORKDIR /app

RUN apt-get update \
  && apt-get install -y --no-install-recommends curl ca-certificates tzdata \
  && rm -rf /var/lib/apt/lists/*

ENV NODE_ENV=production \
    PORT=3001 \
    TZ=Asia/Shanghai \
    RAYON_NUM_THREADS=2

COPY server/package*.json ./server/
RUN npm --prefix server ci --omit=dev && npm cache clean --force

COPY --from=builder /app/server/dist ./server/dist
COPY --from=builder /app/client/dist ./client/dist

RUN mkdir -p /app/data/uploads /app/data/avatars /app/data/exports /app/data/radars /app/data/replays

VOLUME ["/app/data"]
EXPOSE 3001

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD curl -fsS http://127.0.0.1:3001/api/health || exit 1

CMD ["node", "server/dist/index.js"]

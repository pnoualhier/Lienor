# Stage 1: Build React + TypeScript + Vite PWA using Bun (matches bun.lock)
FROM oven/bun:1.4.5-slim AS builder

WORKDIR /app

ARG VITE_API_BASE_URL=""
ARG VITE_MATRIX_BASE_URL=""
ARG VITE_APP_NAME="Lienor"

ENV VITE_API_BASE_URL=${VITE_API_BASE_URL} \
    VITE_MATRIX_BASE_URL=${VITE_MATRIX_BASE_URL} \
    VITE_APP_NAME=${VITE_APP_NAME}

COPY package.json bun.lock ./
RUN bun install --frozen-lockfile

COPY index.html tsconfig.json vite.config.ts ./
COPY public ./public
COPY src ./src

RUN bun run build

# Stage 2: Serve static bundle via unprivileged Nginx
FROM nginxinc/nginx-unprivileged:1.27-alpine

COPY deploy/nginx/default.conf /etc/nginx/conf.d/default.conf
COPY --from=builder /app/dist /usr/share/nginx/html

EXPOSE 8080

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
    CMD wget -qO- http://127.0.0.1:8080/healthz >/dev/null || exit 1

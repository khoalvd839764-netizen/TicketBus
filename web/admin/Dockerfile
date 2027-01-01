# Build from repo root: docker build -f web/admin/Dockerfile .
FROM node:26.15.1-alpine3.25 AS builder
WORKDIR /app

COPY package.json package-lock.json tsconfig.base.json ./
COPY packages/tokens/package.json ./packages/tokens/package.json
COPY packages/api-client/package.json ./packages/api-client/package.json
COPY web/admin/package.json ./web/admin/package.json

RUN npm ci --legacy-peer-deps --workspace=@ticketbus/tokens --workspace=@ticketbus/api-client --workspace=@ticketbus/web-admin

COPY data/processed/seed_routes.json ./data/processed/seed_routes.json
COPY packages/tokens ./packages/tokens
COPY packages/api-client ./packages/api-client
COPY web/admin ./web/admin

ARG VITE_API_MODE=real
ARG VITE_API_BASE_URL=
ENV VITE_API_MODE=$VITE_API_MODE
ENV VITE_API_BASE_URL=$VITE_API_BASE_URL

RUN npm --workspace=@ticketbus/web-admin run build

FROM nginx:1.31.0-alpine
COPY web/admin/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=builder /app/web/admin/dist /usr/share/nginx/html
EXPOSE 80
HEALTHCHECK --interval=10s --timeout=3s --retries=3 CMD wget -qO- http://127.0.0.1/healthz || exit 1

# 基础镜像可通过 build-arg 覆盖（国内网络可换成 docker.m.daocloud.io/library/... 镜像源）
ARG NODE_IMAGE=node:20-alpine
ARG GO_IMAGE=golang:1.20-alpine
ARG RUNTIME_IMAGE=alpine:3.20

# ---- Stage 1: 前端构建（单文件产物 web/dist/index.html） ----
FROM ${NODE_IMAGE} AS web
WORKDIR /src/web
COPY web/package.json web/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY web/ ./
RUN npm run build

# ---- Stage 2: Go 构建（CGO 关闭，纯静态二进制） ----
# 与 go.mod 的 go 1.20 约束保持一致（Win7 同源约束，代码不得用 1.21+ 语法）
FROM ${GO_IMAGE} AS build
WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download
COPY cmd/ ./cmd/
COPY internal/ ./internal/
COPY web/ ./web/
COPY --from=web /src/web/dist ./web/dist
RUN CGO_ENABLED=0 go build -trimpath \
    -ldflags "-s -w -X main.version=docker -X main.commit=none" \
    -o /out/promptforge ./cmd/promptforge

# ---- Stage 3: 运行镜像 ----
FROM ${RUNTIME_IMAGE}
RUN apk add --no-cache ca-certificates tzdata \
    && addgroup -S pf && adduser -S pf -G pf \
    && mkdir -p /data && chown pf:pf /data
COPY --from=build /out/promptforge /usr/local/bin/promptforge
USER pf
WORKDIR /data
# 数据（SQLite + 备份 + 导出）全部落在 /data，挂载卷即可持久化
VOLUME ["/data"]
EXPOSE 8080
# --remote 监听 0.0.0.0；PROMPTFORGE_PASSWORD 可选鉴权
ENTRYPOINT ["promptforge"]
CMD ["--remote", "--no-open", "--data", "/data", "--port", "8080"]

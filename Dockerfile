# syntax=docker/dockerfile:1.19

# 在构建机架构上编译静态资源，运行镜像不需要 Node.js。
FROM --platform=$BUILDPLATFORM node:24-bookworm-slim AS webui-build
WORKDIR /app/webui
RUN corepack enable
COPY webui/package.json webui/pnpm-lock.yaml webui/pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile
COPY webui/ ./
RUN pnpm run typecheck && pnpm run build && test -s ../services/webui_assets/index.html

# 使用官方Python 3.13镜像作为基础镜像
FROM python:3.13-slim

# 引入 astral uv (包管理器)
COPY --from=ghcr.io/astral-sh/uv:latest /uv /uvx /bin/

# 设置工作目录
WORKDIR /app

# 安装系统依赖
RUN apt-get update && apt-get install -y \
    gcc \
    g++ \
    ffmpeg \
    && rm -rf /var/lib/apt/lists/*

# 复制依赖文件
COPY pyproject.toml uv.lock ./

# 安装Python依赖 (使用 lockfile, 不含 dev 依赖)
RUN uv sync --frozen --no-dev

# 只从构建阶段引入 WebUI 产物，不复制前端源码或本地构建。
COPY --exclude=webui . .
COPY --from=webui-build /app/services/webui_assets/ ./services/webui_assets/

# 创建数据目录
RUN mkdir -p /app/data

# 注入 NextBridge 构建版本 (格式: vX.X-YYYYMMDD-<短commit hash>)
ARG NB_VERSION=""
LABEL org.opencontainers.image.version=${NB_VERSION}
ENV NEXTBRIDGE_BUILD_VERSION=${NB_VERSION}

# 设置环境变量
ENV PYTHONUNBUFFERED=1
ENV NEXTBRIDGE_DATA_PATH=/app/data
# 使用 uv 创建的虚拟环境
ENV PATH="/app/.venv/bin:$PATH"

# 启动命令
CMD ["python", "-m", "main"]

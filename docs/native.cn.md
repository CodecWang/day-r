# 非 Docker 部署

[English](native.md) · 简体中文

## 1. 准备环境并构建

按[开发者上手](../README.cn.md#development)中的方式 2 或 3 连接已有的 PostgreSQL 和 Redis，安装依赖、初始化数据库并生成 Prisma Client。无需运行 `pnpm dev`。

使用独立的低权限系统账号，确保它可以读取原片、写入应用数据目录。在仓库根目录执行：

```sh
pnpm nx run-many -t build -p api worker web
```

## 2. 启动服务

在 `.env` 中设置 `NODE_ENV=production`。确认 PostgreSQL 和 Redis 已启动后，用 systemd、其他进程管理器或三个终端分别运行以下命令。工作目录为仓库根目录，保留工作区依赖和构建产物。

```sh
node --env-file=.env apps/api/dist/main.js
node --env-file=.env apps/worker/dist/main.js
node --env-file=.env apps/web/scripts/next.mjs start --hostname 127.0.0.1
```

为三个进程配置开机启动、失败重启和日志轮转。

- API 默认监听 `127.0.0.1:1225`。跨主机部署时，限制 API 仅允许内网访问。
- Web 默认端口为 `1224`，运行时读取 `API_PORT`。跨主机部署时，显式设置服务端 `API_ORIGIN`。如需远程访问，请配置 [HTTPS 反向代理](../README.cn.md#https)。
- Worker 无需开放端口。

## 3. 验证部署

```sh
curl -fsS http://127.0.0.1:1225/health
```

健康端点只检查 API 进程，不验证数据库或后台任务。请打开 [http://localhost:1224](http://localhost:1224) 完成[首次登录](../README.cn.md#first-sign-in)，实际扫描一张照片并确认预览生成。

---
title: 非 Docker 部署
description: 在已有 PostgreSQL 和 Redis 的服务器上构建并运行三个服务。
---

## 1. 准备环境并构建

按[源码准备说明](https://github.com/CodecWang/day-r/blob/main/README.cn.md#development)准备 Node.js 和 pnpm，运行 `pnpm dev:setup`，选择方式 2 或 3 连接专用的 PostgreSQL 和 Redis。只对空库执行初始化。无需运行 `pnpm dev`。

在 `.env` 中为 API 和 Worker 设置相同的绝对路径。例如：

```dotenv
APP_DATA_ROOT=/volume1/.day-r
STORAGE_DIRS='[{"path":"/volume1/photos"},{"path":"/volume1/family"}]'
```

先在服务器上挂载 SMB/NFS 共享，不要填写网络 URL。应用数据目录必须可写，上传还需要目标目录的写权限。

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
- Web 默认端口为 `1224`，运行时读取 `API_PORT`。跨主机部署时，显式设置服务端 `API_ORIGIN`。如需远程访问，请配置 [HTTPS 反向代理](/operations/#remote-access)。
- Worker 无需开放端口。

## 3. 验证部署

```sh
curl -fsS http://127.0.0.1:1225/health
```

健康端点只检查 API 进程，不验证数据库或后台任务。用初始化时生成的设置码[完成首次登录](/install/#first-sign-in)，实际扫描一张照片并确认预览生成。

升级前先[备份](/backup/)，停止服务，更新源码、安装锁定的依赖、重新生成 Prisma Client，再构建并重启三个进程。

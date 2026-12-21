<p align="center">
  <img src="apps/web/public/apple-touch-icon.png" width="88" height="88" alt="DayR 星轨标志">
</p>

<h1 align="center">Dayℝ</h1>

<p align="center"><a href="README.md">English</a> · 简体中文</p>

Dayℝ 一款现代、注重隐私、支持自部署的 AI 照片管理应用，提供家庭共享、多用户管理和流畅的动画交互。Every day, right here!

| 我想…                                  | 从这里开始                                                                        |
| -------------------------------------- | --------------------------------------------------------------------------------- |
| 在电脑或 NAS 上运行 DayR，接入已有照片 | [Docker Compose 一键部署](#docker-compose)                                        |
| 修改代码、运行测试（开发者）           | [开发者上手](#development)                                                        |
| 配置多目录或使用已有数据库和 Redis     | [Docker 手动部署](docs/docker-config.cn.md) · [非 Docker 部署](docs/native.cn.md) |

<a id="docker-compose"></a>

## Docker Compose 部署

### 脚本自动部署

- 前提：Docker Desktop 或 Docker Engine + Compose v2.20+

创建用于存放 DayR 应用数据的空部署目录（不要用照片目录）并执行初始化脚本：

macOS / Linux / NAS · Bash：

```bash
mkdir dayr-deploy && cd dayr-deploy
script=$(curl -fsSL https://raw.githubusercontent.com/CodecWang/day-r/main/tools/configure-compose.sh) && DAYR_LANG=zh bash -c "$script" dayr
```

Windows · PowerShell，在部署目录下执行：

```powershell
& ([scriptblock]::Create((Invoke-RestMethod 'https://raw.githubusercontent.com/CodecWang/day-r/main/tools/configure-compose.ps1'))) -Language zh
```

- 输入存放照片目录的绝对路径，如 `/volume1/photos` 或 `D:\Photos`
- 推荐保持目录读写权限，如需只读，输入 `n`

核对目录和权限后，输入 `y` 保存配置、拉取镜像并启动 DayR。安装脚本会在终端显示设置码。打开 [http://localhost:1224](http://localhost:1224)，在 **15 分钟内**输入设置码[创建管理员账号](#first-sign-in)。

设置码丢失或过期时，在部署目录运行 `docker compose exec api node apps/api/dist/setup.js` 重新生成。

### 停止、重启与重建

在部署目录按需执行，无需重新运行安装脚本：

| 操作                             | 命令                                                                   |
| -------------------------------- | ---------------------------------------------------------------------- |
| 停止服务，保留容器               | `docker compose stop`                                                  |
| 启动已停止的服务或应用配置变更   | `docker compose up -d --wait`                                          |
| 重启服务，不加载新配置           | `docker compose restart`                                               |
| 删除容器和网络后重建，保留数据卷 | 先执行 `docker compose down`，成功后执行 `docker compose up -d --wait` |

<a id="development"></a>

## 开发者上手

### 初始化环境

- 前提：Node.js 26 和 pnpm 12.x

```sh
git clone https://github.com/CodecWang/day-r.git
cd day-r
pnpm dev:setup
```

首次运行时，仓库通常没有 `.env`，脚本会提示 `Choose 1, 2 or 3`，按需选择一种方式即可。已有 `.env` 时，脚本会沿用配置，跳过选择。

- 方式1（推荐）：自动启动并配置 Docker 服务

确保 Docker 已启动，然后选择默认的第一种方式，脚本会生成 `.env`，通过 Docker Compose 启动独立的 PostgreSQL 和 Redis 并配置空数据库。最后会自动生成并显示设置码。

- 方式2：连接已有 PostgreSQL 和 Redis

假如你已经部署了数据库（PostgreSQL 17+，安装 pgvector 0.8+）和 Redis，输入 `2`，按提示填写相关连接信息，脚本会生成 `.env` 和设置码。

- 若数据库为空，脚本会在初始化前请求确认。
- 使用独立的 Redis，设置 `maxmemory-policy` 为 `noeviction`。请勿与生产环境共用数据库或队列。

- 方式3：手动编辑 `.env`

如果你需要更细致的配置，输入 `3`，脚本会将 `.env.example` 复制为 `.env` 后退出：

1. 填写 `DATABASE_URL`、`REDIS_URL` 和 `LIBRARY_TIME_ZONE`。
2. 将 `APP_DATA_ROOT` 指向可写的应用数据目录，在 `STORAGE_DIRS` 中填写已有照片目录，例如 `'[{"path":"/srv/photos"}]'`，两类目录需分开。更多可选配置项参考 [.env.example](.env.example)。
3. 保存后重新运行 `pnpm dev:setup`，按提示生成设置码完成初始化。

<a id="start-dev"></a>

### 启动开发环境

运行 `pnpm dev` 同时启动 Web、API 和 Worker。打开 [http://localhost:1224](http://localhost:1224)，在设置码生成后 **15 分钟内**[创建管理员账号](#first-sign-in)。

- 方式 1 和 2 的照片目录为 `data/dev/photos`，方式 3 使用你配置的目录
- 如果设置码遗失或过期，在仓库根目录运行 `pnpm auth:setup` 生成新码

### Monorepo

DayR 采用 Monorepo 架构，由 Nx 统一管理项目依赖、构建和测试。[libs](libs) 存放共享库，[apps](apps) 下有三个主要应用：

- [Web](apps/web/README.md)：基于 Next.js 的前端，提供照片浏览、搜索、相册管理等界面。
- [API](apps/api/README.md)：基于 Fastify 的后端，负责用户认证、权限校验和图库数据管理。
- [Worker](apps/worker/README.md)：从任务队列中取出后台任务，执行照片扫描、元数据提取和预览图生成。

在仓库根目录运行以下命令：

```sh
pnpm nx show projects                      # 列出所有项目
pnpm nx show project api                   # 查看 API 的配置和可用任务
pnpm nx graph                              # 查看项目依赖图
pnpm nx test web                           # 运行 Web 的单元测试
pnpm nx run-many -t lint typecheck         # 批量检查代码规范和类型
pnpm nx run-many -t build -p api worker web # 构建三个应用
```

<a id="first-sign-in"></a>

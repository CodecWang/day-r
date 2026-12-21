<p align="center">
  <img src="apps/web/public/apple-touch-icon.png" width="88" height="88" alt="DayR 星轨标志">
</p>

<h1 align="center">Dayℝ</h1>

<p align="center"><a href="README.md">English</a> · 简体中文</p>

Dayℝ 一款现代、注重隐私、支持自部署的 AI 照片管理应用，拥有流畅的动画交互。Every day, right here!

| 适合谁         | 我想…                                  | 从这里开始                                                                                                        |
| -------------- | -------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| 首次安装的用户 | 在电脑或 NAS 上运行 DayR，接入已有照片 | [Docker Compose 一键部署](#docker-compose)                                                                        |
| 开发者         | 修改代码、运行测试                     | [开发者上手](#development) · [开发与 CI](docs/development.md)                                                     |
| 图库用户       | 在本地按画面内容搜索照片               | [智能搜索](docs/product-specs/semantic-search.md)                                                                 |
| 管理员         | 首次登录、恢复账号或排查故障           | [首次登录](#first-sign-in) · [账号恢复](#password-changes-and-administrator-recovery) · [运维与排错](#operations) |
| 管理员         | 配置多目录权限或使用已有数据库和 Redis | [Docker 手动部署](docs/docker-config.cn.md) · [非 Docker 部署](#native)                                           |

<a id="docker-compose"></a>

## Docker Compose 一键部署

- 前提：Docker Desktop 或 Docker Engine + Compose v2.20 以上

首次部署时，创建一个用于保存 DayR 应用数据的**空目录**（不要用照片目录），在该目录执行：

**macOS / Linux / NAS · Bash**：

```bash
script=$(curl -fsSL https://raw.githubusercontent.com/CodecWang/day-r/main/tools/configure-compose.sh) && DAYR_LANG=zh bash -c "$script" dayr
```

**Windows · PowerShell**：

```powershell
& ([scriptblock]::Create((Invoke-RestMethod 'https://raw.githubusercontent.com/CodecWang/day-r/main/tools/configure-compose.ps1'))) -Language zh
```

- 输入存放照片目录的绝对路径，如 `/volume1/photos` 或 `D:\Photos`
- 推荐保持目录读写权限，如需只读，输入 `n`

核对目录和权限后，输入 `y` 保存配置、拉取镜像并启动 DayR。打开[http://localhost:1224](http://localhost:1224)，在 **15 分钟内**输入设置码[创建管理员账号](#first-sign-in)即可完成部署工作。

> 已有配置勿重跑安装脚本，日常服务启停参考[从启动步骤继续](docs/docker-config.cn.md#start)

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

#### 方式1（推荐）：自动启动并配置 Docker 服务

确保 Docker 已启动，然后选择默认的第一种方式，脚本会生成 `.env`，通过 Docker Compose 启动独立的 PostgreSQL 和 Redis。按提示确认初始化空数据库。

### 方式2：连接已有 PostgreSQL 和 Redis

假设你已经部署了开发数据库（使用 PostgreSQL 17+，安装 pgvector 0.8+），输入 `2`，按提示填写数据库和 Redis 的连接信息，脚本会生成 `.env`。

- 若数据库为空，脚本会在初始化前请求确认。
- 使用独立的 Redis，设置 `maxmemory-policy` 为 `noeviction`。切勿与生产环境共用数据库或队列。

#### 方式3：手动编辑 `.env`

如果你需要更细致的配置，输入 `3`，脚本会将 `.env.example` 复制为 `.env` 后退出：

1. 填写 `DATABASE_URL`、`REDIS_URL` 和 `LIBRARY_TIME_ZONE`。
2. 将 `APP_DATA_ROOT` 指向可写的应用数据目录，在 `STORAGE_DIRS` 中填写已有照片目录，例如 `'[{"path":"/srv/photos"}]'`，两类目录需分开。更多可选配置项参考 [.env.example](.env.example)。
3. 保存后重新运行 `pnpm dev:setup`，按提示完成初始化。

<a id="start-dev"></a>

### 启动开发环境

初始化成功后，运行 `pnpm dev` 同时启动 Web、API 和 Worker。打开 http://localhost:1224，在 15 分钟内使用初始化码。方式 1 和 2 的测试照片目录为 `data/dev/photos`，方式 3 使用你配置的目录。

HEIC 依赖、故障诊断和停止容器见[开发命令](docs/development.md#development-commands)。

项目依赖边界、格式化、测试范围、本地镜像构建和版本发布见[开发与 CI 指南](docs/development.md)。

### 代码导航和验证

- [Web](apps/web/README.md)：Next.js、同源代理、国际化与主题。修改 UI 前阅读 [前端约定](apps/web/AGENTS.md)。
- [API](apps/api/README.md)：Fastify 路由、认证与业务层；[DTO](libs/dto/README.md) 定义共享 Zod 契约；[DB](libs/db/README.md) 管理 Prisma 和 SQL。
- [Worker](apps/worker/README.md) 通过[队列](libs/queue/README.md)处理媒体任务。产品行为见[产品规格](docs/product-specs/README.md)。

```sh
pnpm nx show project api           # 查看可用任务
pnpm nx test dto                   # 示例：运行单个项目的测试
pnpm nx run-many -t lint typecheck
pnpm nx run-many -t build -p api worker web
```

使用 `pnpm exec oxfmt path/to/file.ts` 格式化文件。Lint 会检查跨平台导入边界。[数据库集成测试](libs/db/README.md)和[导入 E2E](apps/api-e2e/README.md#ingestion-e2e)需要隔离的测试库，切勿指向真实图库。另见 [PR 质量门禁](docs/architecture/quality-gate.md)、[日常 CI](.github/workflows/ci.yml) 和[完整回归](.github/workflows/regression.yml)。

<a id="native"></a>

## 非 Docker 部署

按[开发者上手](#development)准备依赖、配置和数据库，生成 Prisma Client；不要启动开发服务器。使用独立的低权限系统账号，确保它可以访问原片、写入应用数据目录。

```sh
pnpm nx run-many -t build -p api worker web
```

将以下三条命令分别交给 systemd、其他进程管理器或三个终端运行。工作目录为仓库根目录，保留工作区依赖和构建产物。在 `.env` 设置 `NODE_ENV=production`，先启动 PostgreSQL 和 Redis，再启动 API、Worker 和 Web。配置开机启动、失败重启和日志轮转。

```sh
node --env-file=.env apps/api/dist/main.js
node --env-file=.env apps/worker/dist/main.js
node --env-file=.env apps/web/scripts/next.mjs start --hostname 127.0.0.1
```

API 默认监听 `127.0.0.1:1225`。Web 默认端口为 `1224`，运行时读取 `API_PORT`；跨主机时显式设置服务端 `API_ORIGIN`，限制 API 仅允许内网访问。Worker 不需开放端口。检查 `curl -fsS http://127.0.0.1:1225/health`，再从 Web 登录并实际扫描一张照片；健康端点只检查进程，不验证数据库或后台任务。

<a id="first-sign-in"></a>

## 首次登录

1. 在服务器上运行 `docker compose exec api node apps/api/dist/setup.js`，非 Docker 使用 `pnpm auth:setup`。已生成设置码则无需重复运行。
2. 在 **15 分钟**内输入设置码，创建管理员用户名和密码（12–128 个字符）。未使用的码可以重新生成，旧码立即失效。没有公开注册，请勿分享设置码。
3. 在[源](docs/product-specs/content-sources.md)中选择已挂载的照片目录或其子目录，查看任务进度并确认预览生成。挂载目录本身不会自动将其加入图库。
4. 可选：[离线人脸识别](docs/product-specs/people.md)需另行准备模型。图片格式限制见 [Worker 处理说明](apps/worker/README.md#processing-behavior)。

在「探索 → 地点」按拍摄位置浏览照片。默认离线。所有成员都可以在「设置 → 地图 → 地图来源」选择内置基础地图、离线地图或在线地图。在线地图提供 OpenStreetMap、OpenTopoMap 和自定义 HTTPS 服务。确认后，探索页、照片详情和完整地图将向所选服务请求瓦片，服务商可获知浏览区域。选择仅保存在当前浏览器，退出账号时清除。详见[地图来源与隐私](docs/product-specs/places.md#map-source-and-consent)。升级前扫描的照片可按图库执行一次 [GPS 补录](apps/worker/README.md#one-off-gps-backfill)。

兼任系统管理员的图库所有者可在「设置 → 地图」直接选择[全球地形、中国大陆分城市地图、日本地图及中日行政区包](docs/product-specs/places.md#built-in-downloads)，也可以导入 `.pmtiles` 和 [WGS84 GeoJSON](docs/product-specs/places.md#installation)。底图提供地图细节，行政区包用于地点识别。镜像只带清单，不带数据包；确认后才下载或更新，无需重启。数据包由所有图库共享，保存在 `DATA_DIR/appdata/maps/`。可用 [catalog.json](docs/product-specs/places.md#administrator-download-catalog) 替换默认清单，写入 `[]` 可禁用下载。

<a id="password-changes-and-administrator-recovery"></a>

## 图库、存储与家庭成员

在「设置 → 我的图库」创建和切换图库、邀请成员或转移所有权。系统管理员可在当前图库下选择「管理源」，也可在同一页设置「新图库默认存储位置」。新建的专属文件夹保存在照片目录的 `.dayr-private` 下，**请将这个隐藏目录纳入备份**。

参阅[图库、存储与权限指南](docs/libraries.cn.md)，了解单盘、多盘、只读部署、角色权限以及删除图库对原图的影响。

从多用户版本升级时，先备份并执行[共享媒体结构升级](libs/db/README.md#shared-media-assets)。新导入的相同文件自动复用预览，已有图库可在停机时[分批回填](docs/libraries.cn.md#跨图库预览去重)，无需重新导入原图。

## 密码修改与管理员恢复

在「设置 → 账号」中用当前密码修改用户名或密码。改名保留会话，改密码会让所有设备退出。

忘记密码时，在服务器上运行 `docker compose exec api node apps/api/dist/setup.js --reset`，非 Docker 使用 `pnpm auth:reset`。核对数据库和管理员后输入 `RESET`，再用新设置码重新认领。此操作撤销管理员会话，保留图库、成员关系、相册、评分和置顶。**不要清空数据库重置密码。**

<a id="operations"></a>

## 运维与排错

<a id="https"></a>

### 远程访问与 HTTPS

在同一宿主机用反向代理将 HTTPS 请求转给 `127.0.0.1:1224`。将 `BETTER_AUTH_URL` 设为完整外部源（含非默认端口，不含路径），不要填内部 API 地址。保留 `Origin`、Cookie、`Set-Cookie`、`X-DayR-Request`，不要缓存 `/api/v1`，为上传预留请求大小和超时时间（每批最多 10 个文件，每个 50 MiB，另有表单开销）。不要公开 API、PostgreSQL、Redis。妥善保存自动生成的 `APP_DATA_ROOT/auth.secret`，详见[认证配置](apps/api/README.md#authentication)。

### 停机、备份与升级

1. 等待任务完成，暂停写入。Docker 可用 `docker compose stop web api worker`，再执行下方命令导出数据库到受保护的目录。确认命令成功且备份可恢复。

   ```sh
   (umask 077; docker compose exec -T postgres pg_dump -U dayr -d dayr --no-owner --no-privileges \
     > "$HOME/dayr-$(date +%Y%m%d-%H%M%S).sql")
   ```

   PowerShell 可在私有部署目录中执行 `cmd /c "docker compose exec -T postgres pg_dump -U dayr -d dayr --no-owner --no-privileges > dayr-backup.sql"`，请先确认没有同名备份。

2. `docker compose stop` 后备份原片、`.env`、所有 Compose 文件和整个 `DATA_DIR`。Windows 安装脚本使用 [Docker 命名卷](docs/docker-config.cn.md)而非 `DATA_DIR`，移动或删除部署前请一并备份。未完成上传的暂存文件可能是唯一副本。重启前务必确认实际存储位置。
3. 记录当前版本，检查[数据库说明](libs/db/README.md)。不要向旧库重放快照或运行 `prisma db push`。重新扫描原片不能恢复旧元数据。
4. Docker：`latest` 不会自动升级运行中的容器。先查看[发布说明](https://github.com/CodecWang/day-r/releases/latest)，合并 Compose 配置变更，保留自定义挂载和密码。从固定版本切换到最新版时，先更新为最新的 Compose 文件，再移除 `.env` 中的 `DAYR_IMAGE`。如需继续固定版本，请同步更新配置文件和镜像标签。执行 `docker compose pull && docker compose up -d --wait`。非 Docker：更新源码、重新安装锁定依赖、生成 Prisma Client、构建并重启三个进程。验证登录、扫描和预览。若需回滚，在隔离环境恢复匹配版本的数据库、队列、目录和密钥，验证后再切换；不要只回退应用代码。

### 常见问题

| 现象                    | 先检查                                                                                                                              |
| ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| 无法启动或 Web 返回 502 | `docker compose ps -a`、`docker compose logs --tail=100 schema api worker web`；确认端口无冲突、PostgreSQL 初始化成功、Redis 可用。 |
| 登录被拒绝              | 核对浏览器地址、`WEB_PORT`、`BETTER_AUTH_URL` 和代理转发的请求头；检查设置码是否过期。                                              |
| 目录为空或上传失败      | 确认 NAS 已挂载、Docker 有文件共享权限、内容源已启用且未被忽略。上传还需要可写挂载和明确的目标目录。                                |
| 扫描卡住或没有预览      | 查看 Worker 日志、Redis 队列、磁盘空间及图片解码支持；网络盘事件不可靠时使用定时扫描，见[自动化参数](.env.example)。                |

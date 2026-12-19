# DayR

[English](README.md) · 简体中文

DayR 是自托管的照片管理应用。把已有的照片目录接入图库，按时间浏览、整理相册、评分或开启本地人脸识别。扫描不移动原片。**DayR 不是备份工具**，请另行备份原片和数据库。

| 目标 | 从这里开始 |
| --- | --- |
| 在电脑或 NAS 上试用，已有照片希望只读接入 | [Docker Compose 部署](#docker-compose) |
| 在本地按画面内容搜索照片 | [智能搜索和模型安装](docs/product-specs/semantic-search.md) |
| 修改代码、运行测试 | [开发者上手](#development) |
| 已有 MySQL、Redis，用系统服务运行 | [非 Docker 部署](#native) |
| 已启动服务 | [首次登录](#first-sign-in) · [账号恢复](#password-changes-and-administrator-recovery) · [运维与排错](#operations) |

浏览器只访问 Web。Web 将 `/api/v1` 转发给 API；API 和 Worker 共用 MySQL、Redis、应用数据目录和照片目录。Worker 在后台扫描、生成预览和处理上传，不监听端口。

<a id="docker-compose"></a>
## Docker Compose 部署

**普通用户不需要 Git、源码、Node.js 或本地构建。** 准备 Docker Desktop 或 Docker Engine + Compose v2.20 以上。以下命令使用 Bash、curl 和 OpenSSL（Windows 可用 WSL）。Compose 会拉取 DayR、MySQL 和 Redis 镜像。

从[最新稳定版](https://github.com/CodecWang/day-r/releases/latest)下载 Compose 文件。默认使用 `ghcr.io/codecwang/day-r:latest`，支持 Linux amd64 和 arm64，**无需填写版本号**。如需指定版本，或首个 Compose 附件尚未发布，请看[固定版本部署](#pin-a-version)。

```sh
mkdir dayr && cd dayr &&
curl -fsSL https://github.com/CodecWang/day-r/releases/latest/download/compose.yaml -o compose.yaml
```

### 1. 配置照片目录和密码

仅在新安装时执行。把第一行改成**运行 Docker 的机器上已存在的照片目录**，不要选整个磁盘或仓库。命令生成两个独立的随机密码，不覆盖已有 `.env`。

```sh
photos='/absolute/path/to/photos'
(
  set -euC
  umask 077
  test -d "$photos" || { echo "目录不存在：$photos"; exit 1; }
  db=$(openssl rand -hex 32)
  root=$(openssl rand -hex 32)
  printf "PHOTOS_DIR='%s'\nMYSQL_PASSWORD=%s\nMYSQL_ROOT_PASSWORD=%s\n" \
    "$photos" "$db" "$root" > .env
)
```

也可以手动创建 `.env`，填写 `PHOTOS_DIR`、`MYSQL_PASSWORD` 和 `MYSQL_ROOT_PASSWORD`，密码分别使用 64 位随机十六进制字符串。不要提交或分享这个文件。开发用的 [`.env.example`](.env.example) **不是** Compose 模板。

| 可选设置 | 默认值 | 说明 |
| --- | --- | --- |
| `DAYR_IMAGE` | `ghcr.io/codecwang/day-r:latest` | 可改为[固定版本](#pin-a-version)或[本地构建的镜像](docs/development.md#build-a-local-image)。 |
| `DATA_DIR` | `./data` | 默认在 `compose.yaml` 旁创建 `data`，也可指定绝对路径，如 `/volume1/docker/dayr/data`。不要与 `PHOTOS_DIR` 重叠。 |
| `PHOTOS_READ_ONLY` | `true` | 只读扫描。需要上传时改为 `false`，并授予容器用户（UID/GID 1000）目标目录写权限。磁盘删除还需按内容源单独开启。 |
| `WEB_PORT` | `1224` | 仅绑定宿主机 `127.0.0.1`，修改后用新端口访问。 |
| `LIBRARY_TIME_ZONE` | `Asia/Shanghai` | 按图库所在地设置 IANA 时区。 |
| `BETTER_AUTH_URL` | 留空 | 远程访问填浏览器实际使用的 HTTPS 源，例如 `https://photos.example.org`。 |

### 2. 启动并检查

```sh
docker compose config --quiet
docker compose pull
docker compose up -d --wait
docker compose ps
docker compose exec api node apps/api/dist/setup.js
```

最后一条命令显示一次性设置码。打开 [http://localhost:1224](http://localhost:1224)，按[首次登录](#first-sign-in)完成设置。NAS 上的 `localhost` 指 NAS 自己；远程访问请先配置[反向代理](#https)。

[Compose](compose.yaml) 的一次性 `schema` 服务准备应用目录并从镜像复制[初始化快照](libs/db/prisma/schema.sql)，正常完成后状态为 `Exited (0)`。MySQL 只在**数据库目录为空**时导入。修改 `.env` 后执行 `docker compose up -d --wait` 以重建受影响的容器；单纯 `restart` 不会应用新配置。已有数据库的密码不会随环境变量自动修改。

| 数据 | 容器内位置 | 保存在哪里 |
| --- | --- | --- |
| 照片原件及成功上传的文件 | `/photos` | 宿主机 `PHOTOS_DIR`，不是 Docker 卷 |
| 预览、模型、上传暂存、签名密钥 | `/data` | `DATA_DIR/appdata` |
| 账号、图库、相册、评分等 | `/var/lib/mysql` | `DATA_DIR/mysql` |
| 后台任务队列 | Redis 的 `/data` | `DATA_DIR/redis`，启用 AOF |

首次启动时 Docker 自动创建这些子目录。请选用支持 Linux 文件权限和属主的本地磁盘。如果提前创建了 `appdata`，请确保 UID/GID 1000 可写。唯一的命名卷 `mysql-init` 只存放可重新生成的初始化 SQL，不存放用户数据。

**从旧版命名卷升级时**，请先停机并[迁移已有数据](docs/storage.md#moving-compose-data)，再切换配置。直接指向空的 `DATA_DIR` 会启动一个全新实例。

多目录部署需同时修改 [Compose](compose.yaml) 的 `x-backend.volumes` 和 `x-env.STORAGE_DIRS`，使用容器内绝对路径。不要随意改动已入库的路径，详见[存储与迁移](docs/storage.md)。

<a id="pin-a-version"></a>
### 固定版本部署

首次安装时，从 [GHCR](https://github.com/CodecWang/day-r/pkgs/container/day-r) 选择已发布的版本，用以下命令**替代**顶部的最新版下载命令：

```sh
mkdir dayr && cd dayr &&
curl -fsSL https://raw.githubusercontent.com/CodecWang/day-r/v0.1.3/compose.yaml -o compose.yaml
```

完成第 1 步后，在 `.env` 中加上 `DAYR_IMAGE=ghcr.io/codecwang/day-r:v0.1.3`，再启动服务。指定其他版本时，两处版本号要一起改。已有部署会继续使用原来指定的版本，不会自动切换。

<a id="development"></a>
## 开发者上手

项目依赖边界、格式化、测试范围、本地镜像构建和版本发布见[开发与 CI 指南](docs/development.md)。

需要 Node.js 26（原生 Temporal）、[项目指定的 pnpm](package.json)、MySQL 8.4 客户端和服务端、独立 Redis（推荐 8，策略 `noeviction`）。

```sh
git clone https://github.com/CodecWang/day-r.git
cd day-r
npm install -g pnpm@12.25.1
pnpm install --frozen-lockfile
test -e .env || cp .env.example .env
```

1. 创建空数据库 `dayr` 和对该库有权限的用户 `dayr`，启动 Redis。不要与生产共用数据库或队列（队列前缀固定为 `day-r`）。
2. 编辑 `.env`：填写 `DATABASE_URL`、`REDIS_URL`、`LIBRARY_TIME_ZONE`。创建可写的 `APP_DATA_ROOT`，在 `STORAGE_DIRS` 填写已有照片目录，例如 `'[{"path":"/srv/photos"}]'`。两类目录应分开，API 和 Worker 必须看到相同的绝对路径。
3. 仅对**新建空库**执行第一条命令。MySQL 客户端不读取 `DATABASE_URL`，请使用户名、主机、端口和库名与配置一致。生成 Prisma Client 本身不会创建表。

```sh
mysql -h 127.0.0.1 -P 3306 -u dayr -p dayr < libs/db/prisma/schema.sql
pnpm --filter @day-r/db exec prisma generate
pnpm nx build db
pnpm auth:setup
```

另开三个终端，分别从仓库根目录运行。Nx 自动加载根目录 `.env`，已有的 shell 环境变量优先。

```sh
pnpm nx serve api     # http://127.0.0.1:1225/health
pnpm nx serve worker  # 后台任务
pnpm nx dev web       # http://localhost:1224
```

### 代码导航和验证

- [Web](apps/web/README.md)：Next.js、同源代理、国际化与主题。修改 UI 前阅读 [前端约定](apps/web/AGENTS.md)。
- [API](apps/api/README.md)：Fastify 路由、认证与业务层；[DTO](libs/dto/README.md) 定义共享 Zod 契约；[DB](libs/db/README.md) 管理 Prisma 和 SQL。
- [Worker](apps/worker/README.md) 通过[队列](libs/queue/README.md)处理媒体任务。产品行为见[产品规格](docs/product-specs/README.md)。

```sh
pnpm nx show project api           # 查看可用任务；Nx 名称不含 @day-r/ 前缀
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

将以下三条命令分别交给 systemd、其他进程管理器或三个终端运行。工作目录为仓库根目录，保留工作区依赖和构建产物。在 `.env` 设置 `NODE_ENV=production`，先启动 MySQL 和 Redis，再启动 API、Worker 和 Web。配置开机启动、失败重启和日志轮转。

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
3. 在[内容源](docs/product-specs/content-sources.md)中选择目录（Docker 选 `/photos` 或其子目录，而非宿主机路径），查看任务进度并确认预览生成。挂载目录本身不会自动将其加入图库。
4. 可选：[离线人脸识别](docs/product-specs/people.md)需另行准备模型。图片格式限制见 [Worker 处理说明](apps/worker/README.md#processing-behavior)。

在「探索 → 地点」按拍摄位置浏览照片。默认离线。所有成员都可以在「设置 → 地图 → 地图来源」选择内置基础地图、离线地图或在线地图。在线地图提供 OpenStreetMap、OpenTopoMap 和自定义 HTTPS 服务。确认后，探索页、照片详情和完整地图将向所选服务请求瓦片，服务商可获知浏览区域。选择仅保存在当前浏览器，退出账号时清除。详见[地图来源与隐私](docs/product-specs/places.md#map-source-and-consent)。升级前扫描的照片可按图库执行一次 [GPS 补录](apps/worker/README.md#one-off-gps-backfill)。

兼任系统管理员的图库所有者可在「设置 → 地图」直接选择[全球地形、中国大陆分城市地图、日本地图及中日行政区包](docs/product-specs/places.md#built-in-downloads)，也可以导入 `.pmtiles` 和 [WGS84 GeoJSON](docs/product-specs/places.md#installation)。底图提供地图细节，行政区包用于地点识别。镜像只带清单，不带数据包；确认后才下载或更新，无需重启。数据包由所有图库共享，保存在 `DATA_DIR/appdata/maps/`。可用 [catalog.json](docs/product-specs/places.md#administrator-download-catalog) 替换默认清单，写入 `[]` 可禁用下载。

<a id="password-changes-and-administrator-recovery"></a>
## 密码修改与管理员恢复

在「设置 → 账号」中用当前密码修改用户名或密码。改名保留会话，改密码会让所有设备退出。

忘记密码时，在服务器上运行 `docker compose exec api node apps/api/dist/setup.js --reset`，非 Docker 使用 `pnpm auth:reset`。核对数据库和管理员后输入 `RESET`，再用新设置码重新认领。此操作撤销管理员会话，保留图库、成员关系、相册、评分和置顶。**不要清空数据库重置密码。**

<a id="operations"></a>
## 运维与排错

<a id="https"></a>
### 远程访问与 HTTPS

在同一宿主机用反向代理将 HTTPS 请求转给 `127.0.0.1:1224`。将 `BETTER_AUTH_URL` 设为完整外部源（含非默认端口，不含路径），不要填内部 API 地址。保留 `Origin`、Cookie、`Set-Cookie`、`X-DayR-Request`，不要缓存 `/api/v1`，为上传预留请求大小和超时时间（每批最多 10 个文件，每个 50 MiB，另有表单开销）。不要公开 API、MySQL、Redis。妥善保存自动生成的 `APP_DATA_ROOT/auth.secret`，详见[认证配置](apps/api/README.md#authentication)。

### 停机、备份与升级

1. 等待任务完成，暂停写入。Docker 可用 `docker compose stop web api worker`，再执行下方命令导出数据库到受保护的目录。确认命令成功且备份可恢复。

   ```sh
   (umask 077; docker compose exec -T mysql sh -c \
     'MYSQL_PWD="$MYSQL_PASSWORD" mysqldump --single-transaction --no-tablespaces -u dayr dayr' \
     > "$HOME/dayr-$(date +%Y%m%d-%H%M%S).sql")
   ```

2. `docker compose stop` 后备份原片、`.env`、`compose.yaml` 和整个 `DATA_DIR`。未完成上传的暂存文件可能是唯一副本。非 Docker 同样备份对应目录和数据库。删除容器不会删除宿主机上的挂载数据。移动 Compose 文件后，重启前务必确认实际路径。
3. 记录当前版本，检查[数据库升级说明](libs/db/README.md)。仅应用适用于原版本的增量 SQL，例如 [Phase 1 图库的认证升级](libs/db/README.md#phase-2-upgrade)。不要向旧库重放快照或运行 `prisma db push`。旧单用户库没有原地升级路径；重新扫描原片不能恢复旧元数据。
4. Docker：`latest` 不会自动升级运行中的容器。先查看[发布说明](https://github.com/CodecWang/day-r/releases/latest)，合并 Compose 配置变更，保留自定义挂载和密码。从固定版本切换到最新版时，先更新为最新的 Compose 文件，再移除 `.env` 中的 `DAYR_IMAGE`。如需继续固定版本，请同步更新配置文件和镜像标签。执行 `docker compose pull && docker compose up -d --wait`。非 Docker：更新源码、重新安装锁定依赖、生成 Prisma Client、构建并重启三个进程。验证登录、扫描和预览。若需回滚，在隔离环境恢复匹配版本的数据库、队列、目录和密钥，验证后再切换；不要只回退应用代码。

### 常见问题

| 现象 | 先检查 |
| --- | --- |
| 无法启动或 Web 返回 502 | `docker compose ps -a`、`docker compose logs --tail=100 schema api worker web`；确认端口无冲突、MySQL 初始化成功、Redis 可用。 |
| 登录被拒绝 | 核对浏览器地址、`WEB_PORT`、`BETTER_AUTH_URL` 和代理转发的请求头；检查设置码是否过期。 |
| 目录为空或上传失败 | 确认 NAS 已挂载、Docker 有文件共享权限、内容源已启用且未被忽略。上传还需要可写挂载和明确的目标目录。 |
| 扫描卡住或没有预览 | 查看 Worker 日志、Redis 队列、磁盘空间及图片解码支持；网络盘事件不可靠时使用定时扫描，见[自动化参数](.env.example)。 |

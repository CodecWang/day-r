# Docker Compose 手动部署与配置指南

[English](docker-config.md) · 简体中文

只接入一个照片目录可直接[一键安装](../README.cn.md#docker-compose)。需要自己控制挂载、权限和存储位置时，按以下步骤操作。所有命令都在运行 Docker 的机器上执行。

**已有部署**：在原部署目录备份 `.env` 和所有 Compose 文件，跳过下载和密码生成。直接[编辑配置](#env)、[添加目录](#folders)或[继续启动](#start)。更换版本前先看[升级说明](docker-version.cn.md)。

**Windows PowerShell**：先运行[一键安装](../README.cn.md#docker-compose)，再按第 2 步的表格编辑 `.env`，无需执行下方 Bash 命令。路径可用 `D:/家庭照片`；网络共享需 Docker Desktop 有权访问。复制路径时显示 Windows 反斜杠。指定版本可在 PowerShell 安装命令末尾加 `-Version vX.Y.Z`，替换为实际版本号。

Windows 安装脚本将应用数据、PostgreSQL 和 Redis 放在 Docker 命名卷中，而非 `DATA_DIR`。备份时请同时备份这些卷。**不要运行 `docker compose down -v`，也不要覆盖脚本生成的 `compose.override.yaml`**。多目录配置请合并到已有的 `api`、`worker` 中，保留 `appdata:/data` 等挂载。

## 1. 下载 Compose 文件

准备 Docker Compose v2.20 以上、Bash、curl 和 OpenSSL。在照片目录之外选择长期保存数据的位置。从[发布页](https://github.com/CodecWang/day-r/releases)选择使用 PostgreSQL 的版本，配置与镜像必须同版本。没有适用版本时，请先[本地构建镜像](development.md#build-a-local-image)。

```bash
read -r -p 'PostgreSQL 版本标签：' version
mkdir dayr && cd dayr &&
curl -fsSL "https://raw.githubusercontent.com/CodecWang/day-r/$version/compose.yaml" -o compose.yaml &&
grep -q DAYR_DB_PASSWORD compose.yaml
```

<a id="env"></a>

## 2. 创建并编辑 `.env`

仅首次安装时在同一终端、`compose.yaml` 同级目录执行。本地构建时先设置 `image=dayr:local`。命令生成两组独立密码，不覆盖已有文件。不要分享或提交 `.env`；开发用的 [`.env.example`](../.env.example) **不是** Compose 模板。

```bash
(
  set -euC
  umask 077
  grep -q DAYR_DB_PASSWORD compose.yaml || { echo '需要 PostgreSQL 版 Compose'; exit 1; }
  db=$(openssl rand -hex 32)
  root=$(openssl rand -hex 32)
  cat > .env <<EOF
DAYR_IMAGE=${image:-ghcr.io/codecwang/day-r:${version:?请先设置版本标签}}
PHOTOS_DIR='/volume1/photos'
PHOTOS_READ_ONLY=true
DAYR_DB_PASSWORD=$db
POSTGRES_PASSWORD=$root
DATA_DIR=./data
WEB_PORT=1224
LIBRARY_TIME_ZONE=Asia/Shanghai
BETTER_AUTH_URL=
EOF
)
```

用文本编辑器打开 `.env`（例如 `nano .env`）。**先改 `PHOTOS_DIR`，再确认读写权限、数据盘和时区**。首次接入已有图库建议先只读，确认扫描结果后再按需开放上传。端口不冲突、只在本机访问时，网络设置保持示例值即可。

| 变量 | 说明 |
| --- | --- |
| `DAYR_IMAGE` | 建议显式固定完整镜像名和版本。`latest` 会在下次拉取时更新。 |
| `PHOTOS_DIR` | 必填，宿主机上已有照片目录的绝对路径。容器内为 `/photos`。 |
| `PHOTOS_READ_ONLY` | 安装脚本默认写入 `false`（读写），手动省略时 Compose 默认只读。仅扫描或归档时建议设为 `true`。上传需要宿主机允许 UID/GID 1000 写入；磁盘删除还需按内容源开启。 |
| `DAYR_DB_PASSWORD` | 必填，DayR 连接 PostgreSQL 的密码。保留上面生成的 64 位十六进制值。 |
| `POSTGRES_PASSWORD` | 必填，PostgreSQL 管理密码。与上一项不同，两者都不是网页登录密码。 |
| `COMPOSE_PROJECT_NAME` | 手动部署默认使用目录名；多实例请使用不同项目名和端口。保留安装脚本生成的名字，避免启动另一组容器。 |
| `DATA_DIR` | 默认 `./data`，也可使用 `/volume1/docker/dayr/data` 等绝对路径。不要与照片目录重叠。已有部署请先[迁移数据](storage.md#moving-compose-data)，指向空目录会启动全新实例。 |
| `WEB_PORT` | 默认 `1224`，只绑定宿主机 `127.0.0.1`。 |
| `LIBRARY_TIME_ZONE` | 默认 `Asia/Shanghai`，按图库所在地设置 IANA 时区。 |
| `BETTER_AUTH_URL` | 默认留空。[反向代理](../README.cn.md#https)访问时填写外部 HTTPS 源，例如 `https://photos.example.org`，不含路径。 |

<a id="folders"></a>

## 3. 按需添加照片目录

新建专属文件夹需要可写的照片目录。可以保留只读归档，再挂载一个可写目录。若有多个可写位置，请在「设置 → 我的图库」设置「新图库默认存储位置」。详见[图库、存储与权限指南](libraries.cn.md)。

只有一个目录时直接[启动](#start)。如果目录都在 `/photos` 下且权限相同，只需在「源」中分别选择子目录，不必再挂载。不要同时选择父目录和它的子目录。

如果目录分散在不同磁盘，`.env` 本身不能新增挂载。下面用一个 `compose.override.yaml` 扩展默认配置，保留原来的 `/photos`，再添加一个只读归档目录 `/archive`。之后调整宿主机路径和权限只需修改 `.env`。

### 在 `.env` 中追加

```dotenv
ARCHIVE_DIR='/volume2/archive'
ARCHIVE_READ_ONLY=true
```

两个宿主机目录都必须已经存在且互不重叠。网络共享请先挂载到宿主机。

### 在部署目录创建 `compose.override.yaml`

```yaml
x-archive: &archive
  type: bind
  source: ${ARCHIVE_DIR:?Set ARCHIVE_DIR}
  target: /archive
  read_only: ${ARCHIVE_READ_ONLY:-true}
  bind:
    create_host_path: false

x-storage: &storage
  volumes:
    - *archive
  environment:
    STORAGE_DIRS: '[{"path":"/photos"},{"path":"/archive"}]'

services:
  api: *storage
  worker: *storage
```

直接运行 `docker compose` 时会自动合并这两个文件。若显式使用 `-f`，请同时指定 `-f compose.yaml -f compose.override.yaml`。备份部署配置时也要保留覆盖文件。

### 显示和复制宿主机路径

默认 Compose 自动使用 `PHOTOS_DIR` 展示主目录。例如，容器内的 `/photos/旅行/a.jpg` 显示为 `/volume1/photos/旅行/a.jpg`。这只是 NAS 上的路径，不是浏览器所在电脑的路径。

多目录部署中，将上面 `x-storage` 的 `environment` 替换为以下内容。路径直接取自 `.env`，无需重复填写。只有原本能查看路径的用户才能看到对应的宿主机路径。

```yaml
  environment:
    STORAGE_DIRS: '[{"path":"/photos","displayPathEnv":"DAYR_DISPLAY_PHOTOS"},{"path":"/archive","displayPathEnv":"DAYR_DISPLAY_ARCHIVE"}]'
    DAYR_DISPLAY_PHOTOS: ${PHOTOS_DIR:?Set PHOTOS_DIR}
    DAYR_DISPLAY_ARCHIVE: ${ARCHIVE_DIR:?Set ARCHIVE_DIR}
```

添加更多目录时，为每个目录定义独立的路径和权限变量、挂载及唯一的容器内路径，并将挂载加入 `volumes`，将容器内路径加入 `STORAGE_DIRS`。API 和 Worker 必须看到相同的目录。不要随意更改已入库的容器内路径，详见[存储与迁移](storage.md)。

<a id="start"></a>

## 4. 检查并启动

在部署目录中逐条执行，遇到错误先停止。`config --quiet` 只校验，不打印密码。首次部署拉取镜像；只修改本地配置时跳过 `pull`，避免顺带升级。

```sh
docker compose config --quiet
docker compose config --images
docker compose pull
docker compose up -d --wait
docker compose ps
```

修改配置后重新执行 `docker compose up -d --wait`，单纯 `restart` 不会加载新配置。若启动失败，用 `docker compose ps -a` 和 `docker compose logs --tail=100` 定位原因。一次性 `schema` 服务显示 `Exited (0)` 属于正常情况。

## 5. 首次登录并验证目录

仅在管理员尚未认领且没有有效设置码时执行：

```sh
docker compose exec api node apps/api/dist/setup.js
```

15 分钟内在 [http://localhost:1224](http://localhost:1224) 完成[首次登录](../README.cn.md#first-sign-in)。如修改了端口，请替换 `1224`。NAS 的 `localhost` 指 NAS 自己，远程访问请先配置 [HTTPS 反向代理](../README.cn.md#https)。

挂载目录不会自动加入图库。在「源」中按宿主机目录名选择照片、归档目录或各自的子目录。先扫描一个小目录，确认照片可见、只读归档不可上传。

<a id="data"></a>

## 公开演示（仅 demo 分支）

**打开 `DAYR_DEMO_MODE=true` 会公开默认图库（ID 1）。不要用于私人图库。**
请为演示站单独准备照片目录、数据库、Redis 和应用数据。使用有公开展示授权的素材，
检查文件名、路径、EXIF、人物和 GPS 信息。访客仍能保存浏览器显示的预览图。

1. 在 `demo` 分支仓库根目录执行 `docker build -t dayr:demo .`，使用同一分支的
   `compose.yaml` 和本页第 2 步生成的配置，设置 `DAYR_IMAGE=dayr:demo`、
   `PHOTOS_READ_ONLY=true`。不要使用 `latest` 或执行 `docker compose pull`。
2. 先不开放公网，保持 `DAYR_DEMO_MODE=false`。按正常流程初始化管理员，
   在默认图库添加示例照片源，完成扫描、预览生成及可选 AI 索引。
3. 设置 `DAYR_DEMO_MODE=true` 和 `BETTER_AUTH_URL=https://demo.example.com`
   （换成实际域名），执行 `docker compose up -d --wait`。仅通过 HTTPS 反向代理
   Web 端口。用隐私窗口确认显示「体验 Demo」，验证后再对外开放。
4. 维护前先停止公网访问，再把开关设为 `false` 并重新执行 `docker compose up -d --wait`。
   演示模式不提供管理员登录或管理接口。

点击体验会创建独立的临时访客。访客可以浏览、搜索、收藏、评分和置顶相册，
不能上传、下载原图或修改图库。会话有效期 1 小时；退出立即删除临时账号，
过期账号由演示 API 在启动时和每 10 分钟清理一次。语义及混合搜索合计每个
API 实例每分钟最多 30 次。建议在反向代理处另设访问限流。

## 数据存放在哪里

`DATA_DIR` 默认是 `compose.yaml` 旁的 `data`。Docker 首次启动时自动创建子目录。请选择支持 Linux 文件权限和属主的本地磁盘；如果提前创建 `appdata`，请确保 UID/GID 1000 可写。

| 数据 | 容器内位置 | 保存在哪里 |
| --- | --- | --- |
| 照片原件及成功上传的文件 | `/photos` | 宿主机 `PHOTOS_DIR`，不是 Docker 卷 |
| 预览、模型、上传暂存、签名密钥 | `/data` | `DATA_DIR/appdata` |
| 账号、图库、相册、评分等 | `/var/lib/postgresql/data` | `DATA_DIR/postgres` |
| 后台任务队列 | Redis 的 `/data` | `DATA_DIR/redis`，启用 AOF |

`schema` 服务把[初始化快照](../libs/db/prisma/schema.sql)和账号初始化脚本复制到命名卷 `postgres-init`，该卷不存放用户数据。PostgreSQL 只在**数据库目录为空**时启用 pgvector 并导入快照。修改 `.env` 不会更改已有数据库的密码。

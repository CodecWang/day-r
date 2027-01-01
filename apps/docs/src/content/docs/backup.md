---
title: 备份与升级
description: 在升级、更换硬盘或迁移 NAS 之前保护照片、相册和账号。
---

**只复制照片文件夹并不能还原整个 Dayℝ。** 账号、相册、评分、标签等信息保存在数据库中。以下步骤适用于负责部署的家庭管理员。

以下命令适用于 Docker Compose。非 Docker 部署请用进程管理器停止写入，直接使用 PostgreSQL 工具和实际存储路径备份。

## 升级前的备份清单

1. 记录实际运行的镜像版本（不要只记 `latest`）。通知家人暂停使用，停止其他程序写入照片目录，等待上传和[后台任务](/import/#tasks)完成。在部署目录运行 `docker compose stop web api worker`，先保持数据库运行。
2. 导出 PostgreSQL，确认命令成功并在独立环境[试恢复](#restore)。Bash：

   ```sh
   (umask 077; set -C; docker compose exec -T postgres pg_dump -U dayr -d dayr --no-owner --no-privileges \
     > "$HOME/dayr-$(date +%Y%m%d-%H%M%S).sql")
   ```

   PowerShell：在私有部署目录中确认没有同名文件，再执行：

   ```powershell
   cmd /c "docker compose exec -T postgres pg_dump -U dayr -d dayr --no-owner --no-privileges > dayr-backup.sql"
   ```

3. 运行 `docker compose stop`。复制所有照片目录，**包括隐藏的 `.dayr-private`**。如果要保留磁盘回收文件，也复制 `.dayr-trash`。
4. 保存 `.env`、所有 Compose 文件和整个 [`DATA_DIR`](/docker-config/#data)，包括数据库、队列、签名密钥及暂存上传文件（可能是唯一副本）。Windows 安装脚本使用 Docker 命名卷，需另外备份卷。把备份存放到另一块磁盘，限制访问。

导出失败也可能留下 SQL 文件，不能只看文件是否存在。核对备份文件数量、大小和校验值。仅做备份时，复制完成后在原目录运行 `docker compose up -d --wait` 恢复服务。

<a id="restore"></a>

## 用停机备份试恢复

先在隔离的测试机上演练，使用与备份时兼容的硬件和相同版本的镜像（包括 PostgreSQL 和 pgvector）。**不要让测试实例连接生产目录或直接写入唯一的备份。**

1. 在新目录还原 `.env`、`compose.yaml` 和覆盖文件，保留原密码，固定原镜像版本。将同一时间点的照片和应用数据复制到各自的空目录，保留隐藏文件、修改时间、数字属主和权限。
2. 修改测试配置中的 `PHOTOS_DIR`、`DATA_DIR` 和其他宿主机挂载，全部指向测试副本。保持 API 和 Worker 内部的 `/photos` 等源路径不变。确认 `DATA_DIR` 下有 `appdata`、`postgres`（含 `PG_VERSION`）和 `redis`，不要多套一层 `data`。Windows 安装脚本用户应将这三份数据分别恢复到测试项目的同名新卷，不能只改 `DATA_DIR`。不要运行 `docker compose down -v`。
3. 在测试部署目录运行 `docker compose config`，逐项核对实际挂载、镜像和访问地址。输出含密码，请勿公开。确认后运行：

   ```sh
   docker compose up -d --wait
   docker compose ps -a
   ```

4. 用已有账号登录，抽查图库成员、相册、评分和预览，[下载原图](/browse/#download)与备份比对，再检查任务中心。若要求创建管理员、图库为空或大量文件消失，立即 `docker compose stop`，先查挂载和备份时间点，不要初始化或扫描。

正式恢复前先停掉原实例，保留现状副本，再按以上步骤恢复到新位置。验证通过后才切换访问地址。失败时停掉新实例，保留原配置和数据以便回退。

### 只有 SQL 导出时

SQL 不含原图、签名密钥或 Redis 队列，不能单独恢复整套服务。默认 Compose 会在空数据目录初始化 `dayr` 表，**不要直接向这个库或生产库导入 SQL**。可在隔离的同版 Compose 测试实例中，使用其初始化好的 `dayr` 角色，另建一个空库验证可信的导出文件（Bash，替换文件路径）：

```sh
docker compose exec -T postgres createdb -U postgres -T template0 -O dayr dayr_check &&
docker compose exec -T postgres psql -X -U postgres -d dayr_check -v ON_ERROR_STOP=1 -c 'CREATE EXTENSION vector' &&
docker compose exec -T postgres psql -X -U postgres -d dayr_check -v ON_ERROR_STOP=1 < ./dayr-backup.sql
```

只有三步都成功才算导入完成。用 `docker compose exec -T postgres psql -X -U postgres -d dayr_check -c '\dt'` 检查表。此例仅验证导出能否读入，不会切换应用数据库，也不还原生产权限。失败时另用新空库，不要向半导入的库重复执行。

<a id="move"></a>

## 迁移 Compose 数据目录

仅适用于 PostgreSQL 主版本不变、使用 `DATA_DIR` 的部署。先完成上方备份，**不要复制运行中的数据库或队列**。停机后完整复制目录，保留数字属主、权限和隐藏文件。将 `.env` 的 `DATA_DIR` 指向新目录，不改变密码、照片路径或版本。运行 `docker compose up -d --wait`，核对账号、相册、预览和队列后再移除旧副本。若要求重新创建管理员，立即停机检查挂载。

## 更新并检查

旧配置若仍使用 `MEDIA_ROOT`，将 `APP_DATA_ROOT` 设为原值，无需搬迁数据。用 `STORAGE_DIRS` 明确列出 API 和 Worker 可见的照片根目录，容器部署使用容器内绝对路径。不要直接更改已入库的源路径，数据库不会自动重写。

记录原版本，先看[发布说明](https://github.com/CodecWang/day-r/releases)和[数据库升级要求](https://github.com/CodecWang/day-r/blob/main/libs/db/README.md)。如果需要迁移，请先按对应版本说明处理。不要用空库初始化步骤覆盖已有数据库。

旧版单图库需要先迁移到多用户结构，旧版多用户部署还需检查共享媒体表。合并 Compose 变更时保留自定义挂载和密码。固定版本见[切换版本](/docker-version/)；使用默认 `latest`、已确认配置兼容时，在部署目录执行：

```sh
docker compose pull
```

拉取成功后再运行 `docker compose up -d --wait`。只想恢复原版本服务、没有更新镜像时，直接运行后一个命令即可。

登录后检查家庭成员、相册、预览和原图下载。需要回退时，恢复同一时间点的应用、数据库、队列和文件，不要仅换回旧镜像。

## 可选：合并旧预览缓存

升级表结构不会自动合并已有预览。使用源码工具时，保持 API 和 Worker 停止，确认使用同一数据库和挂载路径。先执行 `pnpm media:dedup` 预检，再用 `pnpm media:dedup --apply` 应用。每批默认 100 条，若 `done` 为 `false`，给当前命令加上 `--after` 和返回值。预检和应用分别记录进度。先处理不可读、变更或不可见的文件，再重试。详见[回填工具说明](https://github.com/CodecWang/day-r/blob/main/apps/worker/README.md#offline-historical-media-deduplication)。

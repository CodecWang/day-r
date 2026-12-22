---
title: 备份与升级
description: 在升级、更换硬盘或迁移 NAS 之前保护照片、相册和账号。
---

**只复制照片文件夹并不能还原整个 Dayℝ。** 账号、相册、评分、标签等信息保存在数据库中。以下步骤适用于负责部署的家庭管理员。

## 升级前的备份清单

1. 等待上传和后台任务完成，通知家人暂停使用。在部署目录运行 `docker compose stop web api worker`，先保持数据库运行。
2. 按[数据库导出说明](https://github.com/CodecWang/day-r/blob/main/docs/operations.md#backup-upgrade-and-rollback)选择适合自己系统的命令。确认导出成功，并在独立环境试恢复。
3. 运行 `docker compose stop`。复制所有照片目录，**包括隐藏的 `.dayr-private`**。如果要保留磁盘回收文件，也复制 `.dayr-trash`。
4. 保存部署配置、所有 Compose 文件和完整的应用数据目录。Windows 安装脚本使用 Docker 命名卷，需另外备份卷。把备份存放到另一块磁盘，限制访问。

## 更新并检查

记录原版本，先看[发布说明](https://github.com/CodecWang/day-r/releases)和[数据库升级要求](https://github.com/CodecWang/day-r/blob/main/libs/db/README.md)。如果需要迁移，请先按对应版本说明处理。不要用空库初始化步骤覆盖已有数据库。

使用默认 `latest`、已确认配置兼容时，在部署目录执行：

```sh
docker compose pull
```

拉取成功后再运行 `docker compose up -d --wait`。只想恢复原版本服务、没有更新镜像时，直接运行后一个命令即可。

登录后检查家庭成员、相册、预览和原图下载。需要回退时，恢复同一时间点的应用、数据库、队列和文件，不要仅换回旧镜像。

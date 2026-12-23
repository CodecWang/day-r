---
title: 指定 Docker 镜像版本
description: 安装指定的发行版，或在保留现有配置的情况下切换版本。
---

[快速部署](/install/)默认使用 `latest`。如果希望每次拉取都使用同一版本，请在 [GHCR](https://github.com/CodecWang/day-r/pkgs/container/day-r) 选择已发布的 PostgreSQL 镜像标签。镜像和 `compose.yaml` 应使用同一个标签。

## 首次安装

Windows 使用[一键安装](/install/)中的 PowerShell 命令，在末尾添加 `-Version vX.Y.Z`，替换为实际版本号。

其他平台准备 Bash、Docker、curl 和 OpenSSL，进入用于长期保存数据的空目录。查看[安装脚本](https://github.com/CodecWang/day-r/blob/main/tools/configure-compose.sh)后执行：

```bash
read -r -p '版本标签（vX.Y.Z）：' version
script=$(curl -fsSL https://raw.githubusercontent.com/CodecWang/day-r/main/tools/configure-compose.sh) && DAYR_LANG=zh bash -c "$script" dayr "${version:?请提供版本号}"
```

按[安装指南](/install/#first-sign-in)继续。运行 `docker compose config --images` 可查看所选镜像。

## 已有部署切换版本

1. 先[停机、备份并检查数据库升级要求](/backup/)。不要用旧镜像直接运行新版数据库。
2. 在原部署目录下载目标版本的配置到临时文件，比较差异，保留自定义挂载及覆盖文件，再更新 `compose.yaml`。

   ```bash
   read -r -p '版本标签（vX.Y.Z）：' version
   curl -fsSL "https://raw.githubusercontent.com/CodecWang/day-r/$version/compose.yaml" -o compose.yaml.new
   diff -u compose.yaml compose.yaml.new
   ```

3. 编辑原 `.env`，将 `DAYR_IMAGE` 设为 `ghcr.io/codecwang/day-r:` 加上刚才选择的版本号。明确设置 `PHOTOS_READ_ONLY=true`（只读）或 `false`（读写），避免不同版本的默认值影响权限。保留原密码和数据路径，不要重新运行初始化脚本。
4. 检查镜像标签，确认无误后拉取并重建：

   ```sh
   docker compose config --images
   docker compose pull && docker compose up -d --wait
   docker compose ps
   ```

切回 `latest` 时同样先检查升级要求，使用[最新 Compose 配置](https://github.com/CodecWang/day-r/releases/latest/download/compose.yaml)，并设置 `DAYR_IMAGE=ghcr.io/codecwang/day-r:latest`。

# 用 Docker Compose 运行指定版本

`v0.1.3` 是旧版 MySQL 示例。以下切换步骤仅适用于相同数据库引擎的兼容版本。请勿将旧部署直接切换到 PostgreSQL 或跨引擎跟随 `latest`。

[快速部署](../README.cn.md#docker-compose)默认使用 `latest`。如果希望每次拉取都使用同一版本，请在 [GHCR](https://github.com/CodecWang/day-r/pkgs/container/day-r) 选择已发布的镜像标签，例如 `v0.1.3`。镜像和 `compose.yaml` 应使用同一个标签。

## 首次安装

按[部署说明](../README.cn.md#docker-compose)准备 Bash、Docker、curl 和 OpenSSL，进入用于长期保存数据的空目录。查看[安装脚本](../tools/configure-compose.sh)后执行，按需替换末尾版本号：

```bash
script=$(curl -fsSL https://raw.githubusercontent.com/CodecWang/day-r/main/tools/configure-compose.sh) && DAYR_LANG=zh bash -c "$script" dayr v0.1.3
```

照片目录默认读写，输入 `y` 改为只读。确认后脚本会使用相同版本的 `compose.yaml` 和镜像启动服务，显示管理员设置码。运行 `docker compose config --images` 可查看所选镜像。

## 已有部署切换版本

1. 先[停机、备份并检查数据库升级要求](../README.cn.md#operations)。不要用旧镜像直接运行新版数据库。
2. 在原部署目录下载目标版本的配置到临时文件，比较差异，保留自定义挂载及覆盖文件，再更新 `compose.yaml`。

   ```bash
   version=v0.1.3
   curl -fsSL "https://raw.githubusercontent.com/CodecWang/day-r/$version/compose.yaml" -o compose.yaml.new
   diff -u compose.yaml compose.yaml.new
   ```

3. 编辑原 `.env`，例如设置 `DAYR_IMAGE=ghcr.io/codecwang/day-r:v0.1.3`。明确设置 `PHOTOS_READ_ONLY=true`（只读）或 `false`（读写），避免不同版本的默认值影响权限。保留原密码和数据路径，不要重新运行初始化脚本。
4. 检查镜像标签，确认无误后拉取并重建：

   ```sh
   docker compose config --images
   docker compose pull && docker compose up -d --wait
   docker compose ps
   ```

切回 `latest` 时同样先检查升级要求，使用[快速部署](../README.cn.md#docker-compose)中的 Compose 配置，并设置 `DAYR_IMAGE=ghcr.io/codecwang/day-r:latest`。

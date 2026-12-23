---
title: 远程访问与运维
description: 配置 HTTPS、恢复管理员账号、排查服务异常。
---

新装用户从[首次登录](/install/#first-sign-in)开始。要添加磁盘或更新镜像，请看[多目录配置](/docker-config/#folders)和[备份与升级](/backup/)。

<a id="remote-access"></a>

## 从其他设备访问

默认只有宿主机能打开 Dayℝ。手机上的 `localhost` 指手机自己，不能用来访问 NAS。

1. 在宿主机用带有效证书的 HTTPS 反向代理转发到 `http://127.0.0.1:1224`。自定义了 Web 端口时相应替换。不要对外开放 API、PostgreSQL 或 Redis。
2. 在部署目录的 `.env` 设置 `BETTER_AUTH_URL=https://photos.example.org`，替换为浏览器实际访问的源地址，包含非标准端口，不带路径。
3. 保留 `Origin`、Cookie、`Set-Cookie` 和 `X-DayR-Request`。不要缓存 `/api/v1`。请求大小和超时需能容纳一次上传 10 个 50 MiB 文件及表单开销。
4. Docker 部署运行 `docker compose up -d --wait`，原生部署重启服务。用外部 HTTPS 地址登录，验证预览与上传。妥善保管应用数据中的 `auth.secret`。

<a id="recovery"></a>

## 管理员账号恢复

知道密码时，在 **设置 → 账号** 修改。改用户名不会退出登录，修改密码会让所有设备退出。

如果管理员无法登录，先确认操作的是正确实例和数据库。在服务器的部署目录执行：

```sh
docker compose exec api node apps/api/dist/setup.js --reset
```

源码部署在仓库根目录执行 `pnpm auth:reset`。核对管理员身份后输入 `RESET`。原管理员会话将失效，刷新网页并用新设置码重新认领。成员关系、源、相册、评分和置顶信息都会保留。**不要清空数据库。**

## 服务异常

| 现象                 | 先检查                                                                                                           |
| -------------------- | ---------------------------------------------------------------------------------------------------------------- |
| 启动失败或 502       | `docker compose ps -a` 和 `docker compose logs --tail=100 schema api worker web`，核对端口、数据库初始化和 Redis |
| 登录被拒绝           | 浏览器地址、`WEB_PORT`、`BETTER_AUTH_URL`、代理请求头和设置码有效期                                              |
| 文件夹为空或上传失败 | 宿主机挂载、Docker 文件共享、源是否启用和目标目录写权限                                                          |
| 扫描停滞或无预览     | Worker 日志、Redis、剩余空间及格式支持；网络盘事件不可靠时使用定时扫描                                           |

<a id="maps"></a>

## 离线地图维护

兼任系统管理员的图库所有者可在 **设置 → 地图** 下载或导入 PMTiles 底图和 WGS84 GeoJSON 行政区边界。安装包在各图库间共享，位于应用数据的 `maps/` 下，确认更新后无需重启。旧照片缺少位置时可检查 [GPS 回填条件](https://github.com/CodecWang/day-r/blob/main/apps/worker/README.md#one-off-gps-backfill)。

导入前确认许可、文件大小和发布方校验值，并调整反向代理的上传限制及超时。选择文件，填写来源署名，点击「上传并安装」，上传期间不要关闭页面。完成后在「探索」检查一张有 GPS 的照片，无需重新扫描。

边界文件须符合[字段规范](https://github.com/CodecWang/day-r/blob/main/docs/product-specs/places.md#boundary-input-contract)。例如，确认 `NAME_1`、`NAME_2` 和 `NAME_3` 分别对应省、市、区后，可用 `jq` 转换：

```sh
jq '.features |= map(.properties |= {
  province: .NAME_1, city: .NAME_2, district: .NAME_3
})' districts.geojson > places.geojson
```

如需替换下载列表，按[目录格式](https://github.com/CodecWang/day-r/blob/main/docs/product-specs/places.md#administrator-download-catalog)创建 `maps/catalog.json`。写入 `[]` 禁用下载，删除该文件恢复内置列表。

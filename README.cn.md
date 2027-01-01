<p align="center">
  <img src="apps/docs/public/orbit.svg" width="88" height="88" alt="DayR 星轨标志">
</p>

<h1 align="center">Dayℝ</h1>
<p align="center"><strong>你的每一天，都在这。</strong></p>
<p align="center"><a href="LICENSE"><img src="https://img.shields.io/badge/license-AGPL--3.0--only-blue" alt="开源协议：AGPL-3.0-only"></a></p>
<p align="center"><a href="README.md">English</a> · <strong>简体中文</strong></p>
<p align="center"><a href="https://dayr-demo.codec.wang/">在线演示</a> · <a href="https://dayr.codec.wang/">使用指南</a> · <a href="docs/README.md">开发者文档</a></p>

Dayℝ 是一款高性能、自部署的 AI 照片管理应用，兼具流畅的交互动效与隐私优先的设计。支持多用户，可灵活配置权限。

![Dayℝ 照片墙、相册和添加照片界面](apps/docs/public/dayr-3.webp)

<a id="docker-compose"></a>

## 开始使用

推荐使用 Docker Compose 部署 Dayℝ，详见[安装指南](https://dayr.codec.wang/install/)。

<a id="https"></a>
<a id="operations"></a>

高级部署：[手动配置 Docker](https://dayr.codec.wang/docker-config/) · [非 Docker 部署](https://dayr.codec.wang/native/) · [HTTPS 远程访问](https://dayr.codec.wang/operations/#remote-access) · [备份与升级](https://dayr.codec.wang/backup/)

<a id="development"></a>

## 开发者上手

需要 Node.js 26 和 pnpm 12.x。推荐启动 Docker，让初始化脚本创建独立的 PostgreSQL 和 Redis。不要连接生产数据库或队列。

<a id="start-dev"></a>

```sh
git clone https://github.com/CodecWang/day-r.git
cd day-r
pnpm dev:setup
pnpm dev
```

已有数据库和 Redis 可选方式 2，手动配置选方式 3。启动后打开 [localhost:1224](http://localhost:1224)。设置码过期时运行 `pnpm auth:setup`。

如需 [HTTPS 开发或在可信局域网内跨设备访问](docs/dev-https.md#中文)，用 `pnpm dev:https` 代替 `pnpm dev`。

[环境配置与测试](docs/development.md#development-commands) · [预览文档站](docs/development.md#user-guide) · [Web](apps/web/README.md) · [API](apps/api/README.md) · [Worker](apps/worker/README.md)

## 开源协议

除另有说明外，Dayℝ 的自有代码采用 [GNU Affero 通用公共许可证，仅第 3 版](LICENSE)（`AGPL-3.0-only`）。如果你修改了 Dayℝ，并让用户通过网络与修改版交互，必须在显著位置向这些用户提供免费获取该版本对应源码的途径（第 13 条）。

此次变更不撤销早期版本已授予的 MIT 许可。依赖、模型和地图数据适用各自的许可，详见[第三方声明](THIRD_PARTY_NOTICES.md)。提交贡献前请阅读[贡献指南](CONTRIBUTING.md)。

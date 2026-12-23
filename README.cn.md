<p align="center">
  <img src="apps/docs/public/orbit.svg" width="88" height="88" alt="DayR 星轨标志">
</p>

<h1 align="center">Dayℝ</h1>
<p align="center"><strong>你的每一天，都在这。</strong></p>
<p align="center"><a href="README.md">English</a> · 简体中文 · <a href="https://dayr.codec.wang/">使用指南</a></p>

Dayℝ 是一款高性能、自部署的 AI 照片管理应用，兼具流畅的交互动效与隐私优先的设计。支持家庭多用户管理与照片共享。

![Dayℝ 照片墙、相册和添加照片界面](apps/docs/public/dayr-3.webp)

<a id="docker-compose"></a>

## 开始使用

准备好 Docker Compose 2.20+、照片目录和一个单独的空目录，按[安装指南](https://dayr.codec.wang/install/)选择适合你系统的命令。[仓库内查看](apps/docs/src/content/docs/install.md)

<a id="first-sign-in"></a>

安装后，在 **15 分钟内**用终端显示的设置码创建管理员账号。接下来可以[导入照片](https://dayr.codec.wang/import/)、[邀请家人](https://dayr.codec.wang/family/)或[查看常见问题](https://dayr.codec.wang/help/)。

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

[环境配置与测试](docs/development.md#development-commands) · [预览文档站](docs/development.md#user-guide) · [Web](apps/web/README.md) · [API](apps/api/README.md) · [Worker](apps/worker/README.md)

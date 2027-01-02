<p align="right"><a href="README.cn.md">简体中文</a></p>

<p align="center">
  <img src="apps/docs/public/orbit.svg" width="88" height="88" alt="DayR Orbit logo">
</p>

<h1 align="center">Dayℝ</h1>
<p align="center"><strong>Your days, all here.</strong></p>
<p align="center"><a href="https://dayr-demo.codec.wang/">Try demo</a> · <a href="https://dayr.codec.wang/en/">User guide</a> · <a href="docs/README.md">Developer docs</a></p>

Dayℝ is a fast, self-hosted AI photo management app with fluid animations and a privacy-first design. Multi-user support with flexible permissions.

![Dayℝ photo grid, albums and Add photos dialog](apps/docs/public/dayr-3.webp)

<a id="docker-compose"></a>

## Get started

We recommend Docker Compose for deploying Dayℝ. See the [installation guide](https://dayr.codec.wang/en/install/).

[Manual Docker configuration](https://dayr.codec.wang/en/docker-config/) · [Native installation](https://dayr.codec.wang/en/native/) · [Remote access over HTTPS](https://dayr.codec.wang/en/operations/#remote-access) · [Backup and updates](https://dayr.codec.wang/en/backup/)

<a id="development"></a>

## Developer setup

Use Node.js 26 and pnpm 12.x. Start Docker to let setup create dedicated PostgreSQL and Redis services. Never use a production database or queue.

<a id="start-dev"></a>

```sh
git clone https://github.com/CodecWang/day-r.git
cd day-r
pnpm dev:setup
pnpm dev
```

Choose option 2 for existing services or 3 for manual configuration. Open [localhost:1224](http://localhost:1224) after startup. Run `pnpm auth:setup` if the code expires.

For [HTTPS development or access from other devices on a trusted LAN](docs/dev-https.md), run `pnpm dev:https` instead of `pnpm dev`.

[Environment and tests](docs/development.md#development-commands) · [Preview the guide](docs/development.md#user-guide) · [Web](apps/web/README.md) · [API](apps/api/README.md) · [Worker](apps/worker/README.md)

## License

[![License: AGPL-3.0-only](https://img.shields.io/badge/license-AGPL--3.0--only-blue)](LICENSE)

Dayℝ's original code is licensed under the [GNU Affero General Public License, version 3 only](LICENSE) (`AGPL-3.0-only`).

Dependencies, models and map data retain their own licenses. See [third-party notices](THIRD_PARTY_NOTICES.md) and the [contribution guide](CONTRIBUTING.md).

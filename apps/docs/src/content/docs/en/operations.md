---
title: Remote access and operations
description: Configure HTTPS, recover administrator access and diagnose service failures.
---

New installation? Start with [first sign-in](/en/install/#first-sign-in). To add a disk or update images, see [additional mounts](/en/docker-config/#folders) and [backup and updates](/en/backup/).

<a id="remote-access"></a>

## Connect from another device

Only the host can reach Dayℝ by default. On a phone, `localhost` points to the phone, not your NAS.

1. On the host, proxy HTTPS with a valid certificate to `http://127.0.0.1:1224`. Substitute your Web port if different. Keep API, PostgreSQL and Redis private.
2. Set `BETTER_AUTH_URL=https://photos.example.org` in the deployment `.env`. Use the exact browser origin including any nonstandard port, without a path.
3. Forward `Origin`, cookies, `Set-Cookie` and `X-DayR-Request`. Don’t cache `/api/v1`. Allow enough time and request size for 10 files of 50 MiB each plus multipart overhead.
4. Run `docker compose up -d --wait` or restart native services. Verify sign-in, previews and uploads over HTTPS. Protect and persist `auth.secret` in application data.

<a id="recovery"></a>

## Recover the administrator account

Use **Settings → Account** with your current password. Renaming keeps devices signed in; changing the password signs out all devices.

If locked out, verify the installation and database. In the deployment folder on the server, run:

```sh
docker compose exec api node apps/api/dist/setup.js --reset
```

For source installations run `pnpm auth:reset` from the repository root. Verify the administrator before typing `RESET`. This revokes administrator sessions and prints a new setup code. Reload Web and reclaim the account. Memberships, sources, albums, ratings and pins are preserved. **Never clear PostgreSQL to reset a password.**

## Diagnose service failures

| Symptom                           | Check first                                                                                                                         |
| --------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| Startup failure or 502            | `docker compose ps -a` and `docker compose logs --tail=100 schema api worker web`; check ports, PostgreSQL initialization and Redis |
| Sign-in rejected                  | Browser origin, `WEB_PORT`, `BETTER_AUTH_URL`, proxy headers and setup code expiry                                                  |
| Empty folders or failed uploads   | Host mounts, Docker file sharing, enabled sources and destination write permissions                                                 |
| Stalled scans or missing previews | Worker logs, Redis, free space and decoder support. Use scheduled scans for unreliable network filesystem events                    |

<a id="maps"></a>

## Maintain offline maps

Library owners who are also system administrators can download or import PMTiles basemaps and WGS84 GeoJSON boundaries in **Settings → Map**. All libraries share the packages under `maps/` in application data. Confirmed updates take effect without a restart. For older photos, check the [GPS backfill requirements](https://github.com/CodecWang/day-r/blob/main/apps/worker/README.md#one-off-gps-backfill).

Check the license, size and publisher’s checksum. Allow sufficient upload size and timeout on the proxy. Choose the file, supply attribution and select **Upload and install**. Keep the page open during upload. Verify a known GPS photo in Explore without rescanning.

Follow the [boundary input contract](https://github.com/CodecWang/day-r/blob/main/docs/product-specs/places.md#boundary-input-contract). For example, **only** if `NAME_1`, `NAME_2` and `NAME_3` correspond to province, city and district in your region, adapt the fields with `jq`:

```sh
jq '.features |= map(.properties |= {
  province: .NAME_1, city: .NAME_2, district: .NAME_3
})' districts.geojson > places.geojson
```

To replace the download list, create `maps/catalog.json` using the [catalog format](https://github.com/CodecWang/day-r/blob/main/docs/product-specs/places.md#administrator-download-catalog). Use `[]` to disable downloads or remove the file to restore the built-in list.

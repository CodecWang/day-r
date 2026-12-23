---
title: Pin a Docker version
description: Install a specific release or change versions without replacing your settings.
---

The [installer](/en/install/) defaults to `latest`. To pin a version, choose a published PostgreSQL release on [GHCR](https://github.com/CodecWang/day-r/pkgs/container/day-r). Use the same tag for the image and `compose.yaml`.

## New installation

On Windows, append `-Version vX.Y.Z` to the [PowerShell command](/en/install/) with the actual tag. On other systems, use Bash with Docker, curl and OpenSSL in an empty deployment directory. Review the [installer](https://github.com/CodecWang/day-r/blob/main/tools/configure-compose.sh) before running:

```bash
read -r -p 'Release tag (vX.Y.Z): ' version
script=$(curl -fsSL https://raw.githubusercontent.com/CodecWang/day-r/main/tools/configure-compose.sh) && DAYR_LANG=en bash -c "$script" dayr "${version:?Set the release tag}"
```

Continue with [first sign-in](/en/install/#first-sign-in). Check the selected image with `docker compose config --images`.

## Change an existing installation

1. [Stop, back up and check database requirements](/en/backup/). Never run an older image against a newer database.
2. In your original deployment folder, compare the target configuration with yours. Merge changes into `compose.yaml` while retaining custom mounts and overrides.

   ```bash
   read -r -p 'Release tag (vX.Y.Z): ' version
   curl -fsSL "https://raw.githubusercontent.com/CodecWang/day-r/$version/compose.yaml" -o compose.yaml.new
   diff -u compose.yaml compose.yaml.new
   ```

3. In `.env`, set `DAYR_IMAGE` to `ghcr.io/codecwang/day-r:` followed by the tag. Set `PHOTOS_READ_ONLY` explicitly to `true` or `false`. Keep existing passwords and paths. Don’t rerun the installer.
4. [Validate the images and start the services](/en/docker-config/#start).

To return to `latest`, check upgrade requirements, merge the [latest Compose configuration](https://github.com/CodecWang/day-r/releases/latest/download/compose.yaml) and set `DAYR_IMAGE=ghcr.io/codecwang/day-r:latest`.

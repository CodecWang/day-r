---
title: Install on a computer or NAS
description: Start Dayℝ with Docker Compose and create your administrator account.
---

Have an invitation? [Join your family’s library](/en/family/) instead. You don’t need another installation.

## Prepare two folders

Choose a device that will stay on when your family wants to browse. Install Docker Desktop (Linux containers on Windows) or Docker Engine with Compose 2.20 or later.

- **Photos:** Your originals, for example `/volume1/photos` or `D:\Photos`. Leave existing files in place.
- **Deployment:** A separate, empty folder for configuration and application data. Keep it outside the photos folder.

## Start Dayℝ

On the host, open a terminal in the empty deployment folder. Run only the command for your system. It downloads and runs the installer from the official Dayℝ repository.

### macOS, Linux or NAS (Bash)

```bash
script=$(curl -fsSL https://raw.githubusercontent.com/CodecWang/day-r/main/tools/configure-compose.sh) && DAYR_LANG=en bash -c "$script" dayr
```

### Windows (PowerShell)

```powershell
& ([scriptblock]::Create((Invoke-RestMethod 'https://raw.githubusercontent.com/CodecWang/day-r/main/tools/configure-compose.ps1'))) -Language en
```

<a id="first-sign-in"></a>

## Create the administrator account

1. Enter the full path to your photos. Press Enter to allow uploads, or type `n` for read-only access.
2. Check the folder and permissions. Enter `y` to start the services. Keep the setup code in the terminal private.
3. Open [localhost:1224](http://localhost:1224) on the host. For a NAS or another device, set up HTTPS as described below and open that address instead.
4. Within **15 minutes**, enter the code and choose an administrator username and a 12–128 character password. [Code expired?](/en/help/#setup)

Next, [import photos](/en/import/) and [invite your family](/en/family/). Never share your setup code.

:::caution[Access from another device]
Configure an [HTTPS reverse proxy](/en/operations/#remote-access) first. Keep internal services private.
:::

Other options: [Manual Docker configuration](/en/docker-config/) · [Pin a version](/en/docker-version/) · [Run without Docker](/en/native/)

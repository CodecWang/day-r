---
title: 在电脑或 NAS 上安装
description: 用 Docker Compose 启动 Dayℝ，创建第一个管理员账号。
---

家人已经发来了邀请？[直接加入图库](/family/)，不需要再安装一套 Dayℝ。

## 准备两个文件夹

选一台家人看照片时能保持开机的设备。安装 Docker Desktop（Windows 使用 Linux 容器），或 Docker Engine 和 Docker Compose 2.20 以上版本。

- **照片目录**：存放原图，例如 `/volume1/photos` 或 `D:\Photos`。已有照片不用搬家。
- **部署目录**：单独的空文件夹，用于保存配置和应用数据。不要放在照片目录里面。

## 启动服务

在运行 Dayℝ 的设备上打开终端，进入空的部署目录。只执行对应系统的一段命令。脚本从 Dayℝ 官方仓库下载并运行。

### macOS、Linux 或 NAS（Bash）

```bash
script=$(curl -fsSL https://raw.githubusercontent.com/CodecWang/day-r/main/tools/configure-compose.sh) && DAYR_LANG=zh bash -c "$script" dayr
```

### Windows（PowerShell）

```powershell
& ([scriptblock]::Create((Invoke-RestMethod 'https://raw.githubusercontent.com/CodecWang/day-r/main/tools/configure-compose.ps1'))) -Language zh
```

## 创建管理员账号

1. 输入照片目录的完整路径。想用手机上传就按回车保留读写权限；只想浏览原有照片可输入 `n` 选择只读。
2. 核对目录和权限，输入 `y` 确认。等服务启动，保留终端里的管理员设置码。
3. 在本机打开 [localhost:1224](http://localhost:1224)。默认只允许本机访问。如果部署在 NAS 上，请先按下方说明配置 HTTPS 反向代理，再打开配置好的网址。
4. 在 **15 分钟内**输入设置码，创建管理员账号，设置 12–128 个字符的密码。[设置码过期了？](/help/#setup)

不要把设置码发给家人。登录后先[导入照片](/import/)，再[创建邀请链接](/family/)。

:::caution[需要外网访问？]
在同一台设备上将 HTTPS 反向代理指向 `127.0.0.1:1224`。将 `BETTER_AUTH_URL` 设为浏览器访问的完整源地址（例如 `https://photos.example.org`），然后在部署目录运行 `docker compose up -d --wait`。不要直接开放数据库、API 或缓存端口。详见[远程访问说明](https://github.com/CodecWang/day-r/blob/main/docs/operations.md#remote-access)。
:::

---
title: 在电脑或 NAS 上安装
description: 用 Docker Compose 启动 Dayℝ，创建第一个管理员账号。
---

家人已经发来了邀请？[直接加入图库](/family/)，不需要再安装一套 Dayℝ。

## 准备两个目录

推荐使用 Docker 安装 Dayℝ，并选择能长期开机的设备，例如 NAS 或家用服务器。

- **照片目录**：存放原图，例如 `/volume1/photos` 或 `D:\Photos`。已有照片不用搬家。
- **部署目录**：单独的空文件夹，用于保存配置和应用数据。不要放在照片目录里面。

## 启动服务

打开终端，进入空的部署目录，执行下面的命令。脚本从 Dayℝ 官方仓库下载并运行。

### macOS、Linux 或 NAS（Bash）

```bash
script=$(curl -fsSL https://raw.githubusercontent.com/CodecWang/day-r/main/tools/configure-compose.sh) && DAYR_LANG=zh bash -c "$script" dayr
```

### Windows（PowerShell）

```powershell
& ([scriptblock]::Create((Invoke-RestMethod 'https://raw.githubusercontent.com/CodecWang/day-r/main/tools/configure-compose.ps1'))) -Language zh
```

<a id="first-sign-in"></a>

## 创建管理员账号

1. 输入照片目录的完整路径。推荐保留读写权限以启用上传等功能，只想浏览照片可输入 `n` 选择只读。
2. 核对目录和权限，输入 `y` 确认。等服务启动，保留终端里的管理员设置码。
3. 在本机打开 [localhost:1224](http://localhost:1224)，默认只允许本机访问。
4. 在 **15 分钟内**输入设置码，创建管理员账号，设置 12–128 个字符的密码。[设置码过期了？](/help/#setup)

不要把设置码发给家人。登录后先[导入照片](/import/)，再[创建邀请链接](/family/)。

:::caution[需要外网访问？]
先按[远程访问说明](/operations/#remote-access)配置 HTTPS 反向代理，不要直接开放内部服务端口。
:::

其他部署方式：[手动配置 Docker](/docker-config/) · [指定版本](/docker-version/) · [非 Docker 部署](/native/)

param(
  [ValidatePattern('^(latest|v[0-9]+\.[0-9]+\.[0-9]+)$')]
  [string]$Version = 'latest',
  [ValidateSet('en', 'zh')]
  [string]$Language = 'en'
)

$ErrorActionPreference = 'Stop'

function Text($en, $zh) {
  if ($Language -eq 'zh') { return $zh }
  return $en
}

function Invoke-Docker {
  & docker @args
  if ($LASTEXITCODE -ne 0) { throw (Text 'Docker command failed.' 'Docker 命令执行失败。') }
}

function New-Hex([int]$size) {
  $bytes = [byte[]]::new($size)
  $rng = [Security.Cryptography.RandomNumberGenerator]::Create()
  try { $rng.GetBytes($bytes) } finally { $rng.Dispose() }
  return [BitConverter]::ToString($bytes).Replace('-', '').ToLowerInvariant()
}

function Get-Directory([string]$path) {
  if ($path -notmatch '^(?:[A-Za-z]:[\\/]|[\\/]{2}[^\\/]+[\\/][^\\/]+)') {
    throw (Text 'Enter a full drive or UNC path.' '请输入完整的盘符路径或 UNC 路径。')
  }
  $item = Get-Item -LiteralPath $path -Force
  if ($item -isnot [IO.DirectoryInfo] -or !$item.Parent -or $item.FullName -match "['`r`n]") {
    throw (Text 'Choose a non-root folder without single quotes or line breaks.' '请选择非根目录，路径不能有单引号或换行。')
  }
  for ($parent = $item; $parent; $parent = $parent.Parent) {
    if ($parent.Attributes -band [IO.FileAttributes]::ReparsePoint) {
      throw (Text 'Use the physical folder instead of a link or junction.' '请使用实际目录，不要使用链接或联接点。')
    }
  }
  return $item.FullName.TrimEnd('\')
}

Write-Host (Text 'DayR · New installation' 'DayR · 首次安装')
$dir = Get-Directory (Get-Location).ProviderPath
if (Get-ChildItem -LiteralPath $dir -Force | Select-Object -First 1) {
  throw (Text 'Run in an empty directory. Existing installs are not overwritten.' '请在空目录中运行，不会覆盖已有部署。')
}
foreach ($key in 'COMPOSE_FILE','COMPOSE_PROJECT_NAME','COMPOSE_ENV_FILES','COMPOSE_DISABLE_ENV_FILE',
  'PHOTOS_DIR','PHOTOS_READ_ONLY','DAYR_DB_PASSWORD','POSTGRES_PASSWORD','DAYR_IMAGE','DATA_DIR',
  'WEB_PORT','LIBRARY_TIME_ZONE','BETTER_AUTH_URL') {
  if (Test-Path "Env:$key") { throw (Text "Unset $key before installing." "请先清除环境变量 $key。") }
}
$composeVersion = Invoke-Docker compose version --short
if ($composeVersion -notmatch '^v?(\d+\.\d+)' -or [version]$Matches[1] -lt [version]'2.20') {
  throw (Text 'Docker Compose 2.20 or newer is required.' '需要 Docker Compose 2.20 或更高版本。')
}
if ((Invoke-Docker info --format '{{.OSType}}') -ne 'linux') {
  throw (Text 'Switch Docker Desktop to Linux containers.' '请将 Docker Desktop 切换到 Linux 容器。')
}
$webUrl = 'http://localhost:1224'
Write-Host "  ✓ Docker Compose $composeVersion"
$photos = Get-Directory (Read-Host (Text 'Photos directory (absolute path)' '存放照片的目录（绝对路径）'))
if ("$dir\".StartsWith("$photos\", [StringComparison]::OrdinalIgnoreCase) -or
    "$photos\".StartsWith("$dir\", [StringComparison]::OrdinalIgnoreCase)) {
  throw (Text 'Keep photos separate from the installation folder.' '照片目录和部署目录不能重叠。')
}
$answer = Read-Host (Text 'Keep read/write access and uploads enabled (recommended)? [Y/n]' '默认允许读写和上传（推荐），是否保持？[Y/n]')
if ($answer -notmatch '^(y(es)?|n(o)?)?$') { throw (Text 'Enter y or n.' '请输入 y 或 n。') }
$readOnly = ($answer -match '^n').ToString().ToLowerInvariant()

$url = if ($Version -eq 'latest') {
  'https://github.com/CodecWang/day-r/releases/latest/download/compose.yaml'
} else {
  "https://raw.githubusercontent.com/CodecWang/day-r/$Version/compose.yaml"
}
$temp = Join-Path $dir ('.dayr-' + (New-Hex 8))
$null = New-Item -ItemType Directory -Path $temp
try {
  $yaml = Join-Path $temp 'compose.yaml'
  $override = Join-Path $temp 'compose.override.yaml'
  $config = Join-Path $temp '.env'
  Write-Host (Text '› Downloading Compose configuration' '› 下载 Compose 配置')
  Invoke-WebRequest -UseBasicParsing -Uri $url -OutFile $yaml
  if (!(Select-String -LiteralPath $yaml -SimpleMatch 'DAYR_DB_PASSWORD' -Quiet)) {
    throw (Text 'A PostgreSQL release is required.' '请使用 PostgreSQL 版部署文件。')
  }
  # Linux ownership and permissions are not portable to NTFS bind mounts.
  [IO.File]::WriteAllText($override, @'
services:
  schema:
    volumes: ["appdata:/appdata"]
  api:
    volumes: ["appdata:/data"]
  worker:
    volumes: ["appdata:/data"]
  postgres:
    volumes: ["postgres:/var/lib/postgresql/data"]
  redis:
    volumes: ["redis:/data"]
volumes:
  appdata:
  postgres:
  redis:
'@)
  [IO.File]::WriteAllText($config, '')
  $acl = [Security.AccessControl.FileSecurity]::new()
  $acl.SetAccessRuleProtection($true, $false)
  $acl.AddAccessRule([Security.AccessControl.FileSystemAccessRule]::new(
    [Security.Principal.WindowsIdentity]::GetCurrent().User, 'FullControl', 'Allow'))
  Set-Acl -LiteralPath $config -AclObject $acl
  [IO.File]::WriteAllLines($config, [string[]]@(
    "COMPOSE_PROJECT_NAME=dayr-$(New-Hex 6)"
    "DAYR_IMAGE=ghcr.io/codecwang/day-r:$Version"
    "PHOTOS_DIR='$($photos.Replace('\', '/'))'"
    "PHOTOS_READ_ONLY=$readOnly"
    "DAYR_DB_PASSWORD=$(New-Hex 32)"
    "POSTGRES_PASSWORD=$(New-Hex 32)"
  ))
  Invoke-Docker compose --project-directory $dir --env-file $config -f $yaml -f $override config --quiet
  $access = if ($readOnly -eq 'true') { Text 'read-only' '只读' } else { Text 'read/write' '读写' }
  Write-Host "`n  DayR $Version`n  $(Text 'Install in' '部署目录'): $dir`n  $(Text 'Photos' '照片目录'): $photos ($access)`n  Web: $webUrl"
  Write-Host (Text 'Application data, PostgreSQL and Redis use Docker volumes.' '应用数据、PostgreSQL 和 Redis 将保存在 Docker 卷中。')
  $confirm = Read-Host (Text 'Save configuration, pull images and start DayR? [y/N]' '保存配置、拉取镜像并启动？[y/N]')
  if ($confirm -notmatch '^y(es)?$') {
    Write-Host (Text 'Cancelled. Nothing installed.' '已取消，未安装。')
    return
  }
  foreach ($file in '.env','compose.yaml','compose.override.yaml') {
    [IO.File]::Move((Join-Path $temp $file), (Join-Path $dir $file))
  }
} finally {
  foreach ($file in '.env','compose.yaml','compose.override.yaml') {
    [IO.File]::Delete((Join-Path $temp $file))
  }
  [IO.Directory]::Delete($temp)
}
Write-Host (Text '✓ Configuration saved. Keep .env private.' '✓ 配置已保存，请妥善保管 .env。')
Write-Host (Text '› Pulling images and waiting for services' '› 拉取镜像并等待服务就绪')
try {
  Invoke-Docker compose pull
  Invoke-Docker compose up -d --wait
} catch {
  throw (Text 'Keep the configuration. Check docker compose ps and logs, then retry docker compose up -d --wait.' '请保留配置，检查 docker compose ps 和 logs，修复后重试 docker compose up -d --wait。')
}
Write-Host (Text '✓ DayR is running' '✓ DayR 已启动')
try {
  Invoke-Docker compose exec -T api node apps/api/dist/setup.js
} catch {
  throw (Text 'Services are running. Retry docker compose exec api node apps/api/dist/setup.js' '服务已启动。请重试 docker compose exec api node apps/api/dist/setup.js')
}
Write-Host (Text "Enter the code above to create your admin account at $webUrl" "使用上方设置码创建管理员账号：$webUrl")
Write-Host (Text 'After signing in, add your photo folder as a content source.' '登录后，将照片目录添加为内容源。')
Write-Host (Text 'Code expired? Run in the deployment directory: docker compose exec api node apps/api/dist/setup.js' '设置码过期？在部署目录运行：docker compose exec api node apps/api/dist/setup.js')
Write-Host (Text 'Local access only. For remote access, configure an HTTPS reverse proxy.' '仅限本机访问，如需远程访问请配置 HTTPS 反向代理。')

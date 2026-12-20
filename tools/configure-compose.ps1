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
$photos = Get-Directory (Read-Host (Text 'Existing photo folder (e.g. D:\Photos)' '已有照片目录（例如 D:\Photos）'))
if ("$dir\".StartsWith("$photos\", [StringComparison]::OrdinalIgnoreCase) -or
    "$photos\".StartsWith("$dir\", [StringComparison]::OrdinalIgnoreCase)) {
  throw (Text 'Keep photos separate from the installation folder.' '照片目录和部署目录不能重叠。')
}
$answer = Read-Host (Text 'Photos allow uploads by default. Mount read-only instead? [y/N]' '默认允许上传，是否改为只读？[y/N]')
if ($answer -notmatch '^(y(es)?|n(o)?)?$') { throw (Text 'Enter y or n.' '请输入 y 或 n。') }
$readOnly = ($answer -match '^y').ToString().ToLowerInvariant()
$port = Read-Host (Text 'Local web port [1224]' '本机 Web 端口 [1224]')
if (!$port) { $port = '1224' }
if ($port -notmatch '^[1-9][0-9]{0,4}$' -or [int]$port -gt 65535) {
  throw (Text 'Use a port from 1 to 65535.' '端口范围为 1–65535。')
}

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
    "WEB_PORT=$port"
    "DAYR_DB_PASSWORD=$(New-Hex 32)"
    "POSTGRES_PASSWORD=$(New-Hex 32)"
  ))
  Invoke-Docker compose --project-directory $dir --env-file $config -f $yaml -f $override config --quiet
  $access = if ($readOnly -eq 'true') { Text 'read-only' '只读' } else { Text 'read/write' '读写' }
  Write-Host "`nDayR $Version · $dir`n$photos ($access)`nhttp://localhost:$port"
  Write-Host (Text 'Application data, PostgreSQL and Redis use Docker volumes.' '应用数据、PostgreSQL 和 Redis 将保存在 Docker 卷中。')
  $confirm = Read-Host (Text 'Save configuration, pull images and start? [y/N]' '保存配置、拉取镜像并启动？[y/N]')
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
Write-Host (Text 'Keep .env private. If startup fails, check docker compose ps -a and logs.' '请妥善保管 .env。启动失败时检查 docker compose ps -a 和日志。')
Invoke-Docker compose pull
Invoke-Docker compose up -d --wait
Invoke-Docker compose exec -T api node apps/api/dist/setup.js
Write-Host (Text "Open http://localhost:$port within 15 minutes and add your photo folder." "请在 15 分钟内打开 http://localhost:$port 设置管理员并添加照片目录。")

$ErrorActionPreference = 'Stop'
$root = (Get-Location).ProviderPath
$installer = Join-Path $root 'tools/configure-compose.ps1'
$work = Join-Path ([IO.Path]::GetTempPath()) ("dayr-" + [guid]::NewGuid())
$photos = New-Item -ItemType Directory -Path (Join-Path $work 'Family 照片') -Force
$install = New-Item -ItemType Directory -Path (Join-Path $work 'install')

# Hosted Windows runners don't provide a Linux Docker Desktop daemon.
function Invoke-WebRequest {
  param([switch]$UseBasicParsing, $Uri, $OutFile)
  Copy-Item -LiteralPath (Join-Path $root 'compose.yaml') -Destination $OutFile
}
function docker {
  $global:LASTEXITCODE = 0
  $command = $args -join ' '
  $calls.Add($command)
  if ($command -eq 'compose version --short') { return '2.30.0' }
  if ($args[0] -eq 'info') { return 'linux' }
  if ($command -like '*config --quiet') {
    $envFile = $args[[array]::IndexOf($args, '--env-file') + 1]
    if ([IO.File]::ReadAllLines($envFile) -notcontains "PHOTOS_READ_ONLY=$expectedReadOnly") {
      throw 'Unexpected photo permissions'
    }
  }
}
function Read-Host {
  return $answers.Dequeue()
}

$calls = [Collections.Generic.List[string]]::new()
Push-Location $install.FullName
try {
  $expectedReadOnly = 'false'
  foreach ($choice in '', 'y') {
    $answers = [Collections.Queue]::new(@($photos.FullName, $choice, 'n'))
    & $installer
    if ((Get-ChildItem -Force) -or $calls.Contains('compose pull')) { throw 'Cancellation left state' }
  }
  $expectedReadOnly = 'true'
  $answers = [Collections.Queue]::new(@($photos.FullName, 'n', 'y'))
  & $installer -Language zh -Version v1.2.3
  $config = [IO.File]::ReadAllLines((Join-Path $install.FullName '.env'))
  if ($config -notcontains "PHOTOS_DIR='$($photos.FullName.Replace('\','/'))'" -or
      $config -notcontains 'PHOTOS_READ_ONLY=true' -or ($config -match '^WEB_PORT=') -or
      $config -notcontains 'DAYR_IMAGE=ghcr.io/codecwang/day-r:v1.2.3' -or
      !(Test-Path compose.override.yaml) -or !(Get-Acl .env).AreAccessRulesProtected -or
      !$calls.Contains('compose up -d --wait') -or !$calls.Contains('compose exec -T api node apps/api/dist/setup.js')) {
    throw 'Unexpected Windows installation'
  }
  try { & $installer; throw 'Existing files not protected' }
  catch { if ($_.Exception.Message -notlike '*empty directory*') { throw } }
} finally {
  Pop-Location
  foreach ($file in '.env','compose.yaml','compose.override.yaml') {
    [IO.File]::Delete((Join-Path $install.FullName $file))
  }
  [IO.Directory]::Delete($install.FullName)
  [IO.Directory]::Delete($photos.FullName)
  [IO.Directory]::Delete($work)
}

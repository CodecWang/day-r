#!/usr/bin/env bash
set -euo pipefail
umask 077

text() {
  case ${DAYR_LANG:-${LANG:-en}} in
    zh*) printf '%s' "$1" ;;
    *) printf '%s' "$2" ;;
  esac
}

fail() {
  printf '✗ %s\n' "$(text "$@")" >&2
  exit 1
}

ask() {
  printf '  ? %s ' "$(text "$@")" >&2
  IFS= read -r answer || fail '未读取到输入，安装已取消。' 'No input. Installation cancelled.'
}

download() {
  local status
  if [[ $version == latest ]]; then
    status=$(curl --proto '=https' -sSL -o "$tmp/compose.yaml" -w '%{http_code}' \
      https://github.com/CodecWang/day-r/releases/latest/download/compose.yaml)
    case $status in
      200) return ;;
      404)
        version=v0.1.3
        text '  ! 暂无最新版附件，改用固定版本 v0.1.3。' '  ! Latest asset unavailable. Pinning v0.1.3.'
        printf '\n' ;;
      *) fail "下载失败：HTTP $status" "Download failed: HTTP $status" ;;
    esac
  fi
  curl --proto '=https' -fsSL "https://raw.githubusercontent.com/CodecWang/day-r/$version/compose.yaml" \
    -o "$tmp/compose.yaml"
}

cleanup() {
  rm -f "$tmp/compose.yaml" "$tmp/.env"
  rmdir "$tmp"
}

main() {
  version=${1:-latest}
  [[ $version == latest || $version =~ ^v[0-9]+\.[0-9]+\.[0-9]+$ ]] ||
    fail '请使用 latest 或版本号，例如 v0.1.3。' 'Use latest or a tag such as v0.1.3.'
  printf '\nDayR · %s\n\n' "$(text '首次安装' 'New installation')"
  local dir photos readonly_photos access port db root project compose_version
  dir=$(pwd -P)
  shopt -s nullglob dotglob
  local files=(*)
  [[ ${#files[@]} == 0 && $dir != / && -w . ]] ||
    fail '请在可写的空目录运行，不会覆盖已有部署。' 'Run in an empty writable directory. Existing installs are not overwritten.'
  for tool in docker curl openssl; do
    command -v "$tool" >/dev/null || fail "未安装 $tool。" "Missing command: $tool."
  done
  compose_version=$(docker compose version --short) || fail '需要 Docker Compose。' 'Docker Compose is required.'
  [[ $compose_version =~ ^v?([0-9]+)\.([0-9]+) ]] &&
    (( BASH_REMATCH[1] > 2 || (BASH_REMATCH[1] == 2 && BASH_REMATCH[2] >= 20) )) ||
    fail '需要 Docker Compose 2.20 以上。' 'Docker Compose 2.20 or newer is required.'
  docker info >/dev/null || fail '请启动 Docker 并检查权限。' 'Start Docker and check access.'
  # Shell overrides must not change the settings shown for confirmation.
  unset COMPOSE_FILE COMPOSE_PROJECT_NAME COMPOSE_ENV_FILES COMPOSE_DISABLE_ENV_FILE \
    PHOTOS_DIR PHOTOS_READ_ONLY DAYR_DB_PASSWORD POSTGRES_PASSWORD MYSQL_PASSWORD MYSQL_ROOT_PASSWORD DAYR_IMAGE DATA_DIR \
    WEB_PORT LIBRARY_TIME_ZONE BETTER_AUTH_URL
  printf '  ✓ Docker Compose %s\n' "$compose_version"
  ask '照片目录（已存在的绝对路径）：' 'Existing photos directory (absolute path):'
  [[ $answer == /* && -d $answer ]] || fail '目录不存在或不是绝对路径。' 'An existing absolute directory is required.'
  photos=$(cd -P -- "$answer" && pwd -P)
  [[ $photos != / && $photos != *"'"* && $photos != *$'\n'* && $photos != *$'\r'* && $photos != *\\* ]] ||
    fail '不能使用根目录或含单引号、换行、反斜线的路径。' 'Avoid root, single quotes, line breaks and backslashes.'
  [[ $dir/ != "$photos/"* && $photos/ != "$dir/"* ]] ||
    fail '部署目录和照片目录不能重叠。' 'Keep photos separate from the installation directory.'
  ask '照片默认读写（允许上传），改为只读？[y/N]' 'Photos allow uploads by default. Mount read-only instead? [y/N]'
  case $answer in
    y|Y|yes|YES) readonly_photos=true; access=$(text '只读' 'read-only') ;;
    n|N|no|NO|'') readonly_photos=false; access=$(text '读写' 'read/write') ;;
    *) fail '请输入 y 或 n。' 'Enter y or n.' ;;
  esac
  ask '本机 Web 端口 [1224]：' 'Local web port [1224]:'
  port=${answer:-1224}
  [[ $port =~ ^[1-9][0-9]{0,4}$ ]] && (( port <= 65535 )) || fail '端口范围为 1–65535。' 'Use a port from 1 to 65535.'

  tmp=$(mktemp -d ./.dayr-install.XXXXXXXX)
  trap cleanup EXIT
  trap 'exit 1' INT TERM
  printf '\n› %s\n' "$(text '下载 Compose 配置' 'Downloading Compose configuration')"
  download
  db=$(openssl rand -hex 32)
  root=$(openssl rand -hex 32)
  project=$(openssl rand -hex 6)
  cat > "$tmp/.env" <<EOF
COMPOSE_PROJECT_NAME=dayr-$project
DAYR_IMAGE=ghcr.io/codecwang/day-r:$version
PHOTOS_DIR='$photos'
PHOTOS_READ_ONLY=$readonly_photos
WEB_PORT=$port
EOF
  if grep -q 'DAYR_DB_PASSWORD' "$tmp/compose.yaml"; then
    printf 'DAYR_DB_PASSWORD=%s\nPOSTGRES_PASSWORD=%s\n' "$db" "$root" >> "$tmp/.env"
  elif grep -q 'MYSQL_ROOT_PASSWORD' "$tmp/compose.yaml"; then
    # Pinned releases such as v0.1.3 ship their own pre-PostgreSQL stack.
    printf 'MYSQL_PASSWORD=%s\nMYSQL_ROOT_PASSWORD=%s\n' "$db" "$root" >> "$tmp/.env"
  else
    fail '不支持此版本的数据库配置。' 'Unsupported database configuration in this release.'
  fi
  docker compose --project-directory "$dir" --env-file "$tmp/.env" -f "$tmp/compose.yaml" config --quiet
  printf '\n  DayR %s\n  %s: %s\n  %s: %s (%s)\n  Web: http://localhost:%s\n\n' \
    "$version" "$(text '部署目录' 'Install in')" "$dir" "$(text '照片目录' 'Photos')" "$photos" "$access" "$port"
  ask '保存配置、拉取镜像并启动？[y/N]' 'Save configuration, pull images and start DayR? [y/N]'
  case $answer in
    y|Y|yes|YES) ;;
    *) printf '%s\n' "$(text '已取消，未安装。' 'Cancelled. Nothing installed.')"; return ;;
  esac
  ln "$tmp/.env" .env
  ln "$tmp/compose.yaml" compose.yaml
  printf '  ✓ %s\n' "$(text '配置已保存，请妥善保管 .env。' 'Configuration saved. Keep .env private.')"
  printf '\n› %s\n' "$(text '拉取镜像并等待服务就绪' 'Pulling images and waiting for services')"
  if ! docker compose pull || ! docker compose up -d --wait; then
    fail '请保留配置，检查 docker compose ps 和 logs，修复后重试 docker compose up -d --wait。' \
      'Keep the configuration. Check docker compose ps and logs, then retry docker compose up -d --wait.'
  fi
  printf '\n  ✓ DayR · http://localhost:%s\n' "$port"
  printf '  %s\n' "$(text '仅限本机访问。NAS 远程访问请配置 HTTPS 反向代理。' 'Local access only. Use an HTTPS reverse proxy for remote NAS access.')"
  docker compose exec -T api node apps/api/dist/setup.js ||
    fail '服务已启动。请重试 docker compose exec api node apps/api/dist/setup.js' \
      'Services are running. Retry docker compose exec api node apps/api/dist/setup.js'
  printf '  %s\n' "$(text '请在 15 分钟内设置管理员，登录后将照片目录添加为内容源。' 'Claim the administrator within 15 minutes, then add your photo folder as a content source.')"
}

main "$@"

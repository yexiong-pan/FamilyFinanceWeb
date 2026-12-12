#!/bin/sh

set -eu

: "${VERSION:?请设置 VERSION，例如 VERSION=0a020d9}"

DOCKER=/var/packages/ContainerManager/target/usr/bin/docker
APP_DIR=/volume1/docker/family-finance/app
ARCHIVE="$HOME/family-finance-${VERSION}-amd64.tar.gz"

test -f "$ARCHIVE"
if [ -n "${DATA_SQL_FILE:-}" ]; then
  test -f "$DATA_SQL_FILE"
fi

# Keep the running release available even when latest is replaced offline.
cd "$APP_DIR"
for service in api web; do
  id=$(sudo "$DOCKER" compose -p family-finance-nas -f docker-compose.yml ps -aq "$service")
  if [ -n "$id" ]; then
    image=$(sudo "$DOCKER" inspect --format '{{.Image}}' "$id")
    sudo "$DOCKER" tag "$image" "family-finance-nas-$service:previous"
  fi
done
sudo mv "$ARCHIVE" /volume1/docker/family-finance/
sudo gzip -dc "/volume1/docker/family-finance/family-finance-${VERSION}-amd64.tar.gz" | sudo "$DOCKER" load

# The root-owned config is provisioned once. Credentials never enter the archive.
sudo test -f /volume1/docker/family-finance/backup.env
sudo "$DOCKER" compose -p family-finance-nas -f docker-compose.yml stop web api
sudo env DOCKER="$DOCKER" bash -ec 'set -a; source /volume1/docker/family-finance/backup.env; set +a; bash "$1" backup' _ "$HOME/database.sh"
if [ "${BASELINE_EXISTING:-0}" = 1 ]; then
  sudo "$DOCKER" compose -p family-finance-nas -f docker-compose.yml run --rm -T --no-deps api node apps/api/scripts/baseline.cjs
fi
sudo "$DOCKER" compose -p family-finance-nas -f docker-compose.yml run --rm -T --no-deps api npm run db:migrate
sudo "$DOCKER" compose -p family-finance-nas -f docker-compose.yml \
  up -d --no-build --pull never --force-recreate api web

attempt=0
while ! sudo "$DOCKER" compose -p family-finance-nas -f docker-compose.yml logs api | grep -q "Family Finance API listening"; do
  attempt=$((attempt + 1))
  if [ "$attempt" -ge 30 ]; then
    echo "API 未在 60 秒内启动，请检查日志后再执行数据修正脚本。" >&2
    exit 1
  fi
  sleep 2
done

if [ -n "${DATA_SQL_FILE:-}" ]; then
  sudo "$DOCKER" compose -p family-finance-nas -f docker-compose.yml \
    exec -T postgres psql -v ON_ERROR_STOP=1 \
    -U family_finance -d family_finance \
    < "$DATA_SQL_FILE"
fi

sudo env DOCKER="$DOCKER" bash "$HOME/database.sh" audit
sudo "$DOCKER" compose -p family-finance-nas -f docker-compose.yml ps
sudo "$DOCKER" compose -p family-finance-nas -f docker-compose.yml \
  logs --tail=100 api web postgres

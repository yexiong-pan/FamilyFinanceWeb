#!/usr/bin/env bash
# Intended for a NAS scheduled task with notification on non-zero exit.
set -euo pipefail
umask 077
here=$(cd "$(dirname "$0")" && pwd)
docker_bin=${DOCKER:-docker}
user=${PGUSER:-family_finance}
database=${PGDATABASE:-family_finance}
container=${PG_CONTAINER:-$("$docker_bin" compose -p family-finance-nas -f docker-compose.yml ps -q postgres)}
test -n "$container"
pg() { "$docker_bin" exec -i "$container" "$@"; }
crypto() {
  : "${BACKUP_KEY_FILE:?须指定密钥文件绝对路径}"
  test -f "$BACKUP_KEY_FILE"
  if [[ ${LOCAL_NODE:-0} == 1 ]]; then
    node "$here/backup-crypto.cjs" "$1" "$BACKUP_KEY_FILE" "${2:-}"
  else
    local mounts=(--network none --read-only)
    if [[ -n ${2:-} ]]; then mounts+=(-v "$2:/backup:ro"); fi
    "$docker_bin" run --rm --pull never -i \
      -v "$BACKUP_KEY_FILE:/key:ro" -v "$here/backup-crypto.cjs:/crypto.cjs:ro" "${mounts[@]}" \
      "${API_IMAGE:-family-finance-nas-api:latest}" node /crypto.cjs "$1" /key /backup
  fi
}
tmp= replica=
cleanup() {
  [[ -z "$tmp" ]] || rm -f "$tmp"
  [[ -z "$replica" ]] || rm -f "$replica"
}
trap cleanup EXIT
trap 'echo "家庭数据库操作失败，请检查任务日志" >&2' ERR
case ${1:-} in
  backup)
    : "${BACKUP_DIR:?须指定备份目录}" "${BACKUP_COPY_DIR:?须指定异机挂载目录}"
    test -d "$BACKUP_DIR" && test -d "$BACKUP_COPY_DIR" || exit 1
    if [[ "$BACKUP_DIR" -ef "$BACKUP_COPY_DIR" || ! -f "$BACKUP_COPY_DIR/.family-finance-target" ]]; then
      echo "异机备份目录未挂载或缺少标识文件" >&2
      exit 1
    fi
    name=family-$(date -u +%Y%m%dT%H%M%SZ)-$$.ffbak
    tmp=$(mktemp "$BACKUP_DIR/.dump.XXXXXX")
    pg pg_dump -U "$user" -d "$database" --format=custom --no-owner --no-acl | crypto encrypt >"$tmp"
    crypto verify "$tmp"
    mv "$tmp" "$BACKUP_DIR/$name"
    tmp=
    replica=$(mktemp "$BACKUP_COPY_DIR/.dump.XXXXXX")
    cp "$BACKUP_DIR/$name" "$replica"
    cmp "$BACKUP_DIR/$name" "$replica"
    mv "$replica" "$BACKUP_COPY_DIR/$name"
    replica=
    echo "$BACKUP_DIR/$name"
    # Prune only our local, dated files after the second copy succeeds.
    find "$BACKUP_DIR" -maxdepth 1 -type f -name 'family-????????T??????Z-*.ffbak' -mtime +35 -exec rm -f {} \;
    ;;
  restore)
    file=${2:?须指定加密备份文件绝对路径}
    target=${3:?须指定新的演练数据库名}
    [[ "$target" =~ ^ff_restore_[a-z0-9_]{1,40}$ && "$target" != "$database" ]] || exit 1
    crypto verify "$file"
    pg createdb -U "$user" -T template0 "$target"
    crypto decrypt "$file" | pg pg_restore -U "$user" --exit-on-error --single-transaction --no-owner --no-acl -d "$target"
    pg psql -X -v ON_ERROR_STOP=1 -U "$user" -d "$target" -c 'SELECT (SELECT count(*) FROM "FamilyMember") AS members, (SELECT count(*) FROM "MonthlyReview") AS reviews, (SELECT count(*) FROM "MortgageMonthlyRepayment") AS repayments, (SELECT count(*) FROM "MedicationInventoryEvent") AS inventory_events'
    ;;
  audit)
    pg psql -X -v ON_ERROR_STOP=1 -U "$user" -d "$database" < "$here/consistency.sql"
    ;;
  *) echo "用法 database.sh backup | restore 文件 ff_restore_新库名 | audit" >&2; exit 2 ;;
esac

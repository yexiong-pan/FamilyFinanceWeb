#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
umask 077
tmp=$(mktemp -d)
container=
cleanup() {
  if [[ -n "$container" ]]; then docker stop "$container" >/dev/null; fi
  rm -rf "$tmp"
}
trap cleanup EXIT
image=${TEST_POSTGRES_IMAGE:-postgres:16-alpine}
password=$(openssl rand -hex 20)
container=$(docker run --rm -d --tmpfs /var/lib/postgresql/data -p 127.0.0.1::5432 \
  -e POSTGRES_DB=synthetic -e POSTGRES_USER=review -e POSTGRES_PASSWORD="$password" "$image")
port=$(docker port "$container" 5432/tcp | awk -F: '/127.0.0.1/{print $NF}')
[[ "$port" =~ ^[0-9]+$ ]]
export DATABASE_URL="postgresql://review:$password@127.0.0.1:$port/synthetic?schema=public"
export AUTH_SECURITY_HASH_SECRET="$(openssl rand -hex 32)" INITIAL_USER_PASSWORD="Ui-$(openssl rand -hex 12)"
export AUTH_COOKIE_SECURE=false TEST_TMP="$tmp" PG_CONTAINER="$container" PGUSER=review PGDATABASE=synthetic
export LOCAL_NODE=1 BACKUP_KEY_FILE="$tmp/key" BACKUP_DIR="$tmp/local" BACKUP_COPY_DIR="$tmp/remote"
mkdir "$BACKUP_DIR" "$BACKUP_COPY_DIR"
touch "$BACKUP_COPY_DIR/.family-finance-target"
openssl rand -hex 32 > "$BACKUP_KEY_FILE"
for i in {1..60}; do
  if docker exec "$container" pg_isready -h 127.0.0.1 -U review -d synthetic >/dev/null; then break; fi
  sleep 1
done
npm run db:generate
npm run build
# Rehearse the upgrade on a separate, populated pre-migration database.
docker exec "$container" createdb -U review legacy
(
  export DATABASE_URL="${DATABASE_URL/synthetic/legacy}"
  node_modules/.bin/prisma db execute --schema apps/api/prisma/schema.prisma --file apps/api/prisma/migrations/0000_baseline/migration.sql
  docker exec -i "$container" psql -X -v ON_ERROR_STOP=1 -U review -d legacy <<'SQL'
INSERT INTO "Family" (id,name,"updatedAt") VALUES ('old','sample',now());
INSERT INTO "FamilyMember" (id,"familyId",name,"updatedAt") VALUES ('known','old','sample',now());
INSERT INTO "FinanceTransaction" (id,"familyId",date,kind,"categoryName","memberName",amount,"updatedAt")
VALUES ('old-row','old',now(),'expense','test','sample',123,now());
SQL
  # Save the pre-upgrade copy for a rollback rehearsal.
  before=$(PGDATABASE=legacy bash scripts/nas/database.sh backup)
  node apps/api/scripts/baseline.cjs
  npm run db:migrate
  test "$(docker exec "$container" psql -XAt -U review -d legacy -c 'SELECT "memberId" FROM "FinanceTransaction"')" = known
  bash scripts/nas/database.sh restore "$before" ff_restore_preupgrade
  test "$(docker exec "$container" psql -XAt -U review -d ff_restore_preupgrade -c 'SELECT "memberName" FROM "FinanceTransaction"')" = sample
  node_modules/.bin/prisma migrate diff --from-schema-datasource apps/api/prisma/schema.prisma --to-schema-datamodel apps/api/prisma/schema.prisma --exit-code
)
npm run db:migrate
node scripts/regression.cjs
node apps/api/dist/scripts/create-initial-user.js ui@example.invalid 试验成员
node scripts/test-server.cjs
audit=$(bash scripts/nas/database.sh audit)
printf '%s\n' "$audit"
grep -q '(0 rows)' <<< "$audit"
test "$(docker exec "$container" psql -XAt -U review -d synthetic -c "SELECT count(*) FROM \"AuditLog\" WHERE detail->>'result'='denied'")" -gt 0
file=$(bash scripts/nas/database.sh backup)
copy="$BACKUP_COPY_DIR/$(basename "$file")"
cp "$copy" "$tmp/broken"
printf 'damaged' >> "$tmp/broken"
if bash scripts/nas/database.sh restore "$tmp/broken" ff_restore_corrupt 2>/dev/null; then exit 1; fi
bash scripts/nas/database.sh restore "$copy" ff_restore_check
pg() { docker exec "$container" psql -XAt -v ON_ERROR_STOP=1 -U review -d "$1" -c "$2"; }
test "$(pg synthetic "SELECT count(*) FROM pg_database WHERE datname='ff_restore_corrupt'")" = 0
for table in FamilyMember FinanceTransaction MonthlyReview AccountSnapshot LiabilitySnapshot MortgageMonthlyRepayment MedicationInventoryEvent; do
  sql="SELECT md5(string_agg(row_to_json(t)::text, ',' ORDER BY id)) FROM \"$table\" t"
  original=$(pg synthetic "$sql")
  restored=$(pg ff_restore_check "$sql")
  test -n "$original" && test "$original" = "$restored" || exit 1
done
echo 'Encrypted backup, corruption rejection and restore comparison passed'

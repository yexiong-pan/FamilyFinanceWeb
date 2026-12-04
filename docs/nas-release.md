# NAS 发布运行手册

此文档是家庭生活管理系统发布到群晖 NAS 的唯一操作手册，供人工和后续 Agent 使用。

## 运行边界

| 项目 | 固定值 |
| --- | --- |
| 本地工作区 | `/Users/panyexiong/理财/FamilyFinanceWeb` |
| 发布分支 | `main` |
| NAS SSH 别名 | `family-finance-nas` |
| NAS 应用目录 | `/volume1/docker/family-finance/app` |
| Compose 项目名 | `family-finance-nas` |
| NAS Docker 命令 | `/var/packages/ContainerManager/target/usr/bin/docker` |
| PostgreSQL 数据目录 | `/volume1/docker/family-finance/postgres` |
| NAS 局域网 Web 地址 | `http://192.168.5.31:5173` |
| 公网地址 | `https://app.oreohome.com`，经 Cloudflare Tunnel 访问 |

生产数据库只存在 NAS。**绝不执行** `docker compose down -v`，也不要删除 PostgreSQL 数据目录。

NAS 为 `linux/amd64`，且不能稳定访问 Docker Hub。因此必须在 Mac 构建镜像、离线传输；NAS 不构建、不拉取镜像。

## 常规代码发布

适用：前端、后端、样式、业务逻辑，以及新增表、可空字段、带默认值字段等兼容性表结构修改。

### 1. 本地检查并提交

```bash
cd /Users/panyexiong/理财/FamilyFinanceWeb
git switch main
git status --short
npm ci
npm test
npm run typecheck
npm run build
git push origin main
VERSION=$(git rev-parse --short HEAD)
echo "$VERSION"
```

仅在工作区没有未确认改动、测试通过且 `main` 已推送后发布。`VERSION` 必须是本次已提交代码的短提交号。

### 2. 构建 amd64 镜像

```bash
docker buildx build --platform linux/amd64 --load --progress=plain \
  -f apps/api/Dockerfile \
  -t family-finance-nas-api:${VERSION} \
  -t family-finance-nas-api:latest .

docker buildx build --platform linux/amd64 --load --progress=plain \
  -f apps/web/Dockerfile \
  --build-arg VITE_API_BASE_URL=/api \
  -t family-finance-nas-web:${VERSION} \
  -t family-finance-nas-web:latest .

docker image inspect --platform linux/amd64 family-finance-nas-api:latest \
  --format '{{.Os}}/{{.Architecture}}'
docker image inspect --platform linux/amd64 family-finance-nas-web:latest \
  --format '{{.Os}}/{{.Architecture}}'
```

两条检查命令都必须输出 `linux/amd64`。

### 3. 导出并校验离线包

```bash
docker image save --platform linux/amd64 \
  family-finance-nas-api:${VERSION} family-finance-nas-api:latest \
  family-finance-nas-web:${VERSION} family-finance-nas-web:latest \
  | gzip -1 > /tmp/family-finance-${VERSION}-amd64.tar.gz

shasum -a 256 /tmp/family-finance-${VERSION}-amd64.tar.gz
```

无需重复打包 PostgreSQL 基础镜像。

### 4. 传输发布包和 NAS 脚本

群晖 SSH 不支持当前 SCP/SFTP 子系统时，必须使用 `-O`：

```bash
scp -O /tmp/family-finance-${VERSION}-amd64.tar.gz \
  family-finance-nas:~/

scp -O scripts/nas/deploy-offline-release-on-nas.sh \
  scripts/nas/cleanup-offline-release-on-nas.sh \
  family-finance-nas:~/
```

每次发布均覆盖传输这两个脚本，确保 NAS 使用仓库中的最新发布逻辑。

### 5. 在 NAS 发布

```bash
ssh -t family-finance-nas \
  "sudo -v && VERSION=${VERSION} sh \$HOME/deploy-offline-release-on-nas.sh"
```

发布脚本会依次完成：

1. 将离线包移到 `/volume1/docker/family-finance/` 并加载镜像。
2. 以 `--no-build --pull never --force-recreate` 重建 `api` 和 `web`。
3. 等待 API 输出 `Family Finance API listening`。
4. 输出容器状态和最近日志。

API 启动命令会自动执行 `prisma db push`。如果日志没有出现 API 启动成功信息，发布脚本会失败，必须先检查日志，不能继续执行数据修正。

### 6. 发布验证

```bash
ssh family-finance-nas \
  'sudo /var/packages/ContainerManager/target/usr/bin/docker compose \
  -p family-finance-nas -f /volume1/docker/family-finance/app/docker-compose.yml ps'

curl -fsSI --max-time 20 https://app.oreohome.com
```

人工验证登录、月报、收支、财务盘点、日历和健康记录。确认无误前不得清理旧镜像。

### 7. 清理发布包和旧应用镜像

```bash
ssh -t family-finance-nas \
  "sudo -v && VERSION=${VERSION} sh \$HOME/cleanup-offline-release-on-nas.sh"
```

脚本只会在 `latest` 确认指向本次 `VERSION` 时执行；它删除 NAS 上已传输的压缩包和更早的 `family-finance-nas-api/web` 标签，保留当前版本、`latest` 以及基础镜像。

本地镜像按需清理即可，保留基础镜像 `node:24-alpine`、`nginx:alpine`、`postgres:16-alpine`：

```bash
docker image ls 'family-finance-nas-*'
docker image rm family-finance-nas-api:旧版本 family-finance-nas-web:旧版本
```

## 数据库变更与数据修正

### 自动处理的兼容变更

下列变更可随常规发布自动应用：新增表、新增可空字段、新增有默认值字段。发布前必须在本地执行：

```bash
npm run prisma:push -w @family-finance/api
npm test
npm run typecheck
npm run build
```

### 必须显式处理的变更

以下操作不能直接依赖 `prisma db push`：删除或重命名表/字段、字段类型转换、已有字段改为必填、可能与历史数据冲突的唯一约束变更。

应先实现兼容版本和可重复运行的数据迁移，再在后续版本删除旧结构。生产表结构变更前必须创建临时快照：

```bash
ssh -t family-finance-nas \
  "sudo -v && /var/packages/ContainerManager/target/usr/bin/docker compose \
  -p family-finance-nas -f /volume1/docker/family-finance/app/docker-compose.yml \
  exec -T postgres pg_dump -U family_finance -d family_finance \
  --format=custom --no-owner --no-acl > \$HOME/family-finance-before-${VERSION}.dump"
```

### 旧投资转独立资产

这个版本通过显式命令将每笔持仓转为独立资产账户。API 启动和普通镜像升级只同步表结构。迁移从目标数据库读取数据，默认处理应用使用的 `default-family`，其他家庭可传 `--family=家庭ID`。历史交易继续引用已归档的源账户，基金代码和持仓备注可在新资产备注中查看。

**首次发布此变更时，用以下步骤替代常规发布的第 5 步。** 在 NAS 上加载第 4 步上传的离线镜像，确认新旧两个版本标签都在。下面命令在同一个 NAS Shell 中执行。

```sh
set -eu
umask 077
: "${VERSION:?先设置本次发布的镜像版本}"
cd /volume1/docker/family-finance/app
docker_bin=/var/packages/ContainerManager/target/usr/bin/docker
nas() { sudo "$docker_bin" compose -p family-finance-nas -f docker-compose.yml "$@"; }
db() { nas exec -T postgres "$@"; }
sudo -v
gzip -t "$HOME/family-finance-${VERSION}-amd64.tar.gz"
gzip -dc "$HOME/family-finance-${VERSION}-amd64.tar.gz" | sudo "$docker_bin" load
test "$(sudo "$docker_bin" image inspect -f '{{.Id}}' family-finance-nas-api:latest)" = \
     "$(sudo "$docker_bin" image inspect -f '{{.Id}}' family-finance-nas-api:${VERSION})"
test "$(sudo "$docker_bin" image inspect -f '{{.Id}}' family-finance-nas-web:latest)" = \
     "$(sudo "$docker_bin" image inspect -f '{{.Id}}' family-finance-nas-web:${VERSION})"

nas stop web api
backup=$(mktemp "$HOME/before-investment-split-XXXXXX")
db pg_dump -U family_finance -d family_finance -Fc --no-owner --no-acl > "$backup"
printf '发布前备份 %s\n' "$backup"
rehearsal=asset_split_check_$(date +%Y%m%d%H%M%S)
db createdb -U family_finance "$rehearsal"
db pg_restore -U family_finance -d "$rehearsal" --clean --if-exists --exit-on-error --single-transaction < "$backup"
```

先在恢复出的副本演练。一次性 API 容器使用新镜像，连接地址继承 Compose 配置，仅替换数据库名。预检输出数据库、家庭、每个账户待建资产数、保留汇总的月份及阻塞原因。首次应用后再运行一次，预期 `applied: 0`。

```sh
nas run --rm -T --no-deps -e REHEARSAL_DB="$rehearsal" api sh -ec '
  DATABASE_URL=$(node -e "const u=new URL(process.env.DATABASE_URL); u.pathname=process.env.REHEARSAL_DB; process.stdout.write(u.href)")
  export DATABASE_URL
  npm run prisma:push -w @family-finance/api -- --skip-generate
  node apps/api/dist/scripts/split-investment-assets.js
  node apps/api/dist/scripts/split-investment-assets.js --apply
  node apps/api/dist/scripts/split-investment-assets.js --apply
'
```

检查副本结果后，在维护窗口内使用同一镜像对正式库同步表结构、预检、执行并复核。此前月份已关闭、只有关闭前估值且没有赎回记录的持仓按历史资产归档，其余额不计入当前合计。发现未分配现金、累计收益差额、关闭时间或赎回收益待核对、关联定期收支时，命令会输出原因并整体退出。历史月份只有账户合计时保留原金额，有可核对的逐项明细时才替换该月汇总快照。本月已确认合计等于当前市值、持仓在确认后未更新且当月没有持仓快照时，可用当前持仓拆分本月余额。所有写入和逐日总额核对在同一事务中完成。

```sh
nas run --rm -T --no-deps api npm run prisma:push -w @family-finance/api -- --skip-generate
nas run --rm -T --no-deps api node apps/api/dist/scripts/split-investment-assets.js
nas run --rm -T --no-deps api node apps/api/dist/scripts/split-investment-assets.js --apply
nas run --rm -T --no-deps api node apps/api/dist/scripts/split-investment-assets.js
nas up -d --no-build --pull never --force-recreate api web
nas ps
```

验证资产清单、历史合计和月度收益后，用 `db dropdb -U family_finance "$rehearsal"` 清理演练库，保留备份。副本演练失败时可直接用 `nas start api web` 恢复原容器。正式库应用失败时，数据事务会回滚，新增的表结构仍在。若需要恢复发布前的完整状态，在恢复业务写入前停止 API/Web 并执行以下步骤。若已经发生新业务写入，先单独核对这些变更。

```sh
nas stop web api
restore_db=asset_split_restore_$(date +%Y%m%d%H%M%S)
previous_db=asset_split_before_rollback_$(date +%Y%m%d%H%M%S)
db createdb -U family_finance "$restore_db"
db pg_restore -U family_finance -d "$restore_db" --clean --if-exists --exit-on-error --single-transaction < "$backup"
db psql -v ON_ERROR_STOP=1 -U family_finance -d postgres -c \
  "ALTER DATABASE family_finance RENAME TO $previous_db"
if ! db psql -v ON_ERROR_STOP=1 -U family_finance -d postgres -c \
  "ALTER DATABASE $restore_db RENAME TO family_finance"; then
  db psql -v ON_ERROR_STOP=1 -U family_finance -d postgres -c \
    "ALTER DATABASE $previous_db RENAME TO family_finance"
  exit 1
fi
```

按本文“回滚”一节切回上一版本镜像，再启动并验证。原迁移后数据库也保留在 `$previous_db` 中。

### 发布时执行一次性 SQL

SQL 必须在 `scripts/nas/` 中、可审查、可重复执行。不要把 SQL 内嵌在 SSH 命令中。

```bash
SQL_FILE=scripts/nas/your-migration.sql
scp -O "$SQL_FILE" family-finance-nas:~/your-migration.sql

ssh -t family-finance-nas \
  "sudo -v && VERSION=${VERSION} DATA_SQL_FILE=\$HOME/your-migration.sql \
  sh \$HOME/deploy-offline-release-on-nas.sh"
```

发布脚本只会在 API 成功启动后执行该 SQL；没有 `DATA_SQL_FILE` 时不会执行任何数据修正。

### 同步房贷公积金模块数据

房贷公积金模块首次发布或本地新增/校正了该模块数据时，先在本机导出定向数据包：

```bash
sh scripts/nas/export-mortgage-module-data.sh /tmp/family-finance-mortgage-module-data.sql
scp -O /tmp/family-finance-mortgage-module-data.sql family-finance-nas:~/
```

随后将 `DATA_SQL_FILE` 传给常规发布脚本。数据包只同步该模块的房贷、公积金账户、缴存版本、利率版本、实还记录和参还人，并更新它们关联的房贷负债锚点；不会覆盖其他资产、负债、交易或家庭成员。部署脚本会先创建生产数据库快照；导入在单个事务中执行，失败会完整回滚。

## Compose 或生产配置变更

常规镜像发布不会同步 NAS 的 `docker-compose.yml` 和 `.env`。

修改 `docker-compose.yml` 时，先检查配置，再单独传输替换：

```bash
npm run nas:config
scp -O docker-compose.yml family-finance-nas:~/docker-compose.yml.new

ssh -t family-finance-nas \
  "sudo -v && sudo mv \$HOME/docker-compose.yml.new \
  /volume1/docker/family-finance/app/docker-compose.yml"
```

**禁止传输或覆盖 NAS 的 `.env`**。其中包含生产数据库密码和持久化目录。

配置替换后再执行常规代码发布第 5 步。

## 回滚

仅代码问题且数据库仍兼容时，重新使用 NAS 上保留的上一版本标签：

```bash
OLD_VERSION=上一版本提交号
ssh -t family-finance-nas \
  "sudo -v && DOCKER=/var/packages/ContainerManager/target/usr/bin/docker \
  && \$DOCKER tag family-finance-nas-api:${OLD_VERSION} family-finance-nas-api:latest \
  && \$DOCKER tag family-finance-nas-web:${OLD_VERSION} family-finance-nas-web:latest \
  && cd /volume1/docker/family-finance/app \
  && \$DOCKER compose -p family-finance-nas -f docker-compose.yml \
  up -d --no-build --pull never --force-recreate api web"
```

若涉及破坏性数据库变更，停止发布，先恢复发布前快照，再回滚 API/Web。未验证可恢复的数据库变更不允许直接上线。

## 一次性外网入口配置

Cloudflare Tunnel 已配置为：

```text
https://app.oreohome.com
  -> Cloudflare Tunnel oreohome
  -> http://127.0.0.1:5173（NAS）
```

常规发布不需要改动 Cloudflare、光猫、路由器或端口转发。外网失败时先检查：Cloudflare Tunnel 是否 `Healthy`、NAS 的 `api/web` 容器是否运行、以及 `curl -fsSI https://app.oreohome.com` 是否返回 `200`。

Tunnel Token 只保存在 NAS 的 Cloudflare Tunnel 套件中，严禁写入仓库、`.env`、截图或聊天消息。

## 登录防护

API 会将登录失败和邀请码注册失败的限流状态保存到 PostgreSQL：同一账号 15 分钟内最多 5 次失败，同一来源 IP 15 分钟内最多 20 次登录失败；邀请码注册同时按邀请码和来源 IP 限流。状态会在 24 小时后自动清理，因此重启 API 不会解除临时锁定。来源 IP 与账号仅以 `AUTH_SECURITY_HASH_SECRET` 为密钥的 HMAC-SHA-256 写入认证安全事件，成功登录的新来源 IP 也会被记录。

首次部署或更新本配置前，在 NAS 的 `.env` 增加独立随机密钥（不要复用数据库密码）：

```bash
openssl rand -base64 48
```

将输出作为 `AUTH_SECURITY_HASH_SECRET` 的值。生产环境未设置此变量时 API 会拒绝启动，避免意外以弱哈希方式记录认证数据。

Cloudflare Tunnel 的 `CF-Connecting-IP` 会被用于识别公网来源。请保持 Tunnel 为唯一公网入口；若需要抵挡大规模扫描，再在 Cloudflare 控制台为 `/api/auth/login` 和 `/api/auth/invitations/accept` 配置 Rate Limiting 规则。

## 禁止事项

- 不在 NAS 执行 `docker compose up --build`、`docker pull` 或 `npm install`。
- 不删除 `/volume1/docker/family-finance/postgres`。
- 不执行 `docker compose down -v`。
- 不覆盖 NAS `.env`。
- 不将数据库端口 `5432`、API 端口 `4000`、Web 端口 `5173`、DSM 或 SSH 端口暴露到公网。
- 不在未验证前清理上一版本镜像或临时数据库快照。

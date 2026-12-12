# 数据保护与迁移

应用面向一个家庭。管理员可以邀请、归档、恢复成员和撤销导入批次。既有账号保留原权限，新邀请为普通成员。财务和家庭日程共享，普通成员仅能读写及导出自己的健康数据，管理员可以管理全家。归档保留历史资料、撤销登录和未使用的邀请。恢复后需要重新登录。

## 发布前验证

从仓库根目录执行 `npm run db:generate`、`npm test`、`npm run typecheck` 和 `npm run test:e2e`。最后一项使用 Docker、OpenSSL、Chrome 及本地 Node，构建工作区后启动临时 PostgreSQL 16，在合成旧库比对基线、迁移、验证 ID 回填，再在新库跑数据库回归、已登录桌面和手机流程及备份恢复。可用 TEST_POSTGRES_IMAGE 指定已缓存的同版本镜像。测试结束销毁容器及凭证。

开发新迁移在专用开发库运行 `npm run prisma:migrate -w @family-finance/api -- --create-only`，审查 SQL 与触发器并提交迁移目录。空库或已有迁移记录的库运行 `npm run db:migrate`。应用启动不会自动推送结构。

## 每日加密备份

NAS 使用 [离线发布手册](nas-release.md) 的目录、镜像及脚本。以下示例在 NAS 上由运维账号执行。把 database.sh、backup-crypto.cjs、consistency.sql 放在同一受保护目录。每日任务应使用仅管理员可写的脚本副本。首次发布前先加载包含 Node 的 API 镜像。

在安全位置生成一次随机密钥，单独保管离线副本。现有密钥不要覆盖。创建本地备份目录，把另一台机器的目标文件夹挂载为异机目录。在已核实挂载来源的远端创建空标记文件 `.family-finance-target`，避免未挂载时写入普通目录。将以下变量存为仅 root 可读写的 `/volume1/docker/family-finance/backup.env`，按实际路径调整。

```sh
BACKUP_KEY_FILE=/volume1/secure/family-finance/backup.key
BACKUP_DIR=/volume1/docker/family-finance/backups
BACKUP_COPY_DIR=/volume1/remote/family-finance
```

```bash
set -euo pipefail
umask 077
cd /volume1/docker/family-finance/app
set -a
source /volume1/docker/family-finance/backup.env
set +a
export DOCKER=/var/packages/ContainerManager/target/usr/bin/docker
# 仅首次生成，noclobber 防止覆盖
( set -C; openssl rand -hex 32 > "$BACKUP_KEY_FILE" )
```

使用 DSM 任务计划每日执行相同的环境初始化，去掉生成密钥的最后一行，然后执行 `bash /受保护的脚本目录/database.sh backup`。启用任务失败通知，并独立监测远端最新文件时间，超过 26 小时未更新即告警。任务串流加密 PostgreSQL 自定义格式备份，校验 AES-256-GCM 认证标签并逐字节比对第二份文件。成功后才清理本地超过 35 天的旧文件。远端保留期限和只读快照由异机管理。密钥丢失无法解密。脚本不会替你配置挂载或 DSM。

## 恢复与升级演练

每月和首次升级前各做一次。使用同一环境初始化，指定远端文件绝对路径，恢复到全新的演练库。数据库名必须以 ff_restore_ 开头，若重名即停止。恢复前验证密文完整性，恢复过程使用单个数据库事务。

```bash
target=ff_restore_$(date +%Y%m%d%H%M%S)
bash "$HOME/database.sh" restore "$FILE" "$target"
nas() { "$DOCKER" compose -p family-finance-nas -f docker-compose.yml "$@"; }
nas run --rm -T --no-deps -e TARGET="$target" -e LEGACY=1 api sh -ec '
  DATABASE_URL=$(node -e "const u=new URL(process.env.DATABASE_URL);u.pathname=process.env.TARGET;process.stdout.write(u.href)")
  export DATABASE_URL
  if [ "$LEGACY" = 1 ]; then node apps/api/scripts/baseline.cjs; fi
  npm run db:migrate
  node_modules/.bin/prisma migrate status --schema apps/api/prisma/schema.prisma
'
PGDATABASE="$target" bash "$HOME/database.sh" audit
```

只有从旧版直接推送结构的库首次迁移才用 LEGACY=1。已有迁移记录改为 0。登记程序只支持 public 架构，需要临时建库权限。它在随机空库重放 0000_baseline，与实际结构比对，删除自己的空库后才登记基线。发现差异先人工核实，禁止强制标记已执行。开发旧库同样先验证备份和副本，再在明确指向目标库的环境运行 `node apps/api/scripts/baseline.cjs` 和 `npm run db:migrate`。

核对成员、流水、资产与负债快照、月报确认、房贷实还和库存事件。只读 audit 列出异常类别和记录标识。日期与旧版记账方式可能影响差异，不自动覆盖。旧余额未注明核对时间时重新核对当月账户。缺少还款前余额的旧房贷不能自动撤销。确认演练结果后按离线发布手册在维护窗口升级。回滚先停写，保留现库并核对备份后的变更，恢复到新库、复核后再切换库名和兼容镜像。恢复旧库会恢复当时的会话与未使用邀请，重新开放前应清理过期或已撤销的授权。

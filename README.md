# Family Finance Web

家庭财务管理 Web 版，TypeScript monorepo：

| 包 | 说明 | 技术栈 |
| --- | --- | --- |
| `apps/api` | 后端 API | NestJS + Prisma + PostgreSQL |
| `apps/web` | 前端 | React + Vite + Ant Design |
| `apps/mcp` | Codex 本地 MCP 适配器 | MCP stdio + 既有 REST API |
| `packages/shared` | 前后端共享类型与领域逻辑 | TypeScript |

## 功能概览

面向家庭共同使用的财务、健康与日程管理工具，支持桌面端和移动端访问。

| 模块 | 功能 |
| --- | --- |
| 收支与账单 | 记录收入、支出；按成员、分类、日期等条件筛选；支持支付宝账单和微信账单导入、重复记录识别，以及账单分类映射。 |
| 报表与复盘 | 提供月报、年报、收支分类占比、家庭成员收支、净资产和现金流趋势；可确认月度账务、填写复盘结论并跟踪下月行动。 |
| 资产与负债 | 在资产清单逐项记录银行卡、基金和股票的月末余额与累计收益，查看多月趋势；维护负债与还款记录。房贷可在“房贷公积金”模块管理。 |
| 房贷公积金 | 管理商业贷、公积金贷和组合贷；生成完整还款计划，维护利率调整，预测上海公积金月冲与银行卡补款，并登记每期实际还款。 |
| 资金安全 | 按上海日期计算未来 30 天的最低余额、预计期末结余和应急金覆盖情况。已反映在账户余额里的周期收支可标记为已计入。 |
| 家庭与权限 | 通过登录保护家庭数据；管理家庭成员、账户类型和收支分类；管理员可邀请、归档和恢复成员。普通成员只可查看、修改和导出自己的健康记录。 |
| 健康管理 | 按成员记录身体数据、运动、血糖和 HbA1c；维护医生既定的用药计划、服药完成情况、药品库存及复诊安排。 |
| 日历与提醒 | 以月历或年历汇总收支、还款、健康记录和复诊；支持家庭日程、纪念日，以及按成员筛选和当天快速记录。 |
| Codex 集成 | 使用独立凭证按授权范围查询财务、健康和日程。拥有 record 权限并显式开启写入后可新增流水。 |

## 房贷公积金

“房贷公积金”是独立导航模块，首版按上海住房公积金冲还贷规则计算。它用于家庭账务的计划、预测与实际对账；不会连接银行或公积金中心，也不会自动发起还款或提取。

- 一笔房贷可包含 1 至 3 个贷款分段，分别维护商业贷或公积金贷的本金、期限、还款方式和利率。
- 概览展示剩余本金、按当前及已登记未来利率预测的剩余利息和本息合计，以及本月应还；还款计划按期数正序显示，并支持未来 60 个月的公积金月冲预测分页查看。
- 公积金账户按成员分别维护基本/补充余额、月缴存额、缴存日和余额更新日。月冲按参还人优先级扣款，并先使用基本公积金、后使用补充公积金；每个账户预留 0.01 元。
- 每年 7 月公积金缴存额调整后，直接维护账户的基本、补充月缴存额和缴存日；后续预测会按新的数据重新计算。
- 利率调整以生效日保存为历史版本，只影响未确认的还款计划；确认实际还款时可由计划自动带入商业贷、公积金贷的本金和利息，并允许按银行账单修正。
- 确认后，系统才会同步更新贷款剩余本金、关联负债、公积金账户余额和银行卡补款流水。公积金月冲与银行卡补款均以实际账单为准。

## 页面预览

### 月度财务报表

![月度财务报表](docs/images/monthly-report.jpg)

### 家庭日历

![家庭日历](docs/images/family-calendar.jpg)

### 健康概览

![健康概览](docs/images/health-overview.jpg)

## 环境划分

| 环境 | Web | API | PostgreSQL |
| --- | --- | --- | --- |
| 本地开发 | Vite `http://localhost:5173` | NestJS `http://localhost:4000/api` | Docker `localhost:5433` |
| NAS 生产 | Nginx `http://NAS_IP:5173` | 仅容器内部 `api:4000` | 仅容器内部 `postgres:5432` |

本地开发和 NAS 生产使用不同的 Compose 文件与数据库，互不影响：

- `docker-compose.dev.yml`：只启动本地开发数据库。
- `docker-compose.yml`：构建并启动 NAS 生产环境的 Web、API 和数据库。

## 1. 本地开发

### 1.1 前置条件

- Node.js 24+
- Docker Desktop

### 1.2 安装依赖和配置

```bash
npm install
cp .env.example apps/api/.env
```

`apps/api/.env` 默认连接本地开发数据库：

```env
DATABASE_URL="postgresql://family_finance:family_finance@localhost:5433/family_finance?schema=public"
API_PORT=4000
```

前端本地开发默认请求 `http://localhost:4000/api`，无需额外环境变量。

### 1.3 启动

原来通过直接推送结构创建的开发库，首次运行迁移前需要备份并[验证基线](docs/database-operations.md)。空库直接执行下列命令。

```bash
npm run dev:db
npm run db:generate
npm run db:migrate
npm run dev
```

常用命令：

```bash
npm run dev:db:down  # 停止本地数据库，保留数据卷
npm run dev:api      # 只启动 API
npm run dev:web      # 只启动 Web
npm run test
npm run test:e2e   # 临时 PostgreSQL 和 Chrome，自动清理
npm run typecheck
npm run build
```

## 1.4 Codex MCP

项目提供了一个通过现有登录 API 访问家庭数据的本地 MCP 服务器。接入步骤、安全边界和 Codex 配置示例见 [MCP 使用说明](docs/mcp.md)。

## 2. NAS 生产部署

### 2.1 运行结构

生产环境只开放 Web 端口。Nginx 提供静态页面，并将浏览器的 `/api` 请求转发到内部 API 容器：

```text
浏览器 -> NAS:5173 -> Nginx Web -> API -> PostgreSQL
```

### 2.2 准备群晖目录

建议创建：

```text
/volume1/docker/family-finance/
├── app/       # 本项目源码
└── postgres/  # 生产数据库持久化目录
```

将项目上传到 `app` 目录，然后在项目根目录创建 `.env`：

```bash
cp .env.nas.example .env
```

修改 `.env`：

```env
POSTGRES_PASSWORD=请替换为足够长的随机字母数字密码
AUTH_SECURITY_HASH_SECRET=请替换为独立的高强度随机密钥
POSTGRES_DATA_PATH=/volume1/docker/family-finance/postgres
WEB_PORT=5173
```

数据库密码会用于 PostgreSQL URL，请只使用大小写字母和数字。

### 2.3 使用 Container Manager 部署

1. 在群晖套件中心安装 `Container Manager`。
2. 在 NAS 终端切换到 `/volume1/docker/family-finance/app`，确认项目名为 `family-finance-nas`，备好离线镜像和配置。
3. 空库首次部署时依次执行以下命令。已有数据库按 [数据库运行手册](docs/database-operations.md) 演练升级，首次切换迁移方式先登记基线。
4. 在 Container Manager 查看三个服务的健康状态。

```bash
docker compose -p family-finance-nas up -d --wait postgres
docker compose -p family-finance-nas run --rm -T --no-deps api npm run db:migrate
docker compose -p family-finance-nas up -d --no-build --pull never api web
```

访问地址：

```text
http://群晖局域网IP:5173
```

系统需要登录后才能访问。首次部署完成后，在 NAS 终端创建首个登录用户并绑定家庭成员：

```bash
read -s INITIAL_USER_PASSWORD
export INITIAL_USER_PASSWORD
docker compose -p family-finance-nas exec -e INITIAL_USER_PASSWORD api \
  npm run auth:create-user -w @family-finance/api -- your@email.com 雄哥
unset INITIAL_USER_PASSWORD
```

首次账号创建后，网站只提供登录；其他成员由管理员在“设置 -> 家庭成员”中生成邀请码。生产环境应通过 HTTPS 反向代理访问，不要直接把数据库或 API 端口暴露到公网。

### 2.4 使用命令行部署

下面命令用于允许在线构建的新环境，已有 NAS 使用 [离线发布手册](docs/nas-release.md)。

```bash
npm run nas:config
npm run nas:up
docker compose -p family-finance-nas ps
docker compose -p family-finance-nas logs -f api
```

停止生产容器：

```bash
npm run nas:down
```

PostgreSQL 数据保存在 `POSTGRES_DATA_PATH`，停止、重建或升级容器不会清空该目录。每日加密备份、异机复制、恢复演练和首次升级的配置见 [数据库运行手册](docs/database-operations.md)。

### 2.5 更新版本

NAS 当前无法稳定访问 Docker Hub，因此不要在 NAS 上重新构建镜像。统一在 Mac 上构建 `linux/amd64` API/Web 镜像，离线传输到 NAS 后使用 `--no-build --pull never` 启动。

普通代码更新、数据库表结构变更、检查及回滚的完整命令见 [NAS 离线发布流程](docs/nas-release.md)。API 启动只连接数据库。发布时用 `npm run db:migrate` 应用已审查的 SQL。旧库首次切换需要先在副本核对并登记基线。

旧版投资转独立资产需要单独执行数据迁移。命令默认只读预检，生产操作见 [NAS 投资资产迁移](docs/nas-release.md#旧投资转独立资产)。

## 3. 目录结构

```text
FamilyFinanceWeb/
├── apps/
│   ├── api/
│   │   ├── prisma/schema.prisma
│   │   ├── src/
│   │   └── Dockerfile
│   └── web/
│       ├── nginx.conf
│       ├── src/
│       └── Dockerfile
├── packages/shared/
├── docker-compose.dev.yml
├── docker-compose.yml
├── .env.example
├── .env.nas.example
└── package.json
```

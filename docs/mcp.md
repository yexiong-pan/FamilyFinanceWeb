# 家庭系统 MCP

本地 stdio 服务调用已部署的 API。先在目标数据库应用迁移，构建 API 和 MCP。旧的网页 Cookie 配置需要换成独立凭证。凭证继承签发对象的家庭权限，有效期 30 天。

## 签发和接入

在可访问目标数据库的受信任终端运行。以下命令从项目根目录执行，先核实 DATABASE_URL 指向。签发只会新建文件，已有配置应使用另一个受保护的路径，避免覆盖。

```sh
npm run build
umask 077
node apps/api/dist/scripts/mcp-access.js issue "$LOGIN_EMAIL" apps/mcp/.env.local finance calendar
```

签发器直接写入权限为 0600 的文件。通过安全文件传输把配置放在运行 MCP 的机器上，避免在聊天、命令参数或日志里显示密钥。文件中保留生成的 FAMILY_FINANCE_MCP_SESSION_TOKEN，另加两行配置。

```dotenv
FAMILY_FINANCE_MCP_API_URL=http://localhost:4000/api
FAMILY_FINANCE_MCP_ALLOW_WRITE=false
```

远程访问使用 HTTPS。Codex 的 STDIO 命令填 `node`，参数为本地 `apps/mcp/dist/index.js` 绝对路径。移除旧的同名环境变量再重启 MCP，进程环境优先于文件。

| 权限 | 范围 |
| --- | --- |
| finance | 财务只读，包括账单、房贷、报表 |
| calendar | 日历及日程只读，另授 finance 或 health 才包含相应来源 |
| health | 有权查看的成员健康概览，不含导出 |
| record | 仅创建收支流水，还需要客户端显式开启写入并确认内容 |

所有凭证均可查询成员列表。禁止调用登录、邀请等认证接口。归档会停用该账号全部会话。运行以下命令可以单独撤销指定账号的全部 MCP 凭证，网页登录仍然有效。

```sh
node apps/api/dist/scripts/mcp-access.js revoke "$LOGIN_EMAIL"
```

import "dotenv/config";
import { createHash, randomBytes } from "node:crypto";
import { writeFile } from "node:fs/promises";
import { PrismaClient } from "@prisma/client";
import { mcpScopes } from "../auth/access-policy";

const db = new PrismaClient();

async function main() {
  const [mode, email, output, ...scopes] = process.argv.slice(2);
  if (!email || !["issue", "revoke"].includes(mode ?? "")) throw Error("请指定 issue 或 revoke 和登录邮箱");
  const user = await db.user.findFirstOrThrow({
    where: {
      email: email.toLowerCase(),
      isActive: true,
      memberships: { some: { familyId: "default-family", archivedAt: null } }
    }
  });
  if (mode === "revoke") {
    await db.authSession.deleteMany({ where: { userId: user.id, client: "mcp" } });
    return;
  }
  if (!output || !scopes.length || scopes.some((value) => !mcpScopes.some((scope) => scope === value))) {
    throw Error("请指定新文件路径及需要的权限 finance / calendar / health / record");
  }
  const token = randomBytes(32).toString("base64url");
  await writeFile(output, "FAMILY_FINANCE_MCP_SESSION_TOKEN=" + token + "\n", { flag: "wx", mode: 0o600 });
  await db.authSession.create({
    data: {
      userId: user.id,
      client: "mcp",
      scopes,
      tokenHash: createHash("sha256").update(token).digest("hex"),
      expiresAt: new Date(Date.now() + 30 * 86400000)
    }
  });
}

main()
  .catch(() => {
    console.error("授权失败，请核对账号、权限和输出路径");
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());

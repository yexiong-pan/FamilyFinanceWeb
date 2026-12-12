// One explicit operation for databases originally managed by db push.
// Compare the existing schema with SQL replayed into a private scratch database.
require("dotenv/config");
const { randomBytes } = require("node:crypto");
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const { PrismaClient } = require("@prisma/client");
const schema = path.resolve(__dirname, "../prisma/schema.prisma");
const baseline = path.resolve(__dirname, "../prisma/migrations/0000_baseline/migration.sql");
const scratch = "ff_check_" + randomBytes(10).toString("hex");
const db = new PrismaClient();
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "ff-baseline-"));
function prisma(args, input) {
  execFileSync(
    process.execPath,
    [path.join(path.dirname(require.resolve("prisma/package.json")), "build/index.js"), ...args],
    {
      stdio: [input ? "pipe" : "inherit", "inherit", "inherit"],
      input
    }
  );
}
async function main() {
  const url = new URL(process.env.DATABASE_URL);
  if ((url.searchParams.get("schema") ?? "public") !== "public") throw Error("仅支持 public 架构");
  url.pathname = "/" + scratch;
  process.env.BASELINE_URL = url.href;
  const file = path.join(tmp, "reference.prisma");
  fs.writeFileSync(file, fs.readFileSync(schema, "utf8").replace('env("DATABASE_URL")', 'env("BASELINE_URL")'));
  await db.$executeRawUnsafe('CREATE DATABASE "' + scratch + '"');
  try {
    prisma(["db", "execute", "--schema", file, "--stdin"], fs.readFileSync(baseline, "utf8"));
    prisma(["migrate", "diff", "--from-schema-datasource", schema, "--to-schema-datasource", file, "--exit-code"]);
  } finally {
    await db.$executeRawUnsafe('DROP DATABASE "' + scratch + '"');
  }
  prisma(["migrate", "resolve", "--schema", schema, "--applied", "0000_baseline"]);
}
main()
  .catch(() => {
    console.error("建立基线失败。请检查结构差异、权限和迁移历史。");
    process.exitCode = 1;
  })
  .finally(async () => {
    fs.rmSync(tmp, { recursive: true });
    await db.$disconnect();
  });

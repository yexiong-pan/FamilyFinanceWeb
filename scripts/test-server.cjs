const { NestFactory } = require("@nestjs/core");
const { spawn } = require("node:child_process");
const { AppModule } = require("../apps/api/dist/app.module");
const assert = require("node:assert/strict");

async function run() {
  assert.match(
    process.env.DATABASE_URL,
    /^postgresql:\/\/review:\w+@127\.0\.0\.1:\d+\/synthetic\?schema=(review_\d+|public)$/
  );
  const app = await NestFactory.create(AppModule, { logger: ["error"] });
  try {
    app.setGlobalPrefix("api");
    const dist = process.env.TEST_TMP + "/web";
    require("node:fs").cpSync(process.cwd() + "/apps/web/dist", dist, { recursive: true });
    app.useStaticAssets(dist);
    app
      .getHttpAdapter()
      .getInstance()
      .get(/^\/(?!api)/, (_req, res) => res.sendFile(dist + "/index.html"));
    await app.listen(0, "127.0.0.1");
    const url = await app.getUrl();
    console.log("Local browser test", url);
    process.exitCode = await new Promise((resolve, reject) => {
      const child = spawn("node_modules/.bin/playwright", ["test"], {
        env: { ...process.env, TEST_URL: url },
        stdio: "inherit"
      });
      child.on("error", reject);
      child.on("exit", (code) => resolve(code ?? 1));
    });
  } finally {
    await app.close();
  }
}
run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});

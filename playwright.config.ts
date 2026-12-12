import { defineConfig, devices } from "@playwright/test";

if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(process.env.TEST_URL ?? "") || !process.env.TEST_TMP) {
  throw Error("请运行 npm run test:e2e 创建隔离环境");
}

export default defineConfig({
  testDir: "./e2e",
  workers: 1,
  timeout: 60000,
  outputDir: process.env.TEST_TMP + "/playwright",
  reporter: "list",
  use: { baseURL: process.env.TEST_URL, locale: "zh-CN", timezoneId: "Asia/Shanghai" },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"], channel: "chrome", viewport: { width: 1440, height: 900 } } },
    { name: "mobile", use: { ...devices["Pixel 7"], channel: "chrome", viewport: { width: 390, height: 844 } } }
  ]
});

import { test, expect, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";

const month = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Shanghai" }).format(new Date()).slice(0, 7);
const credentials = { email: "ui@example.invalid", password: process.env.INITIAL_USER_PASSWORD! };

async function check(page: Page, name: string) {
  await page.waitForLoadState("networkidle");
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), name).toBeLessThanOrEqual(
    1
  );
  await expect(page.locator("vite-error-overlay")).toHaveCount(0);
  await expect(page.locator(".app-content")).toBeVisible();
  if (process.env.QA_DIR)
    await page.screenshot({
      path: process.env.QA_DIR + "/" + name + page.viewportSize()!.width + ".png",
      animations: "disabled",
      scale: "css"
    });
}

test("登录后切月失败时隐藏旧金额，重试后按新月份显示", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (err) => errors.push(err.message));
  const retiredRequests: string[] = [];
  page.on("request", req => {
    if (req.url().includes("/api/financial-safety")) retiredRequests.push(req.url());
  });
  await page.route("**/api/category-mappings*", (route) => route.abort());
  await page.goto("/report/monthly?month=" + month);
  await page.locator("input[type=email],#email").first().fill(credentials.email);
  await page.locator("input[type=password]").fill(credentials.password);
  await page.locator("button[type=submit]").click();
  await expect(page.locator(".balance-label")).toHaveText("本月结余");
  const summary = await (await page.request.get("/api/dashboard/summary?month=" + month)).json();
  const monthlyBalance = new Intl.NumberFormat("zh-CN", { style: "currency", currency: "CNY" })
    .format(Number(summary.monthlyBalance));
  await expect(page.locator(".balance-value")).toHaveText(monthlyBalance);
  await expect(page.locator(".overview-metrics button")).toHaveCount(2);
  await expect(page.locator(".app-content")).not.toContainText("资金安全");
  await expect(page.locator(".app-content")).toContainText("3,000.00");
  await check(page, "monthly");
  await page.route("**/api/dashboard/summary?*", (route) =>
    route.fulfill({ status: 503, json: { message: "模拟中断" } })
  );
  if (page.viewportSize()!.width < 768) await page.getByLabel("选择概览月份").click();
  await page.getByRole("button", { name: "上月", exact: true }).click();
  await expect(page.getByRole("button", { name: /重\s*试/ })).toBeVisible();
  await expect(page.locator(".app-content")).not.toContainText("3,000.00");
  await check(page, "failure");
  await page.unroute("**/api/dashboard/summary?*");
  await page.getByRole("button", { name: /重\s*试/ }).click();
  await expect(page.getByText("未盘点", { exact: true }).first()).toBeVisible();
  await check(page, "retry");
  expect(retiredRequests).toEqual([]);
  expect(errors).toEqual([]);
});

test("健康独立加载、归档、房贷更正入口与登录后关键页面", async ({ page }) => {
  const errors: string[] = [];
  const requests: string[] = [];
  page.on("response", (res) => {
    if (res.url().includes("/api/")) {
      const path = new URL(res.url()).pathname;
      requests.push(path);
      if (res.status() >= 400 && path !== "/api/calendar/today") errors.push(path + res.status());
    }
  });
  page.on("pageerror", (e) => errors.push(e.message));
  expect((await page.request.post("/api/auth/login", { data: credentials })).ok()).toBeTruthy();
  await page.route("**/api/calendar/today", (route) => route.fulfill({ status: 503, json: {} }));
  await page.goto("/health/overview?month=" + month);
  await check(page, "health");
  expect(requests).toContain("/api/health");
  expect(
    requests.filter(
      (url) => !["/api/health", "/api/family-members", "/api/auth/me", "/api/calendar/today"].includes(url)
    )
  ).toEqual([]);
  expect(requests.filter((url) => url === "/api/calendar/today")).toHaveLength(1);
  console.log("Health API requests", requests);
  await page.getByLabel("今日待办未加载").click();
  await expect(page.getByText("待办未加载，点击重试")).toBeVisible();
  await page.unroute("**/api/calendar/today");
  await page.getByText("待办未加载，点击重试").click();
  await expect(page.getByText("待办未加载，点击重试")).toHaveCount(0);
  await page.goto("/settings");
  await page.getByText("归档", { exact: true }).first().click();
  await expect(page.getByText("确认归档？")).toBeVisible();
  await check(page, "archive");
  await page.goto("/checkup/liabilities?month=" + month);
  const row = page.locator(".mobile-record-card,tbody tr").filter({ hasText: "测试房贷" }).first();
  await expect(row.getByText("还款记录")).toHaveCount(0);
  await row.getByText("前往房贷管理").click();
  await page.getByText("更正本期").first().click();
  await expect(page.getByText("撤销本期确认并重新核对？")).toBeVisible();
  await check(page, "mortgage");
  for (const [path, name] of [
    ["checkup/assets", "assets"],
    ["calendar/month", "calendar"],
    ["checkup/history", "history"],
    ["report/yearly", "year"],
    ["income/summary", "income"]
  ]) {
    await page.goto("/" + path + "?month=" + month);
    await check(page, name);
    await expect(page.locator(".app-content")).not.toHaveText("");
  }
  await page.goto("/spending/details?month=" + month + "&status=confirmed");
  await expect(page.getByRole("search", { name: "支出筛选" })).toBeVisible();
  await expect(page.getByText(/当前筛选 \d+ 笔/)).toBeVisible();
  await expect(page).toHaveURL(/status=confirmed/);
  expect(errors).toEqual([]);
});

test("旧盘点链接转到资产清单，周期性收支可从设置管理", async ({ page }) => {
  expect((await page.request.post("/api/auth/login", { data: credentials })).ok()).toBeTruthy();
  expect((await page.request.get("/api/financial-safety?month=" + month)).status()).toBe(404);
  expect((await page.request.patch("/api/financial-safety/settings", { data: {} })).status()).toBe(404);
  await page.goto("/checkup/safety?month=" + month);
  await expect(page).toHaveURL(new RegExp("/checkup/assets\\?month=" + month + "$"));
  const nav = page.getByRole("navigation", { name: "财务盘点" });
  await expect(nav.getByRole("button")).toHaveCount(3);
  await expect(nav).not.toContainText("资金安全");
  await page.goto("/settings");
  await page.getByRole("tab", { name: "周期性收支" }).click();
  await expect(page.getByText("测试支出", { exact: true }).first()).toBeVisible();
  await check(page, "recurring");
  const tabBar = page.locator(".ant-tabs-nav-wrap").first();
  expect(await tabBar.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  await page.getByRole("button", { name: "新增项目" }).click();
  await expect(page.getByText("新增周期项目", { exact: true })).toBeVisible();
});

test("成员权限、归档停用及独立集成凭证", async ({ request, playwright }, info) => {
  const owner = (await (await request.post("/api/auth/login", { data: credentials })).json()).user;
  expect(owner.role).toBe("OWNER");
  expect((await request.delete("/api/family-members/" + owner.memberId)).status()).toBe(409);
  const { id } = await (
    await request.post("/api/family-members", { data: { name: "权限测试" + info.project.name } })
  ).json();
  const { code } = await (await request.post("/api/auth/invitations", { data: { memberId: id } })).json();
  const guest = await playwright.request.newContext({ baseURL: process.env.TEST_URL });
  const res = await guest.post("/api/auth/invitations/accept", {
    data: { invitationCode: code, email: info.project.name + "@example.invalid", password: credentials.password }
  });
  expect((await res.json()).user.role).toBe("MEMBER");
  expect((await guest.get("/api/health?month=" + month + "&memberId=" + id)).status()).toBe(200);
  expect((await guest.get("/api/health?month=" + month + "&memberId=" + owner.memberId)).status()).toBe(403);
  expect(
    (
      await guest.get(
        "/api/health/export?memberId=" + owner.memberId + "&from=" + month + "-01&to=" + month + "-02"
      )
    ).status()
  ).toBe(403);
  expect((await guest.get("/api/transaction-imports")).status()).toBe(403);
  expect((await guest.post("/api/auth/invitations", { data: { memberId: id } })).status()).toBe(403);
  expect((await guest.delete("/api/family-members/" + owner.memberId)).status()).toBe(403);
  expect((await request.delete("/api/family-members/" + id)).ok()).toBeTruthy();
  expect((await guest.get("/api/auth/me")).status()).toBe(401);
  expect((await request.post("/api/family-members/" + id + "/restore")).ok()).toBeTruthy();
  await guest.dispose();
  execFileSync(process.execPath, [
    "apps/api/dist/scripts/mcp-access.js",
    "issue",
    credentials.email,
    process.env.TEST_TMP + "/credential-" + info.project.name,
    "calendar"
  ]);
  const token = readFileSync(process.env.TEST_TMP + "/credential-" + info.project.name, "utf8")
    .trim()
    .split("=")[1];
  const mcp = await playwright.request.newContext({
    baseURL: process.env.TEST_URL,
    extraHTTPHeaders: { Authorization: "Bearer " + token }
  });
  expect((await mcp.get("/api/calendar/today")).status()).toBe(200);
  expect((await mcp.get("/api/dashboard/summary?month=" + month)).status()).toBe(403);
  expect((await mcp.post("/api/transactions", { data: {} })).status()).toBe(403);
  execFileSync(process.execPath, ["apps/api/dist/scripts/mcp-access.js", "revoke", credentials.email]);
  expect((await mcp.get("/api/calendar/today")).status()).toBe(401);
  expect((await request.get("/api/auth/me")).status()).toBe(200);
  await mcp.dispose();
});

test("新版月报、导航、金额开关、快速记账和搜索", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  expect((await page.request.post("/api/auth/login", { data: credentials })).ok()).toBeTruthy();
  await page.goto("/report/monthly?month=" + month);
  await expect(page.locator(".expense-bars button")).toHaveCount(6);
  await page.getByLabel("隐藏月报金额").click();
  await expect(page.locator(".app-content")).not.toContainText("3,000.00");
  await expect(page.locator(".balance-value")).toContainText("••");
  await page.getByLabel("显示月报金额").click();
  await page.getByRole("button", { name: "记一笔" }).click();
  await expect(page.locator(".record-grid")).toBeVisible();
  await check(page, "quick");
  await page.locator(".record-grid").getByText("支出", { exact: true }).click();
  await expect(page.locator(".ant-drawer-title").getByText("新增支出", { exact: true })).toBeVisible();
  await check(page, "entry");
  const note = "界面验证" + page.viewportSize()!.width;
  const before = await page.locator(".overview-metrics strong").nth(1).innerText();
  const category = page.locator(".ant-drawer-open").getByRole("combobox", { name: "分类" });
  await category.press("ArrowDown");
  await expect(category).toHaveAttribute("aria-expanded", "true");
  await category.press("Enter");
  await expect(category).toHaveAttribute("aria-expanded", "false");
  await page.locator(".ant-drawer-open .ant-input-number-input").fill("1.25");
  await page.locator(".ant-drawer-open textarea").fill(note);
  const submitted = page.waitForResponse(
    (response) => response.url().endsWith("/api/transactions") && response.request().method() === "POST",
    { timeout: 8000 }
  );
  await page
    .locator(".ant-drawer-open")
    .getByRole("button", { name: /保\s*存/ })
    .click();
  const response = await submitted;
  expect(response.ok()).toBeTruthy();
  const { id } = await response.json();
  const expected = (Number(before.replace(/[^0-9.]/g, "")) + 1.25).toFixed(2);
  await expect(page.locator(".overview-metrics strong").nth(1)).toContainText(expected);
  await page.locator(".search-trigger").click();
  await page.getByPlaceholder("分类、成员、备注或金额").fill("无此记录98271");
  await expect(page.getByText("这个月没有匹配的记录")).toBeVisible();
  await page.getByPlaceholder("分类、成员、备注或金额").fill(note);
  await expect(page.locator(".search-items")).toContainText("1.25");
  await expect(page.locator(".search-items button").first()).toBeVisible();
  await check(page, "search");
  await page.locator(".search-items button").first().click();
  await expect(page).toHaveURL(/calendar\/month/);
  await expect(page.locator(".ant-drawer-open")).toBeVisible();
  await page.keyboard.press("Escape");
  if (page.viewportSize()!.width < 768) {
    await page.getByRole("navigation", { name: "底部导航" }).getByText("账单").click();
    await expect(page.locator(".sheet-list")).toBeVisible();
    await check(page, "finance");
    await page.locator(".sheet-list").getByText("支出", { exact: true }).click();
  } else {
    await page.getByLabel("收起侧边栏").click();
    await expect(page.getByLabel("展开侧边栏")).toBeVisible();
    await page.getByLabel("展开侧边栏").click();
    await page.getByRole("menuitem", { name: "支出" }).click();
  }
  await expect(page).toHaveURL(/spending\/summary/);
  await check(page, "spending");
  expect((await page.request.delete("/api/transactions/" + id)).ok()).toBeTruthy();
  expect(errors).toEqual([]);
});

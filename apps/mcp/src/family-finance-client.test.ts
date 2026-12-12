import { describe, expect, it, vi } from "vitest";
import { FamilyFinanceClient } from "./family-finance-client.js";

function fixture(allowWrite = false) {
  const fetchImplementation = vi.fn(async () => Response.json({ ok: true }));
  const api = new FamilyFinanceClient({ baseUrl: "https://example.invalid/api", sessionToken: "sample", allowWrite, fetchImplementation });
  return { api, fetchImplementation };
}

describe("MCP credentials", () => {
  it("reads using a scoped credential and refuses writes by default", async () => {
    const { api, fetchImplementation } = fixture();
    await api.request("GET", "family-members");
    expect(fetchImplementation).toHaveBeenCalledWith(new URL("https://example.invalid/api/family-members"),
      expect.objectContaining({ redirect: "error", headers: { Authorization: "Bearer sample", Accept: "application/json" } }));
    await expect(api.request("POST", "transactions")).rejects.toThrow("关闭");
    expect(fetchImplementation).toHaveBeenCalledTimes(1);
  });
  it("only permits recording after opt-in, blocks authentication and external URLs", async () => {
    const { api, fetchImplementation } = fixture(true);
    await expect(api.request("DELETE", "transactions/sample")).rejects.toThrow();
    for (const path of ["/auth/me", "AUTH", "https://example.invalid", "../outside"]) await expect(api.request("GET", path)).rejects.toThrow();
    await api.request("POST", "transactions", {}, { amount: "1.00" });
    expect(fetchImplementation).toHaveBeenCalledTimes(1);
  });
});

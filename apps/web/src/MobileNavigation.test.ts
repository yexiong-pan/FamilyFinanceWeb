import { describe, expect, it } from "vitest";
import { mobileSection } from "./MobileNavigation";
describe("mobile destinations", () => {
  it("groups financial pages under the bill drawer", () => {
    for (const key of ["spending", "income", "checkup", "mortgage"] as const)
      expect(mobileSection(key)).toBe("finance");
  });
  it("keeps calendar and profile destinations distinct", () => {
    expect(mobileSection("calendar")).toBe("calendar");
    expect(mobileSection("settings")).toBe("profile");
  });
});

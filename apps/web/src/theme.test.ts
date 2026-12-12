import { describe, expect, it } from "vitest";
import { familyTheme } from "./theme";
describe("family theme", () => {
  it("keeps neutral surfaces, light dividers and high-contrast actions across modules", () => {
    expect(familyTheme.token).toMatchObject({
      colorPrimary: "#222222",
      colorBorderSecondary: "#e8e8e8",
      lineWidth: 1,
      borderRadiusLG: 16,
      colorBgLayout: "#ffffff"
    });
    expect(familyTheme.components?.Button?.primaryShadow).toBe("none");
  });
});

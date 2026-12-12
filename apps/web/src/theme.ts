import type { ThemeConfig } from "antd";

export const familyTheme: ThemeConfig = {
  token: {
    colorText: "#222222",
    colorTextSecondary: "#626262",
    colorTextTertiary: "#727272",
    colorPrimary: "#222222",
    colorPrimaryHover: "#414141",
    colorPrimaryActive: "#080808",
    colorPrimaryBg: "#f4f4f4",
    colorPrimaryBgHover: "#ebebeb",
    colorInfo: "#414141",
    colorLink: "#303030",
    colorLinkHover: "#c12648",
    colorSuccess: "#147653",
    colorWarning: "#995500",
    colorError: "#bc2647",
    colorBorder: "#d4d4d4",
    colorBorderSecondary: "#e8e8e8",
    colorBgBase: "#ffffff",
    colorBgLayout: "#ffffff",
    lineWidth: 1,
    borderRadius: 12,
    borderRadiusLG: 16,
    borderRadiusSM: 8,
    controlHeight: 40,
    controlHeightSM: 32,
    controlHeightLG: 48,
    fontSize: 15,
    fontWeightStrong: 650,
    fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif',
    boxShadowSecondary: "0 6px 26px rgba(0,0,0,.12)"
  },
  components: {
    Button: { primaryShadow: "none", defaultShadow: "none", dangerShadow: "none", fontWeight: 600 },
    Menu: {
      itemBg: "transparent",
      itemHeight: 46,
      itemSelectedBg: "#ffeded",
      itemSelectedColor: "#222",
      itemHoverBg: "#f4f3f1",
      itemMarginBlock: 5,
      iconSize: 19,
      itemBorderRadius: 11
    },
    Tabs: {
      inkBarColor: "#222",
      itemSelectedColor: "#222",
      itemColor: "#636363",
      itemHoverColor: "#222",
      horizontalItemGutter: 28
    },
    Table: { headerBg: "#f8f8f8", headerSplitColor: "transparent", rowHoverBg: "#fafafa", cellPaddingBlock: 14 },
    Card: { headerHeight: 56, bodyPadding: 22, headerFontSize: 18 },
    Modal: { borderRadiusLG: 22 },
    Segmented: { trackBg: "#f5f5f5", itemSelectedColor: "#222" },
    DatePicker: { activeShadow: "0 0 0 2px #eee" }
  }
};

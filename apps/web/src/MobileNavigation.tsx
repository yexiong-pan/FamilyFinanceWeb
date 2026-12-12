import {
  CalendarOutlined,
  SearchOutlined,
  HomeOutlined,
  ProfileOutlined,
  RightOutlined,
  SettingOutlined,
  CameraOutlined,
  LogoutOutlined,
  ReloadOutlined,
  BarChartOutlined
} from "@ant-design/icons";
import { Drawer } from "antd";
import { type ReactNode } from "react";
import { type PageKey, type AppRoute, pageMenuItems, defaultRouteForPage } from "./navigation";

export type MobilePanel = "finance" | "profile";
const financePages = new Set<PageKey>(["spending", "income", "checkup", "mortgage"]);
export function mobileSection(page: PageKey) {
  if (financePages.has(page)) return "finance";
  if (page === "settings") return "profile";
  return page;
}

export function HomeCategories({
  onFinance,
  onHealth,
  onHome
}: {
  onFinance(): void;
  onHealth(): void;
  onHome(): void;
}) {
  return (
    <nav className="home-categories" aria-label="常用入口">
      <button onClick={onHome} aria-current="page">
        <img alt="" src="/illustrations/home.png" />
        家庭
      </button>
      <button onClick={onFinance}>
        <img alt="" src="/illustrations/wallet.png" />
        财务
      </button>
      <button onClick={onHealth}>
        <img alt="" src="/illustrations/health.png" />
        健康
      </button>
    </nav>
  );
}

export function MobileNavigation({
  activePage,
  icons,
  panel,
  setPanel,
  navigate,
  user,
  onAvatar,
  onLogout,
  onSearch,
  onRefresh
}: {
  activePage: PageKey;
  icons: Record<PageKey, ReactNode>;
  panel?: MobilePanel;
  setPanel: (panel?: MobilePanel) => void;
  navigate: (route: AppRoute) => void;
  user?: { displayName: string; avatarData?: string };
  onAvatar(): void;
  onLogout(): void;
  onSearch(): void;
  onRefresh(): void;
}) {
  const current = panel ?? mobileSection(activePage);
  const select = (route: AppRoute) => {
    setPanel();
    navigate(route);
  };
  const action = (run: () => void) => {
    setPanel();
    run();
  };
  return (
    <>
      <nav className="mobile-action-dock" aria-label="底部导航">
        <button
          aria-current={current === "report" ? "page" : undefined}
          onClick={() => select(defaultRouteForPage("report"))}
        >
          <HomeOutlined />
          首页
        </button>
        <button aria-current={current === "finance" ? "page" : undefined} onClick={() => setPanel("finance")}>
          <ProfileOutlined />
          账单
        </button>
        <button
          aria-current={current === "calendar" ? "page" : undefined}
          onClick={() => select(defaultRouteForPage("calendar"))}
        >
          <CalendarOutlined />
          日历
        </button>
        <button aria-current={current === "profile" ? "page" : undefined} onClick={() => setPanel("profile")}>
          <img alt="" src={user?.avatarData || "/oreo-icon.png"} />
          我的
        </button>
      </nav>
      <Drawer
        title={panel === "finance" ? "财务" : (user?.displayName ?? "我的")}
        placement="bottom"
        open={!!panel}
        onClose={() => setPanel()}
        size="min(75dvh, 520px)"
        destroyOnHidden
      >
        <div className="sheet-list">
          {panel === "finance" ? (
            <>
              {pageMenuItems
                .filter((item) => financePages.has(item.key))
                .map((item) => (
                  <button key={item.key} onClick={() => select(defaultRouteForPage(item.key))}>
                    {icons[item.key]}
                    {item.label}
                    <RightOutlined />
                  </button>
                ))}
              <button onClick={() => select({ page: "report", tab: "monthly" })}>
                {icons.report}月报
                <RightOutlined />
              </button>
              <button onClick={() => select({ page: "report", tab: "yearly" })}>
                <BarChartOutlined />
                年报
                <RightOutlined />
              </button>
            </>
          ) : (
            <>
              <button onClick={() => select(defaultRouteForPage("health"))}>
                {icons.health}健康
                <RightOutlined />
              </button>
              <button onClick={() => select({ page: "settings" })}>
                <SettingOutlined />
                设置
                <RightOutlined />
              </button>
              <button onClick={() => action(onSearch)}>
                <SearchOutlined />
                搜索账单、日程和记录
                <RightOutlined />
              </button>
              <button onClick={() => action(onRefresh)}>
                <ReloadOutlined />
                刷新当前数据
                <RightOutlined />
              </button>
              <button onClick={() => action(onAvatar)}>
                <CameraOutlined />
                更换头像
                <RightOutlined />
              </button>
              <button onClick={() => action(onLogout)}>
                <LogoutOutlined />
                退出登录
                <RightOutlined />
              </button>
            </>
          )}
        </div>
      </Drawer>
    </>
  );
}

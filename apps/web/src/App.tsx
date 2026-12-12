import {
  AccountBookOutlined,
  LogoutOutlined,
  CalendarOutlined,
  CameraOutlined,
  BarChartOutlined,
  HeartOutlined,
  HomeOutlined,
  LeftOutlined,
  MenuFoldOutlined,
  MenuUnfoldOutlined,
  ReloadOutlined,
  RightOutlined,
  RiseOutlined,
  ShoppingCartOutlined,
  SettingOutlined,
  UserOutlined
} from "@ant-design/icons";
import {
  Alert,
  App as AntApp,
  Avatar,
  Button,
  DatePicker,
  Dropdown,
  Grid,
  Layout,
  Menu,
  Space,
  Spin,
  Typography
} from "antd";
import { TodayTodoButton, useTodayTodos } from "./TodayTodoButton";
import dayjs, { type Dayjs } from "dayjs";
import {
  lazy,
  Suspense,
  type ChangeEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState
} from "react";
import { type AppData, loadAppData, emptyData, logout, updateAuthProfile, type AuthUser } from "./api/client";
import { type CashflowFilters, parseCashflowFilters, writeCashflowFilters } from "./data/cashflow-route";
import {
  type AppRoute,
  type CalendarTabKey,
  type HealthTabKey,
  type PageKey,
  cashflowFiltersForTransition,
  defaultRouteForPage,
  pageMenuItems,
  routeFromPath,
  shiftMonthKey,
  urlForRoute
} from "./navigation";

import { MobileNavigation, type MobilePanel, HomeCategories } from "./MobileNavigation";
import RecordSearch, { SearchTrigger } from "./RecordSearch";
const QuickTransactionDrawer = lazy(async () => ({
  default: (await import("./TransactionDrawer")).QuickTransactionDrawer
}));
import { QuickRecordFloatButton } from "./QuickRecordFloatButton";
import type { QuickHealthKind } from "./CalendarPage";
import type { MobileCalendarDensity } from "./data/calendar";

const { Header, Sider, Content } = Layout;
const { Title, Text } = Typography;
const HealthPage = lazy(async () => ({ default: (await import("./HealthPage")).HealthPage }));
const CalendarPage = lazy(async () => ({ default: (await import("./CalendarPage")).CalendarPage }));
const QuickHealthDrawer = lazy(async () => ({ default: (await import("./CalendarPage")).QuickHealthDrawer }));
const CalendarEventDrawer = lazy(async () => ({
  default: (await import("./CalendarEventsPanel")).CalendarEventDrawer
}));
const ReportPage = lazy(() => import("./ReportPage"));
const SettingsPage = lazy(() => import("./SettingsPage"));
const CheckupPage = lazy(() => import("./CheckupPage"));
const MortgagePage = lazy(async () => ({ default: (await import("./MortgagePage")).MortgagePage }));
const TransactionsPage = lazy(async () => ({ default: (await import("./CashflowPage")).TransactionsPage }));
const IncomePage = lazy(async () => ({ default: (await import("./CashflowPage")).IncomePage }));
const SIDEBAR_COLLAPSED_STORAGE_KEY = "family-finance.sidebar-collapsed";

function periodFromLocation(route: AppRoute): Dayjs {
  const params = new URLSearchParams(window.location.search);
  if ((route.page === "report" && route.tab === "yearly") || (route.page === "calendar" && route.tab === "year")) {
    const year = params.get("year");
    return year && /^\d{4}$/.test(year) ? dayjs(`${year}-01-01`) : dayjs().startOf("year");
  }
  const month = params.get("month");
  return month && /^\d{4}-\d{2}$/.test(month) ? dayjs(`${month}-01`) : dayjs().startOf("month");
}

const pageIcons: Record<PageKey, ReactNode> = {
  report: <BarChartOutlined />,
  spending: <ShoppingCartOutlined />,
  income: <RiseOutlined />,
  checkup: <AccountBookOutlined />,
  mortgage: <HomeOutlined />,
  calendar: <CalendarOutlined />,
  health: <HeartOutlined />,
  settings: <SettingOutlined />
};

export default function App() {
  return (
    <AntApp>
      <AppShell />
    </AntApp>
  );
}

function AppShell() {
  const { message } = AntApp.useApp();
  const screens = Grid.useBreakpoint();
  const [currentUser, setCurrentUser] = useState<AuthUser | null>(() => readCurrentUser());
  const avatarInputRef = useRef<HTMLInputElement>(null);
  const loginMemberId = currentUser?.memberId;
  const [activeRoute, setActiveRoute] = useState<AppRoute>(() => routeFromPath(window.location.pathname));
  const [month, setMonth] = useState<Dayjs>(() => periodFromLocation(routeFromPath(window.location.pathname)));
  const [cashflowFilters, setCashflowFilters] = useState<CashflowFilters>(() => {
    const route = routeFromPath(window.location.pathname);
    return route.page === "spending" || route.page === "income"
      ? parseCashflowFilters(new URLSearchParams(window.location.search))
      : {};
  });
  const [calendarMember, setCalendarMember] = useState(
    () => new URLSearchParams(window.location.search).get("member") ?? loginMemberId ?? "all"
  );
  const [calendarDensity, setCalendarDensity] = useState<MobileCalendarDensity>(() =>
    new URLSearchParams(window.location.search).get("density") === "detail" ? "detail" : "compact"
  );
  const [loaded, setLoaded] = useState<{ key: string; data: AppData }>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [quickHealthKind, setQuickHealthKind] = useState<QuickHealthKind>();
  const [quickScheduleOpen, setQuickScheduleOpen] = useState(false);
  const [healthDataVersion, setHealthDataVersion] = useState(0);
  const [todoVersion, setTodoVersion] = useState(0);
  const [headerDataVersion, setHeaderDataVersion] = useState(0);
  const [panel, setPanel] = useState<MobilePanel>();
  const [searchOpen, setSearchOpen] = useState(false);
  const [cashVersion, setCashVersion] = useState(0);
  const [quickCash, setQuickCash] = useState<"expense" | "income">();
  const [openDay, setOpenDay] = useState<string>();
  const [assetSaveVersion, setAssetSaveVersion] = useState(0);
  const today = useTodayTodos(healthDataVersion + assetSaveVersion + todoVersion);
  const loadRequest = useRef(0);
  const [siderCollapsed, setSiderCollapsed] = useState(
    () => window.localStorage.getItem(SIDEBAR_COLLAPSED_STORAGE_KEY) === "true"
  );

  useEffect(() => {
    const handlePopState = () => {
      const route = routeFromPath(window.location.pathname);
      const routeMonth = periodFromLocation(route);
      const routeFilters =
        route.page === "spending" || route.page === "income"
          ? parseCashflowFilters(new URLSearchParams(window.location.search))
          : {};
      const routeCalendarMember =
        route.page === "calendar" ? (new URLSearchParams(window.location.search).get("member") ?? "all") : "all";
      const routeCalendarDensity =
        route.page === "calendar" && new URLSearchParams(window.location.search).get("density") === "detail"
          ? "detail"
          : "compact";
      setActiveRoute(route);
      setMonth(routeMonth);
      setCashflowFilters(routeFilters);
      setCalendarMember(routeCalendarMember);
      setCalendarDensity(routeCalendarDensity);
      const canonicalUrl = urlForRoute(
        route,
        routeMonth.format("YYYY-MM"),
        routeFilters,
        routeCalendarMember,
        routeCalendarDensity
      );
      if (`${window.location.pathname}${window.location.search}` !== canonicalUrl) {
        window.history.replaceState(null, "", canonicalUrl);
      }
    };
    handlePopState();
    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, []);

  const monthKey = month.format("YYYY-MM");
  const isYearView =
    (activeRoute.page === "report" && activeRoute.tab === "yearly") ||
    (activeRoute.page === "calendar" && activeRoute.tab === "year");
  const mobile = screens.md === false;
  const home = activeRoute.page === "report" && activeRoute.tab === "monthly";
  const page = activeRoute.page;
  const tab = activeRoute.page === "settings" ? "" : activeRoute.tab;
  const isOwner = currentUser?.role === "OWNER";
  const key = [currentUser?.familyId, loginMemberId, page, tab, monthKey].join("/");
  const ready = loaded?.key === key;
  const data = ready ? loaded.data : emptyData;
  const healthMembers = useMemo(
    () => (isOwner ? data.familyMembers : data.familyMembers.filter((m) => m.id === loginMemberId)),
    [data.familyMembers, isOwner, loginMemberId]
  );
  const currentKey = useRef(key);
  currentKey.current = key;
  const reload = useCallback(async () => {
    if (key !== currentKey.current) return;
    const request = ++loadRequest.current;
    setLoading(true);
    setError(null);
    try {
      const result = await loadAppData(monthKey, page, tab, isOwner);
      if (request !== loadRequest.current || key !== currentKey.current) return;
      setLoaded({ key, data: result });
      setHeaderDataVersion((value) => value + 1);
    } catch (caught) {
      if (request === loadRequest.current) {
        setLoaded(undefined);
        setError(caught instanceof Error ? caught.message : "加载失败");
      }
    } finally {
      if (request === loadRequest.current) setLoading(false);
    }
  }, [key, monthKey, page, tab, isOwner]);
  useEffect(() => {
    void reload();
  }, [reload, assetSaveVersion]);

  const submit = useCallback(
    async <T,>(
      run: () => Promise<T>,
      options: { success: string | ((result: T) => string); onSuccess?: (result: T) => void }
    ) => {
      try {
        const result = await run();
        message.success(typeof options.success === "function" ? options.success(result) : options.success);
        options.onSuccess?.(result);
        setTodoVersion((version) => version + 1);
        await reload();
      } catch (caught) {
        message.error(caught instanceof Error ? caught.message : "保存失败，请重试");
      }
    },
    [message, reload]
  );

  const currentMemberName = currentUser?.displayName;
  const handleAvatarChange = useCallback(
    async (event: ChangeEvent<HTMLInputElement>) => {
      const [file] = Array.from(event.target.files ?? []);
      event.target.value = "";
      if (!file) return;
      try {
        const avatarData = await createAvatarData(file);
        const updated = await updateAuthProfile({ avatarData });
        setCurrentUser(updated);
        window.localStorage.setItem("family-life.current-user", JSON.stringify(updated));
        message.success("头像已更新");
      } catch (caught) {
        message.error(caught instanceof Error ? caught.message : "头像上传失败");
      }
    },
    [message]
  );
  const commonProps = {
    data,
    monthKey,
    currentMemberName,
    isOwner,
    reload,
    submit
  };

  const activePage = activeRoute.page;
  const navigateToRoute = useCallback(
    (route: AppRoute, suppliedFilters?: CashflowFilters) => {
      const nextFilters = cashflowFiltersForTransition(activeRoute, route, cashflowFilters, suppliedFilters);
      setActiveRoute(route);
      setCashflowFilters(nextFilters);
      const nextUrl = urlForRoute(route, month.format("YYYY-MM"), nextFilters, calendarMember, calendarDensity);
      if (`${window.location.pathname}${window.location.search}` !== nextUrl) {
        window.history.pushState(null, "", nextUrl);
      }
    },
    [activeRoute, calendarDensity, calendarMember, cashflowFilters, month]
  );

  const replaceCashflowFilters = useCallback(
    (filters: CashflowFilters) => {
      const normalized = parseCashflowFilters(writeCashflowFilters(new URLSearchParams(), filters));
      setCashflowFilters(normalized);
      const nextUrl = urlForRoute(activeRoute, month.format("YYYY-MM"), normalized);
      if (`${window.location.pathname}${window.location.search}` !== nextUrl) {
        window.history.replaceState(null, "", nextUrl);
      }
    },
    [activeRoute, month]
  );

  const navigateToPage = useCallback(
    (page: PageKey) => {
      navigateToRoute(defaultRouteForPage(page));
    },
    [navigateToRoute]
  );
  const navigateToHealth = useCallback(
    (tab: HealthTabKey) => {
      navigateToRoute({ page: "health", tab });
    },
    [navigateToRoute]
  );

  const navigateToMonthReport = useCallback((monthKey: string) => {
    const route: AppRoute = { page: "report", tab: "monthly" };
    setMonth(dayjs(`${monthKey}-01`));
    setActiveRoute(route);
    setCashflowFilters({});
    window.history.pushState(null, "", urlForRoute(route, monthKey));
  }, []);

  const navigateToMonthCalendar = useCallback(
    (nextMonthKey: string) => {
      const route: AppRoute = { page: "calendar", tab: "month" };
      setMonth(dayjs(`${nextMonthKey}-01`));
      setActiveRoute(route);
      window.history.pushState(null, "", urlForRoute(route, nextMonthKey, {}, calendarMember, calendarDensity));
    },
    [calendarDensity, calendarMember]
  );

  const changePeriodBy = useCallback(
    (offset: -1 | 1) => {
      const nextMonthKey = shiftMonthKey(monthKey, isYearView ? offset * 12 : offset);
      setMonth(dayjs(`${nextMonthKey}-01`));
      window.history.pushState(
        null,
        "",
        urlForRoute(activeRoute, nextMonthKey, cashflowFilters, calendarMember, calendarDensity)
      );
    },
    [activeRoute, calendarDensity, calendarMember, cashflowFilters, isYearView, monthKey]
  );
  const storedHealthMemberId = window.localStorage.getItem("family-finance.health-member");
  const quickRecordDefaultMemberId = healthMembers.some((member) => member.id === storedHealthMemberId)
    ? (storedHealthMemberId ?? undefined)
    : (healthMembers.find((member) => member.id === loginMemberId)?.id ?? healthMembers[0]?.id);

  function signOut() {
    void logout().finally(() => {
      window.localStorage.removeItem("family-life.current-user");
      window.location.reload();
    });
  }
  function showDay(date: string) {
    const route: AppRoute = { page: "calendar", tab: "month" };
    const period = date.slice(0, 7);
    setCalendarMember("all");
    setMonth(dayjs(period + "-01"));
    setActiveRoute(route);
    setCashflowFilters({});
    setOpenDay(date);
    window.history.pushState(null, "", urlForRoute(route, period, {}, "all", calendarDensity));
  }
  useEffect(() => {
    window.scrollTo(0, 0);
    setSearchOpen(false);
    setPanel(undefined);
    setQuickCash(undefined);
    if (page !== "calendar" || tab !== "month") setOpenDay(undefined);
  }, [key, page, tab]);
  const refreshCurrent = () => {
    void reload();
    setTodoVersion((v) => v + 1);
    if (page === "calendar" || page === "health") setHealthDataVersion((v) => v + 1);
  };
  const periodControl = (
    <div className="month-navigation">
      <Button
        className="month-nav-button"
        icon={<LeftOutlined />}
        aria-label={isYearView ? "上一年" : "上月"}
        title={isYearView ? "上一年" : "上月"}
        onClick={() => changePeriodBy(-1)}
      />
      <DatePicker
        aria-label={activePage === "checkup" ? "盘点月份" : undefined}
        inputReadOnly
        picker={isYearView ? "year" : "month"}
        format={isYearView ? "YYYY年" : "YYYY年M月"}
        value={month}
        allowClear={false}
        onChange={(value) => {
          const nextMonth = value ?? dayjs();
          setMonth(nextMonth);
          window.history.pushState(
            null,
            "",
            urlForRoute(activeRoute, nextMonth.format("YYYY-MM"), cashflowFilters, calendarMember, calendarDensity)
          );
        }}
      />
      <Button
        className="month-nav-button"
        icon={<RightOutlined />}
        aria-label={isYearView ? "下一年" : "下月"}
        title={isYearView ? "下一年" : "下月"}
        onClick={() => changePeriodBy(1)}
      />
    </div>
  );
  const recordButton = ready ? (
    <QuickRecordFloatButton
      onCashflow={setQuickCash}
      onSelect={setQuickHealthKind}
      onOpenSchedule={() => setQuickScheduleOpen(true)}
      onOpenHealth={navigateToHealth}
    />
  ) : null;
  const onToday = () => showDay(today.today);
  return (
    <Layout className={"app-shell" + (home ? " is-overview" : "")}>
      <Sider
        width="clamp(220px, 18.75vw, 290px)"
        collapsedWidth={72}
        collapsible
        collapsed={siderCollapsed}
        onCollapse={(collapsed) => {
          setSiderCollapsed(collapsed);
          window.localStorage.setItem(SIDEBAR_COLLAPSED_STORAGE_KEY, String(collapsed));
        }}
        trigger={
          <span
            className="sider-trigger-content"
            aria-label={siderCollapsed ? "展开侧边栏" : "收起侧边栏"}
            title={siderCollapsed ? "展开侧边栏" : "收起侧边栏"}
          >
            {siderCollapsed ? <MenuUnfoldOutlined /> : <MenuFoldOutlined />}
            <span className="sider-trigger-label">{siderCollapsed ? "展开" : "收起"}</span>
          </span>
        }
        className="app-sider"
      >
        <div className="brand-block">
          <div className="brand-mark">
            <img className="brand-mark-image" src="/oreo-icon.png" alt="奥利奥" />
          </div>
          <div className="brand-copy">
            <Text strong>家庭生活</Text>
            <div className="brand-subtitle">财务 · 健康 · 日程</div>
          </div>
        </div>
        <Menu
          mode="inline"
          selectedKeys={[activePage]}
          onSelect={({ key }) => navigateToPage(key as PageKey)}
          items={pageMenuItems.map((item) => ({
            key: item.key,
            icon: pageIcons[item.key],
            label: item.label
          }))}
        />
      </Sider>
      <Layout>
        <Header className={activePage === "checkup" ? "app-header app-header--checkup" : "app-header"}>
          <Title level={screens.md ? 4 : 5} className="page-title">
            {pageTitle(activePage)}
          </Title>
          <Space className="header-date-actions">
            {periodControl}
            <Button
              type="text"
              className="header-refresh-button"
              icon={<ReloadOutlined />}
              aria-label="刷新当前数据"
              title="刷新当前数据"
              onClick={refreshCurrent}
            />
          </Space>
          {(!mobile || home) && <SearchTrigger open={() => setSearchOpen(true)} />}
          {!mobile && page !== "report" && recordButton}
          <div className="header-today-actions">
            <TodayTodoButton state={today} onOpenCalendar={onToday} />
          </div>
          <Space wrap className="header-actions">
            <input
              ref={avatarInputRef}
              className="avatar-file-input"
              type="file"
              accept="image/jpeg,image/png,image/webp"
              onChange={handleAvatarChange}
            />
            <Dropdown
              trigger={["click"]}
              menu={{
                items: [
                  {
                    key: "account",
                    disabled: true,
                    label: (
                      <div className="user-menu-account">
                        <strong>{currentUser?.displayName ?? "家庭成员"}</strong>
                        <span>{currentUser?.email}</span>
                      </div>
                    )
                  },
                  { type: "divider" },
                  { key: "avatar", icon: <CameraOutlined />, label: "更换头像" },
                  { key: "logout", danger: true, icon: <LogoutOutlined />, label: "退出登录" }
                ],
                onClick: ({ key }) => {
                  if (key === "avatar") avatarInputRef.current?.click();
                  if (key === "logout") signOut();
                }
              }}
            >
              <Button type="text" className="user-menu-trigger" aria-label="当前登录用户" title="账户菜单">
                <Avatar size={34} src={currentUser?.avatarData} icon={<UserOutlined />}>
                  {currentUser?.avatarData ? undefined : currentUser?.displayName.slice(0, 1)}
                </Avatar>
                <span className="user-menu-name">{currentUser?.displayName ?? "家庭成员"}</span>
              </Button>
            </Dropdown>
          </Space>
        </Header>
        <Content className="app-content" key={key}>
          {mobile && home && (
            <HomeCategories
              onHome={() => navigateToMonthReport(today.today.slice(0, 7))}
              onFinance={() => setPanel("finance")}
              onHealth={() => navigateToPage("health")}
            />
          )}
          {error ? (
            <Alert
              type="error"
              showIcon
              title={`${month.format("YYYY年M月")}数据未加载`}
              description="请检查网络连接后重试。"
              action={<Button onClick={refreshCurrent}>重试</Button>}
              className="content-alert"
            />
          ) : null}
          <Spin spinning={loading}>
            {ready ? (
              <Suspense key={key} fallback={<Spin />}>
                {activeRoute.page === "report" ? (
                  <ReportPage
                    {...commonProps}
                    key={cashVersion}
                    recordButton={!mobile ? recordButton : null}
                    actions={{
                      today,
                      onToday,
                      onWeight: () => setQuickHealthKind("body"),
                      onOpenMonth: navigateToMonthReport,
                      memberId: quickRecordDefaultMemberId,
                      onYear: () => navigateToRoute({ page: "report", tab: "yearly" }),
                      periodControl
                    }}
                    month={month}
                    tab={activeRoute.tab}
                    navigateToRoute={navigateToRoute}
                    onOpenMonth={navigateToMonthReport}
                    onTabChange={(tab) => navigateToRoute({ page: "report", tab })}
                  />
                ) : null}
                {activeRoute.page === "spending" ? (
                  <TransactionsPage
                    {...commonProps}
                    view={activeRoute.tab}
                    filters={cashflowFilters}
                    onFiltersChange={replaceCashflowFilters}
                    onViewChange={(tab, filters) => navigateToRoute({ page: "spending", tab }, filters)}
                  />
                ) : null}
                {activeRoute.page === "income" ? (
                  <IncomePage
                    {...commonProps}
                    view={activeRoute.tab}
                    filters={cashflowFilters}
                    onFiltersChange={replaceCashflowFilters}
                    onViewChange={(tab, filters) => navigateToRoute({ page: "income", tab }, filters)}
                  />
                ) : null}
                {activeRoute.page === "checkup" ? (
                  <CheckupPage
                    {...commonProps}
                    tab={activeRoute.tab}
                    dataVersion={headerDataVersion}
                    onAssetsSaved={() => setAssetSaveVersion((version) => version + 1)}
                    onTabChange={(tab) => navigateToRoute({ page: "checkup", tab })}
                  />
                ) : null}
                {activeRoute.page === "mortgage" ? (
                  <MortgagePage
                    monthKey={monthKey}
                    members={data.familyMembers}
                    accounts={data.accounts}
                    tab={activeRoute.tab}
                    onTabChange={(tab) => navigateToRoute({ page: "mortgage", tab })}
                  />
                ) : null}
                {activeRoute.page === "health" ? (
                  <Suspense fallback={<Spin />}>
                    <HealthPage
                      key={`health-${healthDataVersion}`}
                      monthKey={monthKey}
                      members={healthMembers}
                      tab={activeRoute.tab}
                      onTabChange={(tab: HealthTabKey) => navigateToRoute({ page: "health", tab })}
                    />
                  </Suspense>
                ) : null}
                {activeRoute.page === "calendar" ? (
                  <Suspense fallback={<Spin />}>
                    <CalendarPage
                      openDay={openDay}
                      onDayOpened={() => setOpenDay(undefined)}
                      key={`calendar-${healthDataVersion}-${cashVersion}`}
                      healthMembers={healthMembers}
                      monthKey={monthKey}
                      members={data.familyMembers}
                      tab={activeRoute.tab}
                      memberId={calendarMember}
                      density={calendarDensity}
                      onTabChange={(tab: CalendarTabKey) => navigateToRoute({ page: "calendar", tab })}
                      onMemberChange={(memberId: string) => {
                        setCalendarMember(memberId);
                        window.history.replaceState(
                          null,
                          "",
                          urlForRoute(activeRoute, monthKey, {}, memberId, calendarDensity)
                        );
                      }}
                      onDensityChange={(density: MobileCalendarDensity) => {
                        setCalendarDensity(density);
                        window.history.replaceState(
                          null,
                          "",
                          urlForRoute(activeRoute, monthKey, {}, calendarMember, density)
                        );
                      }}
                      onOpenMonth={navigateToMonthCalendar}
                      onOpenCashflow={(kind, nextMonth, memberName) => {
                        const route: AppRoute = {
                          page: kind === "income" ? "income" : "spending",
                          tab: "details"
                        };
                        const filters = memberName ? { member: memberName } : {};
                        setMonth(dayjs(`${nextMonth}-01`));
                        setActiveRoute(route);
                        setCashflowFilters(filters);
                        window.history.pushState(null, "", urlForRoute(route, nextMonth, filters));
                      }}
                      onOpenHealth={(tab: HealthTabKey, memberId?: string, nextMonth?: string) => {
                        if (memberId) {
                          window.localStorage.setItem("family-finance.health-member", memberId);
                        }
                        const route: AppRoute = { page: "health", tab };
                        const healthMonth = nextMonth ?? monthKey;
                        setMonth(dayjs(`${healthMonth}-01`));
                        setActiveRoute(route);
                        setCashflowFilters({});
                        window.history.pushState(null, "", urlForRoute(route, healthMonth));
                      }}
                    />
                  </Suspense>
                ) : null}
                {activePage === "settings" ? <SettingsPage {...commonProps} /> : null}
              </Suspense>
            ) : null}
          </Spin>
        </Content>
        {mobile && (
          <>
            <div className="mobile-record-bar">{recordButton}</div>
            <MobileNavigation
              activePage={activePage}
              icons={pageIcons}
              panel={panel}
              setPanel={setPanel}
              navigate={(route) => navigateToRoute(route, {})}
              user={currentUser ?? undefined}
              onAvatar={() => avatarInputRef.current?.click()}
              onLogout={signOut}
              onSearch={() => setSearchOpen(true)}
              onRefresh={refreshCurrent}
            />
          </>
        )}
        {searchOpen && (
          <RecordSearch
            monthKey={monthKey}
            onClose={() => setSearchOpen(false)}
            onSelect={(date) => {
              setSearchOpen(false);
              showDay(date);
            }}
          />
        )}
        {quickCash && ready && (
          <Suspense fallback={<Spin />}>
            <QuickTransactionDrawer
              key={key}
              kind={quickCash}
              members={data.members}
              submit={(run, options) =>
                submit(run, {
                  ...options,
                  onSuccess: (result) => {
                    options.onSuccess?.(result);
                    setCashVersion((v) => v + 1);
                  }
                })
              }
              currentMemberName={currentMemberName}
              monthKey={isYearView ? today.today.slice(0, 7) : monthKey}
              onClose={() => setQuickCash(undefined)}
            />
          </Suspense>
        )}
        {quickHealthKind ? (
          <Suspense fallback={null}>
            <QuickHealthDrawer
              open
              kind={quickHealthKind}
              date={dayjs().format("YYYY-MM-DD")}
              members={healthMembers}
              defaultMemberId={quickRecordDefaultMemberId}
              mobile={!screens.md}
              onClose={() => setQuickHealthKind(undefined)}
              onSaved={() => {
                message.success("健康记录已保存");
                setHealthDataVersion((value) => value + 1);
                void reload();
              }}
            />
          </Suspense>
        ) : null}
        {quickScheduleOpen ? (
          <Suspense fallback={null}>
            <CalendarEventDrawer
              open
              defaultDate={dayjs().format("YYYY-MM-DD")}
              members={data.familyMembers}
              mobile={!screens.md}
              onClose={() => setQuickScheduleOpen(false)}
              onSaved={() => {
                setQuickScheduleOpen(false);
                message.success("日程已保存");
                setHealthDataVersion((value) => value + 1);
                void reload();
              }}
            />
          </Suspense>
        ) : null}
      </Layout>
    </Layout>
  );
}

function readCurrentUser(): AuthUser | null {
  try {
    return JSON.parse(window.localStorage.getItem("family-life.current-user") ?? "null") as AuthUser | null;
  } catch {
    return null;
  }
}

async function createAvatarData(file: File): Promise<string> {
  if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
    throw new Error("请选择 JPG、PNG 或 WebP 图片");
  }
  if (file.size > 8 * 1024 * 1024) throw new Error("头像原图不能超过 8MB");

  const source = await loadImage(file);
  const side = Math.min(source.naturalWidth, source.naturalHeight);
  const canvas = document.createElement("canvas");
  canvas.width = 192;
  canvas.height = 192;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("当前浏览器不支持头像处理");
  context.drawImage(
    source,
    (source.naturalWidth - side) / 2,
    (source.naturalHeight - side) / 2,
    side,
    side,
    0,
    0,
    canvas.width,
    canvas.height
  );
  const avatarData = canvas.toDataURL("image/jpeg", 0.82);
  if (avatarData.length > 100_000) throw new Error("图片内容过大，请更换更简单的头像");
  return avatarData;
}

function loadImage(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const image = new Image();
    image.onload = () => {
      URL.revokeObjectURL(url);
      resolve(image);
    };
    image.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("无法读取这张图片"));
    };
    image.src = url;
  });
}

function pageTitle(activePage: PageKey): string {
  return {
    report: "报表",
    spending: "支出",
    income: "收入",
    checkup: "财务盘点",
    mortgage: "房贷公积金",
    calendar: "日历",
    health: "健康",
    settings: "设置"
  }[activePage];
}

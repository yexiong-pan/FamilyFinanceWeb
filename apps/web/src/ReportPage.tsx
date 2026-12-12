import type { YearlyReportData } from "@family-finance/shared";
import { formatMoney } from "@family-finance/shared";
import {
  Alert,
  Button,
  Card,
  Col,
  Empty,
  Flex,
  Grid,
  Row,
  Space,
  Spin,
  Statistic,
  Table,
  Tabs,
  Tag,
  Typography
} from "antd";
import type { ColumnsType } from "antd/es/table";
import { Line, Pie } from "./LazyCharts";
import dayjs, { type Dayjs } from "dayjs";
import MonthlyOverview, { type OverviewActions } from "./MonthlyOverview";
import { useEffect, useState, type ReactNode } from "react";
import { getYearlyReport } from "./api/client";
import { buildMonthlyReportViewModel } from "./data/view-model";
import { buildAnnualCashflowTrend, buildNetWorthTrend } from "./data/financial-charts";
import { buildSpendingView } from "./data/spending";
import { type CashflowFilters } from "./data/cashflow-route";
import { buildIncomeView } from "./data/income";
import { financialMetricValue, yearlySnapshotLabel } from "./data/financial-status";
import { type AppRoute, type ReportTabKey, routeForMonthlyReview } from "./navigation";
import { RatioProgress } from "./RatioProgress";
import { MonthlyReviewPanel } from "./MonthlyReviewPanel";
import { ExpenseNatureHelp, expenseNatureColor, expenseNatureLabel } from "./expenseNature";

import { PageProps, renderOwnerTag, renderCategoryTag } from "./PageShared";
const { Title, Text } = Typography;
export default function ReportPage({
  data,
  monthKey,
  reload,
  submit,
  month,
  tab,
  navigateToRoute,
  actions,
  recordButton,
  onOpenMonth,
  onTabChange
}: PageProps & {
  month: Dayjs;
  actions: OverviewActions;
  recordButton?: ReactNode;
  tab: ReportTabKey;
  navigateToRoute: (route: AppRoute, suppliedFilters?: CashflowFilters) => void;
  onOpenMonth: (month: string) => void;
  onTabChange: (tab: ReportTabKey) => void;
}) {
  return (
    <Tabs
      className={"report-tabs " + tab}
      tabBarExtraContent={recordButton}
      activeKey={tab}
      onChange={(key) => onTabChange(key as ReportTabKey)}
      items={[
        {
          key: "monthly",
          label: "月报",
          children: (
            <MonthlyReportPage
              actions={actions}
              data={data}
              monthKey={monthKey}
              reload={reload}
              submit={submit}
              month={month}
              navigateToRoute={navigateToRoute}
            />
          )
        },
        {
          key: "yearly",
          label: "年报",
          children: <YearlyReportPage year={month.format("YYYY")} onOpenMonth={onOpenMonth} />
        }
      ]}
    />
  );
}

function MonthlyReportPage({
  actions,
  data,
  submit,
  month,
  navigateToRoute
}: PageProps & {
  actions: OverviewActions;
  month: Dayjs;
  navigateToRoute: (route: AppRoute, suppliedFilters?: CashflowFilters) => void;
}) {
  const [hidden, setHidden] = useState(() => localStorage.getItem("family-life.hide-monthly") === "true");
  const model = buildMonthlyReportViewModel(data.summary);
  const incomeView = buildIncomeView(
    data.transactions,
    data.categories.filter((item) => item.kind === "income")
  );
  const expenseView = buildSpendingView(
    data.transactions,
    data.categories.filter((item) => item.kind === "expense")
  );
  const incomeCount = data.transactions.filter((item) => item.kind === "income").length;
  const expenseCount = data.transactions.filter((item) => item.kind === "expense").length;
  const pendingIncomeCount = data.transactions.filter(
    (item) => item.kind === "income" && item.source && item.source !== "manual" && !item.confirmedAt
  ).length;
  const pendingExpenseCount = data.transactions.filter(
    (item) => item.kind === "expense" && item.source && item.source !== "manual" && !item.confirmedAt
  ).length;

  const completionItems = [
    {
      key: "income",
      label: "收入账单",
      complete: data.monthlyReview.income,
      route: routeForMonthlyReview("income")
    },
    {
      key: "spending",
      label: "支出账单",
      complete: data.monthlyReview.spending,
      route: routeForMonthlyReview("spending")
    },
    {
      key: "accounts",
      label: "资产余额",
      complete: data.monthlyReview.assets,
      route: routeForMonthlyReview("assets")
    },
    {
      key: "liabilities",
      label: "负债情况",
      complete: data.monthlyReview.liabilities,
      route: routeForMonthlyReview("liabilities")
    }
  ];
  const nextIncomplete = completionItems.find((item) => !item.complete);
  const incompleteWarningKeys = new Set(
    data.monthlyReviewDetail.checks
      .filter((item) => item.severity === "warning" && !item.complete)
      .map((item) => item.key)
  );
  const dataWarnings = [
    ...(incomeCount > 0 && expenseCount === 0 ? ["本月支出为 ¥0.00，请确认是否已完整导入或记录消费"] : []),
    ...data.monthlyReviewDetail.checks
      .filter((item) => item.severity === "warning" && !item.complete)
      .map((item) => item.detail || item.label)
  ];
  const hasStaleAccountsWarning = incompleteWarningKeys.has("fresh-accounts");
  const hasIncompleteLiabilitiesWarning = incompleteWarningKeys.has("complete-liabilities");
  const dataWarningActionCount =
    Number(incomeCount > 0 && expenseCount === 0) +
    Number(pendingIncomeCount > 0) +
    Number(pendingExpenseCount > 0) +
    Number(hasStaleAccountsWarning) +
    Number(hasIncompleteLiabilitiesWarning);
  const assetState = [
    {
      title: "总资产",
      value: financialMetricValue(data.summary.totalAssets, data.monthlyReview.assets),
      tone: "asset"
    },
    {
      title: "净资产",
      value: financialMetricValue(
        data.summary.netAssets,
        data.monthlyReview.assets && data.monthlyReview.liabilities
      ),
      tone: "asset"
    },
    {
      title: "总负债",
      value: financialMetricValue(data.summary.totalLiabilities, data.monthlyReview.liabilities),
      tone: "expense"
    },
    {
      title: "资产累计收益",
      value:
        data.summary.assetCumulativeProfit === undefined
          ? "未记录"
          : formatMoney(data.summary.assetCumulativeProfit),
      tone: Number(data.summary.assetCumulativeProfit ?? 0) >= 0 ? "income" : "expense"
    }
  ];

  return (
    <>
      <MonthlyOverview
        data={data}
        monthKey={month.format("YYYY-MM")}
        actions={actions}
        navigate={navigateToRoute}
        pendingExpense={pendingExpenseCount}
        pendingIncome={pendingIncomeCount}
        hidden={hidden}
        toggleHidden={() => {
          localStorage.setItem("family-life.hide-monthly", String(!hidden));
          setHidden(!hidden);
        }}
      />
      {!hidden && (
        <Space orientation="vertical" size={18} className="page-stack monthly-report-page">
          <Flex justify="space-between" align="center" wrap="wrap" gap={12}>
            <Title level={3} className="report-heading">
              {month.format("YYYY年M月")}家庭月报
            </Title>
            {nextIncomplete ? (
              <Button type="primary" size="large" onClick={() => navigateToRoute(nextIncomplete.route)}>
                去更新{nextIncomplete.label}
              </Button>
            ) : dataWarnings.length ? (
              <Tag color="orange">有待核对事项</Tag>
            ) : (
              <Tag color="green">{data.monthlyReview.review ? "复盘已完成" : "账务盘点已完成"}</Tag>
            )}
          </Flex>

          {dataWarnings.length ? (
            <Alert
              className="report-data-quality-alert"
              type="warning"
              showIcon
              title="本月数据需要确认"
              description={dataWarnings.join("；")}
              action={
                dataWarningActionCount ? (
                  <Space size={6} wrap>
                    {pendingIncomeCount ? (
                      <Button
                        size="small"
                        onClick={() => navigateToRoute({ page: "income", tab: "details" }, { status: "pending" })}
                      >
                        核对收入 {pendingIncomeCount}
                      </Button>
                    ) : null}
                    {pendingExpenseCount ? (
                      <Button
                        size="small"
                        onClick={() =>
                          navigateToRoute({ page: "spending", tab: "details" }, { status: "pending" })
                        }
                      >
                        核对支出 {pendingExpenseCount}
                      </Button>
                    ) : null}
                    {!pendingExpenseCount && incomeCount > 0 && expenseCount === 0 ? (
                      <Button size="small" onClick={() => navigateToRoute({ page: "spending", tab: "details" })}>
                        核对支出
                      </Button>
                    ) : null}
                    {hasStaleAccountsWarning ? (
                      <Button size="small" onClick={() => navigateToRoute({ page: "checkup", tab: "assets" })}>
                        更新资产
                      </Button>
                    ) : null}
                    {hasIncompleteLiabilitiesWarning ? (
                      <Button
                        size="small"
                        onClick={() => navigateToRoute({ page: "checkup", tab: "liabilities" })}
                      >
                        补充负债
                      </Button>
                    ) : null}
                  </Space>
                ) : undefined
              }
            />
          ) : null}

          <Button onClick={() => navigateToRoute({ page: "checkup", tab: "safety" })}>查看资金安全</Button>
          <Card
            title="家庭资产状态"
            className="report-asset-state-card"
            extra={<Text type="secondary">{data.monthlyReview.assets ? "资产已记录" : "资产未记录"}</Text>}
          >
            <Row gutter={[8, 8]}>
              {assetState.map((metric) => (
                <Col xs={12} key={metric.title}>
                  <div className={`report-asset-state-metric is-${metric.tone}`}>
                    <Text type="secondary">{metric.title}</Text>
                    <strong>{metric.value}</strong>
                  </div>
                </Col>
              ))}
            </Row>
          </Card>
          <Text type="secondary">
            本月共 {incomeCount} 笔收入，{expenseCount} 笔支出
          </Text>
          <Card title="支出分类占比" className="report-section-card">
            {model.categoryChart.length ? (
              <Pie
                data={model.categoryChart}
                angleField="value"
                colorField="type"
                height={300}
                innerRadius={0.64}
                label={{ text: "type", position: "outside" }}
                legend={{ color: { position: "right" } }}
              />
            ) : (
              <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="本月暂无支出记录">
                <Button onClick={() => navigateToRoute({ page: "spending", tab: "details" })}>去核对支出</Button>
              </Empty>
            )}
          </Card>

          <Card title="家庭成员收支" className="report-section-card">
            {model.memberCashflow.length ? (
              <div className="monthly-member-grid">
                {model.memberCashflow.map((item) => (
                  <div className="monthly-member-item" key={item.memberName}>
                    <Flex justify="space-between" align="center" gap={8}>
                      {renderOwnerTag(item.memberName, data.members)}
                      <Tag color="blue">结余 {item.balance}</Tag>
                    </Flex>
                    <Flex gap={8} wrap>
                      <Tag color="green">收入 {item.income}</Tag>
                      <Tag color="red">支出 {item.expense}</Tag>
                    </Flex>
                  </div>
                ))}
              </div>
            ) : (
              <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无成员收支数据" />
            )}
          </Card>

          <Row gutter={[16, 16]}>
            <Col xs={24} xl={12}>
              <Card title="主要支出" className="report-section-card">
                {model.topCategories.length ? (
                  <div className="top-spending-list">
                    {model.topCategories.map((item) => (
                      <div className="top-spending-row" key={item.name}>
                        <Text strong>{item.name}</Text>
                        <RatioProgress percent={item.percent} />
                        <Text strong>{item.amount}</Text>
                      </div>
                    ))}
                  </div>
                ) : (
                  <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无支出分类" />
                )}
              </Card>
            </Col>
            <Col xs={24} xl={12}>
              <Card title="收入来源" className="report-section-card">
                {incomeView.categoryRows.length ? (
                  <div className="top-spending-list">
                    {incomeView.categoryRows.slice(0, 5).map((item) => (
                      <div className="top-spending-row" key={item.categoryName}>
                        <Text strong>{item.categoryName}</Text>
                        <RatioProgress percent={item.percent} />
                        <Text strong>{formatMoney(item.amount)}</Text>
                      </div>
                    ))}
                  </div>
                ) : (
                  <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="本月暂无收入" />
                )}
              </Card>
            </Col>
          </Row>

          <Card
            title={
              <Space size={4}>
                支出性质结构
                <ExpenseNatureHelp />
              </Space>
            }
            className="report-section-card"
          >
            <div className="expense-nature-grid expense-nature-grid--report">
              {expenseView.natureRows.map((item) => (
                <div className={`expense-nature-summary is-${item.nature}`} key={item.nature}>
                  <Flex justify="space-between" align="center" gap={8}>
                    <Text strong>{expenseNatureLabel(item.nature)}支出</Text>
                    <Tag color={expenseNatureColor(item.nature)}>{item.percent}%</Tag>
                  </Flex>
                  <Title level={4}>{formatMoney(item.amount)}</Title>
                </div>
              ))}
            </div>
          </Card>

          <MonthlyReviewPanel
            detail={data.monthlyReviewDetail}
            members={data.members}
            submit={submit}
            onOpenCheck={(key) => {
              if (key === "income") navigateToRoute({ page: "income", tab: "details" });
              else if (key === "spending") navigateToRoute({ page: "spending", tab: "details" });
              else if (key === "assets" || key === "liabilities") {
                navigateToRoute(routeForMonthlyReview(key));
              }
            }}
          />
        </Space>
      )}
    </>
  );
}

function YearlyReportPage({ year, onOpenMonth }: { year: string; onOpenMonth: (month: string) => void }) {
  const screens = Grid.useBreakpoint();
  const isMobile = screens.md === false;
  const [report, setReport] = useState<YearlyReportData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    void getYearlyReport(year)
      .then((nextReport) => {
        if (active) setReport(nextReport);
      })
      .catch((reason: unknown) => {
        if (active) setError(reason instanceof Error ? reason.message : "年报加载失败");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [year]);

  if (loading) {
    return (
      <Flex justify="center" className="annual-report-loading">
        <Spin />
      </Flex>
    );
  }
  if (error) {
    return <Alert type="error" showIcon title="年报加载失败" description={error} />;
  }
  if (!report) return null;

  const financeSnapshotMonths = report.months.filter(
    (item) => item.totalAssets !== undefined && item.totalLiabilities !== undefined && item.netAssets !== undefined
  );
  const cashflowMonths = report.months.filter(
    (item) => item.review.income || item.review.spending || Number(item.income) !== 0 || Number(item.expense) !== 0
  );
  const cashflowTrend = buildAnnualCashflowTrend(cashflowMonths);
  const financeTrend = buildNetWorthTrend(financeSnapshotMonths);
  const hasFinanceTrend = financeSnapshotMonths.length >= 2;
  const completedMonths = report.months.filter(
    (item) =>
      item.review.income &&
      item.review.spending &&
      item.review.assets &&
      item.review.liabilities &&
      item.review.review
  ).length;
  const yearEndMonth = report.summary.yearEndSnapshotMonth;
  const yearEndRow = report.months.find((item) => item.month === yearEndMonth);
  const yearEndComplete = Boolean(
    yearEndRow &&
    yearEndRow.review.income &&
    yearEndRow.review.spending &&
    yearEndRow.review.assets &&
    yearEndRow.review.liabilities &&
    yearEndRow.review.review
  );
  const snapshotSuffix =
    yearEndMonth && !yearEndMonth.endsWith("-12") ? `截至${Number(yearEndMonth.slice(5, 7))}月` : "年末";
  const summaryMetrics = [
    { title: "全年收入", value: report.summary.totalIncome, tone: "income" },
    { title: "全年支出", value: report.summary.totalExpense, tone: "expense" },
    { title: "全年结余", value: report.summary.balance, tone: "asset" },
    { title: "结余率", value: `${report.summary.savingsRate}%`, tone: "asset" },
    {
      title: yearlySnapshotLabel(yearEndMonth, yearEndComplete),
      value: report.summary.yearEndNetAssets,
      tone: "asset"
    }
  ];
  const categoryColumns: ColumnsType<YearlyReportData["categories"][number]> = [
    { title: "支出分类", dataIndex: "categoryName", width: 140, render: renderCategoryTag },
    {
      title: "金额",
      dataIndex: "amount",
      width: 130,
      align: "right",
      render: (value: string) => formatMoney(value)
    },
    {
      title: "占比",
      dataIndex: "percent",
      width: 200,
      render: (value: number) => <RatioProgress percent={value} />
    },
    {
      title: "同比",
      dataIndex: "changeRate",
      width: 100,
      render: (value?: number) =>
        value === undefined ? (
          "—"
        ) : (
          <Tag color={value > 0 ? "red" : "green"}>
            {value > 0 ? "+" : ""}
            {value}%
          </Tag>
        )
    }
  ];
  const memberColumns: ColumnsType<YearlyReportData["members"][number]> = [
    {
      title: "家庭成员",
      dataIndex: "memberName",
      width: 120,
      render: (value: string) => renderOwnerTag(value, [])
    },
    {
      title: "收入",
      dataIndex: "income",
      align: "right",
      render: (value: string) => <Tag color="green">{formatMoney(value)}</Tag>
    },
    {
      title: "支出",
      dataIndex: "expense",
      align: "right",
      render: (value: string) => <Tag color="red">{formatMoney(value)}</Tag>
    },
    { title: "结余", dataIndex: "balance", align: "right", render: (value: string) => formatMoney(value) },
    { title: "支出占比", dataIndex: "expensePercent", align: "right", render: (value: number) => `${value}%` }
  ];

  return (
    <Space orientation="vertical" size={18} className="page-stack annual-report-page">
      <Flex justify="space-between" align="end" wrap="wrap" gap={12}>
        <div>
          <Title level={2} className="report-heading">
            {year}年家庭年报
          </Title>
          <Text type="secondary">汇总全年收支，并以已保存的月度快照展示家庭财务变化</Text>
        </div>
        <Space size={6} wrap>
          <Tag color={completedMonths === 12 ? "green" : "orange"}>完整盘点 {completedMonths} / 12 月</Tag>
          <Tag color={financeSnapshotMonths.length >= 2 ? "blue" : "default"}>
            资产快照 {financeSnapshotMonths.length} / 12 月
          </Tag>
        </Space>
      </Flex>

      <Row gutter={[14, 14]}>
        {summaryMetrics.map((metric) => (
          <Col xs={12} md={8} xl={4} key={metric.title}>
            <Card className={`annual-summary-card metric-card metric-card--${metric.tone}`}>
              <Statistic
                title={metric.title}
                value={
                  metric.value === undefined
                    ? "—"
                    : metric.title === "结余率"
                      ? metric.value
                      : formatMoney(metric.value)
                }
              />
            </Card>
          </Col>
        ))}
      </Row>

      <Card
        title="净资产趋势"
        className="report-section-card"
        extra={<Text type="secondary">已保存 {financeSnapshotMonths.length} 个月快照</Text>}
      >
        {hasFinanceTrend ? (
          <Line
            data={financeTrend}
            xField="month"
            yField="amount"
            colorField="type"
            height={isMobile ? 260 : 340}
            point={{ size: 4 }}
            legend={{ color: { position: "top" } }}
            scale={{
              color: {
                domain: ["总资产", "总负债", "净资产"],
                range: ["#298878", "#e54161", "#404758"]
              }
            }}
            axis={{ y: { labelFormatter: (value: number) => Number(value).toLocaleString("zh-CN") } }}
          />
        ) : (
          <Empty
            image={Empty.PRESENTED_IMAGE_SIMPLE}
            description={
              financeSnapshotMonths.length
                ? "仅有 1 个月快照，暂不能判断净资产趋势"
                : "保存至少 2 个月快照后显示净资产趋势"
            }
          />
        )}
      </Card>

      <Card
        title="月度收支与结余趋势"
        className="report-section-card"
        extra={<Text type="secondary">已确认或有记录 {cashflowMonths.length} / 12 月</Text>}
      >
        {cashflowMonths.length ? (
          <CashflowComboChart data={cashflowTrend} compact={isMobile} />
        ) : (
          <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无已确认的月度收支数据" />
        )}
      </Card>

      {yearEndMonth ? (
        <Card title={`${snapshotSuffix}资产状态`} className="report-asset-state-card">
          <Row gutter={[8, 8]}>
            {[
              { title: "净资产", value: report.summary.yearEndNetAssets, tone: "asset" },
              { title: "总资产", value: yearEndRow?.totalAssets, tone: "asset" },
              { title: "资产累计收益", value: report.summary.yearEndAssetCumulativeProfit, tone: "income" }
            ].map((metric, index) => (
              <Col xs={index === 0 ? 24 : 12} md={8} key={metric.title}>
                <div className={`report-asset-state-metric is-${metric.tone}`}>
                  <Text type="secondary">{metric.title}</Text>
                  <strong>{metric.value === undefined ? "—" : formatMoney(metric.value)}</strong>
                </div>
              </Col>
            ))}
          </Row>
        </Card>
      ) : null}

      <Row gutter={[16, 16]}>
        <Col xs={24} xl={14}>
          <Card title="年度支出分类" className="report-section-card" extra={<Text type="secondary">前 5 类</Text>}>
            <Table
              rowKey="categoryName"
              size="small"
              pagination={false}
              dataSource={report.categories.slice(0, 5)}
              columns={categoryColumns}
              scroll={{ x: 520 }}
            />
          </Card>
        </Col>
        <Col xs={24} xl={10}>
          <Card title="家庭成员收支" className="report-section-card">
            <Table
              rowKey="memberName"
              size="small"
              pagination={false}
              dataSource={report.members}
              columns={memberColumns}
              scroll={{ x: 560 }}
            />
          </Card>
        </Col>
      </Row>

      <Card title="年度观察" className="report-section-card">
        <Flex gap={8} wrap>
          {report.highlights.highestExpenseMonth ? (
            <Tag color="red">支出最高：{dayjs(`${report.highlights.highestExpenseMonth}-01`).format("M月")}</Tag>
          ) : null}
          {report.highlights.bestSavingsMonth ? (
            <Tag color="green">结余最高：{dayjs(`${report.highlights.bestSavingsMonth}-01`).format("M月")}</Tag>
          ) : null}
          {report.highlights.topCategory ? (
            <Tag color="blue">第一支出分类：{report.highlights.topCategory}</Tag>
          ) : null}
          {!report.highlights.highestExpenseMonth &&
          !report.highlights.bestSavingsMonth &&
          !report.highlights.topCategory ? (
            <Text type="secondary">本年度暂无可分析的收支数据</Text>
          ) : null}
        </Flex>
      </Card>

      <Card
        title="月度盘点完整度"
        className="report-section-card"
        extra={<Text type="secondary">点击月份查看对应月报</Text>}
      >
        <div className="annual-month-grid">
          {report.months.map((item) => {
            const statuses = [
              { label: "收入", complete: item.review.income },
              { label: "支出", complete: item.review.spending },
              { label: "资产", complete: item.review.assets },
              { label: "负债", complete: item.review.liabilities },
              { label: "复盘", complete: item.review.review }
            ];
            return (
              <button
                type="button"
                className="annual-month-item"
                key={item.month}
                onClick={() => onOpenMonth(item.month)}
              >
                <Text strong>{dayjs(`${item.month}-01`).format("M月")}</Text>
                <Flex gap={4} wrap>
                  {statuses.map((status) => (
                    <Tag key={status.label} color={status.complete ? "green" : "default"}>
                      {status.label}
                    </Tag>
                  ))}
                </Flex>
              </button>
            );
          })}
        </div>
      </Card>
    </Space>
  );
}

type AnnualCashflowTrend = ReturnType<typeof buildAnnualCashflowTrend>;

function CashflowComboChart({ data, compact }: { data: AnnualCashflowTrend; compact: boolean }) {
  const [activeMonth, setActiveMonth] = useState<number | null>(null);
  const width = compact ? 720 : 1000;
  const height = compact ? 400 : 340;
  const padding = { top: 22, right: 24, bottom: 38, left: compact ? 58 : 76 };
  const plotWidth = width - padding.left - padding.right;
  const plotHeight = height - padding.top - padding.bottom;
  const amounts = [...data.columns, ...data.balance].map((item) => item.amount);
  const maxAmount = niceChartBound(Math.max(0, ...amounts));
  const minAmount = -niceChartBound(Math.abs(Math.min(0, ...amounts)));
  const range = Math.max(1, maxAmount - minAmount);
  const xForPosition = (position: number) => padding.left + ((position - 0.5) / 12) * plotWidth;
  const yForAmount = (amount: number) => padding.top + ((maxAmount - amount) / range) * plotHeight;
  const zeroY = yForAmount(0);
  const pointsByMonth = data.balance.map((balance) => {
    const monthNumber = balance.position;
    return {
      monthNumber,
      month: balance.month,
      income: data.columns.find((item) => item.month === balance.month && item.type === "收入")?.amount ?? 0,
      expense: data.columns.find((item) => item.month === balance.month && item.type === "支出")?.amount ?? 0,
      balance: balance.amount
    };
  });
  const balancePath = pointsByMonth
    .map(
      (item, index) => `${index === 0 ? "M" : "L"} ${xForPosition(item.monthNumber)} ${yForAmount(item.balance)}`
    )
    .join(" ");
  const activePoint = activeMonth === null ? null : pointsByMonth.find((item) => item.monthNumber === activeMonth);
  const tickCount = 5;

  return (
    <div className="cashflow-combo-chart">
      <Flex gap={14} wrap className="cashflow-chart-legend">
        <ChartLegend color="#298878" label="收入" />
        <ChartLegend color="#e54161" label="支出" />
        <ChartLegend color="#404758" label="结余" line />
      </Flex>
      <div className="cashflow-chart-canvas">
        <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label="每月收入、支出和结余趋势图">
          {Array.from({ length: tickCount + 1 }, (_, index) => {
            const amount = minAmount + ((maxAmount - minAmount) * index) / tickCount;
            const y = yForAmount(amount);
            return (
              <g key={amount}>
                <line x1={padding.left} x2={width - padding.right} y1={y} y2={y} className="cashflow-grid-line" />
                <text x={padding.left - 10} y={y + 4} textAnchor="end" className="cashflow-axis-label">
                  {Math.round(amount).toLocaleString("zh-CN")}
                </text>
              </g>
            );
          })}
          <line
            x1={padding.left}
            x2={width - padding.right}
            y1={zeroY}
            y2={zeroY}
            className="cashflow-zero-line"
          />
          {data.columns.map((item) => {
            const x = xForPosition(item.position);
            const y = yForAmount(item.amount);
            return (
              <rect
                key={`${item.month}-${item.type}`}
                x={x - 13}
                y={Math.min(y, zeroY)}
                width={26}
                height={Math.max(0, Math.abs(zeroY - y))}
                rx={2}
                fill={item.type === "收入" ? "#298878" : "#e54161"}
              />
            );
          })}
          <path
            d={balancePath}
            fill="none"
            stroke="#404758"
            strokeWidth={3}
            strokeLinejoin="round"
            strokeLinecap="round"
          />
          {pointsByMonth.map((item) => (
            <circle
              key={item.month}
              cx={xForPosition(item.monthNumber)}
              cy={yForAmount(item.balance)}
              r={4}
              fill="#404758"
              stroke="#ffffff"
              strokeWidth={2}
            />
          ))}
          {pointsByMonth.map((item) => {
            const x = xForPosition(item.monthNumber);
            return (
              <g key={`hit-${item.month}`}>
                <rect
                  x={x - plotWidth / 24}
                  y={padding.top}
                  width={plotWidth / 12}
                  height={plotHeight}
                  fill="transparent"
                  tabIndex={0}
                  aria-label={`${item.month}，收入${formatMoney(String(item.income))}，支出${formatMoney(String(item.expense))}，结余${formatMoney(String(item.balance))}`}
                  onMouseEnter={() => setActiveMonth(item.monthNumber)}
                  onMouseLeave={() => setActiveMonth(null)}
                  onClick={() => setActiveMonth(item.monthNumber)}
                  onFocus={() => setActiveMonth(item.monthNumber)}
                  onBlur={() => setActiveMonth(null)}
                />
                <text x={x} y={height - 10} textAnchor="middle" className="cashflow-axis-label">
                  {item.month}
                </text>
              </g>
            );
          })}
        </svg>
        {activePoint ? (
          <div
            className="cashflow-chart-tooltip"
            style={{ left: `${Math.min(90, Math.max(10, (activePoint.monthNumber / 12) * 100))}%` }}
          >
            <Text strong>{activePoint.month}</Text>
            <ChartTooltipRow color="#298878" label="收入" value={activePoint.income} />
            <ChartTooltipRow color="#e54161" label="支出" value={activePoint.expense} />
            <ChartTooltipRow color="#404758" label="结余" value={activePoint.balance} />
          </div>
        ) : null}
      </div>
    </div>
  );
}

function ChartLegend({ color, label, line = false }: { color: string; label: string; line?: boolean }) {
  return (
    <span className="cashflow-legend-item">
      <span
        className={line ? "cashflow-legend-line" : "cashflow-legend-square"}
        style={{ backgroundColor: color }}
      />
      {label}
    </span>
  );
}

function ChartTooltipRow({ color, label, value }: { color: string; label: string; value: number }) {
  return (
    <Flex justify="space-between" gap={16}>
      <span className="cashflow-tooltip-label">
        <i style={{ backgroundColor: color }} />
        {label}
      </span>
      <Text>{formatMoney(String(value))}</Text>
    </Flex>
  );
}

function niceChartBound(value: number): number {
  if (value <= 0) return 0;
  const magnitude = 10 ** Math.floor(Math.log10(value));
  return Math.ceil(value / magnitude) * magnitude;
}

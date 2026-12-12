import { DownOutlined, EyeInvisibleOutlined, EyeOutlined, RightOutlined } from "@ant-design/icons";
import { formatMoney } from "@family-finance/shared";
import { Popover, Button, Tooltip } from "antd";
import { useState, type ReactNode } from "react";
import { type AppData } from "./api/client";
import { type AppRoute } from "./navigation";
import { type CashflowFilters } from "./data/cashflow-route";
import { recentExpenses } from "./data/overview";
import { todayTodoIcon, type useTodayTodos } from "./TodayTodoButton";

export interface OverviewActions {
  today: ReturnType<typeof useTodayTodos>;
  onToday: () => void;
  onWeight: () => void;
  onOpenMonth: (key: string) => void;
  onYear: () => void;
  periodControl: ReactNode;
  memberId?: string;
}
type Props = {
  data: AppData;
  monthKey: string;
  pendingIncome: number;
  pendingExpense: number;
  actions: OverviewActions;
  navigate: (route: AppRoute, filters?: CashflowFilters) => void;
  hidden: boolean;
  toggleHidden: () => void;
};

function TaskRow({
  icon,
  title,
  detail,
  open
}: {
  icon: ReactNode;
  title: string;
  detail?: string;
  open(): void;
}) {
  return (
    <button className="task-row" onClick={open}>
      {icon}
      <span>
        {title}
        {detail && <small>{detail}</small>}
      </span>
      <RightOutlined />
    </button>
  );
}
export default function MonthlyOverview({
  data,
  monthKey,
  pendingIncome,
  pendingExpense,
  actions,
  navigate,
  hidden,
  toggleHidden
}: Props) {
  const [selecting, setSelecting] = useState(false);
  const { today, memberId } = actions;
  const { summary: safe } = data.financialSafety;
  const bars = recentExpenses(monthKey, data.expenseTrend);
  const max = Math.max(...bars.map((bar) => bar.amount), 0.01);
  const metrics = [
    { label: "本月收入", money: data.summary.monthlyIncome, route: { page: "income", tab: "details" } },
    { label: "本月支出", money: data.summary.monthlyExpense, route: { page: "spending", tab: "details" } },
    { label: "本月结余", money: data.summary.monthlyBalance, route: { page: "checkup", tab: "safety" } }
  ] as const;
  const hasWeight = memberId && today.day?.weightRecordedMemberIds?.includes(memberId);
  const unavailable = safe.confidence === "insufficient";
  const largeBalance = formatMoney(safe.safeToSpend).length > 12;
  const digits = Math.max(...metrics.map((m) => formatMoney(m.money).replace(/\.00$/, "").length));
  const calculator = <img src="/illustrations/calculator.png" alt="" />;
  return (
    <section className="monthly-overview">
      <Popover
        trigger="click"
        open={selecting}
        onOpenChange={setSelecting}
        placement="bottomLeft"
        content={
          <div className="period-menu">
            {actions.periodControl}
            <Button type="text" onClick={actions.onYear}>
              查看年报
              <RightOutlined />
            </Button>
          </div>
        }
      >
        <button className="period-label" aria-label="选择概览月份">
          {Number(monthKey.slice(5))}月概览
          <DownOutlined />
        </button>
      </Popover>
      <div className="overview-grid">
        <section className="overview-balance">
          <div className="balance-label">
            <span>未来30天安全可支配</span>
            <button onClick={toggleHidden} aria-label={hidden ? "显示月报金额" : "隐藏月报金额"}>
              {hidden ? <EyeInvisibleOutlined /> : <EyeOutlined />}
            </button>
          </div>
          <button
            className={largeBalance ? "balance-value long" : "balance-value"}
            title="查看资金安全"
            onClick={() => navigate({ page: "checkup", tab: "safety" })}
          >
            {unavailable ? "待核对" : hidden ? "••••••" : formatMoney(safe.safeToSpend)}
          </button>
          {unavailable ? (
            <div className="overview-warning">请先核对余额和负债记录</div>
          ) : Number(safe.shortfall) > 0 ? (
            <div className="overview-warning">预计资金缺口 {hidden ? "••••" : formatMoney(safe.shortfall)}</div>
          ) : null}
          <div className={"overview-metrics" + (digits > 8 ? " long" : "") + (digits > 12 ? " stacked" : "")}>
            {metrics.map(({ label, money, route }) => (
              <button key={label} onClick={() => navigate(route)}>
                <span>{label}</span>
                <strong>{hidden ? "••••" : formatMoney(money).replace(/\.00$/, "")}</strong>
              </button>
            ))}
          </div>
        </section>
        <section className="overview-chart">
          <button className="overview-title" onClick={() => navigate({ page: "spending", tab: "trend" })}>
            近半年支出
            <RightOutlined />
          </button>
          <div className="expense-bars">
            {bars.map(({ key, amount }) => {
              const label = Number(key.slice(5)) + "月";
              const text = hidden ? key : key + " 支出 " + formatMoney(amount.toFixed(2));
              return (
                <Tooltip key={key} title={text}>
                  <button
                    onClick={() => actions.onOpenMonth(key)}
                    aria-label={text}
                    aria-current={key === monthKey ? "date" : undefined}
                  >
                    <span className="bar-track">
                      <span
                        className="bar-value"
                        style={{ height: hidden ? "0%" : Math.max(0, (amount / max) * 100) + "%" }}
                      />
                    </span>
                    {label}
                  </button>
                </Tooltip>
              );
            })}
            {(hidden || bars.every((item) => item.amount === 0)) && (
              <span className="chart-placeholder">{hidden ? "金额已隐藏" : "近半年暂无支出"}</span>
            )}
          </div>
        </section>
      </div>
      <section className="overview-tasks">
        <button className="overview-title" onClick={actions.onToday}>
          今日待办
          <RightOutlined />
        </button>
        {!!pendingExpense && (
          <TaskRow
            icon={calculator}
            title={`核对 ${pendingExpense} 笔支出`}
            open={() => navigate({ page: "spending", tab: "details" }, { status: "pending" })}
          />
        )}
        {!!pendingIncome && (
          <TaskRow
            icon={calculator}
            title={`核对 ${pendingIncome} 笔收入`}
            open={() => navigate({ page: "income", tab: "details" }, { status: "pending" })}
          />
        )}
        {today.failed ? <Button onClick={() => void today.load()}>待办未加载，点击重试</Button> : null}
        {today.todos.map((item) => (
          <TaskRow
            key={item.id}
            icon={todayTodoIcon(item.kind)}
            title={item.title}
            detail={hidden ? "" : item.detail}
            open={actions.onToday}
          />
        ))}
        {!hasWeight && memberId && today.day && (
          <TaskRow icon={<img src="/illustrations/scale.png" alt="" />} title="记录体重" open={actions.onWeight} />
        )}
        {!pendingExpense &&
          !pendingIncome &&
          !today.loading &&
          !today.failed &&
          !today.todos.length &&
          (hasWeight || !memberId) && <p>今天的待办已完成</p>}
      </section>
    </section>
  );
}

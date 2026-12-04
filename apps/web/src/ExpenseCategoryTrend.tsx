import type { MonthlyCategoryExpense } from "@family-finance/shared";
import { formatMoney } from "@family-finance/shared";
import { Empty, Flex, Segmented, Select, Typography } from "antd";
import { type ReactNode, useMemo, useState } from "react";
import { Line } from "./LazyCharts";
import { buildExpenseTrend } from "./data/expense-trend";

export function ExpenseCategoryTrend({ month, rows, member, memberField }: {
  month: string;
  rows: MonthlyCategoryExpense[];
  member?: string;
  memberField: ReactNode;
}) {
  const [period, setPeriod] = useState(6);
  const [categories, setCategories] = useState<string[]>([]);
  const { months, series } = useMemo(() => buildExpenseTrend(rows, month, period, member), [rows, month, period, member]);
  const selected = categories.filter((name) => series.some((s) => s.name === name));
  const visible = selected.length ? series.filter((s) => selected.includes(s.name)) : series;
  const chart = visible.flatMap(({ name, values }) => months.map((month, i) => ({
    month, category: name, amount: values[i]
  })));
  return (
    <Flex vertical gap={16}>
      <search className="expense-filterbar" aria-label="支出筛选">
        <Select mode="multiple" allowClear aria-label="筛选趋势分类" placeholder="全部分类"
          maxTagCount={selected.length > 1 ? 0 : 1} maxTagPlaceholder={`已选 ${selected.length} 项`}
          value={selected} options={series.map(({ name }) => ({ value: name, label: name }))}
          onChange={setCategories} />
        {memberField}
        <Segmented aria-label="时间范围" value={period} onChange={setPeriod}
          options={[{ label: "近 6 个月", value: 6 }, { label: "近 12 个月", value: 12 }]} />
      </search>
      {series.length ? (
        <>
          <div role="img" aria-label={`${member ?? "全部成员"}各分类月度支出趋势，金额见下表`}>
            <Line data={chart} xField="month" yField="amount" colorField="category" height={300}
              animate={false} point={{ size: 3 }}
              scale={{ x: { domain: months }, y: { zero: true } }}
              legend={{ color: { position: "bottom" } }}
              axis={{ x: { labelAutoHide: true }, y: { title: "支出（元）" } }}
              tooltip={{ items: [(d: { category: string; amount: number | null }) => ({
                name: d.category, value: d.amount == null ? "无记录" : formatMoney(String(d.amount))
              })] }} />
          </div>
          <div className="expense-trend-table" role="region" aria-label="各分类月度支出金额" tabIndex={0}>
            <table>
              <caption>分类月度支出（元）</caption>
              <thead><tr><th scope="col">分类</th>{months.map((m) => <th key={m} scope="col">{m}</th>)}</tr></thead>
              <tbody>{visible.map(({ name, values }) => (
                <tr key={name}><th scope="row">{name}</th>{values.map((amount, i) => (
                  <td key={months[i]}>{amount === null ? "—" : formatMoney(String(amount))}</td>
                ))}</tr>
              ))}</tbody>
            </table>
          </div>
          {chart.some((point) => point.amount === null) ? (
            <Typography.Text type="secondary">「—」表示该月全家没有支出记录。</Typography.Text>
          ) : null}
        </>
      ) : <Empty description={`${months[0]} 至 ${month}，${member ?? "全家"}没有支出记录`} />}
    </Flex>
  );
}

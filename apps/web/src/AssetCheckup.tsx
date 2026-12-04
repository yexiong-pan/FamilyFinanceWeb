import { Alert, Button, Card, Empty, Flex, Input, Select, Spin, Typography } from "antd";
import { formatMoney, monthlyAssetAmountPattern, monthlyAssetHistoryPeriods, type Account, type MonthlyAssetHistoryPeriod, type MonthlyAssets } from "@family-finance/shared";
import dayjs from "dayjs";
import "dayjs/locale/zh-cn";
import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { getMonthlyAssetHistory, getMonthlyAssets, saveMonthlyAssets } from "./api/client";
import { Line } from "./LazyCharts";

const { Text } = Typography;

function useMonthlyAssets(month: string, version: number) {
  const [data, setData] = useState<MonthlyAssets | null>(null);
  const [error, setError] = useState<{ month: string; message: string } | null>(null);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    getMonthlyAssets(month)
      .then((result) => { if (active) setData(result); })
      .catch((caught: unknown) => {
        if (active) setError({ month, message: errorMessage(caught, "资产余额加载失败") });
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [month, version]);
  return { data: data?.month === month ? data : null, error: error?.month === month ? error.message : null, loading, setData };
}

function errorMessage(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : fallback;
}

function currentMonth(): string {
  return new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Shanghai", year: "numeric", month: "2-digit" }).format(new Date());
}

function balanceText(value: string | null | undefined) {
  return value == null ? <Text type="secondary">未记录</Text> : formatMoney(value);
}

function changeText(current: string | null, compared: string | null) {
  if (current === null || compared === null) return <Text type="secondary">—</Text>;
  const cents = Math.round(Number(current) * 100) - Math.round(Number(compared) * 100);
  return <span className={cents > 0 ? "asset-change-positive" : undefined}>{cents > 0 ? "+" : ""}{formatMoney((cents / 100).toFixed(2))}</span>;
}

function AssetTable({ labels, children }: { labels: string[]; children: ReactNode }) {
  return (
    <div className="asset-month-table-wrap">
      <table className="asset-month-table" role="table">
        <thead role="rowgroup">
          <tr role="row">{labels.map((label, index) => <th scope="col" role="columnheader" key={index}>{label}</th>)}</tr>
        </thead>
        <tbody role="rowgroup">{children}</tbody>
      </table>
    </div>
  );
}

function AssetCell({ label, children, className }: { label: string; children: ReactNode; className?: string }) {
  return <td role="cell" className={className}><span className="asset-cell-label" aria-hidden="true">{label}</span>{children}</td>;
}

interface AssetMonthProps {
  month: string;
  version: number;
}

export function MonthlyAssetEntry({
  month, version, accounts, toolbar, accountActions, onSaved
}: AssetMonthProps & {
  accounts: Account[];
  toolbar: ReactNode;
  accountActions: (account: Account) => ReactNode;
  onSaved: () => void;
}) {
  const { data, error, loading, setData } = useMonthlyAssets(month, version);
  const [draft, setDraft] = useState<{
    savedAt: string | null;
    balances: Record<string, string>;
    profits: Record<string, string>;
  } | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [notice, setNotice] = useState("");
  const todayMonth = currentMonth();
  const future = month > todayMonth;
  const monthlyAccounts = data?.accounts ?? [];
  const recordableAccounts = monthlyAccounts.filter(({ recordable }) => recordable !== false);
  const canRecord = !future && recordableAccounts.length > 0;
  const editing = canRecord && (draft !== null || data?.savedAt === null);
  const monthLabel = formatAssetMonth(month);
  const accountById = new Map(accounts.map((account) => [account.id, account]));
  const monthlyAccountById = new Map(monthlyAccounts.map((account) => [account.id, account]));
  const accountIds = new Set([...monthlyAccountById.keys(), ...accountById.keys()]);
  const saved = data?.total != null;
  const entryBalance = (id: string) => draft?.balances[id] ?? monthlyAccountById.get(id)?.balance ?? "";
  const availableProfit = (id: string) => monthlyAccountById.get(id)?.cumulativeProfit
    ?? (month === todayMonth && data?.savedAt === null ? accountById.get(id)?.cumulativeProfit : undefined);
  const entryProfit = (id: string) => draft?.profits[id] ?? availableProfit(id) ?? "";
  const filled = recordableAccounts.filter(({ id }) => Boolean(entryBalance(id))).length;

  function changeEntry(id: string, field: "balances" | "profits", value: string) {
    setDraft((previous) => ({
      savedAt: previous ? previous.savedAt : data?.savedAt ?? null,
      balances: previous?.balances ?? {},
      profits: previous?.profits ?? {},
      [field]: { ...previous?.[field], [id]: value }
    }));
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!data || loading || saving || !editing) return;
    setSaving(true);
    setSaveError(null);
    try {
      const result = await saveMonthlyAssets({
        month,
        savedAt: draft ? draft.savedAt : data.savedAt,
        balances: recordableAccounts.map(({ id, cumulativeProfit }) => {
          const profit = entryProfit(id);
          return {
            accountId: id, value: entryBalance(id),
            ...(profit || cumulativeProfit !== undefined ? { cumulativeProfit: profit || null } : {})
          };
        })
      });
      setData(result);
      setDraft(null);
      setNotice(`${monthLabel}资产已保存`);
      onSaved();
    } catch (caught) {
      setSaveError(errorMessage(caught, "保存失败，请重试"));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card className="asset-month-card asset-entry-card">
      <form method="post" aria-label={`${monthLabel}资产清单`} onSubmit={handleSubmit}>
        <Flex align="center" justify="space-between" gap={12} wrap className="asset-month-toolbar">
          {canRecord ? (
            <div>
              <Text strong>{saved ? <>总资产 {balanceText(data?.total)}</> : "月末余额未保存"}</Text>
              {editing && filled < recordableAccounts.length ? (
                <Text type="secondary" className="asset-month-progress">还有 {recordableAccounts.length - filled} 项待填</Text>
              ) : null}
            </div>
          ) : null}
          {toolbar}
          {canRecord && !editing ? <Button htmlType="button" onClick={() => {
            if (!data) return;
            setNotice("");
            setDraft({ savedAt: data.savedAt, balances: {}, profits: {} });
          }}>{!saved || filled < recordableAccounts.length ? "补录余额" : "更正月末余额"}</Button> : null}
        </Flex>
        {future ? <Alert className="asset-month-alert" type="info" showIcon title="未来月份还不能盘点" /> : null}

        {saveError || error ? <Alert className="asset-month-alert" type="error" showIcon title={saveError ?? error} /> : null}
        {!data && loading && !future ? <Spin /> : null}
        {accountIds.size === 0 ? (
          !loading && !error ? <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无资产" /> : null
        ) : (
          <AssetTable labels={["资产", "上月余额", "月末余额", "累计收益（选填）", "操作"]}>
            {[...accountIds].map((id) => {
              const account = accountById.get(id);
              const entry = monthlyAccountById.get(id);
              const name = entry?.name ?? account?.name;
              const owner = entry?.ownerName ?? account?.ownerName;
              const canEdit = editing && entry && entry.recordable !== false;
              return (
                <tr key={id} role="row">
                  <th scope="row" role="rowheader">
                    {name}{owner ? <small>{owner}</small> : null}
                  </th>
                  <AssetCell label="上月余额" className={entry ? undefined : "asset-empty-cell"}>
                    {entry ? balanceText(entry.previousBalance) : "—"}
                  </AssetCell>
                  <AssetCell label="月末余额">
                    {canEdit ? <Input
                      aria-label={`${name}月末余额`}
                      name={id}
                      inputMode="decimal"
                      autoComplete="off"
                      required
                      pattern={monthlyAssetAmountPattern}
                      placeholder="无余额填 0"
                      value={entryBalance(id)}
                      disabled={saving}
                      onInvalid={(event) => event.currentTarget.setCustomValidity("请填写余额，最多保留两位小数")}
                      onInput={(event) => event.currentTarget.setCustomValidity("")}
                      onChange={(event) => changeEntry(id, "balances", event.currentTarget.value)}
                    /> : entry ? balanceText(entry.balance) : (
                      <Text type="secondary">{data && !future ? "该月无需录入" : "—"}</Text>
                    )}
                  </AssetCell>
                  <AssetCell label="累计收益">
                    {canEdit ? <Input
                      aria-label={`${name}累计收益（选填）`}
                      name={`${id}-profit`}
                      inputMode="decimal"
                      autoComplete="off"
                      pattern={monthlyAssetAmountPattern}
                      placeholder="亏损填负数"
                      value={entryProfit(id)}
                      disabled={saving}
                      onInvalid={(event) => event.currentTarget.setCustomValidity("请输入金额，最多保留两位小数")}
                      onInput={(event) => event.currentTarget.setCustomValidity("")}
                      onChange={(event) => changeEntry(id, "profits", event.currentTarget.value)}
                    /> : balanceText(entry?.cumulativeProfit)}
                  </AssetCell>
                  <AssetCell label="操作" className={account ? "asset-action-cell" : "asset-empty-cell"}>
                    {account ? accountActions(account) : "—"}
                  </AssetCell>
                </tr>
              );
            })}
          </AssetTable>
        )}
        <div role="status" className="asset-save-notice">{notice}</div>
        {editing ? <Flex gap={10} wrap className="asset-month-actions">
          <Button type="primary" htmlType="submit" loading={saving} disabled={loading}>
            {data?.savedAt ? "保存更正" : month === todayMonth ? "保存本月" : `保存 ${monthLabel}资产`}
          </Button>
          {draft ? <Button htmlType="button" disabled={saving} onClick={() => {
            setSaveError(null);
            setDraft(null);
          }}>取消编辑</Button> : null}
        </Flex> : null}
      </form>
    </Card>
  );
}

const allAssets = "total";
const historyPeriods = monthlyAssetHistoryPeriods.map((value) => ({ value, label: `近${value}个月` }));
const seriesColors = ["#22734a", "#1c65a0", "#ad5315", "#8053a5", "#b12c60", "#087a86", "#655904", "#566981"];
const compactCurrency = new Intl.NumberFormat("zh-CN", { notation: "compact", maximumFractionDigits: 1 });

function formatAssetMonth(month: string) {
  return dayjs(`${month}-01`).format("YYYY年M月");
}

export function MonthlyAssetComparison({ month, version }: AssetMonthProps) {
  const [period, setPeriod] = useState<MonthlyAssetHistoryPeriod>(6);
  const [selectedIds, setSelectedIds] = useState<string[] | null>(null);
  const [showDetails, setShowDetails] = useState(false);
  const [result, setResult] = useState<{ key: string; months?: MonthlyAssets[]; error?: string }>();
  const end = month > currentMonth() ? currentMonth() : month;
  const key = `${end}:${period}:${version}`;
  useEffect(() => {
    let active = true;
    getMonthlyAssetHistory(end, period)
      .then((months) => { if (active) setResult({ key, months }); })
      .catch((caught: unknown) => {
        if (active) setResult({ key, error: errorMessage(caught, "资产趋势加载失败") });
      });
    return () => { active = false; };
  }, [end, key, period]);

  const report = result?.key === key ? result : undefined;
  const months = report?.months ?? [];
  const accounts = new Map<string, string>([[allAssets, "总资产"]]);
  for (const record of report ? months : result?.months ?? []) {
    for (const { id, name, ownerName } of record.accounts) {
      accounts.set(id, ownerName ? `${name} · ${ownerName}` : name);
    }
  }
  const options = Array.from(accounts, ([value, label], index) => ({
    value, label, color: seriesColors[index % seriesColors.length]!
  }));
  const visibleOptions = selectedIds === null ? options : options.filter(({ value }) => selectedIds.includes(value));
  const balances = months.map((record) => ({
    month: record.month,
    values: new Map(record.savedAt ? record.accounts.map(({ id, balance }) => [id, balance] as const) : [])
      .set(allAssets, record.total),
    profits: new Map(record.accounts.map(({ id, cumulativeProfit }) => [id, cumulativeProfit] as const))
      .set(allAssets, record.cumulativeProfit)
  }));
  const series = visibleOptions.map((option) => ({
    ...option,
    points: balances.map(({ month, values }) => ({ month, balance: values.get(option.value) ?? null }))
  }));
  const chartData = series.flatMap(({ value: id, label, color, points }) => points.map(({ month, balance }) => ({
    id, label, color, month, value: balance === null ? null : Number(balance)
  })));
  const summarySeries = series.find(({ value }) => value === allAssets) ?? (series.length === 1 ? series[0] : undefined);
  const recorded = summarySeries?.points.filter(({ balance }) => balance !== null) ?? [];
  const first = recorded[0];
  const latest = recorded.at(-1);
  const hasBalances = chartData.some(({ value }) => value !== null);
  const hasGaps = chartData.some(({ value }) => value === null);

  return (
    <Card title="资产趋势" className="asset-month-card">
      <Flex align="center" gap={12} wrap className="asset-month-toolbar">
        <Flex align="center" gap={8} className="asset-trend-filter">
          <label htmlFor="asset-trend-period">时间范围</label>
          <Select id="asset-trend-period" value={period} options={historyPeriods} onChange={setPeriod} />
        </Flex>
        <Flex align="center" gap={8} className="asset-trend-filter">
          <label htmlFor="asset-trend-account">查看资产</label>
          <Select
            id="asset-trend-account"
            className="asset-trend-assets"
            mode="multiple"
            allowClear
            maxTagCount={0}
            maxTagPlaceholder={`已选 ${visibleOptions.length} 项`}
            placeholder="选择资产"
            value={visibleOptions.map(({ value }) => value)}
            disabled={!report}
            options={options}
            onChange={(next) => setSelectedIds(next.length === options.length ? null : next)}
          />
          {selectedIds !== null ? <Button type="link" onClick={() => setSelectedIds(null)}>全选</Button> : null}
        </Flex>
      </Flex>
      {!report ? <Spin /> : report.error ? <Alert type="error" showIcon title={report.error} /> : null}
      {months.length ? (
        <>
          {hasBalances ? (
            <figure className="asset-trend-figure">
              <figcaption id="asset-trend-caption">
                {latest && summarySeries ? <div className="asset-trend-caption">
                  <div><Text type="secondary">{formatAssetMonth(latest.month)} · {summarySeries.label}</Text><strong>{balanceText(latest.balance)}</strong></div>
                  {first && first !== latest ? (
                    <div><Text type="secondary">较{formatAssetMonth(first.month)}</Text><strong>{changeText(latest.balance, first.balance)}</strong></div>
                  ) : null}
                </div> : null}
                <ul className="asset-trend-legend">
                  {series.map(({ value, label, color }) => <li key={value}><span aria-hidden="true" style={{ backgroundColor: color }} />{label}</li>)}
                </ul>
              </figcaption>
              <div role="img" aria-label="所选资产月度趋势" aria-describedby="asset-trend-caption">
                <Line
                  data={chartData}
                  xField="month"
                  yField="value"
                  colorField="id"
                  height={248}
                  animate={false}
                  legend={false}
                  style={{ lineWidth: 2.5 }}
                  point={{ size: 4 }}
                  scale={{
                    x: { domain: months.map(({ month }) => month) },
                    y: { nice: true },
                    color: { domain: series.map(({ value }) => value), range: series.map(({ color }) => color) }
                  }}
                  axis={{
                    x: { labelAutoHide: true, labelFill: "#555", labelFormatter: (value: string) => value.slice(2).replace("-", "/") },
                    y: { labelFill: "#555", labelFormatter: (value: number) => compactCurrency.format(Number(value)) }
                  }}
                  tooltip={{
                    title: (point: { month: string }) => formatAssetMonth(point.month),
                    items: [(point: { label: string; color: string; value: number | null }) => ({
                      name: point.label, color: point.color,
                      value: point.value === null ? "未记录" : formatMoney(String(point.value))
                    })]
                  }}
                />
              </div>
              {hasGaps ? <Text type="secondary">未记录的月份在图中留空</Text> : null}
            </figure>
          ) : <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={series.length ? "所选月份暂无已保存的资产余额" : "请选择要查看的资产"} />}
          {series.length ? <details className="asset-trend-details" open={showDetails} onToggle={(event) => setShowDetails(event.currentTarget.open)}>
            <summary id="asset-monthly-details-title">每月明细</summary>
            <div className="asset-history-scroll" role="region" aria-labelledby="asset-monthly-details-title" tabIndex={0}>
              <table className="asset-history-table">
                <thead>
                  <tr>
                    <th scope="col">月份</th>
                    {series.map(({ value, label }) => <th scope="col" key={value}><span>{label}</span></th>)}
                  </tr>
                </thead>
                <tbody>
                  {balances.map(({ month: rowMonth, profits }, index) => (
                    <tr key={rowMonth}>
                      <th scope="row">{formatAssetMonth(rowMonth)}</th>
                      {series.map(({ value, points }) => {
                        const balance = points[index]?.balance ?? null;
                        const previousBalance = points[index - 1]?.balance ?? null;
                        const profit = profits.get(value);
                        return <td key={value}>
                          {balanceText(balance)}
                          {profit !== undefined ? <small>累计收益 {formatMoney(profit)}</small> : null}
                          {balance !== null && previousBalance !== null ? <small>较上月 {changeText(balance, previousBalance)}</small> : null}
                        </td>;
                      })}
                    </tr>
                  )).reverse()}
                </tbody>
              </table>
            </div>
          </details> : null}
        </>
      ) : null}
    </Card>
  );
}

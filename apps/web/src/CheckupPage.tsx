import { CheckCircleOutlined, PlusOutlined } from "@ant-design/icons";
import type { Account, AccountTypeOption, Liability, LiabilityRepaymentRecord } from "@family-finance/shared";
import { formatMoney, monthlyAssetAmountPattern } from "@family-finance/shared";
import {
  Alert,
  Button,
  Card,
  Col,
  DatePicker,
  Drawer,
  Empty,
  Flex,
  Form,
  Grid,
  Input,
  InputNumber,
  Popconfirm,
  Row,
  Select,
  Space,
  Spin,
  Statistic,
  Table,
  Tag,
  Typography
} from "antd";
import dayjs, { type Dayjs } from "dayjs";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  createAccount,
  createLiability,
  deleteAccount,
  deleteLiability,
  deleteLiabilityRepayment,
  getLiabilityRepayments,
  repayLiability,
  updateAccount,
  snapshotAllLiabilities,
  updateLiability
} from "./api/client";
import { buildLiabilityProgress } from "./data/financial-charts";
import { buildLiabilityCoverage } from "./data/financial-status";
import { buildLiabilityRisk } from "./data/financial-insights";
import { type CheckupTabKey } from "./navigation";
import { accountTypeOptionsFromSettings } from "./accountTypes";
import { assetPurposeOptions } from "./assetPurpose";
import { MonthlyAssetComparison, MonthlyAssetEntry } from "./AssetCheckup";
import { FinancialSafetyPage } from "./FinancialSafetyPage";

import {
  PageProps,
  MobileRecordList,
  MobileField,
  RowActions,
  liabilityTypeOptions,
  liabilityStatusOptions,
  liabilityRepaymentScheduleOptions,
  renderLiabilityType,
  renderLiabilityRepaymentSchedule,
  mortgageCashflowSummary,
  renderLiabilityStatus,
  renderOwnerTag
} from "./PageShared";
const { Title, Text } = Typography;
export default function CheckupPage(
  props: PageProps & {
    tab: CheckupTabKey;
    dataVersion: number;
    onAssetsSaved: () => void;
    onTabChange: (tab: CheckupTabKey) => void;
  }
) {
  return (
    <Space orientation="vertical" size={16} className="page-stack checkup-page">
      <Title level={2} className="report-heading">
        {dayjs(props.monthKey).format("YYYY年M月")}财务盘点
      </Title>
      <nav aria-label="财务盘点">
        <Space size={8} wrap className="asset-checkup-nav">
          {(
            [
              ["assets", "资产清单"],
              ["history", "历史趋势"],
              ["safety", "资金安全"],
              ["liabilities", "负债"]
            ] as const
          ).map(([tab, label]) => (
            <Button
              key={tab}
              type={props.tab === tab ? "primary" : "default"}
              aria-current={props.tab === tab ? "page" : undefined}
              onClick={() => props.onTabChange(tab)}
            >
              {label}
            </Button>
          ))}
        </Space>
      </nav>
      {props.tab === "assets" ? <AssetManagementPage {...props} key={props.monthKey} /> : null}
      {props.tab === "history" ? <MonthlyAssetComparison month={props.monthKey} version={props.dataVersion} /> : null}
      {props.tab === "safety" ? (
        <FinancialSafetyPage
          data={props.data.financialSafety}
          accounts={props.data.accounts}
          categories={props.data.categories}
          members={props.data.members}
          submit={props.submit}
        />
      ) : null}
      {props.tab === "liabilities" ? <LiabilitiesPage {...props} /> : null}
    </Space>
  );
}

function AssetManagementPage(
  props: PageProps & {
    dataVersion: number;
    onAssetsSaved: () => void;
  }
) {
  const [accountDraft, setAccountDraft] = useState<Account | "new" | null>(null);
  const [accountForm] = Form.useForm();
  const editedAccount = accountDraft && accountDraft !== "new" ? accountDraft : null;

  return (
    <>
      <MonthlyAssetEntry
        month={props.monthKey}
        version={props.dataVersion}
        accounts={props.data.accounts}
        onSaved={props.onAssetsSaved}
        toolbar={
          <Button htmlType="button" icon={<PlusOutlined />} onClick={() => setAccountDraft("new")}>
            新增资产
          </Button>
        }
        accountActions={(account) => (
          <RowActions
            onEdit={() => setAccountDraft(account)}
            onDelete={() => props.submit(() => deleteAccount(account.id), { success: "账户已删除" })}
          />
        )}
      />
      <Drawer
        title={editedAccount ? "编辑资产" : "新增资产"}
        open={accountDraft !== null}
        onClose={() => setAccountDraft(null)}
        size={420}
        destroyOnHidden
      >
        <Form
          key={editedAccount?.id ?? "new-account"}
          form={accountForm}
          layout="vertical"
          initialValues={
            editedAccount
              ? {
                  ...editedAccount,
                  purpose: editedAccount.purpose ?? "daily",
                  currentValue: Number(editedAccount.currentValue)
                }
              : { type: "银行卡", purpose: "daily", ownerName: props.currentMemberName }
          }
          onFinish={(values) => {
            const input = {
              name: values.name,
              type: values.type,
              purpose: values.purpose,
              ownerName: values.ownerName,
              currentValue: String(values.currentValue),
              cumulativeProfit: values.cumulativeProfit || null,
              cashBalance: editedAccount?.cashBalance,
              note: values.note
            };
            return props.submit(() => (editedAccount ? updateAccount(editedAccount.id, input) : createAccount(input)), {
              success: editedAccount ? "资产已更新" : "资产已新增",
              onSuccess: () => setAccountDraft(null)
            });
          }}
        >
          <AccountFormFields
            accountTypes={props.data.accountTypes}
            members={props.data.members}
            onSubmit={() => accountForm.submit()}
          />
        </Form>
      </Drawer>
    </>
  );
}

type LiabilityProgressItem = ReturnType<typeof buildLiabilityProgress>[number];

function LiabilityBulletChart({ items }: { items: LiabilityProgressItem[] }) {
  return (
    <div className="liability-bullet-chart" role="list" aria-label="还款进度">
      {items.map((item) => {
        const percent = item.percent ?? 0;
        return (
          <div key={item.id} className="liability-bullet-row" role="listitem">
            <Flex justify="space-between" align="center" gap={8} wrap>
              <Text strong>{item.name}</Text>
              <Text strong className="liability-bullet-percent">
                已还 {percent}%
              </Text>
            </Flex>
            <div
              className="liability-bullet-track"
              role="progressbar"
              aria-label={`${item.name}已还${percent}%`}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={percent}
            >
              <span className="liability-bullet-range is-low" />
              <span className="liability-bullet-range is-middle" />
              <span className="liability-bullet-range is-high" />
              <span className="liability-bullet-measure" style={{ width: `${percent}%` }} />
              <span className="liability-bullet-target" />
            </div>
            <Flex justify="space-between" gap={8} wrap>
              <Text type="secondary">
                已还 {formatMoney(String(item.repaidAmount ?? 0))} / 初始{" "}
                {formatMoney(String(item.initialBalance ?? 0))}
              </Text>
              <Text type="secondary">剩余 {formatMoney(String(item.currentBalance))}</Text>
            </Flex>
          </div>
        );
      })}
    </div>
  );
}

function MortgageLink({ month }: { month: string }) {
  return (
    <Button type="link" size="small" href={`/mortgage/overview?month=${month}`}>
      前往房贷管理
    </Button>
  );
}

function LiabilitiesPage(props: PageProps) {
  const screens = Grid.useBreakpoint();
  const isMobile = screens.md === false;
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<Liability | null>(null);
  const [repaying, setRepaying] = useState<Liability | null>(null);
  const [repaymentHistoryLiability, setRepaymentHistoryLiability] = useState<Liability | null>(null);
  const [repaymentRecords, setRepaymentRecords] = useState<LiabilityRepaymentRecord[]>([]);
  const [repaymentRecordsLoading, setRepaymentRecordsLoading] = useState(false);
  const [form] = Form.useForm();
  const [repayForm] = Form.useForm();
  const historicalMonth = dayjs().format("YYYY-MM") !== props.monthKey;
  const { summary } = props.data;
  const recorded = useMemo(
    () => props.data.liabilities.filter((row) => row.snapshotStatus !== "missing"),
    [props.data.liabilities]
  );
  const incomplete = recorded.length !== props.data.liabilities.length;
  const liabilityProgress = useMemo(() => buildLiabilityProgress(recorded), [recorded]);
  const trackableLiabilityProgress = liabilityProgress.filter((item) => !item.estimated);
  const pendingLiabilityProgress = liabilityProgress.filter((item) => item.estimated);
  const liabilityCoverage = buildLiabilityCoverage(recorded);
  const liabilityRisk = buildLiabilityRisk(recorded, summary.monthlyIncome);
  const mortgageCashflowByLiability = useMemo(
    () => new Map(summary.mortgageCashflows.map((cashflow) => [cashflow.liabilityId, cashflow])),
    [summary.mortgageCashflows]
  );
  const cashDebtServiceRate =
    Number(summary.monthlyIncome) > 0
      ? Math.round((Number(summary.monthlyDebtCashPayment) / Number(summary.monthlyIncome)) * 1000) / 10
      : null;
  const totalInitialLiability = trackableLiabilityProgress.reduce((sum, item) => sum + (item.initialBalance ?? 0), 0);
  const totalRepaidLiability = trackableLiabilityProgress.reduce((sum, item) => sum + (item.repaidAmount ?? 0), 0);
  const totalRepaymentPercent =
    totalInitialLiability === 0 ? 0 : Math.round((totalRepaidLiability / totalInitialLiability) * 1000) / 10;
  useEffect(() => {
    if (!open) return;
    form.setFieldsValue(
      editing
        ? {
            name: editing.name,
            type: editing.type,
            ownerName: editing.ownerName,
            initialBalance: Number(editing.initialBalance ?? editing.currentBalance),
            currentBalance: editing.snapshotStatus === "missing" ? undefined : Number(editing.currentBalance),
            monthlyPayment: editing.monthlyPayment == null ? undefined : Number(editing.monthlyPayment),
            paymentDay: editing.paymentDay,
            repaymentSchedule: editing.repaymentSchedule,
            remainingPeriods: editing.remainingPeriods,
            lender: editing.lender,
            status: editing.status,
            note: editing.note
          }
        : {
            name: undefined,
            type: "mortgage",
            ownerName: props.currentMemberName,
            initialBalance: undefined,
            currentBalance: undefined,
            monthlyPayment: undefined,
            paymentDay: undefined,
            repaymentSchedule: "monthly",
            remainingPeriods: undefined,
            lender: undefined,
            status: "active",
            note: undefined
          }
    );
  }, [open, editing, form, props.currentMemberName]);
  useEffect(() => {
    if (!repaying) return;
    repayForm.setFieldsValue({
      amount: Number(repaying.monthlyPayment ?? repaying.currentBalance),
      date: dayjs().format("YYYY-MM") === props.monthKey ? dayjs() : dayjs(`${props.monthKey}-01`),
      note: undefined
    });
  }, [repaying, repayForm, props.monthKey]);
  const loadRepaymentRecords = useCallback(async (liabilityId: string) => {
    setRepaymentRecordsLoading(true);
    try {
      setRepaymentRecords(await getLiabilityRepayments(liabilityId));
    } finally {
      setRepaymentRecordsLoading(false);
    }
  }, []);
  useEffect(() => {
    if (!repaymentHistoryLiability) {
      setRepaymentRecords([]);
      return;
    }
    void loadRepaymentRecords(repaymentHistoryLiability.id);
  }, [repaymentHistoryLiability, loadRepaymentRecords]);
  return (
    <Space orientation="vertical" size={16} className="page-stack">
      <Row gutter={[12, 12]}>
        <Col xs={12} lg={6}>
          <Card className="metric-card">
            <Statistic title="总负债" value={incomplete ? "待补录" : formatMoney(summary.totalLiabilities)} />
          </Card>
        </Col>
        <Col xs={12} lg={6}>
          <Card className="metric-card">
            <Statistic title="本月合同应还" value={formatMoney(summary.monthlyDebtPayment)} />
            <Text type="secondary">含公积金月冲</Text>
          </Card>
        </Col>
        <Col xs={12} lg={6}>
          <Card className="metric-card">
            <Statistic title="公积金月冲" value={formatMoney(summary.monthlyProvidentFundOffset)} />
            <Text type="secondary">预计或已确认冲抵</Text>
          </Card>
        </Col>
        <Col xs={12} lg={6}>
          <Card className="metric-card">
            <Statistic title="银行卡现金月供" value={formatMoney(summary.monthlyDebtCashPayment)} />
            <Text type="secondary">
              收入比 {cashDebtServiceRate == null ? "待收入数据" : `${cashDebtServiceRate}%`}
            </Text>
          </Card>
        </Col>
      </Row>
      {summary.mortgageCashflows.length ? (
        <Alert
          type="info"
          showIcon
          title="住房贷款已按公积金冲抵后计入现金流"
          description="合同应还仍用于展示贷款义务；资金安全和月供收入比只使用银行卡实际或预计补款。"
        />
      ) : null}
      <Card
        title="还款进度"
        className="report-section-card"
        extra={
          trackableLiabilityProgress.length ? (
            <Space size={6} wrap>
              <Tag color="green">可计算负债已还 {totalRepaymentPercent}%</Tag>
              <Tag>
                覆盖 {liabilityCoverage.tracked}/{liabilityCoverage.total} 笔
              </Tag>
            </Space>
          ) : null
        }
      >
        {trackableLiabilityProgress.length ? (
          <LiabilityBulletChart items={trackableLiabilityProgress} />
        ) : (
          <Empty
            image={Empty.PRESENTED_IMAGE_SIMPLE}
            description={liabilityProgress.length ? "补充初始负债金额后显示还款进度" : "新增负债后显示还款进度"}
          />
        )}
        {liabilityRisk.payoffMonths !== null ? (
          <Text type="secondary" className="liability-payoff-note">
            按当前已填写月供粗略估算，相关负债约需 {liabilityRisk.payoffMonths} 个月还清，未计利息和提前还款变化。
          </Text>
        ) : null}
        {pendingLiabilityProgress.length ? (
          <Alert
            className="liability-progress-pending"
            type="warning"
            showIcon
            title={`${pendingLiabilityProgress.length} 笔负债待补充初始金额`}
            description={`${pendingLiabilityProgress.map((item) => item.name).join("、")}，补充后才会纳入还款进度和整体比例。`}
          />
        ) : null}
      </Card>
      <Card
        title="负债明细"
        extra={
          <Space>
            <Button
              icon={<CheckCircleOutlined />}
              onClick={() => props.submit(() => snapshotAllLiabilities(props.monthKey), { success: "本月负债已确认" })}
            >
              {props.data.monthlyReview.liabilities ? "已确认" : "确认本月负债"}
            </Button>
            <Button
              icon={<PlusOutlined />}
              type="primary"
              onClick={() => {
                setEditing(null);
                setOpen(true);
              }}
            >
              新增负债
            </Button>
          </Space>
        }
      >
        {isMobile ? (
          <MobileRecordList empty={props.data.liabilities.length === 0}>
            {props.data.liabilities.map((liability) => {
              const mortgageCashflow = mortgageCashflowByLiability.get(liability.id);
              return (
                <div className="mobile-record-card" key={liability.id}>
                  <Flex justify="space-between" align="center" gap={8}>
                    <Text strong>{liability.name}</Text>
                    <Tag color="red">
                      {liability.snapshotStatus === "missing" ? "待补录" : formatMoney(liability.currentBalance)}
                    </Tag>
                  </Flex>
                  <Flex gap={6} wrap>
                    {renderLiabilityType(liability.type)}
                    {renderLiabilityRepaymentSchedule(liability.repaymentSchedule)}
                    {renderOwnerTag(liability.ownerName, props.data.members)}
                    {renderLiabilityStatus(liability.status)}
                  </Flex>
                  <div className="mobile-record-grid">
                    <MobileField label="债权机构" value={liability.lender || "—"} />
                    <MobileField
                      label="初始金额"
                      value={liability.initialBalance ? formatMoney(liability.initialBalance) : "待补充"}
                    />
                    <MobileField
                      label="合同月供"
                      value={
                        mortgageCashflow
                          ? formatMoney(mortgageCashflow.totalAmount)
                          : liability.monthlyPayment
                            ? formatMoney(liability.monthlyPayment)
                            : "—"
                      }
                    />
                    {mortgageCashflow ? (
                      <MobileField label="本月资金来源" value={mortgageCashflowSummary(mortgageCashflow)} />
                    ) : null}
                    <MobileField label="还款日" value={liability.paymentDay ? `每月${liability.paymentDay}号` : "—"} />
                    <MobileField
                      label="剩余期数"
                      value={liability.remainingPeriods == null ? "—" : `${liability.remainingPeriods}期`}
                    />
                  </div>
                  {liability.note ? <Text className="mobile-record-note">{liability.note}</Text> : null}
                  <div className="mobile-record-actions">
                    {liability.mortgageId ? (
                      <MortgageLink month={props.monthKey} />
                    ) : (
                      <Space size={4} wrap>
                        {liability.status === "active" && liability.snapshotStatus !== "missing" ? (
                          <Button type="link" size="small" onClick={() => setRepaying(liability)}>
                            还款
                          </Button>
                        ) : null}
                        <Button type="link" size="small" onClick={() => setRepaymentHistoryLiability(liability)}>
                          还款记录
                        </Button>
                        <RowActions
                          onEdit={() => {
                            setEditing(liability);
                            setOpen(true);
                          }}
                          onDelete={() => props.submit(() => deleteLiability(liability.id), { success: "负债已删除" })}
                        />
                      </Space>
                    )}
                  </div>
                </div>
              );
            })}
          </MobileRecordList>
        ) : (
          <Table<Liability>
            rowKey="id"
            tableLayout="fixed"
            dataSource={props.data.liabilities}
            scroll={{ x: 1480 }}
            columns={[
              { title: "名称", dataIndex: "name", width: 160 },
              { title: "类型", dataIndex: "type", width: 110, render: renderLiabilityType },
              {
                title: "还款安排",
                dataIndex: "repaymentSchedule",
                width: 120,
                render: renderLiabilityRepaymentSchedule
              },
              {
                title: "归属",
                dataIndex: "ownerName",
                width: 100,
                render: (value: string) => renderOwnerTag(value, props.data.members)
              },
              { title: "债权机构", dataIndex: "lender", width: 130 },
              {
                title: "初始金额",
                dataIndex: "initialBalance",
                width: 130,
                align: "right",
                render: (value?: string) => (value ? formatMoney(value) : "待补充")
              },
              {
                title: "合同月供",
                dataIndex: "monthlyPayment",
                width: 120,
                align: "right",
                render: (value: string | undefined, record) => {
                  const mortgageCashflow = mortgageCashflowByLiability.get(record.id);
                  return formatMoney(mortgageCashflow?.totalAmount ?? value ?? "0.00");
                }
              },
              {
                title: "本月资金来源",
                key: "mortgage-cashflow",
                width: 240,
                render: (_, record) => {
                  const mortgageCashflow = mortgageCashflowByLiability.get(record.id);
                  return mortgageCashflow ? (
                    <Text type="secondary">{mortgageCashflowSummary(mortgageCashflow)}</Text>
                  ) : (
                    "—"
                  );
                }
              },
              {
                title: "还款日",
                dataIndex: "paymentDay",
                width: 90,
                align: "center",
                render: (value?: number) => (value ? `每月${value}号` : "—")
              },
              {
                title: "剩余期数",
                dataIndex: "remainingPeriods",
                width: 90,
                align: "center",
                render: (value?: number) => (value == null ? "—" : `${value} 期`)
              },
              {
                title: "当前余额",
                dataIndex: "currentBalance",
                width: 130,
                align: "right",
                render: (value: string, record) => (record.snapshotStatus === "missing" ? "待补录" : formatMoney(value))
              },
              { title: "状态", dataIndex: "status", width: 90, render: renderLiabilityStatus },
              { title: "备注", dataIndex: "note", width: 160 },
              {
                title: "操作",
                key: "actions",
                width: 180,
                render: (_, record) =>
                  record.mortgageId ? (
                    <MortgageLink month={props.monthKey} />
                  ) : (
                    <Space size={4}>
                      {record.status === "active" && record.snapshotStatus !== "missing" ? (
                        <Button type="link" size="small" onClick={() => setRepaying(record)}>
                          还款
                        </Button>
                      ) : null}
                      <Button type="link" size="small" onClick={() => setRepaymentHistoryLiability(record)}>
                        还款记录
                      </Button>
                      <RowActions
                        onEdit={() => {
                          setEditing(record);
                          setOpen(true);
                        }}
                        onDelete={() => props.submit(() => deleteLiability(record.id), { success: "负债已删除" })}
                      />
                    </Space>
                  )
              }
            ]}
          />
        )}
      </Card>
      <Drawer
        title={editing ? "编辑负债" : "新增负债"}
        open={open}
        onClose={() => setOpen(false)}
        size={420}
        destroyOnHidden
      >
        {editing && historicalMonth ? (
          <Alert
            type="info"
            showIcon
            title="正在修正历史月份"
            description="仅会更新该月的余额、还款安排、状态和剩余期数；名称、归属和初始金额保持当前资料。"
            style={{ marginBottom: 16 }}
          />
        ) : null}
        <Form
          form={form}
          layout="vertical"
          initialValues={
            editing
              ? {
                  name: editing.name,
                  type: editing.type,
                  ownerName: editing.ownerName,
                  initialBalance: Number(editing.initialBalance ?? editing.currentBalance),
                  currentBalance: editing.snapshotStatus === "missing" ? undefined : Number(editing.currentBalance),
                  monthlyPayment: editing.monthlyPayment == null ? undefined : Number(editing.monthlyPayment),
                  paymentDay: editing.paymentDay,
                  repaymentSchedule: editing.repaymentSchedule,
                  remainingPeriods: editing.remainingPeriods,
                  lender: editing.lender,
                  status: editing.status,
                  note: editing.note
                }
              : { type: "mortgage", repaymentSchedule: "monthly", ownerName: props.currentMemberName, status: "active" }
          }
          onFinish={(values) => {
            const payload = {
              name: values.name,
              type: values.type,
              ownerName: values.ownerName,
              initialBalance: String(values.initialBalance),
              currentBalance: String(values.currentBalance),
              monthlyPayment: values.monthlyPayment == null ? undefined : String(values.monthlyPayment),
              paymentDay: values.paymentDay ?? undefined,
              repaymentSchedule: values.repaymentSchedule,
              remainingPeriods: values.remainingPeriods ?? undefined,
              lender: values.lender,
              status: values.status,
              note: values.note
            };
            return props.submit(
              () => (editing ? updateLiability(editing.id, payload, props.monthKey) : createLiability(payload)),
              { success: editing ? "负债已更新" : "负债已新增", onSuccess: () => setOpen(false) }
            );
          }}
        >
          <LiabilityFormFields
            members={props.data.members}
            historical={Boolean(editing && historicalMonth)}
            onSubmit={() => form.submit()}
          />
        </Form>
      </Drawer>
      <Drawer title="登记还款" open={repaying != null} onClose={() => setRepaying(null)} size={380} destroyOnHidden>
        {repaying ? (
          <Form
            form={repayForm}
            layout="vertical"
            initialValues={{
              amount: Number(repaying.monthlyPayment ?? repaying.currentBalance),
              date: dayjs().format("YYYY-MM") === props.monthKey ? dayjs() : dayjs(`${props.monthKey}-01`)
            }}
            onFinish={(values) =>
              props.submit(
                () =>
                  repayLiability(
                    repaying.id,
                    {
                      amount: String(values.amount),
                      date: (values.date as Dayjs).format("YYYY-MM-DD"),
                      note: values.note
                    },
                    props.monthKey
                  ),
                { success: "已登记还款", onSuccess: () => setRepaying(null) }
              )
            }
          >
            <div className="page-stack" style={{ marginBottom: 12 }}>
              <Text type="secondary">
                {repaying.name} · 当前余额 {formatMoney(repaying.currentBalance)}
                {repaying.remainingPeriods != null ? ` · 剩余 ${repaying.remainingPeriods} 期` : ""}
              </Text>
            </div>
            <Form.Item name="amount" label="本次还款金额" rules={[{ required: true }]}>
              <InputNumber min={0.01} precision={2} className="full-width" />
            </Form.Item>
            <Form.Item name="date" label="还款日期" rules={[{ required: true, message: "请选择还款日期" }]}>
              <DatePicker
                className="full-width"
                inputReadOnly
                disabledDate={(date) => date.format("YYYY-MM") !== props.monthKey}
              />
            </Form.Item>
            <Form.Item name="note" label="备注（可选）">
              <Input.TextArea rows={2} placeholder="如：提前还款、当月账单" />
            </Form.Item>
            <Text type="secondary">还款会写入 {props.monthKey} 的负债快照，并自动更新余额和剩余期数。</Text>
            <Button type="primary" htmlType="button" onClick={() => repayForm.submit()} block style={{ marginTop: 12 }}>
              确认还款
            </Button>
          </Form>
        ) : null}
      </Drawer>
      <Drawer
        title={repaymentHistoryLiability ? `还款记录 · ${repaymentHistoryLiability.name}` : "还款记录"}
        open={repaymentHistoryLiability != null}
        onClose={() => setRepaymentHistoryLiability(null)}
        size={440}
        destroyOnHidden
      >
        <Spin spinning={repaymentRecordsLoading}>
          {repaymentRecords.length ? (
            <Space orientation="vertical" size={8} className="full-width">
              {repaymentRecords.map((record) => (
                <Card size="small" key={record.id}>
                  <Flex justify="space-between" align="center" gap={8}>
                    <div>
                      <Text strong>{record.date}</Text>
                      {record.note ? (
                        <div>
                          <Text type="secondary">{record.note}</Text>
                        </div>
                      ) : null}
                    </div>
                    <Space size={4}>
                      <Tag color="green">{formatMoney(record.amount)}</Tag>
                      <Popconfirm
                        title="撤销这笔还款记录？"
                        description="将恢复对应月份的负债余额和期数。"
                        onConfirm={() =>
                          props.submit(() => deleteLiabilityRepayment(record.id), {
                            success: "还款记录已撤销",
                            onSuccess: () =>
                              repaymentHistoryLiability && loadRepaymentRecords(repaymentHistoryLiability.id)
                          })
                        }
                      >
                        <Button type="link" danger size="small">
                          撤销
                        </Button>
                      </Popconfirm>
                    </Space>
                  </Flex>
                </Card>
              ))}
            </Space>
          ) : (
            <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无还款记录" />
          )}
        </Spin>
      </Drawer>
    </Space>
  );
}

function AccountFormFields({
  accountTypes,
  members,
  onSubmit
}: {
  accountTypes: AccountTypeOption[];
  members: string[];
  onSubmit: () => void;
}) {
  return (
    <>
      <Form.Item name="name" label="资产名称" rules={[{ required: true }]}>
        <Input />
      </Form.Item>
      <Form.Item name="type" label="资产类型" rules={[{ required: true }]}>
        <Select showSearch placeholder="请选择账户类型" options={accountTypeOptionsFromSettings(accountTypes)} />
      </Form.Item>
      <Form.Item
        name="purpose"
        label="资金用途"
        rules={[{ required: true }]}
        extra="用于区分可消费资金、储备资金、投资资金和受限资产"
      >
        <Select options={assetPurposeOptions} />
      </Form.Item>
      <Form.Item name="ownerName" label="归属" rules={[{ required: true }]}>
        <Select options={members.map((member) => ({ label: member, value: member }))} />
      </Form.Item>
      <Form.Item name="currentValue" label="当前余额" rules={[{ required: true }]}>
        <InputNumber min={0} precision={2} className="full-width" />
      </Form.Item>
      <Form.Item
        name="cumulativeProfit"
        label="累计收益（选填）"
        rules={[{ pattern: new RegExp(`^${monthlyAssetAmountPattern}$`), message: "请输入金额，最多保留两位小数" }]}
      >
        <Input inputMode="decimal" placeholder="亏损填负数" />
      </Form.Item>
      <Form.Item name="note" label="备注">
        <Input.TextArea rows={3} />
      </Form.Item>
      <Button type="primary" htmlType="button" onClick={onSubmit} block>
        保存
      </Button>
    </>
  );
}

function LiabilityFormFields({
  members,
  historical = false,
  onSubmit
}: {
  members: string[];
  historical?: boolean;
  onSubmit: () => void;
}) {
  return (
    <>
      <Form.Item name="name" label="负债名称" rules={[{ required: true }]}>
        <Input placeholder="如：招行首套房贷" disabled={historical} />
      </Form.Item>
      <Form.Item name="type" label="类型" rules={[{ required: true }]}>
        <Select options={liabilityTypeOptions} disabled={historical} />
      </Form.Item>
      <Form.Item name="ownerName" label="归属" rules={[{ required: true }]}>
        <Select options={members.map((member) => ({ label: member, value: member }))} disabled={historical} />
      </Form.Item>
      <Form.Item
        name="initialBalance"
        label="初始负债金额"
        dependencies={["currentBalance"]}
        rules={[
          { required: true },
          ({ getFieldValue }) => ({
            validator: (_, value) =>
              value == null || Number(value) >= Number(getFieldValue("currentBalance") ?? 0)
                ? Promise.resolve()
                : Promise.reject(new Error("初始负债金额不能小于当前余额"))
          })
        ]}
      >
        <InputNumber min={0} precision={2} className="full-width" disabled={historical} />
      </Form.Item>
      <Form.Item name="currentBalance" label="当前余额" rules={[{ required: true }]}>
        <InputNumber min={0} precision={2} className="full-width" />
      </Form.Item>
      <Form.Item name="repaymentSchedule" label="还款安排" rules={[{ required: true }]}>
        <Select options={liabilityRepaymentScheduleOptions} />
      </Form.Item>
      <Form.Item noStyle shouldUpdate={(previous, current) => previous.repaymentSchedule !== current.repaymentSchedule}>
        {({ getFieldValue }) =>
          getFieldValue("repaymentSchedule") === "monthly" ? (
            <>
              <Form.Item name="monthlyPayment" label="固定月供" rules={[{ required: true, message: "请填写固定月供" }]}>
                <InputNumber min={0.01} precision={2} className="full-width" />
              </Form.Item>
              <Form.Item
                name="paymentDay"
                label="还款日（每月几号）"
                rules={[{ required: true, message: "请选择还款日" }]}
              >
                <InputNumber min={1} max={31} precision={0} className="full-width" />
              </Form.Item>
            </>
          ) : (
            <Alert type="info" showIcon title="非固定还款不计入月供与未来30天还款预算。" />
          )
        }
      </Form.Item>
      <Form.Item name="remainingPeriods" label="剩余期数（可选）">
        <InputNumber min={0} precision={0} className="full-width" />
      </Form.Item>
      <Form.Item name="lender" label="债权机构（可选）">
        <Input placeholder="如：招商银行" disabled={historical} />
      </Form.Item>
      <Form.Item name="status" label="状态" rules={[{ required: true }]}>
        <Select options={liabilityStatusOptions} />
      </Form.Item>
      <Form.Item name="note" label="备注">
        <Input.TextArea rows={3} disabled={historical} />
      </Form.Item>
      <Button type="primary" htmlType="button" onClick={onSubmit} block>
        保存
      </Button>
    </>
  );
}

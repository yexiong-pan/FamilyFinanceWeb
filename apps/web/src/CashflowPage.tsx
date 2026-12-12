import TransactionDrawer from "./TransactionDrawer";
import { CheckCircleOutlined, PlusOutlined, UploadOutlined } from "@ant-design/icons";
import type { FinanceTransaction, TransactionPage } from "@family-finance/shared";
import { formatMoney } from "@family-finance/shared";
import {
  Alert,
  Button,
  Popconfirm,
  Card,
  Checkbox,
  Drawer,
  Flex,
  Form,
  Grid,
  InputNumber,
  Pagination,
  Segmented,
  Select,
  Space,
  Table,
  Tag,
  Typography,
  Upload
} from "antd";
import type { ColumnsType } from "antd/es/table";
import { ExpenseCategoryTrend } from "./ExpenseCategoryTrend";
import dayjs from "dayjs";
import { useEffect, useMemo, useState } from "react";
import {
  type AppData,
  type ImportPreview,
  listImportPreviews,
  undoImport,
  confirmTransaction,
  confirmMonthlyIncome,
  confirmMonthlySpending,
  deleteTransaction,
  getTransactionPage,
  importTransactions,
  updateTransaction
} from "./api/client";
import {
  buildCategoryDrilldown,
  buildSpendingView,
  filterTransactionsByConfirmation,
  sumCashflowTransactions
} from "./data/spending";
import { type CashflowFilters } from "./data/cashflow-route";
import { buildIncomeView } from "./data/income";
import { buildCategoryChangeInput } from "./data/transaction-edit";
import { type ParsedBill, parseAlipayBill, parseWechatWorkbook, summarizeBill } from "./data/alipay-import";
import { applySavedCategoryMappings } from "./data/import-mapping";
import { buildMobileTransactionCard } from "./data/mobile";
import { buildTransactionPageQuery, countActiveCashflowFilters } from "./data/cashflow-page";
import { type CashflowTabKey } from "./navigation";
import { RatioProgress } from "./RatioProgress";
import {
  ExpenseNatureHelp,
  expenseNatureColor,
  expenseNatureLabel,
  expenseNatureOptions,
  renderExpenseNature
} from "./expenseNature";

import {
  PageProps,
  MobileRecordList,
  RowActions,
  getMemberColor,
  renderOwnerTag,
  renderCategoryTag,
  renderTransactionSource
} from "./PageShared";
const { Title, Text } = Typography;
const MOBILE_TRANSACTION_PAGE_SIZE = 20;
export function TransactionsPage(props: PageProps & CashflowRouteProps) {
  return <CashflowPage {...props} kind="expense" />;
}

export function IncomePage(props: PageProps & CashflowRouteProps) {
  return <CashflowPage {...props} kind="income" />;
}

interface CashflowRouteProps {
  view: CashflowTabKey;
  filters: CashflowFilters;
  onFiltersChange: (filters: CashflowFilters) => void;
  onViewChange: (view: CashflowTabKey, filters?: CashflowFilters) => void;
}

function CashflowPage(props: PageProps & CashflowRouteProps & { kind: "expense" | "income" }) {
  const screens = Grid.useBreakpoint();
  const isMobile = screens.md === false;
  const isExpense = props.kind === "expense";
  const monthConfirmed = isExpense ? props.data.monthlyReview.spending : props.data.monthlyReview.income;
  const cashflowLabel = isExpense ? "支出" : "收入";
  const category = props.filters.category;
  const expenseNature = props.filters.expenseNature;
  const member = props.filters.member;
  const confirmationStatus = props.filters.status;
  const amountMin = props.filters.min;
  const amountMax = props.filters.max;
  const detailSortBy = props.filters.sortBy ?? "date";
  const detailSortOrder = props.filters.sortOrder ?? "desc";
  const pageSize = isMobile ? MOBILE_TRANSACTION_PAGE_SIZE : 50;
  const [detailPageNumber, setDetailPageNumber] = useState(1);
  const [detailPage, setDetailPage] = useState<TransactionPage>({ items: [], total: 0, totalAmount: "0.00" });
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [filtersExpanded, setFiltersExpanded] = useState(false);
  const [selectedTransactionIds, setSelectedTransactionIds] = useState<string[]>([]);
  const [open, setOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [editing, setEditing] = useState<FinanceTransaction | null>(null);
  const [updatingCategoryId, setUpdatingCategoryId] = useState<string | null>(null);
  const updateFilters = (updates: Partial<CashflowFilters>) => {
    props.onFiltersChange({ ...props.filters, ...updates });
  };
  const cashflow = useMemo(
    () =>
      isExpense
        ? buildSpendingView(
            member ? props.data.transactions.filter((item) => item.memberName === member) : props.data.transactions,
            props.data.categories.filter((item) => item.kind === "expense")
          )
        : buildIncomeView(
            props.data.transactions,
            props.data.categories.filter((item) => item.kind === "income")
          ),
    [isExpense, member, props.data.categories, props.data.transactions]
  );
  const categoryOptions = useMemo(
    () =>
      props.data.categories
        .filter((item) => item.kind === props.kind)
        .map((item) => ({ label: item.name, value: item.name })),
    [props.data.categories, props.kind]
  );
  const categoryNatureByName = useMemo(
    () =>
      new Map(
        props.data.categories
          .filter((item) => item.kind === "expense")
          .map((item) => [item.name, item.expenseNature ?? "flexible"] as const)
      ),
    [props.data.categories]
  );
  const locallyFiltered = useMemo(
    () =>
      filterTransactionsByConfirmation(cashflow.transactions, confirmationStatus).filter((transaction) => {
        if (category && transaction.categoryName !== category) return false;
        if (
          isExpense &&
          expenseNature &&
          (categoryNatureByName.get(transaction.categoryName) ?? "flexible") !== expenseNature
        )
          return false;
        if (member && transaction.memberName !== member) return false;
        const amount = Number(transaction.amount);
        if (amountMin !== undefined && amount < amountMin) return false;
        if (amountMax !== undefined && amount > amountMax) return false;
        return true;
      }),
    [
      amountMax,
      amountMin,
      cashflow.transactions,
      category,
      categoryNatureByName,
      confirmationStatus,
      expenseNature,
      isExpense,
      member
    ]
  );
  const memberTotals = useMemo(
    () =>
      props.data.summary.memberBreakdown
        .filter((item) => !isExpense || !member || item.memberName === member)
        .map((item) => ({
          memberName: item.memberName,
          amount: props.kind === "expense" ? item.expense : item.income
        })),
    [props.data.summary.memberBreakdown, props.kind, isExpense, member]
  );
  const detailRecords = props.view === "details" ? detailPage.items : locallyFiltered;
  const detailTotal = props.view === "details" ? detailPage.total : locallyFiltered.length;
  const detailTotalAmount =
    props.view === "details" ? detailPage.totalAmount : sumCashflowTransactions(locallyFiltered);
  const activeFilterCount = countActiveCashflowFilters(props.filters);
  const mobileDetailFilters =
    props.view === "details" && isMobile ? (
      <Button aria-expanded={filtersExpanded} onClick={() => setFiltersExpanded((value) => !value)}>
        筛选{activeFilterCount ? `（${activeFilterCount}）` : ""}
      </Button>
    ) : null;
  const headerTotal = isExpense
    ? member
      ? (memberTotals[0]?.amount ?? "0.00")
      : props.data.summary.monthlyExpense
    : props.data.summary.monthlyIncome;
  const expenseMembers = Array.from(
    new Set([
      ...props.data.members,
      ...props.data.summary.memberBreakdown.map((item) => item.memberName),
      ...props.data.expenseTrend.map((item) => item.memberName),
      ...(member ? [member] : [])
    ])
  );

  useEffect(() => {
    setDetailPageNumber(1);
    setSelectedTransactionIds([]);
  }, [
    amountMax,
    amountMin,
    category,
    confirmationStatus,
    detailSortBy,
    detailSortOrder,
    expenseNature,
    member,
    props.monthKey,
    props.kind
  ]);

  useEffect(() => {
    if (props.view !== "details") return;
    let cancelled = false;
    setDetailLoading(true);
    setDetailError(null);
    const query = buildTransactionPageQuery({
      month: props.monthKey,
      kind: props.kind,
      page: detailPageNumber,
      pageSize,
      filters: props.filters
    });
    void getTransactionPage(query)
      .then((result) => {
        if (!cancelled) setDetailPage(result);
      })
      .catch((reason: unknown) => {
        if (!cancelled) setDetailError(reason instanceof Error ? reason.message : "明细加载失败");
      })
      .finally(() => {
        if (!cancelled) setDetailLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [detailPageNumber, pageSize, props.data, props.filters, props.kind, props.monthKey, props.view]);

  const renderSummaryCategory = (categoryName: string) => {
    return (
      <button
        type="button"
        className="category-drilldown"
        aria-label={`查看${isExpense ? "支出" : "收入"}分类${categoryName}明细`}
        onClick={() => {
          const drilldown = buildCategoryDrilldown(props.kind, categoryName);
          if (!drilldown) return;
          props.onViewChange(drilldown.view, { ...props.filters, category: drilldown.category });
          setDetailPageNumber(1);
        }}
      >
        {renderCategoryTag(categoryName)}
      </button>
    );
  };

  const renderCategorySelect = (record: FinanceTransaction) => (
    <Select
      aria-label={`修改${record.date}分类`}
      className="inline-category-select"
      size="small"
      value={record.categoryName}
      options={categoryOptions}
      labelRender={({ label }) => renderCategoryTag(String(label))}
      loading={updatingCategoryId === record.id}
      disabled={updatingCategoryId === record.id}
      onChange={(nextCategory) => {
        if (nextCategory === record.categoryName) return;
        setUpdatingCategoryId(record.id);
        void props
          .submit(() => updateTransaction(record.id, buildCategoryChangeInput(record, nextCategory)), {
            success: "分类已更新"
          })
          .finally(() => setUpdatingCategoryId(null));
      }}
    />
  );

  const renderTransactionActions = (record: FinanceTransaction) => (
    <Space size={4} wrap>
      {record.source && record.source !== "manual" && !record.confirmedAt ? (
        <Button
          type="link"
          size="small"
          onClick={() => props.submit(() => confirmTransaction(record.id), { success: "流水已确认" })}
        >
          确认
        </Button>
      ) : null}
      <RowActions
        onEdit={() => {
          setEditing(record);
          setOpen(true);
        }}
        onDelete={() => props.submit(() => deleteTransaction(record.id), { success: "流水已删除" })}
      />
    </Space>
  );

  const selectedRecords = detailRecords.filter((record) => selectedTransactionIds.includes(record.id));
  const runBulkUpdate = (run: (record: FinanceTransaction) => Promise<unknown>, success: string) =>
    props.submit(() => Promise.all(selectedRecords.map(run)), {
      success,
      onSuccess: () => setSelectedTransactionIds([])
    });

  const columns: ColumnsType<FinanceTransaction> = [
    {
      title: "日期",
      dataIndex: "date",
      width: 120,
      sorter: true,
      sortOrder: detailSortBy === "date" ? (detailSortOrder === "asc" ? "ascend" : "descend") : null
    },
    {
      title: "分类",
      dataIndex: "categoryName",
      width: 160,
      render: (_value: string, record) => renderCategorySelect(record)
    },
    {
      title: "归属",
      dataIndex: "memberName",
      width: 110,
      render: (value: string) => renderOwnerTag(value, props.data.members)
    },
    {
      title: "金额",
      dataIndex: "amount",
      width: 120,
      align: "right",
      sorter: true,
      sortOrder: detailSortBy === "amount" ? (detailSortOrder === "asc" ? "ascend" : "descend") : null,
      render: (value: string, record) => (
        <Tag color={record.kind === "expense" ? "red" : "green"}>{formatMoney(value)}</Tag>
      )
    },
    {
      title: "来源",
      dataIndex: "source",
      width: 100,
      render: renderTransactionSource
    },
    {
      title: "状态",
      key: "confirmation",
      width: 90,
      render: (_, record) =>
        record.source && record.source !== "manual" && !record.confirmedAt ? (
          <Tag color="orange">待确认</Tag>
        ) : (
          <Tag color="green">已确认</Tag>
        )
    },
    {
      title: "备注",
      dataIndex: "note",
      width: 220,
      ellipsis: { showTitle: false },
      render: (value?: string) => <span title={value}>{value || "—"}</span>
    },
    {
      title: "操作",
      key: "actions",
      width: 190,
      fixed: "right",
      render: (_, record) => renderTransactionActions(record)
    }
  ];

  const memberField = (
    <Select
      id="expense-member-filter"
      aria-label="筛选支出成员"
      allowClear
      placeholder="全部成员"
      value={member}
      onChange={(value) => updateFilters({ member: value || undefined })}
      options={[{ label: "全部成员", value: "" }, ...expenseMembers.map((name) => ({ label: name, value: name }))]}
    />
  );

  const detailFields =
    props.view === "details" && (isExpense || !isMobile || filtersExpanded) ? (
      <>
        <Select
          id="cashflow-category"
          aria-label="筛选分类"
          allowClear
          placeholder="全部分类"
          style={{ width: 140 }}
          value={category}
          onChange={(value) => updateFilters({ category: value })}
          options={categoryOptions}
        />
        {isExpense ? (
          <Select
            aria-label="筛选支出性质"
            allowClear
            placeholder="全部支出性质"
            style={{ width: 140 }}
            value={expenseNature}
            onChange={(value) => updateFilters({ expenseNature: value })}
            options={expenseNatureOptions}
          />
        ) : null}
        {isExpense ? (
          memberField
        ) : (
          <Select
            allowClear
            placeholder="全部成员"
            style={{ minWidth: 120 }}
            value={member}
            onChange={(value) => updateFilters({ member: value })}
            options={props.data.members.map((item) => ({ label: item, value: item }))}
          />
        )}
        <Select
          aria-label="筛选确认状态"
          allowClear
          placeholder="全部状态"
          style={{ width: 120 }}
          value={confirmationStatus}
          onChange={(value) => updateFilters({ status: value })}
          options={[
            { label: "待确认", value: "pending" },
            { label: "已确认", value: "confirmed" }
          ]}
        />
        <Space size={6}>
          <InputNumber
            aria-label="最低金额"
            placeholder="最低金额"
            min={0}
            controls={!isExpense}
            style={{ width: 120 }}
            value={amountMin ?? null}
            onChange={(value) => updateFilters({ min: value ?? undefined })}
          />
          <span aria-hidden="true">–</span>
          <InputNumber
            aria-label="最高金额"
            placeholder="最高金额"
            min={0}
            controls={!isExpense}
            style={{ width: 120 }}
            value={amountMax ?? null}
            onChange={(value) => updateFilters({ max: value ?? undefined })}
          />
        </Space>
        {activeFilterCount ? <Button onClick={() => props.onFiltersChange({})}>清空筛选</Button> : null}
      </>
    ) : null;

  return (
    <Card
      className={isExpense ? "cashflow-card spending-card" : "cashflow-card"}
      title={
        <Space size={[8, 4]} wrap>
          <span>{isExpense ? `${member ?? ""}本月支出` : "本月收入"}</span>
          <Tag color={isExpense ? "red" : "green"}>{formatMoney(headerTotal)}</Tag>
          {!isMobile && !(isExpense && member)
            ? memberTotals.map((item) => (
                <Tag key={item.memberName} color={getMemberColor(item.memberName, props.data.members)}>
                  {item.memberName} {formatMoney(item.amount)}
                </Tag>
              ))
            : null}
        </Space>
      }
      extra={
        <Space>
          <Button
            icon={<CheckCircleOutlined />}
            aria-label={monthConfirmed ? `本月${cashflowLabel}已确认` : `确认本月${cashflowLabel}`}
            title={monthConfirmed ? `本月${cashflowLabel}已确认` : `确认本月${cashflowLabel}`}
            onClick={() =>
              props.submit(
                () => (isExpense ? confirmMonthlySpending(props.monthKey) : confirmMonthlyIncome(props.monthKey)),
                { success: `本月${cashflowLabel}已确认` }
              )
            }
          >
            {isMobile ? null : monthConfirmed ? "已确认" : `确认本月${cashflowLabel}`}
          </Button>
          {isExpense ? (
            <Button
              icon={<UploadOutlined />}
              aria-label="导入账单"
              title="导入账单"
              onClick={() => setImportOpen(true)}
            >
              {isMobile ? null : "导入账单"}
            </Button>
          ) : null}
          <Button
            icon={<PlusOutlined />}
            type="primary"
            aria-label={`新增${isExpense ? "支出" : "收入"}`}
            title={`新增${isExpense ? "支出" : "收入"}`}
            onClick={() => {
              setEditing(null);
              setOpen(true);
            }}
          >
            {isMobile ? null : `新增${isExpense ? "支出" : "收入"}`}
          </Button>
        </Space>
      }
    >
      <Space orientation="vertical" size={16} className="page-stack">
        {isMobile && !(isExpense && member) ? (
          <div className="mobile-member-totals">
            {memberTotals.map((item) => (
              <Tag key={item.memberName} color={getMemberColor(item.memberName, props.data.members)}>
                {item.memberName} {formatMoney(item.amount)}
              </Tag>
            ))}
          </div>
        ) : null}
        <Flex gap={12} wrap="wrap" align="center" className="cashflow-view-switcher">
          <Segmented
            value={props.view}
            onChange={(value) => props.onViewChange(value as CashflowTabKey)}
            options={[
              { label: "分类汇总", value: "summary" },
              { label: isExpense ? "消费明细" : "收入明细", value: "details" },
              ...(isExpense ? [{ label: "消费趋势", value: "trend" }] : [])
            ]}
          />
          {!isExpense && mobileDetailFilters}
        </Flex>
        {isExpense && props.view !== "trend" ? (
          <search className="expense-filterbar" aria-label="支出筛选">
            {detailFields ?? memberField}
            {props.view === "summary" ? (
              <Flex align="center" gap={4} className="expense-nature-section-heading">
                <Text strong>支出性质</Text>
                <ExpenseNatureHelp />
              </Flex>
            ) : null}
          </search>
        ) : null}
        {!isExpense && detailFields ? (
          <Flex gap={12} wrap="wrap" align="center" className="cashflow-filters">
            {detailFields}
          </Flex>
        ) : null}
        {props.view === "details" ? (
          <Flex className="cashflow-filter-summary" justify="space-between" align="center" gap={8} wrap="wrap">
            <Text type="secondary">当前筛选 {detailTotal} 笔</Text>
            <Tag color={isExpense ? "red" : "green"}>
              {isExpense ? "总支出" : "总收入"} {formatMoney(detailTotalAmount)}
            </Tag>
          </Flex>
        ) : null}
        {props.view === "details" && detailError ? (
          <Alert type="error" showIcon title="账单明细加载失败" description={detailError} />
        ) : null}
        {props.view === "details" && selectedRecords.length ? (
          <Flex className="cashflow-bulk-actions" gap={8} wrap="wrap" align="center">
            <Text strong>已选 {selectedRecords.length} 笔</Text>
            <Button onClick={() => runBulkUpdate((record) => confirmTransaction(record.id), "所选流水已确认")}>
              批量确认
            </Button>
            <Select
              placeholder="批量修改分类"
              options={categoryOptions}
              style={{ minWidth: 150 }}
              onChange={(nextCategory) =>
                runBulkUpdate(
                  (record) => updateTransaction(record.id, buildCategoryChangeInput(record, nextCategory)),
                  "所选分类已更新"
                )
              }
            />
            <Select
              placeholder="批量修改成员"
              options={props.data.members.map((item) => ({ label: item, value: item }))}
              style={{ minWidth: 140 }}
              onChange={(nextMember) =>
                runBulkUpdate(
                  (record) => updateTransaction(record.id, { ...record, memberName: nextMember }),
                  "所选成员已更新"
                )
              }
            />
            <Button type="text" onClick={() => setSelectedTransactionIds([])}>
              取消选择
            </Button>
          </Flex>
        ) : null}
        {props.view === "trend" && isExpense ? (
          <ExpenseCategoryTrend
            month={props.monthKey}
            rows={props.data.expenseTrend}
            member={member}
            memberField={memberField}
          />
        ) : props.view === "summary" ? (
          <>
            {isExpense ? (
              <div className="expense-nature-grid">
                {cashflow.natureRows.map((row) => (
                  <button
                    type="button"
                    className={`expense-nature-summary is-${row.nature}`}
                    key={row.nature}
                    onClick={() =>
                      props.onViewChange("details", {
                        ...props.filters,
                        category: undefined,
                        expenseNature: row.nature
                      })
                    }
                    aria-label={`查看${expenseNatureLabel(row.nature)}支出明细`}
                  >
                    <Flex justify="space-between" align="center" gap={8}>
                      <Text strong>{expenseNatureLabel(row.nature)}支出</Text>
                      <Tag color={expenseNatureColor(row.nature)}>{row.percent}%</Tag>
                    </Flex>
                    <Text className="expense-nature-amount">{formatMoney(row.amount)}</Text>
                  </button>
                ))}
              </div>
            ) : null}
            {isMobile ? (
              <MobileRecordList empty={cashflow.categoryRows.length === 0}>
                {cashflow.categoryRows.map((row) => (
                  <div className="mobile-record-card" key={row.categoryName}>
                    <Flex justify="space-between" align="center" gap={8}>
                      {renderSummaryCategory(row.categoryName)}
                      <Tag color={isExpense ? "red" : "green"}>{formatMoney(row.amount)}</Tag>
                    </Flex>
                    {isExpense ? renderExpenseNature(categoryNatureByName.get(row.categoryName) ?? "flexible") : null}
                    <Text type="secondary" className="mobile-record-note">
                      {row.note || "—"}
                    </Text>
                    <RatioProgress percent={row.percent} />
                  </div>
                ))}
              </MobileRecordList>
            ) : (
              <Table
                rowKey="categoryName"
                pagination={false}
                dataSource={cashflow.categoryRows}
                columns={[
                  {
                    title: isExpense ? "支出分类" : "收入分类",
                    dataIndex: "categoryName",
                    width: 160,
                    render: (value: string) => renderSummaryCategory(value)
                  },
                  {
                    title: "性质",
                    key: "expenseNature",
                    width: 90,
                    hidden: !isExpense,
                    render: (_: unknown, record) =>
                      renderExpenseNature(categoryNatureByName.get(record.categoryName) ?? "flexible")
                  },
                  {
                    title: "备注",
                    dataIndex: "note",
                    render: (value?: string) => (
                      <span style={{ whiteSpace: "normal", wordBreak: "break-word" }}>{value || "—"}</span>
                    )
                  },
                  {
                    title: "占比",
                    dataIndex: "percent",
                    width: 240,
                    render: (value: number) => <RatioProgress percent={value} />
                  },
                  {
                    title: "金额",
                    dataIndex: "amount",
                    width: 160,
                    align: "right" as const,
                    render: (value: string) => <Tag color={isExpense ? "red" : "green"}>{formatMoney(value)}</Tag>
                  }
                ]}
              />
            )}
          </>
        ) : isMobile ? (
          <Space orientation="vertical" size={12} className="page-stack">
            <MobileRecordList empty={detailTotal === 0}>
              {detailRecords.map((transaction) => {
                const card = buildMobileTransactionCard(transaction);
                return (
                  <div className="mobile-record-card" key={transaction.id}>
                    <Flex justify="space-between" align="center" gap={8}>
                      <Space size={8}>
                        <Checkbox
                          aria-label={`选择${card.date}${card.note ?? "流水"}`}
                          checked={selectedTransactionIds.includes(transaction.id)}
                          onChange={(event) =>
                            setSelectedTransactionIds((current) =>
                              event.target.checked
                                ? [...current, transaction.id]
                                : current.filter((id) => id !== transaction.id)
                            )
                          }
                        />
                        <Text type="secondary">{card.date}</Text>
                      </Space>
                      <Tag color={isExpense ? "red" : "green"}>{formatMoney(card.amount)}</Tag>
                    </Flex>
                    {renderCategorySelect(transaction)}
                    <Flex gap={6} wrap>
                      {renderOwnerTag(card.memberName, props.data.members)}
                      {renderTransactionSource(transaction.source)}
                      {card.pending ? <Tag color="orange">待确认</Tag> : <Tag color="green">已确认</Tag>}
                    </Flex>
                    {card.note ? <Text className="mobile-record-note">{card.note}</Text> : null}
                    <div className="mobile-record-actions">{renderTransactionActions(transaction)}</div>
                  </div>
                );
              })}
            </MobileRecordList>
            {detailTotal > pageSize ? (
              <Pagination
                className="mobile-transaction-pagination"
                simple
                size="small"
                current={detailPageNumber}
                pageSize={pageSize}
                total={detailTotal}
                showSizeChanger={false}
                onChange={setDetailPageNumber}
              />
            ) : null}
          </Space>
        ) : (
          <Table
            rowKey="id"
            tableLayout="fixed"
            loading={detailLoading}
            dataSource={detailRecords}
            columns={columns}
            scroll={{ x: 1110 }}
            rowSelection={{
              selectedRowKeys: selectedTransactionIds,
              preserveSelectedRowKeys: false,
              onChange: (keys) => setSelectedTransactionIds(keys.map(String))
            }}
            pagination={{
              current: detailPageNumber,
              pageSize,
              total: detailTotal,
              showSizeChanger: false,
              onChange: setDetailPageNumber
            }}
            onChange={(_pagination, _filters, sorter, extra) => {
              if (extra.action !== "sort") return;
              const current = Array.isArray(sorter) ? sorter[0] : sorter;
              const field = current?.field;
              const order = current?.order;
              if ((field !== "date" && field !== "amount") || !order) {
                updateFilters({ sortBy: undefined, sortOrder: undefined });
              } else {
                updateFilters({
                  sortBy: field,
                  sortOrder: order === "ascend" ? "asc" : "desc"
                });
              }
              setDetailPageNumber(1);
            }}
          />
        )}
      </Space>
      {open && <TransactionDrawer {...props} editing={editing} onClose={()=>setOpen(false)}/>}
      {isExpense ? (
        <ImportDrawer
          isOwner={props.isOwner}
          data={props.data}
          submit={props.submit}
          open={importOpen}
          onClose={() => setImportOpen(false)}
        />
      ) : null}
    </Card>
  );
}

function ImportDrawer({
  isOwner,
  data,
  submit,
  open,
  onClose
}: {
  data: AppData;
  isOwner?: boolean;
  submit: PageProps["submit"];
  open: boolean;
  onClose: () => void;
}) {
  const [form] = Form.useForm();
  const [history, setHistory] = useState<ImportPreview[]>();
  const [historyError, setHistoryError] = useState(false);
  useEffect(() => {
    let active = true;
    setHistory(undefined);
    setHistoryError(false);
    if (open && isOwner)
      void listImportPreviews()
        .then((rows) => {
          if (active) setHistory(rows);
        })
        .catch(() => {
          if (active) setHistoryError(true);
        });
    return () => {
      active = false;
    };
  }, [open, isOwner]);
  const [parsed, setParsed] = useState<ParsedBill | null>(null);
  const [fileName, setFileName] = useState<string | null>(null);
  useEffect(() => {
    if (open) {
      setParsed(null);
      setFileName(null);
      form.resetFields();
    }
  }, [open, form]);

  const handleFile = (file: File) => {
    void file.arrayBuffer().then(async (buffer) => {
      let bill: ParsedBill;
      if (/\.(xlsx|xls)$/i.test(file.name)) {
        bill = await parseWechatWorkbook(buffer);
      } else {
        let text = new TextDecoder("gb18030").decode(buffer);
        if (!text.includes("记录时间")) {
          text = new TextDecoder("utf-8").decode(buffer);
        }
        bill = parseAlipayBill(text);
      }
      setParsed(bill);
      setFileName(file.name);
    });
    return false;
  };

  const summary = parsed ? summarizeBill(parsed.items) : null;
  const mapped = parsed ? applySavedCategoryMappings(parsed.items, parsed.source, data.categoryMappings) : null;

  return (
    <Drawer title="导入账单" open={open} onClose={onClose} size={460} destroyOnHidden>
      <Form form={form} layout="vertical">
        <Form.Item name="memberName" label="成员" rules={[{ required: true }]}>
          <Select
            placeholder="请选择账单归属成员"
            options={data.members.map((member) => ({ label: member, value: member }))}
          />
        </Form.Item>
        <Form.Item label="账单文件（.csv / .xlsx）">
          <Upload accept=".csv,.xlsx,.xls" beforeUpload={handleFile} maxCount={1} showUploadList={false}>
            <Button icon={<UploadOutlined />}>选择支付宝 CSV 或微信 xlsx</Button>
          </Upload>
          {fileName ? (
            <div style={{ marginTop: 8 }}>
              <Text type="secondary">{fileName}</Text>
            </div>
          ) : null}
        </Form.Item>
      </Form>

      {parsed ? (
        <Alert
          type={parsed.items.length ? "info" : "warning"}
          showIcon
          style={{ marginBottom: 12 }}
          title={`共解析 ${parsed.items.length} 条记录`}
          description={
            summary
              ? `支出 ${summary.expense} · 收入 ${summary.income} · 不计收支 ${summary.transfer}${
                  parsed.skipped ? ` · 跳过 ${parsed.skipped}` : ""
                }`
              : undefined
          }
        />
      ) : (
        <Text type="secondary">
          支持支付宝 CSV 和微信支付 xlsx。支付宝 GBK 编码会自动识别；“不计收支”和微信中性交易记为转账。
        </Text>
      )}

      {mapped?.unmappedCategories.length ? (
        <Alert
          type="warning"
          showIcon
          style={{ marginBottom: 12 }}
          title={`${mapped.unmappedCategories.length} 个账单分类尚未配置映射`}
          description={`将暂存到待分类：${mapped.unmappedCategories.join("、")}`}
        />
      ) : null}

      <Button
        type="primary"
        block
        disabled={!parsed || parsed.items.length === 0}
        style={{ marginTop: 12 }}
        onClick={() => {
          void form
            .validateFields()
            .then((values) =>
              submit(
                () =>
                  importTransactions({
                    memberName: values.memberName,
                    source: parsed?.source ?? "alipay",
                    items: mapped?.items ?? []
                  }),
                {
                  success: (result) =>
                    result.duplicates > 0
                      ? `已导入 ${result.imported} 条，跳过 ${result.duplicates} 条重复记录`
                      : `已导入 ${result.imported} 条记录`,
                  onSuccess: () => {
                    setParsed(null);
                    setFileName(null);
                    onClose();
                  }
                }
              )
            )
            .catch(() => undefined);
        }}
      >
        确认导入
      </Button>
      {historyError && <Alert type="warning" title="批次未加载，请重新打开导入窗口" />}
      {history?.length ? (
        <details style={{ marginTop: 20 }}>
          <summary>最近导入批次与撤销预览</summary>
          {history.map((job) => (
            <Card size="small" key={job.id}>
              <Text strong>
                {job.source === "wechat" ? "微信" : "支付宝"} · {dayjs(job.date).format("YYYY-MM-DD HH:mm")}
              </Text>
              <p>
                涉及月份 {job.months.join("、") || "无"}。可撤销 {job.count} 笔，保留已确认或修改的 {job.protected} 笔。
              </p>
              <Popconfirm
                title={`确认撤销这 ${job.count} 笔流水？`}
                description="相关月份需要重新核对，已修改的流水会保留。"
                onConfirm={() => submit(() => undoImport(job), { success: "导入批次已撤销", onSuccess: onClose })}
              >
                <Button disabled={!job.count} danger>
                  撤销未改动的流水
                </Button>
              </Popconfirm>
            </Card>
          ))}
        </details>
      ) : null}
    </Drawer>
  );
}

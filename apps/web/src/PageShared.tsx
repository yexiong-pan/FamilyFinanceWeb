import {
  CrownOutlined,
  GiftOutlined,
  HeartOutlined,
  HomeOutlined,
  ManOutlined,
  SkinOutlined,
  SmileOutlined,
  StarOutlined,
  TeamOutlined,
  UserOutlined,
  WomanOutlined
} from "@ant-design/icons";
import type { Account, FinanceTransaction, Liability, MortgageCashflow } from "@family-finance/shared";
import { formatMoney } from "@family-finance/shared";
import { Button, Empty, Popconfirm, Space, Tag, Typography } from "antd";
import dayjs from "dayjs";
import { type ReactNode } from "react";
import { type AppData, type Category } from "./api/client";
import { getAccountTypeMeta } from "./accountTypes";

const { Title, Text } = Typography;
export interface PageProps {
  isOwner?: boolean;
  data: AppData;
  monthKey: string;
  currentMemberName?: string;
  reload: () => Promise<void>;
  submit: <T>(
    run: () => Promise<T>,
    options: { success: string | ((result: T) => string); onSuccess?: (result: T) => void }
  ) => Promise<void>;
}

export function MobileRecordList({ empty, children }: { empty: boolean; children: ReactNode }) {
  return empty ? <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} /> : <div className="mobile-record-list">{children}</div>;
}

export function MobileField({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="mobile-record-field">
      <Text type="secondary">{label}</Text>
      <Text>{value}</Text>
    </div>
  );
}

export function formatDateTime(value?: string) {
  return value ? dayjs(value).format("YYYY-MM-DD HH:mm") : "—";
}

export const memberIcons: { key: string; label: string; node: ReactNode }[] = [
  { key: "user", label: "用户", node: <UserOutlined /> },
  { key: "man", label: "男士", node: <ManOutlined /> },
  { key: "woman", label: "女士", node: <WomanOutlined /> },
  { key: "home", label: "家", node: <HomeOutlined /> },
  { key: "team", label: "家庭", node: <TeamOutlined /> },
  { key: "smile", label: "笑脸", node: <SmileOutlined /> },
  { key: "heart", label: "爱心", node: <HeartOutlined /> },
  { key: "crown", label: "皇冠", node: <CrownOutlined /> },
  { key: "star", label: "星星", node: <StarOutlined /> },
  { key: "gift", label: "礼物", node: <GiftOutlined /> },
  { key: "skin", label: "衣服", node: <SkinOutlined /> }
];

export const memberIconOptions = memberIcons.map((item) => ({
  value: item.key,
  label: (
    <Space size={8}>
      {item.node}
      <span>{item.label}</span>
    </Space>
  )
}));

export function renderMemberIcon(icon?: string): ReactNode {
  return memberIcons.find((item) => item.key === icon)?.node ?? <UserOutlined />;
}

export function MemberSubcards({
  rows,
  iconByName,
  side
}: {
  rows: { name: string; amount: string }[];
  iconByName: Map<string, string | undefined>;
  side?: boolean;
}) {
  if (!rows.length) {
    return <Text type="secondary">本月暂无</Text>;
  }
  return (
    <div className={side ? "member-subcards member-subcards--side" : "member-subcards"}>
      {rows.map((row) => (
        <div className="member-subcard" key={row.name}>
          <span className="member-subcard-name">
            {renderMemberIcon(iconByName.get(row.name))}
            <span>{row.name}</span>
          </span>
          <span className="member-subcard-value">{formatMoney(row.amount)}</span>
        </div>
      ))}
    </div>
  );
}

export function RowActions({
  onEdit,
  onDelete,
  deleteLabel = "删除"
}: {
  onEdit: () => void;
  onDelete: () => void;
  deleteLabel?: string;
}) {
  return (
    <Space size={4}>
      <Button type="link" size="small" onClick={onEdit}>
        编辑
      </Button>
      <Popconfirm
        title={`确认${deleteLabel}？`}
        description={
          deleteLabel === "归档"
            ? "保留历史记录，停用登录、邀请和健康提醒。可在设置中恢复。"
            : `${deleteLabel}后将从列表中移除。`
        }
        okText={deleteLabel}
        okButtonProps={{ danger: true }}
        cancelText="取消"
        onConfirm={onDelete}
      >
        <Button type="link" size="small" danger>
          {deleteLabel}
        </Button>
      </Popconfirm>
    </Space>
  );
}

export const liabilityTypeLabels: Record<Liability["type"], string> = {
  mortgage: "房贷",
  carLoan: "车贷",
  consumerInstallment: "消费分期",
  creditCard: "信用卡",
  privateLoan: "私人借款",
  other: "其他"
};

export const liabilityStatusLabels: Record<Liability["status"], string> = {
  active: "进行中",
  paidOff: "已结清",
  closed: "已关闭"
};

export const liabilityTypeOptions = (Object.keys(liabilityTypeLabels) as Liability["type"][]).map((value) => ({
  label: liabilityTypeLabels[value],
  value
}));

export const liabilityStatusOptions = (Object.keys(liabilityStatusLabels) as Liability["status"][]).map((value) => ({
  label: liabilityStatusLabels[value],
  value
}));

export const liabilityRepaymentScheduleLabels = {
  monthly: "固定月还",
  flexible: "非固定还款"
} satisfies Record<Liability["repaymentSchedule"], string>;

export const liabilityRepaymentScheduleOptions = (
  Object.keys(liabilityRepaymentScheduleLabels) as Liability["repaymentSchedule"][]
).map((value) => ({ label: liabilityRepaymentScheduleLabels[value], value }));

export function renderLiabilityType(type: Liability["type"]) {
  return <Tag color="volcano">{liabilityTypeLabels[type]}</Tag>;
}

export function renderLiabilityRepaymentSchedule(schedule: Liability["repaymentSchedule"]) {
  return <Tag color={schedule === "monthly" ? "blue" : "default"}>{liabilityRepaymentScheduleLabels[schedule]}</Tag>;
}

export function mortgageCashflowSummary(cashflow: MortgageCashflow): string {
  const status = cashflow.status === "confirmed" ? "实际" : "预计";
  return `${status}公积金 ${formatMoney(cashflow.providentFundOffset)} · 银行卡 ${formatMoney(cashflow.selfFundAmount)}`;
}

export function renderLiabilityStatus(status: Liability["status"]) {
  const color = status === "active" ? "blue" : status === "paidOff" ? "green" : "default";
  return <Tag color={color}>{liabilityStatusLabels[status]}</Tag>;
}

export function toSelectOption(category: Category) {
  return { label: category.name, value: category.name };
}

export function renderTransactionKind(kind: FinanceTransaction["kind"]) {
  const map = {
    expense: ["支出", "red"],
    income: ["收入", "green"],
    transfer: ["转账", "blue"],
    adjustment: ["调整", "gold"]
  } as const;
  const [label, color] = map[kind];
  return <Tag color={color}>{label}</Tag>;
}

export function renderAccountType(type: Account["type"]) {
  const { label, color } = getAccountTypeMeta(type);
  return <Tag color={color}>{label}</Tag>;
}

export const memberColors = [
  "magenta",
  "purple",
  "cyan",
  "orange",
  "green",
  "blue",
  "gold",
  "lime",
  "geekblue",
  "volcano"
];
export function getMemberColor(name: string, members: string[]): string {
  const index = members.indexOf(name);
  return index >= 0 ? memberColors[index % memberColors.length]! : "default";
}

export function renderOwnerTag(ownerName: string, members: string[]) {
  return <Tag color={getMemberColor(ownerName, members)}>{ownerName}</Tag>;
}

export function renderCategoryTag(categoryName: string) {
  const colors = ["blue", "cyan", "geekblue", "green", "gold", "magenta", "orange", "purple", "volcano"];
  const index = [...categoryName].reduce((sum, char) => sum + (char.codePointAt(0) ?? 0), 0) % colors.length;
  return <Tag color={colors[index]}>{categoryName}</Tag>;
}

export function renderTransactionSource(source?: FinanceTransaction["source"]) {
  const meta = {
    manual: { label: "手工录入", color: "default" },
    alipay: { label: "支付宝", color: "blue" },
    wechat: { label: "微信", color: "green" }
  } as const;
  const item = source ? meta[source] : undefined;
  return item ? <Tag color={item.color}>{item.label}</Tag> : <Tag>未标记</Tag>;
}

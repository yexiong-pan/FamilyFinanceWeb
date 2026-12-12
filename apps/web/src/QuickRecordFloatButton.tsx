import {
  AppstoreOutlined,
  CalendarOutlined,
  ShoppingCartOutlined,
  RiseOutlined,
  ExperimentOutlined,
  FireOutlined,
  LineChartOutlined,
  MedicineBoxOutlined,
  MoreOutlined,
  PlusOutlined,
  ScheduleOutlined,
  TrophyOutlined,
  UserOutlined
} from "@ant-design/icons";
import { Button, Drawer, Grid } from "antd";
import { useState, type ReactNode } from "react";
import type { QuickHealthKind } from "./CalendarPage";
import type { HealthTabKey } from "./navigation";

type QuickRecordAction = QuickHealthKind | "expense" | "income" | "schedule" | "more";

interface QuickRecordItem {
  key: QuickRecordAction;
  label: string;
  icon: ReactNode;
}

export const quickRecordItems: QuickRecordItem[] = [
  { key: "expense", label: "支出", icon: <ShoppingCartOutlined /> },
  { key: "income", label: "收入", icon: <RiseOutlined /> },
  { key: "schedule", label: "日程", icon: <CalendarOutlined /> },
  { key: "glucose", label: "血糖", icon: <ExperimentOutlined /> },
  { key: "body", label: "体重", icon: <UserOutlined /> },
  { key: "exercise", label: "运动", icon: <FireOutlined /> },
  { key: "strength", label: "力量", icon: <TrophyOutlined /> },
  { key: "medication", label: "用药", icon: <MedicineBoxOutlined /> },
  { key: "more", label: "更多", icon: <MoreOutlined /> }
];

interface QuickRecordFloatButtonProps {
  onCashflow: (kind: "income" | "expense") => void;
  onSelect: (kind: QuickHealthKind) => void;
  onOpenSchedule: () => void;
  onOpenHealth: (tab: HealthTabKey) => void;
}

export function QuickRecordFloatButton({
  onCashflow,
  onSelect,
  onOpenSchedule,
  onOpenHealth
}: QuickRecordFloatButtonProps) {
  const screens = Grid.useBreakpoint();
  const [open, setOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);

  const selectMoreItem = (tab: HealthTabKey) => {
    setMoreOpen(false);
    onOpenHealth(tab);
  };

  return (
    <>
      <Button
        className="record-pill"
        shape="round"
        type="primary"
        icon={<PlusOutlined />}
        onClick={() => setOpen(true)}
      >
        记一笔
      </Button>
      <Drawer
        title="记一笔"
        placement={screens.md ? "right" : "bottom"}
        open={open}
        size={screens.md ? 380 : "min(460px,80dvh)"}
        onClose={() => setOpen(false)}
      >
        <div className="record-grid">
          {quickRecordItems.map(({ key, label, icon }) => (
            <button
              key={key}
              onClick={() => {
                setOpen(false);
                if (key === "income" || key === "expense") onCashflow(key);
                else if (key === "more") setMoreOpen(true);
                else if (key === "schedule") onOpenSchedule();
                else onSelect(key);
              }}
            >
              {icon}
              {label}
            </button>
          ))}
        </div>
      </Drawer>
      <Drawer
        className="quick-record-more-drawer"
        open={moreOpen}
        size={screens.md ? 420 : "100%"}
        title="更多健康功能"
        onClose={() => setMoreOpen(false)}
      >
        <div className="quick-record-more-actions">
          <Button block icon={<ScheduleOutlined />} onClick={() => selectMoreItem("medication")}>
            复诊安排与药品库存
          </Button>
          <Button block icon={<LineChartOutlined />} onClick={() => selectMoreItem("glucose")}>
            HbA1c 与血糖趋势
          </Button>
          <Button block icon={<UserOutlined />} onClick={() => selectMoreItem("body")}>
            身体与运动记录
          </Button>
          <Button block icon={<AppstoreOutlined />} onClick={() => selectMoreItem("overview")}>
            健康管理概览
          </Button>
        </div>
      </Drawer>
    </>
  );
}

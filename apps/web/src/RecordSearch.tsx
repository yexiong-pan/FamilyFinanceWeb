import { RightOutlined, SearchOutlined } from "@ant-design/icons";
import { type CalendarDayEntryType, formatMoney } from "@family-finance/shared";
import { Alert, Button, DatePicker, Empty, Input, Modal, Spin } from "antd";
import dayjs from "dayjs";
import { useEffect, useMemo, useState } from "react";
import { getSearchRecords } from "./api/client";

type Records = Awaited<ReturnType<typeof getSearchRecords>>;
const labels: Record<CalendarDayEntryType, string> = {
  income: "收入",
  expense: "支出",
  schedule: "日程",
  anniversary: "纪念日",
  liability: "还款",
  exercise: "运动",
  weight: "体重",
  glucose: "血糖",
  followup: "复诊",
  medication: "用药"
};
export function indexRecords({ transactions, days }: Records) {
  const cash = transactions.flatMap((item) => {
    if (item.kind !== "expense" && item.kind !== "income") return [];
    return [
      {
        id: "t" + item.id,
        date: item.date.slice(0, 10),
        title: [labels[item.kind], item.categoryName, formatMoney(item.amount)].join(" · "),
        description: [item.memberName, item.note].filter(Boolean).join(" · ")
      }
    ];
  });
  const events = days.flatMap((day) =>
    day.entries
      .filter((e) => e.type !== "income" && e.type !== "expense")
      .map((e) => ({
        id: day.date + e.id,
        date: day.date,
        title: [labels[e.type], e.event?.title ?? e.label, e.value, e.amount ? formatMoney(e.amount) : undefined]
          .filter(Boolean)
          .join(" · "),
        description: [e.memberName, e.event?.startTime, e.event?.location, e.detail].filter(Boolean).join(" · ")
      }))
  );
  return [...cash, ...events].sort((a, b) => b.date.localeCompare(a.date));
}
export function SearchTrigger({ open }: { open(): void }) {
  return (
    <button className="search-trigger" onClick={open}>
      <SearchOutlined />
      搜索账单、日程和记录
    </button>
  );
}
export default function RecordSearch({
  monthKey,
  onClose,
  onSelect
}: {
  monthKey: string;
  onClose: () => void;
  onSelect: (date: string) => void;
}) {
  const [month, setMonth] = useState(monthKey);
  const [q, setQ] = useState("");
  const [records, setRecords] = useState<ReturnType<typeof indexRecords>>();
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  const [limit, setLimit] = useState(30);
  useEffect(() => {
    let active = true;
    setFailed(false);
    getSearchRecords(month)
      .then((data) => {
        if (active) setRecords(indexRecords(data));
      })
      .catch(() => {
        if (active) setFailed(true);
      });
    return () => {
      active = false;
    };
  }, [month, retry]);
  const matches = useMemo(() => {
    const tokens = q.trim().toLowerCase().split(/\s+/);
    return records?.filter((row) =>
      tokens.every((term) =>
        [row.title, row.description, row.date]
          .join(" ")
          .toLowerCase()
          .replaceAll(",", "")
          .includes(term.replaceAll(",", ""))
      )
    );
  }, [records, q]);
  return (
    <Modal title="搜索账单、日程和记录" open onCancel={onClose} footer={null} className="record-search">
      <div className="search-filters">
        <Input
          autoFocus
          prefix={<SearchOutlined />}
          allowClear
          placeholder="分类、成员、备注或金额"
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setLimit(30);
          }}
        />
        <DatePicker
          picker="month"
          aria-label="搜索月份"
          format="YYYY年M月"
          inputReadOnly
          allowClear={false}
          value={dayjs(month + "-01")}
          onChange={(v) => {
            if (v && v.format("YYYY-MM") !== month) {
              setRecords(undefined);
              setMonth(v.format("YYYY-MM"));
              setLimit(30);
            }
          }}
        />
      </div>
      <div className="sheet-list search-items" aria-live="polite">
        {failed ? (
          <Alert
            title="搜索数据未加载"
            type="error"
            action={<Button onClick={() => setRetry((v) => v + 1)}>重试</Button>}
          />
        ) : !matches ? (
          <Spin />
        ) : matches.length ? (
          matches.slice(0, limit).map((item) => (
            <button key={item.id} onClick={() => onSelect(item.date)}>
              <span>
                {item.title}
                <small>
                  {item.date}　{item.description}
                </small>
              </span>
              <RightOutlined />
            </button>
          ))
        ) : (
          <Empty description="这个月没有匹配的记录" image={Empty.PRESENTED_IMAGE_SIMPLE} />
        )}
        {matches && matches.length > limit ? (
          <Button block onClick={() => setLimit(limit + 30)}>
            查看更多
          </Button>
        ) : null}
      </div>
    </Modal>
  );
}

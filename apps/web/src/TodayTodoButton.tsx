import {
  CalendarOutlined,
  BellOutlined,
  CreditCardOutlined,
  MedicineBoxOutlined,
  RightOutlined,
  ScheduleOutlined
} from "@ant-design/icons";

import { Button, Empty, Popover, Spin, Typography } from "antd";
import dayjs from "dayjs";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { getTodayTodos } from "./api/client";
import { buildTodayTodos, todayTodoCount, type TodayTodoKind } from "./data/today-todos";

const { Text } = Typography;

export function useTodayTodos(refreshKey: number) {
  const [loading, setLoading] = useState(true);
  const [day, setDay] = useState<Awaited<ReturnType<typeof getTodayTodos>>>();
  const [failed, setFailed] = useState(false);
  const sequence = useRef(0);
  const today = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Shanghai" }).format(new Date());
  const load = useCallback(async () => {
    const id = ++sequence.current;
    setFailed(false);
    setLoading(true);
    try {
      const data = await getTodayTodos();
      if (id === sequence.current) setDay(data);
    } catch {
      if (id === sequence.current) {
        setDay(undefined);
        setFailed(true);
      }
    } finally {
      if (id === sequence.current) setLoading(false);
    }
  }, [today]);

  useEffect(() => {
    void load();
  }, [load, refreshKey]);

  const todos = useMemo(() => buildTodayTodos(day), [day]);
  return { today, day, todos, loading, failed, load };
}

export function TodayTodoButton({
  state,
  onOpenCalendar
}: {
  state: ReturnType<typeof useTodayTodos>;
  onOpenCalendar(): void;
}) {
  const [open, setOpen] = useState(false);
  const { today, todos, failed, loading, load } = state;
  const count = todayTodoCount(todos);
  const content = (
    <div className="today-todo-popover">
      <div className="today-todo-heading">
        <div>
          <strong>今日待办</strong>
          <div>
            <Text type="secondary">
              {dayjs(today).format("M月D日")} 周{"日一二三四五六"[dayjs(today).day()]}
            </Text>
          </div>
        </div>
        <span className={`today-todo-summary-count ${count ? "has-items" : ""}`}>
          {failed ? "未加载" : count + " 项"}
        </span>
      </div>
      <Spin spinning={loading} size="small">
        {failed ? (
          <Button onClick={() => void load()}>待办未加载，点击重试</Button>
        ) : todos.length ? (
          <div className="today-todo-list">
            {todos.map((todo) => (
              <div className="today-todo-item" key={todo.id}>
                <span className={`today-todo-item-icon is-${todo.kind}`} aria-hidden="true">
                  {todayTodoIcon(todo.kind)}
                </span>
                <div className="today-todo-item-copy">
                  <strong>{todo.title}</strong>
                  <Text type="secondary">{todo.detail}</Text>
                </div>
                {todo.count > 1 ? <span className="today-todo-item-count">×{todo.count}</span> : null}
              </div>
            ))}
          </div>
        ) : loading ? (
          <div className="today-todo-loading-space" />
        ) : (
          <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="今日无待办" />
        )}
      </Spin>
      <Button
        type="text"
        block
        className="today-todo-calendar-link"
        onClick={() => {
          setOpen(false);
          onOpenCalendar();
        }}
      >
        查看今日日历 <RightOutlined />
      </Button>
    </div>
  );

  return (
    <Popover
      content={content}
      trigger="click"
      placement="bottomRight"
      open={open}
      onOpenChange={(nextOpen) => {
        setOpen(nextOpen);
        if (nextOpen) void load();
      }}
    >
      <Button
        className={`today-todo-trigger ${count ? "has-items" : "is-empty"}`}
        icon={<BellOutlined />}
        aria-label={failed ? "今日待办未加载" : `今日待办，${count}项`}
      >
        {(count > 0 || failed) && <span className="today-todo-count">{failed ? "!" : count}</span>}
      </Button>
    </Popover>
  );
}

export function todayTodoIcon(kind: TodayTodoKind): ReactNode {
  if (kind === "liability") return <CreditCardOutlined />;
  if (kind === "medication") return <MedicineBoxOutlined />;
  if (kind === "followup") return <ScheduleOutlined />;
  return <CalendarOutlined />;
}

import type { FinanceTransaction } from "@family-finance/shared";
import { Alert, Button, DatePicker, Drawer, Form, Grid, Input, InputNumber, Select, Spin } from "antd";
import { useState, useEffect } from "react";
import dayjs from "dayjs";
import { createTransaction, updateTransaction, getEntryOptions, type AppData } from "./api/client";
import { type PageProps, toSelectOption } from "./PageShared";
type EditorProps = Pick<PageProps, "monthKey" | "currentMemberName" | "submit"> & {
  kind: "expense" | "income";
  editing?: FinanceTransaction | null;
  onClose: () => void;
  data: Pick<AppData, "accounts" | "categories" | "members">;
};
export function QuickTransactionDrawer({ members, ...props }: Omit<EditorProps, "data"> & { members: string[] }) {
  const [options, setOptions] = useState<Awaited<ReturnType<typeof getEntryOptions>>>();
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let active = true;
    setFailed(false);
    getEntryOptions(props.monthKey)
      .then((result) => {
        if (active) setOptions(result);
      })
      .catch(() => {
        if (active) setFailed(true);
      });
    return () => {
      active = false;
    };
  }, [props.monthKey, retry]);
  if (!options)
    return (
      <Drawer open onClose={props.onClose} title="记一笔">
        {failed ? (
          <Alert
            type="error"
            title="账户和分类未加载"
            action={<Button onClick={() => setRetry((v) => v + 1)}>重试</Button>}
          />
        ) : (
          <Spin />
        )}
      </Drawer>
    );
  return <TransactionDrawer {...props} data={{ ...options, members }} />;
}
export default function TransactionDrawer({
  data,
  editing,
  kind,
  monthKey,
  currentMemberName,
  onClose,
  submit
}: EditorProps) {
  const [form] = Form.useForm();
  const [saving, setSaving] = useState(false);
  const mobile = Grid.useBreakpoint().md === false;
  const initialDate = dayjs().format("YYYY-MM") === monthKey ? dayjs() : dayjs(monthKey + "-01");
  return (
    <Drawer
      title={(editing ? "编辑" : "新增") + (kind === "expense" ? "支出" : "收入")}
      open
      onClose={onClose}
      placement={mobile ? "bottom" : "right"}
      size={mobile ? "92dvh" : 440}
    >
      <Form
        form={form}
        layout="vertical"
        disabled={saving}
        initialValues={
          editing
            ? { ...editing, date: dayjs(editing.date), amount: Number(editing.amount) }
            : { date: initialDate, memberName: currentMemberName }
        }
        onFinish={async (values) => {
          if (saving) return;
          const payload = {
            date: values.date.format("YYYY-MM-DD"),
            kind,
            categoryName: values.categoryName,
            accountId: values.accountId,
            memberName: values.memberName,
            amount: String(values.amount),
            note: values.note
          };
          setSaving(true);
          try {
            await submit(() => (editing ? updateTransaction(editing.id, payload) : createTransaction(payload)), {
              success: editing ? "流水已更新" : "流水已新增",
              onSuccess: onClose
            });
          } finally {
            setSaving(false);
          }
        }}
      >
        <TransactionFormFields data={data} kind={kind} onSubmit={() => form.submit()} />
      </Form>
    </Drawer>
  );
}
function TransactionFormFields({
  data,
  kind,
  onSubmit
}: {
  data: EditorProps["data"];
  kind: "expense" | "income";
  onSubmit: () => void;
}) {
  return (
    <>
      <Form.Item name="date" label="日期" rules={[{ required: true }]}>
        <DatePicker inputReadOnly className="full-width" />
      </Form.Item>
      <Form.Item name="categoryName" label="分类" rules={[{ required: true }]}>
        <Select options={data.categories.filter((category) => category.kind === kind).map(toSelectOption)} />
      </Form.Item>
      <Form.Item name="accountId" label="账户（可选）">
        <Select
          allowClear
          placeholder="不关联账户"
          options={data.accounts.map((account) => ({ label: account.name, value: account.id }))}
        />
      </Form.Item>
      <Form.Item name="memberName" label="成员" rules={[{ required: true }]}>
        <Select options={data.members.map((member) => ({ label: member, value: member }))} />
      </Form.Item>
      <Form.Item name="amount" label="金额" rules={[{ required: true }]}>
        <InputNumber min={0} precision={2} className="full-width" />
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

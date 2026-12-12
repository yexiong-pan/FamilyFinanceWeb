import { RecurringCashflows } from "./RecurringCashflows";
import { PlusOutlined } from "@ant-design/icons";
import type { AccountTypeOption, FamilyMemberInfo } from "@family-finance/shared";
import {
  Button,
  Card,
  Col,
  Drawer,
  Flex,
  Form,
  Grid,
  Input,
  Row,
  Segmented,
  Select,
  Space,
  Table,
  Tabs,
  Tag,
  Typography
} from "antd";
import Modal from "antd/es/modal";
import { useEffect, useState } from "react";
import {
  type Category,
  type CategoryMapping,
  createAuthInvitation,
  createAccountType,
  createCategory,
  createCategoryMapping,
  createMember,
  deleteAccountType,
  deleteCategory,
  deleteCategoryMapping,
  deleteMember,
  restoreMember,
  updateAccountType,
  updateCategory,
  updateCategoryMapping,
  updateMember
} from "./api/client";
import { ExpenseNatureHelp, expenseNatureOptions, renderExpenseNature } from "./expenseNature";

import {
  PageProps,
  MobileRecordList,
  memberIconOptions,
  renderMemberIcon,
  RowActions,
  renderCategoryTag
} from "./PageShared";
const { Title, Text } = Typography;
export default function SettingsPage(props: PageProps) {
  const screens = Grid.useBreakpoint();
  const isMobile = screens.md === false;
  const [categoryKind, setCategoryKind] = useState<"expense" | "income">("expense");
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<Category | null>(null);
  const [form] = Form.useForm();
  const [memberOpen, setMemberOpen] = useState(false);
  const [memberEditing, setMemberEditing] = useState<FamilyMemberInfo | null>(null);
  const [memberForm] = Form.useForm();
  const [accountTypeOpen, setAccountTypeOpen] = useState(false);
  const [accountTypeEditing, setAccountTypeEditing] = useState<AccountTypeOption | null>(null);
  const [accountTypeForm] = Form.useForm();
  const [mappingSource, setMappingSource] = useState<"alipay" | "wechat">("alipay");
  const [mappingOpen, setMappingOpen] = useState(false);
  const [mappingEditing, setMappingEditing] = useState<CategoryMapping | null>(null);
  const [mappingForm] = Form.useForm();
  const [categorySearch, setCategorySearch] = useState("");
  const [mappingSearch, setMappingSearch] = useState("");
  const [settingsSection, setSettingsSection] = useState<"basic" | "mappings" | "recurring">("basic");
  const mappingKind = Form.useWatch<"expense" | "income">("kind", mappingForm) ?? "expense";
  const visibleCategories = props.data.categories.filter(
    (category) =>
      category.kind === categoryKind &&
      (!categorySearch ||
        `${category.name} ${category.note ?? ""}`.toLowerCase().includes(categorySearch.toLowerCase()))
  );
  const visibleMappings = props.data.categoryMappings.filter(
    (mapping) =>
      mapping.source === mappingSource &&
      (!mappingSearch ||
        `${mapping.sourceCategory} ${mapping.targetCategoryName}`.toLowerCase().includes(mappingSearch.toLowerCase()))
  );
  const inviteMember = (member: FamilyMemberInfo) =>
    props.submit(() => createAuthInvitation(member.id), {
      success: "邀请码已生成",
      onSuccess: (invitation) =>
        Modal.info({
          title: `邀请 ${member.name} 登录`,
          content: <Text copyable>{invitation.code}</Text>
        })
    });
  useEffect(() => {
    if (!open) return;
    form.setFieldsValue(
      editing
        ? {
            name: editing.name,
            kind: editing.kind,
            note: editing.note,
            expenseNature: editing.expenseNature
          }
        : {
            name: undefined,
            kind: categoryKind,
            note: undefined,
            expenseNature: categoryKind === "expense" ? "flexible" : undefined
          }
    );
  }, [open, editing, form, categoryKind]);
  useEffect(() => {
    if (!memberOpen) return;
    memberForm.setFieldsValue({
      name: memberEditing ? memberEditing.name : undefined,
      icon: memberEditing?.icon ?? "user"
    });
  }, [memberOpen, memberEditing, memberForm]);
  useEffect(() => {
    if (!accountTypeOpen) return;
    accountTypeForm.setFieldsValue({
      name: accountTypeEditing ? accountTypeEditing.name : undefined
    });
  }, [accountTypeOpen, accountTypeEditing, accountTypeForm]);
  useEffect(() => {
    if (!mappingOpen) return;
    mappingForm.setFieldsValue(
      mappingEditing
        ? {
            source: mappingEditing.source,
            kind: mappingEditing.kind,
            sourceCategory: mappingEditing.sourceCategory,
            targetCategoryId: mappingEditing.targetCategoryId
          }
        : { source: mappingSource, kind: "expense", sourceCategory: undefined, targetCategoryId: undefined }
    );
  }, [mappingOpen, mappingEditing, mappingForm, mappingSource]);
  return (
    <Row gutter={[16, 16]}>
      <Col xs={24}>
        <Tabs
          activeKey={settingsSection}
          tabBarGutter={isMobile ? 20 : undefined}
          onChange={(key) => setSettingsSection(key as "basic" | "mappings" | "recurring")}
          items={[
            { key: "basic", label: isMobile ? "基础设置" : "成员、账户类型与分类" },
            { key: "mappings", label: isMobile ? "分类映射" : "账单分类映射" },
            { key: "recurring", label: "周期性收支" }
          ]}
        />
      </Col>
      {settingsSection === "basic" ? (
        <>
          <Col xs={24} lg={10}>
            <Space orientation="vertical" size={16} style={{ width: "100%" }}>
              {props.isOwner && (
                <Card
                  title="家庭成员"
                  extra={
                    <Button
                      icon={<PlusOutlined />}
                      type="primary"
                      onClick={() => {
                        setMemberEditing(null);
                        setMemberOpen(true);
                      }}
                    >
                      新增成员
                    </Button>
                  }
                >
                  {isMobile ? (
                    <MobileRecordList empty={props.data.familyMembers.length === 0}>
                      {props.data.familyMembers.map((member) => (
                        <div className="mobile-record-card" key={member.id}>
                          <Flex justify="space-between" align="center" gap={8}>
                            <Space size={6}>
                              {renderMemberIcon(member.icon)}
                              <Text strong>{member.name}</Text>
                            </Space>
                            <Space size={4}>
                              {!member.userId ? (
                                <Button type="link" size="small" onClick={() => void inviteMember(member)}>
                                  邀请登录
                                </Button>
                              ) : (
                                <Tag color="green">已登录</Tag>
                              )}
                              <RowActions
                                onEdit={() => {
                                  setMemberEditing(member);
                                  setMemberOpen(true);
                                }}
                                deleteLabel="归档"
                                onDelete={() => props.submit(() => deleteMember(member.id), { success: "成员已归档" })}
                              />
                            </Space>
                          </Flex>
                        </div>
                      ))}
                    </MobileRecordList>
                  ) : (
                    <Table<FamilyMemberInfo>
                      rowKey="id"
                      size="middle"
                      pagination={false}
                      scroll={{ x: 280 }}
                      dataSource={props.data.familyMembers}
                      columns={[
                        {
                          title: "成员",
                          dataIndex: "name",
                          width: 160,
                          render: (value: string, record) => (
                            <Space size={6}>
                              {renderMemberIcon(record.icon)}
                              <span>{value}</span>
                            </Space>
                          )
                        },
                        {
                          title: "登录",
                          width: 100,
                          render: (_, record) =>
                            record.userId ? (
                              <Tag color="green">已登录</Tag>
                            ) : (
                              <Button type="link" size="small" onClick={() => void inviteMember(record)}>
                                邀请登录
                              </Button>
                            )
                        },
                        {
                          title: "操作",
                          key: "actions",
                          width: 120,
                          render: (_, record) => (
                            <RowActions
                              onEdit={() => {
                                setMemberEditing(record);
                                setMemberOpen(true);
                              }}
                              deleteLabel="归档"
                              onDelete={() => props.submit(() => deleteMember(record.id), { success: "成员已归档" })}
                            />
                          )
                        }
                      ]}
                    />
                  )}
                  {props.data.archivedMembers?.map((member) => (
                    <Flex key={member.id} justify="space-between" align="center">
                      <Text type="secondary">{member.name} · 已归档</Text>
                      <Button
                        type="link"
                        onClick={() => props.submit(() => restoreMember(member.id), { success: "已恢复成员" })}
                      >
                        恢复
                      </Button>
                    </Flex>
                  ))}
                </Card>
              )}
              <Card
                title="资产账户类型"
                extra={
                  <Button
                    icon={<PlusOutlined />}
                    type="primary"
                    onClick={() => {
                      setAccountTypeEditing(null);
                      setAccountTypeOpen(true);
                    }}
                  >
                    新增类型
                  </Button>
                }
              >
                {isMobile ? (
                  <MobileRecordList empty={props.data.accountTypes.length === 0}>
                    {props.data.accountTypes.map((accountType) => (
                      <div className="mobile-record-card" key={accountType.id}>
                        <Flex justify="space-between" align="center" gap={8}>
                          <Space size={6}>
                            <Text strong>{accountType.name}</Text>
                            {accountType.isDefault ? <Tag>默认</Tag> : null}
                          </Space>
                          <RowActions
                            onEdit={() => {
                              setAccountTypeEditing(accountType);
                              setAccountTypeOpen(true);
                            }}
                            onDelete={() =>
                              props.submit(() => deleteAccountType(accountType.id), { success: "账户类型已删除" })
                            }
                          />
                        </Flex>
                      </div>
                    ))}
                  </MobileRecordList>
                ) : (
                  <Table<AccountTypeOption>
                    rowKey="id"
                    size="middle"
                    pagination={false}
                    scroll={{ x: 300 }}
                    dataSource={props.data.accountTypes}
                    columns={[
                      {
                        title: "名称",
                        dataIndex: "name",
                        width: 160,
                        render: (value: string, record) => (
                          <Space size={6}>
                            <span>{value}</span>
                            {record.isDefault ? <Tag color="default">默认</Tag> : null}
                          </Space>
                        )
                      },
                      {
                        title: "操作",
                        key: "actions",
                        width: 120,
                        render: (_, record) => (
                          <RowActions
                            onEdit={() => {
                              setAccountTypeEditing(record);
                              setAccountTypeOpen(true);
                            }}
                            onDelete={() =>
                              props.submit(() => deleteAccountType(record.id), { success: "账户类型已删除" })
                            }
                          />
                        )
                      }
                    ]}
                  />
                )}
              </Card>
            </Space>
          </Col>
          <Col xs={24} lg={14}>
            <Card
              title="分类"
              extra={
                <Button
                  icon={<PlusOutlined />}
                  type="primary"
                  onClick={() => {
                    setEditing(null);
                    setOpen(true);
                  }}
                >
                  新增分类
                </Button>
              }
            >
              <Segmented
                block
                style={{ marginBottom: 12 }}
                value={categoryKind}
                onChange={(value) => setCategoryKind(value as "expense" | "income")}
                options={[
                  { label: "支出分类", value: "expense" },
                  { label: "收入分类", value: "income" }
                ]}
              />
              <Input
                allowClear
                value={categorySearch}
                onChange={(event) => setCategorySearch(event.target.value)}
                placeholder="搜索分类名称或备注"
                style={{ marginBottom: 12 }}
              />
              {isMobile ? (
                <MobileRecordList empty={visibleCategories.length === 0}>
                  {visibleCategories.map((category) => (
                    <div className="mobile-record-card" key={category.id}>
                      <Flex justify="space-between" align="center" gap={8}>
                        <Space size={6}>
                          {renderCategoryTag(category.name)}
                          {category.isDefault ? <Tag>默认</Tag> : null}
                        </Space>
                        <RowActions
                          onEdit={() => {
                            setEditing(category);
                            setOpen(true);
                          }}
                          onDelete={() => props.submit(() => deleteCategory(category.id), { success: "分类已停用" })}
                          deleteLabel="停用"
                        />
                      </Flex>
                      {category.expenseNature ? renderExpenseNature(category.expenseNature) : null}
                      <Text type="secondary" className="mobile-record-note">
                        {category.note || "—"}
                      </Text>
                    </div>
                  ))}
                </MobileRecordList>
              ) : (
                <Table<Category>
                  rowKey="id"
                  tableLayout="fixed"
                  size="middle"
                  pagination={false}
                  scroll={{ x: 520 }}
                  dataSource={visibleCategories}
                  columns={[
                    {
                      title: "名称",
                      dataIndex: "name",
                      width: 120,
                      render: (value: string, record) => (
                        <Space size={6}>
                          <span>{value}</span>
                          {record.isDefault ? <Tag color="default">默认</Tag> : null}
                        </Space>
                      )
                    },
                    {
                      title: "性质",
                      dataIndex: "expenseNature",
                      width: 90,
                      render: (value?: Category["expenseNature"]) => (value ? renderExpenseNature(value) : "—")
                    },
                    {
                      title: "备注",
                      dataIndex: "note",
                      width: 290,
                      render: (value?: string) => (
                        <span style={{ whiteSpace: "normal", wordBreak: "break-word" }}>{value || "—"}</span>
                      )
                    },
                    {
                      title: "操作",
                      key: "actions",
                      width: 110,
                      render: (_, record) => (
                        <RowActions
                          onEdit={() => {
                            setEditing(record);
                            setOpen(true);
                          }}
                          onDelete={() => props.submit(() => deleteCategory(record.id), { success: "分类已停用" })}
                          deleteLabel="停用"
                        />
                      )
                    }
                  ]}
                />
              )}
            </Card>
          </Col>
        </>
      ) : null}
      {settingsSection === "recurring" ? (
        <Col xs={24}>
          <RecurringCashflows data={props.data} submit={props.submit} />
        </Col>
      ) : null}
      {settingsSection === "mappings" ? (
        <Col xs={24}>
          <Card
            title="账单分类映射"
            extra={
              <Button
                icon={<PlusOutlined />}
                type="primary"
                onClick={() => {
                  setMappingEditing(null);
                  setMappingOpen(true);
                }}
              >
                新增映射
              </Button>
            }
          >
            <Flex gap={12} wrap="wrap" style={{ marginBottom: 12 }}>
              <Segmented
                value={mappingSource}
                onChange={(value) => setMappingSource(value as "alipay" | "wechat")}
                options={[
                  { label: "支付宝", value: "alipay" },
                  { label: "微信", value: "wechat" }
                ]}
              />
              <Input
                allowClear
                value={mappingSearch}
                onChange={(event) => setMappingSearch(event.target.value)}
                placeholder="搜索账单分类或系统分类"
                style={{ maxWidth: 320 }}
              />
            </Flex>
            {isMobile ? (
              <MobileRecordList empty={visibleMappings.length === 0}>
                {visibleMappings.map((mapping) => (
                  <div className="mobile-record-card" key={mapping.id}>
                    <Flex justify="space-between" align="center" gap={8}>
                      <Space size={6} wrap>
                        <Tag color={mapping.kind === "expense" ? "red" : "green"}>
                          {mapping.kind === "expense" ? "支出" : "收入"}
                        </Tag>
                        <Text strong>{mapping.sourceCategory}</Text>
                      </Space>
                      <RowActions
                        onEdit={() => {
                          setMappingEditing(mapping);
                          setMappingOpen(true);
                        }}
                        onDelete={() =>
                          props.submit(() => deleteCategoryMapping(mapping.id), { success: "映射已删除" })
                        }
                      />
                    </Flex>
                    <Flex align="center" gap={8}>
                      <Text type="secondary">映射至</Text>
                      {renderCategoryTag(mapping.targetCategoryName)}
                    </Flex>
                  </div>
                ))}
              </MobileRecordList>
            ) : (
              <Table<CategoryMapping>
                rowKey="id"
                pagination={false}
                dataSource={visibleMappings}
                columns={[
                  {
                    title: "收支类型",
                    dataIndex: "kind",
                    width: 120,
                    render: (value: CategoryMapping["kind"]) => (
                      <Tag color={value === "expense" ? "red" : "green"}>{value === "expense" ? "支出" : "收入"}</Tag>
                    )
                  },
                  { title: "账单原分类", dataIndex: "sourceCategory" },
                  {
                    title: "系统分类",
                    dataIndex: "targetCategoryName",
                    render: (value: string) => renderCategoryTag(value)
                  },
                  {
                    title: "操作",
                    key: "actions",
                    width: 120,
                    render: (_, record) => (
                      <RowActions
                        onEdit={() => {
                          setMappingEditing(record);
                          setMappingOpen(true);
                        }}
                        onDelete={() => props.submit(() => deleteCategoryMapping(record.id), { success: "映射已删除" })}
                      />
                    )
                  }
                ]}
              />
            )}
          </Card>
        </Col>
      ) : null}
      <Drawer
        title={editing ? "编辑分类" : "新增分类"}
        open={open}
        onClose={() => setOpen(false)}
        size={420}
        destroyOnHidden
      >
        <Form
          form={form}
          layout="vertical"
          initialValues={{ kind: "expense" }}
          onFinish={(values) => {
            const kind = editing?.kind ?? categoryKind;
            const payload = {
              name: values.name,
              kind,
              note: values.note,
              expenseNature: kind === "expense" ? values.expenseNature : undefined
            };
            return props.submit(() => (editing ? updateCategory(editing.id, payload) : createCategory(payload)), {
              success: editing ? "分类已更新" : "分类已新增",
              onSuccess: () => setOpen(false)
            });
          }}
        >
          <Form.Item name="name" label="分类名称" rules={[{ required: true }]}>
            <Input placeholder="如：餐饮、工资" />
          </Form.Item>
          {categoryKind === "expense" || editing?.kind === "expense" ? (
            <Form.Item
              name="expenseNature"
              label={
                <Space size={4}>
                  支出性质
                  <ExpenseNatureHelp />
                </Space>
              }
              rules={[{ required: true }]}
            >
              <Select options={expenseNatureOptions} />
            </Form.Item>
          ) : null}
          <Form.Item name="note" label="备注">
            <Input.TextArea
              autoSize={{ minRows: 3, maxRows: 5 }}
              placeholder={`说明该分类包含哪些${categoryKind === "expense" ? "支出" : "收入"}，方便月度复盘`}
            />
          </Form.Item>
          <Button type="primary" htmlType="button" onClick={() => form.submit()} block>
            保存
          </Button>
        </Form>
      </Drawer>
      <Drawer
        title={mappingEditing ? "编辑分类映射" : "新增分类映射"}
        open={mappingOpen}
        onClose={() => setMappingOpen(false)}
        size={420}
        destroyOnHidden
      >
        <Form
          form={mappingForm}
          layout="vertical"
          onFinish={(values) => {
            const payload = {
              source: values.source as "alipay" | "wechat",
              kind: values.kind as "expense" | "income",
              sourceCategory: values.sourceCategory,
              targetCategoryId: values.targetCategoryId
            };
            return props.submit(
              () =>
                mappingEditing ? updateCategoryMapping(mappingEditing.id, payload) : createCategoryMapping(payload),
              { success: mappingEditing ? "映射已更新" : "映射已新增", onSuccess: () => setMappingOpen(false) }
            );
          }}
        >
          <Form.Item name="source" label="账单来源" rules={[{ required: true }]}>
            <Select
              options={[
                { label: "支付宝", value: "alipay" },
                { label: "微信", value: "wechat" }
              ]}
            />
          </Form.Item>
          <Form.Item name="kind" label="收支类型" rules={[{ required: true }]}>
            <Select
              options={[
                { label: "支出", value: "expense" },
                { label: "收入", value: "income" }
              ]}
            />
          </Form.Item>
          <Form.Item name="sourceCategory" label="账单原分类" rules={[{ required: true }]}>
            <Input placeholder="如：生活日用、商户消费" />
          </Form.Item>
          <Form.Item name="targetCategoryId" label="系统分类" rules={[{ required: true }]}>
            <Select
              showSearch
              options={props.data.categories
                .filter((category) => category.kind === mappingKind)
                .map((category) => ({ label: category.name, value: category.id }))}
            />
          </Form.Item>
          <Button type="primary" htmlType="button" onClick={() => mappingForm.submit()} block>
            保存
          </Button>
        </Form>
      </Drawer>
      <Drawer
        title={memberEditing ? "编辑成员" : "新增成员"}
        open={memberOpen}
        onClose={() => setMemberOpen(false)}
        size={420}
        destroyOnHidden
      >
        <Form
          form={memberForm}
          layout="vertical"
          initialValues={{ icon: "user" }}
          onFinish={(values) => {
            const payload = { name: values.name, icon: values.icon };
            return props.submit(
              () => (memberEditing ? updateMember(memberEditing.id, payload) : createMember(payload)),
              { success: memberEditing ? "成员已更新" : "成员已新增", onSuccess: () => setMemberOpen(false) }
            );
          }}
        >
          <Form.Item name="name" label="成员名称" rules={[{ required: true }]}>
            <Input placeholder="如：雄哥、瑶雯" />
          </Form.Item>
          <Form.Item name="icon" label="图标" rules={[{ required: true }]}>
            <Select options={memberIconOptions} />
          </Form.Item>
          <Button type="primary" htmlType="button" onClick={() => memberForm.submit()} block>
            保存
          </Button>
        </Form>
      </Drawer>
      <Drawer
        title={accountTypeEditing ? "编辑账户类型" : "新增账户类型"}
        open={accountTypeOpen}
        onClose={() => setAccountTypeOpen(false)}
        size={420}
        destroyOnHidden
      >
        <Form
          form={accountTypeForm}
          layout="vertical"
          onFinish={(values) => {
            const payload = { name: values.name };
            return props.submit(
              () =>
                accountTypeEditing ? updateAccountType(accountTypeEditing.id, payload) : createAccountType(payload),
              {
                success: accountTypeEditing ? "账户类型已更新" : "账户类型已新增",
                onSuccess: () => setAccountTypeOpen(false)
              }
            );
          }}
        >
          <Form.Item name="name" label="类型名称" rules={[{ required: true }]}>
            <Input placeholder="如：券商理财" />
          </Form.Item>
          <Button type="primary" htmlType="button" onClick={() => accountTypeForm.submit()} block>
            保存
          </Button>
        </Form>
      </Drawer>
    </Row>
  );
}

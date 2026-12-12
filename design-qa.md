# 家庭生活界面验收 · 2026 年 12 月 12 日

## 截图与环境

本机 Chrome，上海时区，已登录的模拟家庭，2026 年 12 月月报。Browser plugin not available，使用项目 Playwright。测试与预览各用一个临时 PostgreSQL，数据均为合成样本。预览样本与定稿的四个核心金额一致。实际页面的金额、图表和待办均从接口读取。

| 视口 | 设计稿 | 本地实测 | 合并对照，左为定稿 | 细节对照 |
| --- | --- | --- | --- | --- |
| 电脑 1440 × 900 | [1586 × 992](/Users/panyexiong/.codex/generated_images/01a26875-6a4b-70a3-a01c-14aa547c813d/exec-63e1d218-0ca3-49ae-a8ae-378f9b8309af.png) | [1440 × 900](/Users/panyexiong/.codex/visualizations/2026/12/12/01a26875-6a4b-70a3-a01c-14aa547c813d/ui-refactor/demo1440.png) | [整体](/Users/panyexiong/.codex/visualizations/2026/12/12/01a26875-6a4b-70a3-a01c-14aa547c813d/ui-refactor/compare1440.png) | [菜单与月份选择](/Users/panyexiong/.codex/visualizations/2026/12/12/01a26875-6a4b-70a3-a01c-14aa547c813d/ui-refactor/detail1440.png) |
| 手机 390 × 844 | [852 × 1846](/Users/panyexiong/.codex/generated_images/01a26875-6a4b-70a3-a01c-14aa547c813d/exec-ff13d840-4e81-401e-8b7b-4cbb0d5b457d.png) | [390 × 844](/Users/panyexiong/.codex/visualizations/2026/12/12/01a26875-6a4b-70a3-a01c-14aa547c813d/ui-refactor/demo390.png) | [整体](/Users/panyexiong/.codex/visualizations/2026/12/12/01a26875-6a4b-70a3-a01c-14aa547c813d/ui-refactor/compare390.png) | [图表、待办与底栏](/Users/panyexiong/.codex/visualizations/2026/12/12/01a26875-6a4b-70a3-a01c-14aa547c813d/ui-refactor/detail390.png) |

两张定稿各自缩放至对应 CSS 视口后并排比较，实测图使用 deviceScaleFactor 1。未包含设备边框和系统状态栏。

## 对照结果

1. 桌面首轮侧栏和金额偏小，下一段详情过早出现（P2）。改用随宽度变化的侧栏和金额字号，调整标题、列间距和待办行高。复测时 1440 宽下侧栏约 270 像素，收支与趋势图并排，两个任务均在首屏。
2. 手机首轮悬浮按钮会覆盖第三条待办（P1）。独立预留按钮与底栏空间，内容区单独滚动。复测时 390 宽双条待办结束于约 717 像素，记账按钮从 732 像素开始。更多任务可以滚动查看。
3. 跨尺寸检查发现 320 宽日历工具栏和 768 宽房贷页分别超出 40 和 11 像素（P2）。窄屏精简重复图标，平板收紧工具栏。修复后 [跨尺寸结果](/Users/panyexiong/.codex/visualizations/2026/12/12/01a26875-6a4b-70a3-a01c-14aa547c813d/ui-refactor/screens.log) 未发现文档、标题栏或主内容区横向溢出。长表格和筛选栏保留局部横向滚动。
4. 字体沿用系统中文字体和等宽数字，黑灰文字、白底、细分隔线、淡珊瑚色选中项和当月重点柱与定稿一致。风险另有文字提示。五个独立透明图标沿用定稿材质，原有奥利奥头像保留，局部对照未发现明显白边或裁切。
5. 文案与行为对齐。保留原有刷新、余额待核对、预计缺口、年报和月度复盘入口。用眼睛开关隐藏月报金额、柱值与下方明细，该开关仅对月报生效。搜索按月，点击结果打开对应日期的日历详情。体重提醒按授权成员的当天记录状态更新，今日摘要不传体重数值。

## 验证清单

- [x] 月报在 320、390、768、1024、1280 和 1440 像素宽度检查。其他九个视图在 320、390、768、1024 和 1440 宽度检查。该轮未捕获浏览器运行或控制台错误。
- [x] 电脑端收起和展开侧栏。手机端进入财务、我的、健康和设置。两端检查趋势柱切月、年报、待核对支出和搜索跳转。
- [x] 两端通过 [快捷记录](/Users/panyexiong/.codex/visualizations/2026/12/12/01a26875-6a4b-70a3-a01c-14aa547c813d/ui-refactor/actions390.png) 保存一笔 1.25 元合成支出，检查月报与按备注搜索的返回结果，随后删除测试记录。模拟数据加载失败并重试。
- [x] 类型检查、构建、188 项单元测试、8 项浏览器和接口测试、数据库回归与恢复比对通过。

## 后续观察

当前无待修复的 P0 至 P2 项。P3 差异包括系统字体、部分线性图标和保留的桌面刷新按钮。手机为 Chrome 模拟视口，未实测 iOS Safari、真机输入法或读屏。构建仍提示部分图表相关资源块偏大。

final result: passed

---

# 历史记录 · Mobile Calendar Design QA

- Source visual truth: `/Users/panyexiong/.codex/tmp/figma-calendar/mobile-calendar-v2.png`
- Implementation screenshot: `/Users/panyexiong/.codex/tmp/product-design-audit/mobile-calendar/07-mobile-calendar-settled.png`
- Full-view comparison: `/Users/panyexiong/.codex/tmp/product-design-audit/mobile-calendar/08-source-vs-final.png`
- Focused calendar comparison: `/Users/panyexiong/.codex/tmp/product-design-audit/mobile-calendar/09-calendar-focused-comparison.png`
- Viewport: 390 x 844 CSS pixels
- Source: 780 x 1688 pixels at 2x, normalized to 390 x 844
- Implementation: 390 x 844 pixels at 1x
- State: July 2026 month view, all members, all seven content types visible

## Findings

No actionable P0, P1, or P2 differences remain.

- Typography: the implementation keeps the product's Ant Design typography and matches the compact hierarchy of the mock.
- Spacing and layout: all seven weekday columns fit without horizontal scrolling. The grid client and scroll widths are both 340px.
- Colors and tokens: semantic green, red, blue, and amber signal colors follow the existing illustration theme.
- Images and icons: the screen has no raster image requirements. All signals use the existing Ant Design icon set.
- Copy and content: compact values use real local data. Medication uses taken/scheduled, while weight, glucose, finance, exercise, and follow-up retain type-specific numeric summaries.
- Interaction: date selection opens the existing day-detail drawer; display filters update the calendar immediately; the mobile floating controls remain unobstructed.

The source shows an inline selected-day preview. The implementation intentionally retains the existing full-screen mobile drawer because it also owns quick recording and detailed health actions.

## Comparison History

1. Initial implementation used 72px day cells and inherited blue date text.
2. Day cells were reduced to 60px and mobile date text changed to the neutral ink token.
3. Post-fix evidence is recorded in the full-view and focused comparison images above.

## Verification

- Mobile document width: 390px
- Mobile document scroll width: 390px
- Calendar day count: 35
- Date detail tested: July 29 weight entry
- Display filter tested: weight hidden and restored
- Desktop regression: 1440 x 900, no horizontal overflow
- Browser console errors and warnings: none
- Automated tests: 132 passed
- Production frontend build: passed

Focused comparison was required because calendar icons and compact numeric labels are too small to judge reliably in the full-view image.

final result: passed

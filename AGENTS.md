# AGENTS.md

给 AI 编码助手的约束。改动本项目前先读完这份文件，以及 `docs/` 下的需求、技术选型和协议文档。

## 语言与版本约束

- **Go 代码必须能被 Go 1.20.14 编译**。Win7 版本使用这个版本构建，不能用更高版本才有的语法或标准库：
  - 不用 `min` / `max` 内建函数（1.21）、`clear` 内建函数（1.21）。
  - 不用 `for range 10` 这类整数 range（1.22）。
  - 不用 `slices`、`maps`、`cmp` 标准库（1.21），需要时自己写小工具函数。
  - 不用 Go 1.22 的 `net/http` 路由模式（`"GET /api/x/{id}"`），路由在 `internal/api/routes.go` 里手写匹配。
  - 不用 `log/slog`（1.21）。
- `go.mod` 的 `go` 指令固定为 `1.20`，不要加 `toolchain` 行。
- 依赖只允许纯 Go、可交叉编译的库。SQLite 驱动固定为 `modernc.org/sqlite v1.30.2`：v1.31.0 起引入 `runtime.Pinner`，需要 Go 1.21，会在 Go 1.20.14 下编译失败，升级前必须先用 1.20.14 实编验证。

## 前端约束

- 构建目标固定 Chrome 109（Win7 上最高可用版本）。不要使用 Chrome 110+ 才有的 CSS/JS 特性（例如 `field-sizing`、CSS 嵌套的较新行为、`:has()` 之外的新选择器能力需谨慎）。
- 样式用 Tailwind CSS **3.4**，不要升级到 4.x（4.x 要求 Chrome 111+）。
- 依赖清单固定，新增同类库前必须先在 `docs/02-技术选型.md` 写明用途与理由：

  | 用途 | 依赖 | 版本 |
  | --- | --- | --- |
  | 框架 | react / react-dom | 18.3.1 |
  | 构建 | vite + vite-plugin-singlefile | 5.4.3 / 2.0.2 |
  | 样式 | tailwindcss / postcss / autoprefixer | 3.4.10 / 8.4.45 / 10.4.20 |
  | 组件原语 | @radix-ui/react-{dialog,dropdown-menu,select,popover,tooltip,checkbox} | 见 package.json |
  | 样式工具 | class-variance-authority / clsx / tailwind-merge | 0.7.0 / 2.1.1 / 2.5.2 |
  | 拖拽 | @dnd-kit/core / sortable / utilities | 6.1.0 / 8.0.0 / 3.2.2 |
  | 状态 | zustand | 4.5.5 |
  | 图标 | lucide-react | 0.427.0 |
  | 分栏 | react-resizable-panels | 2.1.4 |

- 组件统一用 `src/components/ui/` 下的基础组件，不要直接写一套新的按钮/弹窗样式。
- 主题只通过 CSS 变量（`--primary`、`--radius-lg` 等）修改，由 `src/lib/theme.ts` 写入 `<html>`，不要在组件里硬编码颜色。
- 视觉风格：参考 Kimi 官网的现代轻填充风格——主按钮为高饱和主题蓝（默认 `#1783ff` 派生至白字对比度 ≥ 4.5:1，深色模式同为白字）实心填充，hover 只加薄白叠层，不做位移或厚键帽阴影；次级/描边按钮用 `--fill-f2` 灰泡，侧栏与设置导航选中用 `--nav-active-bg` 中性柔灰气泡（无竖条、无描边）。
- 材质与背景：顶栏、侧栏、大面板岛与浮层通过 `--glass-*` 令牌支持毛玻璃半透明（`colorScheme=aurora` 为琉璃毛玻璃），内容条目保持高不透明度。背景渐变严格双色：主题色 `themeColor` 为主色光斑 `glow A` + 可配置辅色 `bgSecondaryColor`（默认 `#ffffff`，禁止与主色相同）为辅色光斑 `glow B` 与线性渐变 0% 端；`bgPosMap` 的 CSS `angle` 必须指向主色位置 `posA`（0deg 向顶、90deg 向右、180deg 向底、270deg 向左，center 为 318deg），不能写反导致高亮上下颠倒。
- 阴影与聚焦：外框阴影统一引用 `--shadow-xs/sm/md/lg/panel/row/chip/btn` 或 `--composer-shadow`（内部已乘 `--shadow-scale` / `--shadow-alpha` 支持 0–200% 缩放），新组件不要写死阴影长度。文本/Item 编辑/搜索/待编排输入聚焦只走 `--focus-border` + `--focus-halo`（非分层区规则带 `:focus:hover` 提权），不画粗蓝实心环；非输入控件保留键盘 `:focus-visible` 2px `--ring` 环。composer 聚焦由外层承担，内层 textarea 不画第二圈框。
- 分栏把手与间距：左右、上下分隔条本体厚度严格等于 `--pf-gap`（6px），不撑大岛间距；把手固定为居中三个小圆点（`.pf-resize-handle` / `.pf-hresize-handle`），常态、悬停、聚焦、拖动都不画胶囊、底托、描边、白条或阴影，仅圆点变色微放大；Item/输入框高度拖条位于上下两个岛间隔正中。相邻圆角改动描边宽度或内距时必须按 `.agents/skills/nested-radius/SKILL.md` 公式重算，不在组件里手写近似圆角。

## 数据与接口

- **SQLite 是唯一数据源**。Markdown 文件是导出结果，导入时必须走 `internal/store/import.go` 的对齐逻辑，不要另外实现一套合并规则。
- 所有写操作都要经过 store 层，并在同一事务内记录撤销快照（见 `internal/store/undo.go`）。
- 已发送批次中的条目正文不可修改（接口返回 409），只能拖出为新条目。
- 导出写文件必须经过 `internal/exporter`，保留“外部修改检测 + `.bak-时间戳` 备份”的行为。
- 新增接口时同步更新 `internal/api/routes.go`、`web/src/lib/api.ts`，并在 `internal/api/api_test.go` 补一条覆盖。

## 构建与提交

- 统一用根目录 `Makefile`：`make web`、`make build`、`make test`、`make lint`、`make ci`。
- `make build` 用 `go env GOOS/GOARCH` 动态探测本机平台，产物是 `dist/promptforge-<os>-<arch>`（Windows 带 `.exe`）；不要在脚本或文档里写死某个平台。本机自检只需当前平台，不要跑 `make build-all` 的发布矩阵。
- `web/dist/index.html` 是提交进仓库的构建产物，改完前端必须重新 `make web` 并一起提交；CI 会校验它与源码一致。注意 `go:embed` 把 bundle 编译进 exe，浏览器复测前必须重新 `go build` 并重启测试进程，否则会一直看到旧包。
- 不要提交 `web/node_modules`、`dist/`、数据目录、备份文件。

## 验收

- 后端改动：`make test`（含 `go vet`）。
- 前端改动：`cd web && npm run typecheck`，并用 `make build` 后实际打开页面点一遍受影响的流程。
- 协议改动：`internal/mdproto/testdata/` 下的 5 份样例必须全部通过导入 → 导出 → 再导入。

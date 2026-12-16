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
- 视觉风格：中性灰白（深色模式为蓝灰墨色）为底，默认蓝色仅用于主操作、选中态和焦点；状态色用于成功、进行中和警告。使用细腻边框、分层阴影与适度圆角；窗口背景可用低饱和主题色渐变，大面板与浮层可用适度毛玻璃，但内容条目须保持高不透明度。不要紫色渐变、彩色光晕、大面积插画或每个区域都套卡片。

## 数据与接口

- **SQLite 是唯一数据源**。Markdown 文件是导出结果，导入时必须走 `internal/store/import.go` 的对齐逻辑，不要另外实现一套合并规则。
- 所有写操作都要经过 store 层，并在同一事务内记录撤销快照（见 `internal/store/undo.go`）。
- 已发送批次中的条目正文不可修改（接口返回 409），只能拖出为新条目。
- 导出写文件必须经过 `internal/exporter`，保留“外部修改检测 + `.bak-时间戳` 备份”的行为。
- 新增接口时同步更新 `internal/api/routes.go`、`web/src/lib/api.ts`，并在 `internal/api/api_test.go` 补一条覆盖。

## 构建与提交

- 统一用根目录 `Makefile`：`make web`、`make build`、`make test`、`make lint`、`make ci`。
- `make build` 用 `go env GOOS/GOARCH` 动态探测本机平台，产物是 `dist/promptforge-<os>-<arch>`（Windows 带 `.exe`）；不要在脚本或文档里写死某个平台。本机自检只需当前平台，不要跑 `make build-all` 的发布矩阵。
- `web/dist/index.html` 是提交进仓库的构建产物，改完前端必须重新 `make web` 并一起提交；CI 会校验它与源码一致。
- 不要提交 `web/node_modules`、`dist/`、数据目录、备份文件。

## 验收

- 后端改动：`make test`（含 `go vet`）。
- 前端改动：`cd web && npm run typecheck`，并用 `make build` 后实际打开页面点一遍受影响的流程。
- 协议改动：`internal/mdproto/testdata/` 下的 5 份样例必须全部通过导入 → 导出 → 再导入。

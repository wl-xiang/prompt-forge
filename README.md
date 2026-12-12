# PromptForge

简体中文 | [English](README.en.md)

面向 Vibe Coding 的本地提示词归档与批量编排工具。把零散的提示词收进 Thread，按批次编排成一段可以直接粘贴给模型的 Prompt，再用 Markdown 文件长期保存。

单个可执行文件，页面全部内联在程序里，数据存在本机 SQLite，不联网、不需要账号。

![PromptForge 主界面](images/screenshot-main.png)

历史批次视图，支持按 Section 分组、完成度追踪与完成度标记：

![历史批次](images/screenshot-history.png)

深色模式：

![深色模式](images/screenshot-dark.png)

## 功能

- **Thread / Workspace 两级归档**：一个 Thread 对应一个项目或一个阶段，Workspace 用来分组。
- **待编排区**：随手记录条目，回车即保存，支持一次粘贴多段自动拆成多条。
- **批次编排**：把条目拖进批次，按 Section 分组并排序，支持批量标记状态、批量删除。
- **生成 Prompt**：一键把整个批次渲染成 Markdown，复制后标记已发送。
- **状态追踪**：条目状态为待处理 / 进行中 / 已完成，已发送批次显示完成度。
- **返工条目**：从已发送批次把条目拖回待编排区，并记录原因（未实现 / Bug 修复 / 关联功能），与原条目保持关联。
- **提示词优化**：按专业化、精简化、Grill-me、重复需求整合、顺序建议等模式生成优化用 Prompt；把模型返回的内容粘贴回来可对比差异并回填。
- **Markdown 协议**：导入导出使用同一套文档格式，导出文件可以再次导入而不产生重复条目。
- **本地数据**：SQLite 单文件，手动备份与恢复，Thread 删除进回收站保留 30 天。
- **开箱示例**：空库首次启动会写入一个 `Example` Workspace，包含已发送批次、分区、草稿与待编排条目，直接照着用就能理解批次编排。
- **快速新建**：可以在设置中开启新建 Thread 自动命名（`thread_<mmdd_HHMMSS>`），点一下就建好，不再弹命名框。
- **外观**：浅色 / 深色 / 跟随系统，可换主题色与全局圆角。
- **配色方案**：内置 Default、One Dark、GitHub、Nord、VS Code 等多套方案，均适配浅色 / 深色模式。
- **界面语言**：简体中文 / English 一键切换。
- **界面细节**：全局字体大小调节、快捷键统一为 Windows / Linux 风格、重命名默认全选、多选批量拖拽编排。

## 快速开始

到 GitHub Actions 的 Build 工作流运行页下载对应平台的构建产物（Artifacts，每个平台只有可执行文件本身），下载后直接运行（Linux 第一次运行前记得 `chmod +x promptforge`）：

```
promptforge              默认启动，只允许本机访问，自动打开浏览器
promptforge --remote     允许局域网内的其他设备访问（使用随机访问令牌）
promptforge --remote --password 你的密码
                         远程访问使用 Password 登录，也可设置 PROMPTFORGE_PASSWORD
promptforge --no-open    不自动打开浏览器
promptforge --data 目录   指定数据目录（默认与可执行文件同级的 ./data）
promptforge --port 端口  覆盖默认端口（默认 9901）
```

默认地址是 <http://127.0.0.1:9901>。端口被占用时程序直接退出并提示，不会自动换端口。

### Docker 部署

也可以用 Docker 跑（数据持久化在 `promptforge-data` 卷里）：

```
docker compose up -d                    # 默认 8080 端口，无密码（随机访问令牌，见 docker logs）
PROMPTFORGE_PASSWORD=你的密码 docker compose up -d
                                        # 设置访问密码，打开页面输入密码登录
docker compose up -d --build            # 本地构建镜像
```

网络受限时可以给 build 换镜像源（基础镜像已参数化）：

```
docker build -t promptforge \
  --build-arg NODE_IMAGE=docker.m.daocloud.io/library/node:22-alpine \
  --build-arg GO_IMAGE=docker.m.daocloud.io/library/golang:1.20-alpine \
  --build-arg RUNTIME_IMAGE=docker.m.daocloud.io/library/alpine:3.21 .
```

容器内以 `--remote` 模式监听 `0.0.0.0:8080`：设置了 `PROMPTFORGE_PASSWORD` 就走密码登录；没设置则生成随机访问令牌，完整访问地址（含 `?token=…`）在 `docker logs promptforge` 里。

### 数据位置

- 默认：可执行文件同级的 `data/`（Windows 上是 `promptforge.exe` 旁边的 `data\`，Linux 上是可执行文件旁边的 `data/`）。把程序拷到别处，数据也跟着走，不依赖启动时的工作目录。
- 自定义：使用 `--data 目录` 指定其他位置，例如 `--data D:\promptforge-data`。
- 兼容旧版便携布局：如果程序旁边已有 `prompt-forge-data` 文件夹，会继续使用它；新部署建议直接使用默认 `data/` 或显式传入 `--data`。
- 源码开发时 `make dev` 固定使用仓库根目录的 `./data`，避免 `go run` 的临时目录把库带走。

数据库文件是 `promptforge.db`，备份在 `backups/` 目录下。

### 导出位置

- 默认：数据目录下的 `export/`（默认即 `data/export/`），数据库、备份和导出的 Markdown 放在一起，整目录拷走即可迁移。
- 每个 Thread 第一次导出时会记住当时的目录；之后可以在导出对话框里改成别的目录。

## 从源码构建

需要 Go 1.20 以上、Node 18 以上，以及 `make`。

```
make deps        # 安装前端依赖
make web         # 只构建前端单文件产物
make build       # 构建前端 + 本机平台可执行文件（自动探测 GOOS/GOARCH）
make build-all   # 四个发布平台产物（附带 GO_WIN7 时多出一个 Win7 版本）
make test        # Go 测试 + 前端类型检查
make lint        # go vet + 前端类型检查
make ci          # 完整检查，含 web/dist 产物一致性校验
make dev         # Go 服务 9901 + Vite 5173，改前端热更新
make clean       # 删除 dist/ 与开发期临时文件
```

`make build` 不预设平台：它用本机 Go 环境探测 `GOOS`/`GOARCH`，产物命名为 `dist/promptforge-<os>-<arch>`（Windows 带 `.exe`）。Windows 7/10/11、Linux amd64、Linux arm64 等多台开发机上都是同一条命令，不需要改 `Makefile`。下面列出的四平台产物只属于 `make build-all` 和 CI 发布。

Windows 上用 GnuWin32 的 GNU Make（`D:\tools\make\GnuWin32\bin`）即可，同时把 Git for Windows 的 `bin` 目录加进 PATH——Makefile 会自己找到 `sh.exe`，所有配方都经它执行。构建 Win7 版本需要 Go 1.20.14：

```
make build-all GO_WIN7=D:/dev/tool/go1.20.14/go/bin/go
```

前端产物 `web/dist/index.html` 是单文件（脚本、样式、图标全部内联），通过 `go:embed` 打进可执行文件。修改前端后需要重新 `make web` 再编译。

开发时用 `make dev`：Go 服务跑在 9901，Vite 跑在 5173，页面由 Vite 提供并代理接口。

## 平台与浏览器

`make build` 与下表无关，它只产出本机平台那一个文件；下表是 `make build-all` / Actions 的发布矩阵。

| 发布产物 | 系统 | 说明 |
| --- | --- | --- |
| `promptforge-windows-amd64-win7.exe` | Windows 7 及以上 | 用 Go 1.20.14 编译 |
| `promptforge-windows-amd64.exe` | Windows 10 及以上 | 最新稳定版 Go |
| `promptforge-linux-amd64` | Linux x86_64 | |
| `promptforge-linux-arm64` | Linux arm64 | |

Win7 上请使用 Chrome 109 / Edge 109 或其他同等内核的浏览器，不支持 IE。前端构建目标固定为 Chrome 109，其他平台没有功能差异。

## Markdown 协议

导入导出格式见 [docs/04-Markdown文件协议.md](docs/04-Markdown文件协议.md)。要点：

- 导出文件始终包含 Thread 下的全部批次与条目状态，可以反复导入。
- 导入时按批次标题与条目顺序对齐：已有条目更新正文与状态，多出的条目追加，缺少的条目给出提示而不删除。
- 文档开头可以带协议注释，没有时按 `---` 分隔符与目标类型判断。

## 目录结构

```
cmd/promptforge      程序入口、参数与数据目录
internal/mdproto     Markdown 协议解析与生成
internal/store       SQLite 存储、导入、撤销、备份
internal/docbuild    领域模型 ↔ 协议模型转换
internal/exporter    导出落盘与外部修改检测
internal/optimize    优化 Prompt 生成与结果解析
internal/api         HTTP 接口
web/                 前端源码（React + Vite），web/dist 为构建产物
images/              README 截图
scripts/             构建辅助脚本（如 ci 的产物一致性校验）
docs/                需求、技术选型、执行计划、协议文档
```

## 许可

内部工具，未附带开源许可证。

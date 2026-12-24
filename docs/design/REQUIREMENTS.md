> 本文档是项目的原始需求输入底稿（保留当时对话原文，未按后续实现改写其中的方案设想）。最终落地的产品边界、默认值与现行外观规范以 [`../01-需求分析.md`](../01-需求分析.md)、[`../02-技术选型.md`](../02-技术选型.md) 和 [`../../README.md`](../../README.md) 为准；例如首版实际采用 Go 本地服务 + SQLite 方案、内嵌单 HTML，草稿上限默认 4，界面已经过多轮视觉演进。

理解我下面的工具需求，协同设计，然后整理方案

Web一个prompt管理工具，可以是HTML，也可以是其他形式，甚至可以是插件，例如VSCOde 或者DSH插件。像一些todo软件一样，不断添加一个个item，item的内容就是prompt功能，下方有一个Batch框，可以通过拖拽的形式，把上面的ToDo item拖到下面的Batch Prompt里面，可以通过拖拽调整顺序，如果是同一个模块，还可以归到同一个section里面，里面的item自动变成子item，拖拽完毕后，点击“一键生成Prompt”按钮，直接生成带序号、按顺序排序的Prompt。已经发送的prompt会变成一个batch，标记为已发送，过去状态还可以改为已完成开发。发出去的Prompt里，具体的某一个Item还可以被拖出来，也就是表示还没实现，还有bug fix，还有关联功能

支持一键落盘功能，可以把所有Prompt总结为一个Prompt.md

还支持拆分文件，可以根据Batch来拉文件夹；一个文件夹就对应一个Prompt.md，它的名称可以自定义

状态支持：Done、In Progress、Pending

两个方案：

单html 文件双击即用，local storage 临时存储，支持导出md 文件给用户下载，文件用户自行保存到本地归档或者放到git 仓库目录。支持给用户优化单个提示词、单个批次的提示词，自动生成优化提示词的提示词（专业化、精简化需求表述，支持grill-me, 重复需求整合，批次需求自动各个提示词的先后顺序 等）。

用golang 写个prompt manager ，单独维护一个仓库，编译出一个可执行文件，启动后是一个跑在localhost 的web 服务，支持直接把prompt 文件写到同级文件夹，这个可执行文件非常小，可以直接丢到其他有需要用到它的项目仓库里面。
对比一下这两个方案。你需要先优化和完善这两个方案。最后在对比优劣

1的.构建方式：开发多文件，发布单文件

不要手写单文件。开发期用 React + dnd-kit + shadcn/ui 正常拆组件，发布用 esbuild/vite 把 JS、CSS、图标全部内联成一个 prompt-manager.html （无 CDN、无网络依赖）。这样既保住单文件双击即用的体验，又不让 AI 在"一个几千行的 html"里改代码。

---

总的来说

1. 后端用Go开发
2. 前端用组件化开发
3. 最后embed成一个单HTML文件，交给Go后端做转发
4. 使用SQLite，跑在localhost的9901端口

---

一些基本的概念：workspace -> thread -> batch -> section -> item

Workspace是最大的概念，也可以理解为顶层文件夹。可以有一个默认的公共Workspace，也可以自定义新建一个以项目名命名的Workspace，来分隔不同的Thread

这里thread的含义就是：它就是一个Markdown文档, 里面包含很多个节，或者说code block,每一个co-broker内的提示词都已经整理好了，是准备单次发给AI执行的任务提示词.这个thread里面会包含多个task prompt，也就是我要开发一个功能，或者连续开发多个功能；在一个AI对话里面，先后给AI发送的任务提示词.

Batch的概念就是一个Cobrok里面的内容。我可能会分多个任务进一个Batch里面，这个Batch就作为一个消息批次发送给AI，批量执行任务。也不能说叫批量吧，叫一口气完成多个功能的开发

每一个需求或者功能就叫一个item；一个batch里面可以包含多个item

Section或者叫Group，是有一些Item归属于同一个功能大类，例如登录功能或者文本编辑功能。这些功能下有很多小的细分需求，我可能会把它们归到同一个Group或者Section，然后在这个Group下面枚举一、二、三、四的子需求，让AI逐个去完成,分group的原因是，我想让AI知道这些小需求属于同一个模块，可以一并完成

---

# PromptForge

> Forge your prompts, batch by batch.

PromptForge 是一款面向 Vibe Coding 工作流的提示词归档与批量编排工具。
你可以将零散需求按 Section 分组整理，按 Batch 批量投喂给 AI，
让提示词管理从零散的复制粘贴，变成有序的锻造流水线。

## ✨ 特性

- 📦 **Section 分组**：将逻辑相关的提示词归入同一分组，结构清晰
- 🚀 **Batch 批量执行**：整批发送、整批回收，适配多轮协作节奏
- 📝 **纯文本归档**：基于 Markdown 导入导出，易于版本管理
- 🔄 **状态追踪**：pending / in progress / done 全生命周期管理
- 🧩 **AI 优化**：内置提示词精简、专业化、结构化优化能力

## 🚧 工作流

1. 枚举需求，逐条录入 Item
2. 按逻辑归类到不同 Section
3. 组装 Batch，批量发送至 AI
4. 回收结果，标记完成状态
5. 归档沉淀，形成可复用知识库

---

我希望这个项目编译出来能是Windows的EXE，也可以是Linux的可执行程序, 尽量不要使用CGO. Windows的话，我建议你分成两版去做：一个是支持Win7的，一个是直接抛弃Win7，只支持Win10以上。这样Go lang不会被锁版本。Win7的话，可以单独适配一个1.20.14的版本

这个项目也需要添加GitHub Action，包括编译产出目标可执行程序的artifacts

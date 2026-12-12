package store

import (
	"database/sql"
	"fmt"
	"time"
)

// ExampleWorkspaceName is the demo workspace created on a fresh database.
const ExampleWorkspaceName = "Example"

// exampleSeededKey remembers that the demo content was written once, so
// deleting the Example workspace does not bring it back on the next start.
const exampleSeededKey = "exampleSeeded"

// SeedExampleData fills a brand new database with one demo workspace. It
// explains the batch / section / inbox workflow on first run and gives
// developers realistic rows to work with. It returns true when data was
// written, false when the database already had content or was seeded before.
func (s *Store) SeedExampleData() (bool, error) {
	var threads int
	if err := s.db.QueryRow("SELECT COUNT(*) FROM threads").Scan(&threads); err != nil {
		return false, err
	}
	if threads > 0 {
		return false, nil
	}
	var marker string
	err := s.db.QueryRow("SELECT value FROM settings WHERE key=?", exampleSeededKey).Scan(&marker)
	if err != nil && !isNoRows(err) {
		return false, err
	}
	if marker == "1" {
		return false, nil
	}

	tx, err := s.db.Begin()
	if err != nil {
		return false, err
	}
	defer tx.Rollback()

	now := time.Now()
	sd := &seeder{tx: tx}
	sd.example(now)
	if sd.err != nil {
		return false, sd.err
	}
	if err := tx.Commit(); err != nil {
		return false, err
	}
	return true, nil
}

// seeder inserts the demo rows inside one transaction. Every method is a
// no-op once an earlier statement failed, so the example reads linearly.
type seeder struct {
	tx  *sql.Tx
	err error
}

func (sd *seeder) exec(query string, args ...interface{}) {
	if sd.err != nil {
		return
	}
	if _, err := sd.tx.Exec(query, args...); err != nil {
		sd.err = fmt.Errorf("seed example: %w", err)
	}
}

func (sd *seeder) workspace(name string, order int, at time.Time) string {
	id := NewID("w_")
	sd.exec(`INSERT INTO workspaces(id, name, sort_order, is_default, created_at) VALUES(?, ?, ?, 0, ?)`,
		id, name, order, at.Format(timeLayout))
	return id
}

func (sd *seeder) thread(workspaceID, title, note string, order int, created, updated time.Time) string {
	id := NewID("t_")
	sd.exec(`INSERT INTO threads(id, workspace_id, title, note, archived, export_dir, export_file, auto_export, deleted_at, sort_order, created_at, updated_at)
		VALUES(?, ?, ?, ?, 0, '', '', 0, NULL, ?, ?, ?)`,
		id, workspaceID, title, note, order, created.Format(timeLayout), updated.Format(timeLayout))
	return id
}

func (sd *seeder) batch(threadID, title, status, intro string, order int, at time.Time) string {
	id := NewID("b_")
	sentAt := ""
	if status == "sent" {
		sentAt = at.Format(sentLayout)
	}
	sd.exec(`INSERT INTO batches(id, thread_id, title, status, sent_at, intro, sort_order) VALUES(?, ?, ?, ?, ?, ?, ?)`,
		id, threadID, title, status, sentAt, intro, order)
	return id
}

func (sd *seeder) section(batchID, title string, order int) string {
	id := NewID("s_")
	sd.exec(`INSERT INTO sections(id, batch_id, title, sort_order) VALUES(?, ?, ?, ?)`, id, batchID, title, order)
	return id
}

func (sd *seeder) item(threadID, batchID, sectionID, body, progress string, order int, at time.Time) string {
	id := NewID("i_")
	batch := sql.NullString{String: batchID, Valid: batchID != ""}
	section := sql.NullString{String: sectionID, Valid: sectionID != ""}
	sd.exec(`INSERT INTO items(id, thread_id, batch_id, section_id, sort_order, body, progress,
		origin_item_id, origin_batch_id, origin_index, pull_reason, created_at, updated_at)
		VALUES(?, ?, ?, ?, ?, ?, ?, '', '', 0, '', ?, ?)`,
		id, threadID, batch, section, order, body, progress, at.Format(timeLayout), at.Format(timeLayout))
	return id
}

// pulledItem copies a sent item back into the inbox with its origin link.
func (sd *seeder) pulledItem(threadID, body string, order int, at time.Time, originItemID, originBatchID string, originIndex int) string {
	id := NewID("i_")
	sd.exec(`INSERT INTO items(id, thread_id, batch_id, section_id, sort_order, body, progress,
		origin_item_id, origin_batch_id, origin_index, pull_reason, created_at, updated_at)
		VALUES(?, ?, NULL, NULL, ?, ?, 'pending', ?, ?, ?, 'bugfix', ?, ?)`,
		id, threadID, order, body, originItemID, originBatchID, originIndex, at.Format(timeLayout), at.Format(timeLayout))
	return id
}

// example writes the demo workspace: one workspace, two threads, a couple of
// sent batches with sections, one draft batch and a few inbox items.
func (sd *seeder) example(now time.Time) {
	ws := sd.workspace(ExampleWorkspaceName, 1, now.Add(-72*time.Hour))

	sd.loginThread(ws, now)
	sd.docsThread(ws, now)

	sd.exec(`INSERT INTO settings(key, value) VALUES(?, '1') ON CONFLICT(key) DO UPDATE SET value='1'`, exampleSeededKey)
}

func (sd *seeder) loginThread(workspaceID string, now time.Time) {
	created := now.Add(-72 * time.Hour)
	updated := now.Add(-2 * time.Hour)
	t := sd.thread(workspaceID, "示例 · 登录页改版",
		"演示一个 Thread 如何按阶段拆成多个批次：已发送的批次进历史，未发送的留在草稿区。", 0, created, updated)

	first := sd.batch(t, "batch_"+created.Add(20*time.Hour).Format("01-02_15:04"), "sent",
		"第一轮登录页改版：先定表单结构和校验反馈。", 0, created.Add(20*time.Hour))
	form := sd.section(first, "表单交互", 0)
	sd.item(t, first, form, "登录页沿用现有的邮箱 + 密码表单，不要新增注册入口。表单校验沿用现有 schema，错误信息必须走统一的映射表，禁止在组件里硬编码文案。", "done", 0, created.Add(20*time.Hour))
	sd.item(t, first, form, "邮箱格式错误时在输入框下方显示行内提示，不要用浏览器原生 alert。文案统一走 errors.ts 的映射表：\n\n    const messages = {\n      429: '尝试次数过多，请一分钟后再试',\n      401: '邮箱或密码不正确',\n    }\n\n提示出现 4s 后自动消失，鼠标悬停时暂停倒计时。", "done", 1, created.Add(20*time.Hour))
	sd.item(t, first, "", "提交按钮在请求中显示加载态并禁用，避免重复提交。请求失败后按钮恢复可用，已填写的内容一律保留，不做清空。", "done", 0, created.Add(20*time.Hour))
	skeleton := sd.item(t, first, "", "首屏加载用骨架屏，不要整页转圈。骨架屏块数与真实布局一一对应，避免加载完成后再跳动一次。", "done", 1, created.Add(20*time.Hour))

	second := sd.batch(t, "batch_"+now.Add(-26*time.Hour).Format("01-02_15:04"), "sent",
		"第二轮补齐异常态：网络、密码错误的提示要克制，别泄露账号是否存在。", 1, now.Add(-26*time.Hour))
	failure := sd.section(second, "异常态", 0)
	sd.item(t, second, failure, "网络超时提示「网络不稳定，请重试」，并保留用户已经填好的内容。重试点击后复用同一个进行中的 Promise，避免叠加请求：\n\n    const pending = login(params).finally(() => { pending = null })\n\n连续失败 3 次后，在提示下方追加「检查网络或稍后再试」的引导文案。", "pending", 0, now.Add(-26*time.Hour))
	sd.item(t, second, failure, "登录成功后跳转路径由 next 参数决定，默认回到工作台。注意 next 只允许站内路径：必须以 / 开头并拒绝 // 与外链，防止开放重定向。", "in_progress", 1, now.Add(-26*time.Hour))
	sd.item(t, second, "", "登录接口错误响应统一降级为 401 / 429 两类文案，禁止把后端原始报错直接透给用户；日志侧保留完整错误便于排查。", "done", 2, now.Add(-26*time.Hour))

	draft := sd.batch(t, "batch_"+now.Add(-2*time.Hour).Format("01-02_15:04"), "draft", "", 2, now.Add(-2*time.Hour))
	polish := sd.section(draft, "第二轮微调", 0)
	sd.item(t, draft, polish, "移动端把「记住我」放到登录按钮下方，避免和主操作抢位置。结构参考现有设置页的表单栅格：\n\n    <label>\n      <input type=\"checkbox\" />\n      <span>记住我</span>\n    </label>\n\n间距沿用 spacing-2，选中态用 primary 色，勾选状态存 localStorage。", "pending", 0, now.Add(-2*time.Hour))
	sd.item(t, draft, "", "补充说明：第三方登录本轮不做，不要出现在界面上。OAuth 相关依赖也从 package.json 一并移除，避免留下死代码。", "pending", 0, now.Add(-2*time.Hour))

	sd.pulledItem(t, "首屏骨架屏在慢网下会闪一下，请至少显示 300ms 再淡出。目前淡出是纯 CSS 过渡：\n\n    .skeleton { transition: opacity 200ms; }\n\n改成「最少显示 300ms」的定时器方案，淡出动画时长保持 200ms 不变。", 0, now.Add(-90*time.Minute), skeleton, first, 4)
	sd.item(t, "", "", "密码可见性切换按钮补上 aria-label，读屏时能听出「显示密码」；切换时 aria-pressed 与图标状态同步更新。", "pending", 1, now.Add(-80*time.Minute))
	sd.item(t, "", "", "「忘记密码」链接先留空，等重置流程确定后再接。占位用 <a href=\"#\"> 并加 aria-disabled，避免误触。", "pending", 2, now.Add(-70*time.Minute))
}

func (sd *seeder) docsThread(workspaceID string, now time.Time) {
	created := now.Add(-40 * time.Hour)
	t := sd.thread(workspaceID, "示例 · 文档站信息架构",
		"演示同一条提示词记录里，草稿批次和待编排条目可以并存。", 1, created, now.Add(-5*time.Hour))

	draft := sd.batch(t, "batch_"+now.Add(-30*time.Hour).Format("01-02_15:04"), "draft",
		"先把导航层级和首页任务定下来，再拆具体页面。", 0, now.Add(-30*time.Hour))
	home := sd.section(draft, "首页", 0)
	sd.item(t, draft, home, "首页首屏只保留一个主行动：接入指南。次级行动（API 参考、更新日志）折叠进「更多」下拉，首屏不许出现三个以上按钮。", "pending", 0, now.Add(-30*time.Hour))
	sd.item(t, draft, home, "左侧导航按「开始使用 / 核心概念 / API 参考」三层，最多展开两级。折叠状态存 localStorage，刷新后恢复：\n\n    localStorage.setItem('docs.nav', JSON.stringify(openIds))\n\n空数组时默认展开第一层。", "in_progress", 1, now.Add(-30*time.Hour))
	sd.item(t, draft, home, "页面标题统一用 h1 且每页只有一个；锚点 id 与英文标题的 slug 保持一致，方便外链直达。", "pending", 2, now.Add(-29*time.Hour))

	sd.item(t, "", "", "把「常见问题」从二级目录提到导航底部的固定入口。", "pending", 0, now.Add(-8*time.Hour))
	sd.item(t, "", "", "术语表需要中英对照，首次出现的术语加 tooltip，悬停展示英文全称与一句话解释。", "pending", 1, now.Add(-6*time.Hour))
	sd.item(t, "", "", "搜索框支持 Ctrl + K 唤起，弹出层内用方向键与回车选择结果，Esc 关闭并把焦点还给触发按钮。", "pending", 2, now.Add(-5*time.Hour))
	sd.item(t, "", "", "文档站部署走 CI，PR 预览构建要缓存依赖目录：\n\n    cache:\n      paths:\n        - web/node_modules\n\n主分支合入后自动发布，预览链接 7 天过期。", "pending", 3, now.Add(-4*time.Hour))
}

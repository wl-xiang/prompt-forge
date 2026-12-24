package store

// Workspace is the top level container.
type Workspace struct {
	ID        string `json:"id"`
	Name      string `json:"name"`
	SortOrder int    `json:"sortOrder"`
	IsDefault bool   `json:"isDefault"`
	CreatedAt string `json:"createdAt"`
}

// Thread is one document: a sequence of batches plus an inbox.
type Thread struct {
	ID          string `json:"id"`
	WorkspaceID string `json:"workspaceId"`
	Title       string `json:"title"`
	Note        string `json:"note"`
	Archived    bool   `json:"archived"`
	ExportDir   string `json:"exportDir"`
	ExportFile  string `json:"exportFile"`
	AutoExport  bool   `json:"autoExport"`
	DeletedAt   string `json:"deletedAt,omitempty"`
	CreatedAt   string `json:"createdAt"`
	UpdatedAt   string `json:"updatedAt"`
	SortOrder   int    `json:"sortOrder"`
}

// Batch is one message sent (or about to be sent) to the AI.
type Batch struct {
	ID        string `json:"id"`
	ThreadID  string `json:"threadId"`
	Title     string `json:"title"`
	Status    string `json:"status"`
	SentAt    string `json:"sentAt,omitempty"`
	Intro     string `json:"intro"`
	SortOrder int    `json:"sortOrder"`
}

// Section groups items inside a batch.
type Section struct {
	ID        string `json:"id"`
	BatchID   string `json:"batchId"`
	Title     string `json:"title"`
	SortOrder int    `json:"sortOrder"`
}

// Item is one requirement line.
type Item struct {
	ID            string `json:"id"`
	ThreadID      string `json:"threadId"`
	BatchID       string `json:"batchId,omitempty"`
	SectionID     string `json:"sectionId,omitempty"`
	SortOrder     int    `json:"sortOrder"`
	Body          string `json:"body"`
	Progress      string `json:"progress"`
	OriginItemID  string `json:"originItemId,omitempty"`
	OriginBatchID string `json:"originBatchId,omitempty"`
	OriginIndex   int    `json:"originIndex,omitempty"`
	PullReason    string `json:"pullReason,omitempty"`
	CreatedAt     string `json:"createdAt"`
	UpdatedAt     string `json:"updatedAt"`
}

// SearchHit is one item plus the context needed to jump to it and to label
// the result list (which thread / batch it lives in).
type SearchHit struct {
	Item
	ThreadTitle   string `json:"threadTitle"`
	WorkspaceID   string `json:"workspaceId"`
	WorkspaceName string `json:"workspaceName"`
	BatchTitle    string `json:"batchTitle,omitempty"`
	BatchStatus   string `json:"batchStatus,omitempty"`
}

// Progress summarises how many items of a batch are done.
type Progress struct {
	Total int `json:"total"`
	Done  int `json:"done"`
}

// ThreadSummary is what the sidebar needs for one thread.
type ThreadSummary struct {
	Thread
	Progress    Progress `json:"progress"`
	SentBatches int      `json:"sentBatches"`
}

// WorkspaceSummary groups threads for the sidebar.
type WorkspaceSummary struct {
	Workspace
	Threads []ThreadSummary `json:"threads"`
}

// SectionDetail is a section with its items.
type SectionDetail struct {
	Section
	Items []Item `json:"items"`
}

// BatchDetail is a batch with sections and ungrouped items.
type BatchDetail struct {
	Batch
	Sections []SectionDetail `json:"sections"`
	Items    []Item          `json:"items"`
	Progress Progress        `json:"progress"`
}

// ThreadDetail is everything needed to render one thread.
type ThreadDetail struct {
	Thread     Thread        `json:"thread"`
	Inbox      []Item        `json:"inbox"`
	Batches    []BatchDetail `json:"batches"`
	DraftCount int           `json:"draftCount"`
	DraftLimit int           `json:"draftLimit"`
	UndoDepth  int           `json:"undoDepth"`
}

// TrashEntry is a soft deleted thread.
type TrashEntry struct {
	Thread
	WorkspaceName string `json:"workspaceName"`
	DaysLeft      int    `json:"daysLeft"`
	ItemCount     int    `json:"itemCount"`
}

// Settings holds the global options stored in the data directory.
type Settings struct {
	ThemeMode  string `json:"themeMode"`
	ThemeColor string `json:"themeColor"`
	// ColorScheme 选用整套配色变量方案，取值由 validColorSchemes 约束，
	// 前端 theme.ts 据此覆盖基础调色板。
	ColorScheme string `json:"colorScheme"`
	// BgGradient 是背景渐变浓度（0-100，0 为纯底色无渐变），始终使用 ThemeColor 生成。
	BgGradient int `json:"bgGradient"`
	// BgGradientSpread 是背景渐变扩散程度（0-100，数值越大颜色铺开范围越广）。
	BgGradientSpread int `json:"bgGradientSpread"`
	// BgGradientPosition 是背景渐变主高亮位置（9 个九宫格锚点之一）。
	BgGradientPosition string `json:"bgGradientPosition"`
	// BgSecondaryColor 是背景渐变的辅色（主色始终取 ThemeColor，辅色不能与主色相同）。
	BgSecondaryColor string `json:"bgSecondaryColor"`
	// ShadowScale 是全局组件外框阴影大小百分比（0-200，0 为关闭外框投影）。
	ShadowScale     int     `json:"shadowScale"`
	Radius          int     `json:"radius"`
	DraftLimit      int     `json:"draftLimit"`
	SidebarWidth    int     `json:"sidebarWidth"`
	SplitRatio      float64 `json:"splitRatio"`
	LastWorkspaceID string  `json:"lastWorkspaceId"`
	LastThreadID    string  `json:"lastThreadId"`
	// AutoNameThread creates new threads directly with thread_<mmdd_HHMM>
	// instead of asking for a title first.
	AutoNameThread bool `json:"autoNameThread"`
	// NameFormat controls auto naming for new threads/batches:
	// "increment" → thread_1 / batch_1（重名自增），"timestamp" → thread_1213_143005 / batch_12-13_14:30。
	NameFormat string `json:"nameFormat"`
	// UiScale 是界面字体缩放百分比（90/100/110/125），前端以 root zoom 应用。
	UiScale int `json:"uiScale"`
	// Language 是界面语言："zh"（简体中文）或 "en"（English）。
	Language string `json:"language"`
	// PaneOrder 是 Batch 编辑栏与待编排区的左右位置："batch-left" 或 "inbox-left"。
	PaneOrder string `json:"paneOrder"`
	// ShowThreadAddButton 控制侧边栏每个 Workspace 底部是否显示“新建 Thread”按钮；
	// 关闭后统一从侧边栏顶部或 Workspace 菜单新建。
	ShowThreadAddButton bool `json:"showThreadAddButton"`
}

// DefaultSettings returns the settings used on a fresh install.
func DefaultSettings() Settings {
	return Settings{
		ThemeMode:           "system",
		ThemeColor:          "#1783ff",
		ColorScheme:         "default",
		BgGradient:          40,
		BgGradientSpread:    60,
		BgGradientPosition:  "top-left",
		BgSecondaryColor:    "#ffffff",
		ShadowScale:         100,
		Radius:              12,
		DraftLimit:          4,
		SidebarWidth:        280,
		SplitRatio:          0.42,
		AutoNameThread:      true,
		NameFormat:          "increment",
		UiScale:             100,
		Language:            "zh",
		PaneOrder:           "batch-left",
		ShowThreadAddButton: true,
	}
}

// Backup describes one database snapshot.
type Backup struct {
	Name    string `json:"name"`
	Size    int64  `json:"size"`
	Created string `json:"created"`
}

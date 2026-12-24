export type ThemeMode = 'system' | 'light' | 'dark'
export type BgGradientPosition =
  | 'top-left'
  | 'top-center'
  | 'top-right'
  | 'middle-left'
  | 'center'
  | 'middle-right'
  | 'bottom-left'
  | 'bottom-center'
  | 'bottom-right'
export type Progress = 'pending' | 'in_progress' | 'done' | ''
export type BatchStatus = 'draft' | 'sent'

export interface Settings {
  themeMode: ThemeMode
  themeColor: string
  /** 配色方案 id，与 theme.ts 的 schemePresets 对应。 */
  colorScheme: string
  /** 背景渐变浓度（0-100，0 为纯底色）。 */
  bgGradient: number
  /** 背景渐变扩散程度（0-100）。 */
  bgGradientSpread: number
  /** 背景渐变主高亮位置。 */
  bgGradientPosition: BgGradientPosition
  /** 背景渐变辅色（默认白色，不能与主题色相同）。 */
  bgSecondaryColor: string
  /** 全局外框阴影大小百分比（0-200，0 为关闭外框投影）。 */
  shadowScale: number
  radius: number
  draftLimit: number
  sidebarWidth: number
  splitRatio: number
  lastWorkspaceId: string
  lastThreadId: string
  autoNameThread: boolean
  /** Thread/Batch 自动命名格式：自增序号或时间戳。 */
  nameFormat: 'increment' | 'timestamp'
  /** 界面字体缩放百分比（90/100/110/125）。 */
  uiScale: number
  /** 界面语言：简体中文或 English。 */
  language: 'zh' | 'en'
  /** Batch 编辑栏与待编排区的左右位置。 */
  paneOrder: 'batch-left' | 'inbox-left'
  /** 侧边栏每个 Workspace 底部是否显示“新建 Thread”按钮。 */
  showThreadAddButton: boolean
}

export interface ProgressCount {
  total: number
  done: number
}

export interface Thread {
  id: string
  workspaceId: string
  title: string
  note: string
  archived: boolean
  exportDir: string
  exportFile: string
  autoExport: boolean
  deletedAt?: string
  createdAt: string
  updatedAt: string
  sortOrder: number
}

export interface ThreadSummary extends Thread {
  progress: ProgressCount
  sentBatches: number
}

export interface Workspace {
  id: string
  name: string
  sortOrder: number
  isDefault: boolean
  createdAt: string
}

export interface WorkspaceSummary extends Workspace {
  threads: ThreadSummary[]
}

export interface Item {
  id: string
  threadId: string
  batchId?: string
  sectionId?: string
  sortOrder: number
  body: string
  progress: Progress
  originItemId?: string
  originBatchId?: string
  originIndex?: number
  pullReason?: string
  createdAt: string
  updatedAt: string
}

export interface SearchHit extends Item {
  threadTitle: string
  workspaceId: string
  workspaceName: string
  batchTitle?: string
  batchStatus?: BatchStatus
}

export interface Section {
  id: string
  batchId: string
  title: string
  sortOrder: number
}

export interface SectionDetail extends Section {
  items: Item[]
}

export interface Batch {
  id: string
  threadId: string
  title: string
  status: BatchStatus
  sentAt?: string
  intro: string
  sortOrder: number
}

export interface BatchDetail extends Batch {
  sections: SectionDetail[]
  items: Item[]
  progress: ProgressCount
}

export interface ThreadDetail {
  thread: Thread
  inbox: Item[]
  batches: BatchDetail[]
  draftCount: number
  draftLimit: number
  undoDepth: number
}

export interface ModeInfo {
  id: string
  label: string
  hint: string
}

export interface AppState {
  workspaces: WorkspaceSummary[]
  settings: Settings
  version: string
  dataDir: string
  defaultExportDir: string
  trashCount: number
  modes: ModeInfo[]
  passwordAuth?: boolean
}

export interface SyncInfo {
  written: boolean
  path?: string
  message?: string
}

export interface TrashEntry extends Thread {
  workspaceName: string
  daysLeft: number
  itemCount: number
}

export interface Backup {
  name: string
  size: number
  created: string
}

export interface PreviewBatch {
  title: string
  status: BatchStatus
  sections: number
  items: number
}

export interface PreviewThread {
  title: string
  batches: PreviewBatch[]
  items: number
  sections: number
}

export interface PreviewResponse {
  ok: boolean
  type: 'thread' | 'batch'
  version: number
  error?: string
  line?: number
  warnings: { line: number; message: string }[]
  threads: PreviewThread[]
}

export interface ImportResult {
  createdThreads: number
  createdBatches: number
  appendedItems: number
  updatedItems: number
  unchangedItems: number
  changedItems: string[]
  missingItems: string[]
  warnings: { line: number; message: string }[]
  notes: string[]
  threadId: string
}

export interface DiffEntry {
  itemId: string
  number: number
  before: string
  after: string
}

export interface DiffResult {
  entries: DiffEntry[]
  extra: string[]
  missing: number[]
  ordering?: string
}

export interface ExportFile {
  path: string
  written: boolean
  backup?: string
  message?: string
}

export interface PromptInfo {
  text: string
  itemCount: number
  charCount: number
  long: boolean
}

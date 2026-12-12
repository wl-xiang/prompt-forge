import type { AppState, Backup, DiffResult, ImportResult, PreviewResponse, PromptInfo, ThreadDetail, TrashEntry } from '@/types'

const TOKEN_KEY = 'promptforge.token'

/** Read the token from the URL once and keep it for later requests. */
function bootstrapToken(): string {
  const url = new URL(window.location.href)
  const fromQuery = url.searchParams.get('token')
  if (fromQuery) {
    localStorage.setItem(TOKEN_KEY, fromQuery)
    url.searchParams.delete('token')
    window.history.replaceState({}, '', url.toString())
    return fromQuery
  }
  return localStorage.getItem(TOKEN_KEY) ?? ''
}

export let token = bootstrapToken()

export type AuthMode = 'password' | 'token'

export class ApiError extends Error {
  line?: number
  status: number
  authMode?: AuthMode
  constructor(message: string, status: number, line?: number, authMode?: AuthMode) {
    super(message)
    this.status = status
    this.line = line
    this.authMode = authMode
  }
}

type UnauthorizedHandler = (message: string, mode: AuthMode) => void
let unauthorizedHandler: UnauthorizedHandler | null = null

export function onUnauthorized(handler: UnauthorizedHandler): () => void {
  unauthorizedHandler = handler
  return () => {
    if (unauthorizedHandler === handler) unauthorizedHandler = null
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const headers = new Headers(init?.headers)
  headers.set('Content-Type', 'application/json')
  if (token) headers.set('X-PF-Token', token)
  const res = await fetch(path, { ...init, headers, credentials: 'same-origin' })
  const text = await res.text()
  let body: unknown = null
  if (text) {
    try {
      body = JSON.parse(text)
    } catch {
      body = null
    }
  }
  if (!res.ok) {
    const obj = (body ?? {}) as { error?: string; line?: number }
    const message = obj.error || `请求失败（${res.status}）`
    const authMode = res.headers.get('X-PF-Auth-Mode') === 'token' ? 'token' : 'password'
    if (res.status === 401 && path !== '/api/auth/login' && unauthorizedHandler) {
      if (token) {
        token = ''
        localStorage.removeItem(TOKEN_KEY)
      }
      unauthorizedHandler(message, authMode)
    }
    throw new ApiError(message, res.status, obj.line, res.status === 401 ? authMode : undefined)
  }
  return body as T
}

const get = <T>(path: string) => request<T>(path)
const post = <T>(path: string, body?: unknown) =>
  request<T>(path, { method: 'POST', body: body === undefined ? undefined : JSON.stringify(body) })
const patch = <T>(path: string, body: unknown) =>
  request<T>(path, { method: 'PATCH', body: JSON.stringify(body) })
const put = <T>(path: string, body: unknown) => request<T>(path, { method: 'PUT', body: JSON.stringify(body) })
const del = <T>(path: string) => request<T>(path, { method: 'DELETE' })

export interface ThreadResponse {
  thread: ThreadDetail
  sync?: { written: boolean; path?: string; message?: string } | null
}

export const api = {
  login: (password: string) => post<{ ok: boolean }>('/api/auth/login', { password }),
  logout: () => post<{ ok: boolean }>('/api/auth/logout'),
  state: () => get<AppState>('/api/state'),
  settings: (s: AppState['settings']) => put<AppState>('/api/settings', s),

  thread: (id: string) => get<ThreadDetail>(`/api/threads/${id}`),
  createThread: (workspaceId: string, title: string) =>
    post<{ thread: ThreadDetail; state: AppState }>('/api/threads', { workspaceId, title }),
  patchThread: (id: string, patchBody: Record<string, unknown>) =>
    patch<{ state: AppState; sync: ThreadResponse['sync'] }>(`/api/threads/${id}`, patchBody),
  deleteThread: (id: string) => del<{ state: AppState }>(`/api/threads/${id}`),

  createWorkspace: (name: string) => post<AppState>('/api/workspaces', { name }),
  renameWorkspace: (id: string, name: string) => patch<AppState>(`/api/workspaces/${id}`, { name }),
  deleteWorkspace: (id: string) => del<AppState>(`/api/workspaces/${id}`),

  addItems: (threadId: string, bodies: string[], batchId?: string, sectionId?: string) =>
    post<ThreadResponse>(`/api/threads/${threadId}/items`, { bodies, batchId, sectionId }),
  patchItem: (id: string, body: { body?: string; progress?: string }) =>
    patch<ThreadResponse>(`/api/items/${id}`, body),
  deleteItem: (id: string) => del<ThreadResponse>(`/api/items/${id}`),
  pullItem: (id: string, reason: string) =>
    post<ThreadResponse & { item: unknown }>(`/api/items/${id}/pull`, { reason }),
  bulkStatus: (payload: { ids?: string[]; batchId?: string; all?: boolean; progress: string }) =>
    post<ThreadResponse>('/api/items/status', payload),
  layout: (threadId: string, layout: unknown) => put<ThreadResponse>(`/api/threads/${threadId}/layout`, layout),
  undo: (threadId: string) =>
    post<{ thread: ThreadDetail; undone: boolean; sync?: ThreadResponse['sync'] }>(`/api/threads/${threadId}/undo`),

  createBatch: (threadId: string, title?: string) =>
    post<ThreadResponse>(`/api/threads/${threadId}/batches`, { title }),
  patchBatch: (id: string, body: { title?: string; intro?: string }) => patch<ThreadResponse>(`/api/batches/${id}`, body),
  deleteBatch: (id: string) => del<ThreadResponse>(`/api/batches/${id}`),
  sendBatch: (id: string) =>
    post<{ thread: ThreadDetail; batch: unknown; createdDraft: unknown; sync: ThreadResponse['sync'] }>(
      `/api/batches/${id}/send`,
    ),
  prompt: (id: string) => get<PromptInfo>(`/api/batches/${id}/prompt`),
  createSection: (batchId: string, title: string) => post<ThreadResponse>(`/api/batches/${batchId}/sections`, { title }),
  renameSection: (id: string, title: string) => patch<ThreadResponse>(`/api/sections/${id}`, { title }),
  deleteSection: (id: string) => del<ThreadResponse>(`/api/sections/${id}`),

  exportThread: (id: string, dir: string, fileName?: string) =>
    post<{ files: import('@/types').ExportFile[]; state: AppState }>(`/api/threads/${id}/export`, { dir, fileName }),
  exportBatch: (id: string, dir: string, fileName?: string) =>
    post<{ files: import('@/types').ExportFile[] }>(`/api/batches/${id}/export`, { dir, fileName }),
  exportThreadSplit: (id: string, dir: string) =>
    post<{ files: import('@/types').ExportFile[] }>(`/api/threads/${id}/export-split`, { dir }),
  exportWorkspace: (id: string, dir: string, mode: 'merged' | 'split') =>
    post<{ files: import('@/types').ExportFile[] }>(`/api/workspaces/${id}/export`, { dir, mode }),

  preview: (payload: Record<string, unknown>) => post<PreviewResponse>('/api/import/preview', payload),
  importDoc: (payload: Record<string, unknown>) =>
    post<{ result: ImportResult; state: AppState; thread?: ThreadDetail }>('/api/import', payload),

  optimizeBatch: (batchId: string, modes: string[], itemIds?: string[]) =>
    post<PromptInfo>(`/api/batches/${batchId}/optimize`, { modes, itemIds }),
  optimizeSelection: (threadId: string, itemIds: string[], modes: string[]) =>
    post<PromptInfo>('/api/optimize', { threadId, itemIds, modes }),
  optimizeText: (text: string, modes: string[]) => post<PromptInfo>('/api/optimize/text', { text, modes }),
  diffBatch: (batchId: string, text: string) => post<DiffResult>(`/api/batches/${batchId}/optimize/diff`, { text }),

  trash: () => get<{ items: TrashEntry[] }>('/api/trash'),
  restoreTrash: (id: string) => post<AppState>(`/api/trash/${id}/restore`),
  purgeTrash: (id: string) => del<AppState>(`/api/trash/${id}`),

  backups: () => get<{ backups: Backup[]; dir: string }>('/api/backups'),
  createBackup: () => post<{ created: Backup; backups: Backup[]; dir: string }>('/api/backups'),
  deleteBackup: (name: string) => del<{ backups: Backup[] }>(`/api/backups/${encodeURIComponent(name)}`),
  restore: (name: string) => post<AppState>('/api/restore', { name }),
  backupUrl: (name: string) => `/api/backups/${encodeURIComponent(name)}/download${token ? `?token=${token}` : ''}`,

  search: (q: string, params?: { threadId?: string; workspaceId?: string }) => {
    const sp = new URLSearchParams({ q })
    if (params?.threadId) sp.set('threadId', params.threadId)
    if (params?.workspaceId) sp.set('workspaceId', params.workspaceId)
    return get<{ items: import('@/types').SearchHit[] }>(`/api/search?${sp.toString()}`)
  },
}

export async function copyText(text: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text)
  } catch {
    const el = document.createElement('textarea')
    el.value = text
    el.style.position = 'fixed'
    el.style.opacity = '0'
    document.body.appendChild(el)
    el.select()
    document.execCommand('copy')
    document.body.removeChild(el)
  }
}

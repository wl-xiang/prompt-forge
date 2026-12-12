import { create } from 'zustand'
import { ApiError, api } from '@/lib/api'
import { resolveLang } from '@/lib/i18n'
import type { AppState, ThreadDetail } from '@/types'

export interface ToastAction {
  label: string
  run: () => void | Promise<void>
}

export interface Toast {
  id: number
  message: string
  tone: 'info' | 'success' | 'error'
  action?: ToastAction
}

export type BoardView = 'draft' | 'history'

/** A request from global search: which item to reveal, and where it lives. */
export interface FocusRequest {
  itemId: string
  batchId: string | null
  threadId: string
  /** Bumped on every request so clicking the same hit twice still re-scrolls. */
  seq: number
}

interface Store {
  app: AppState | null
  thread: ThreadDetail | null
  ready: boolean
  fatalError: string | null
  busy: number
  toast: Toast | null
  selected: string[]
  activeBatchId: string | null
  view: BoardView
  filter: string
  onlyUnfinished: boolean
  focus: FocusRequest | null

  init: () => Promise<void>
  refreshState: () => Promise<void>
  openThread: (id: string) => Promise<void>
  applyThread: (thread: ThreadDetail) => void
  reloadThread: () => Promise<void>
  notify: (message: string, tone?: Toast['tone'], action?: ToastAction) => void
  dismissToast: () => void
  setBusy: (delta: number) => void
  select: (id: string, mode: 'toggle' | 'only' | 'range', all?: string[]) => void
  setSelected: (ids: string[]) => void
  clearSelection: () => void
  setActiveBatch: (id: string | null) => void
  setView: (view: BoardView) => void
  setFilter: (value: string) => void
  setOnlyUnfinished: (value: boolean) => void
  focusItem: (input: { itemId: string; batchId?: string | null; threadId: string }) => void
  setApp: (app: AppState) => void
}

let toastId = 0
let toastTimer: number | undefined

const lastThreadKey = 'promptforge.lastThread'

export const useStore = create<Store>((set, get) => ({
  app: null,
  thread: null,
  ready: false,
  fatalError: null,
  busy: 0,
  toast: null,
  selected: [],
  activeBatchId: null,
  view: 'draft',
  filter: '',
  onlyUnfinished: false,
  focus: null,

  init: async () => {
    set({ fatalError: null })
    try {
      const app = await api.state()
      document.documentElement.lang = resolveLang(app.settings.language) === 'en' ? 'en' : 'zh-CN'
      set({ app, ready: true })
      const remembered = localStorage.getItem(lastThreadKey)
      const exists = app.workspaces.some((w) => w.threads.some((t) => t.id === remembered))
      const first = app.workspaces.flatMap((w) => w.threads)[0]
      const target = exists ? (remembered as string) : first?.id
      if (target) await get().openThread(target)
    } catch (err) {
      const message = (err as Error).message
      set({ ready: true, fatalError: message })
      if (!(err instanceof ApiError && err.status === 401)) {
        get().notify(message, 'error')
      }
    }
  },

  refreshState: async () => {
    const app = await api.state()
    set({ app })
  },

  openThread: async (id: string) => {
    set({ busy: get().busy + 1 })
    try {
      const thread = await api.thread(id)
      const app = get().app
      if (app) {
        const settings = { ...app.settings, lastThreadId: id }
        set({ app: { ...app, settings } })
      }
      localStorage.setItem(lastThreadKey, id)
      const drafts = thread.batches.filter((b) => b.status === 'draft')
      set({
        thread,
        selected: [],
        view: 'draft',
        activeBatchId: drafts[0]?.id ?? null,
        filter: '',
        onlyUnfinished: false,
        focus: null,
      })
    } catch (err) {
      get().notify((err as Error).message, 'error')
    } finally {
      set({ busy: get().busy - 1 })
    }
  },

  applyThread: (thread: ThreadDetail) => {
    const current = get().thread
    const drafts = thread.batches.filter((b) => b.status === 'draft')
    const active = get().activeBatchId
    const stillThere = drafts.some((d) => d.id === active)
    set({
      thread,
      activeBatchId: stillThere ? active : (drafts[0]?.id ?? null),
      selected: get().selected.filter((id) => threadHolds(thread, id)),
    })
    if (current && current.thread.id !== thread.thread.id) {
      set({ view: 'draft' })
    }
  },

  reloadThread: async () => {
    const id = get().thread?.thread.id
    if (!id) return
    const thread = await api.thread(id)
    get().applyThread(thread)
  },

  notify: (message, tone = 'info', action) => {
    if (toastTimer) window.clearTimeout(toastTimer)
    const toast: Toast = { id: ++toastId, message, tone, action }
    set({ toast })
    toastTimer = window.setTimeout(() => set({ toast: null }), action ? 9000 : 4000)
  },

  dismissToast: () => set({ toast: null }),

  setBusy: (delta) => set({ busy: Math.max(0, get().busy + delta) }),

  select: (id, mode, all) => {
    const selected = get().selected
    if (mode === 'only') {
      set({ selected: selected.length === 1 && selected[0] === id ? [] : [id] })
      return
    }
    if (mode === 'range' && all) {
      const last = selected[selected.length - 1]
      const from = all.indexOf(last)
      const to = all.indexOf(id)
      if (from >= 0 && to >= 0) {
        const [a, b] = from < to ? [from, to] : [to, from]
        set({ selected: all.slice(a, b + 1) })
        return
      }
    }
    set({ selected: selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id] })
  },

  clearSelection: () => set({ selected: [] }),
  setSelected: (ids) => set({ selected: [...ids] }),
  setActiveBatch: (id) => set({ activeBatchId: id }),
  setView: (view) => set({ view }),
  setFilter: (value) => set({ filter: value }),
  setOnlyUnfinished: (value) => set({ onlyUnfinished: value }),
  focusItem: ({ itemId, batchId, threadId }) =>
    set((state) => ({
      focus: { itemId, batchId: batchId ?? null, threadId, seq: (state.focus?.seq ?? 0) + 1 },
    })),
  setApp: (app) => set({ app }),
}))

function threadHolds(thread: ThreadDetail, itemId: string): boolean {
  if (thread.inbox.some((i) => i.id === itemId)) return true
  return thread.batches.some(
    (b) => b.items.some((i) => i.id === itemId) || b.sections.some((s) => s.items.some((i) => i.id === itemId)),
  )
}

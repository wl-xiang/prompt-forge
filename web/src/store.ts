import { create } from 'zustand'
import { ApiError, api } from '@/lib/api'
import { resolveLang } from '@/lib/i18n'
import type { AppState, BatchDetail, ThreadDetail } from '@/types'

export interface ToastAction {
  label: string
  run: () => void | Promise<void>
}

export interface Toast {
  id: number
  message: string
  tone: 'info' | 'success' | 'error'
  action?: ToastAction
  /** 同文案被连续触发时的合并计数，1 表示只出现过一次。 */
  count?: number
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
  toasts: Toast[]
  selected: string[]
  activeBatchId: string | null
  /** 当前 Thread 最近一次实际变更的草稿批次（供待编排区一键选择目标批次）。 */
  lastEditedBatchId: string | null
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
  dismissToast: (id?: number) => void
  /** 鼠标停在提示上时暂停倒计时，否则带"撤销"的长提示还没读完就消失了。 */
  holdToast: (id: number, hold: boolean) => void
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
/** 同时最多显示 3 条；再多就把最旧的挤掉，避免连续报错互相覆盖。 */
const toastLimit = 3
const toastTtl = 4000
const toastActionTtl = 9000
const toastTimers = new Map<number, number>()
/** 暂停时冻结的是"剩余时长"而不是重置成整段，否则鼠标扫过一下就能续命 4 秒。 */
const toastRemaining = new Map<number, number>()
const toastStartedAt = new Map<number, number>()

const lastThreadKey = 'promptforge.lastThread'

/** 草稿批次的可编辑内容签名：标题、说明、条目增删/正文/位置变化都会改变它。 */
function batchEditSignature(b: BatchDetail): string {
  return [
    b.status,
    b.title,
    b.intro,
    ...b.items.map((i) => `${i.id}:${i.updatedAt}:${i.body}`),
    ...b.sections.flatMap((s) => [`${s.id}:${s.title}`, ...s.items.map((i) => `${i.id}:${i.updatedAt}:${i.body}`)]),
  ].join('|')
}

function latestItemTime(b: BatchDetail): string {
  let ts = ''
  for (const i of b.items) if (i.updatedAt && i.updatedAt > ts) ts = i.updatedAt
  for (const s of b.sections) for (const i of s.items) if (i.updatedAt && i.updatedAt > ts) ts = i.updatedAt
  return ts
}

/** 在 applyThread 的新旧 Thread 对比中找出本次被编辑的草稿批次；纯切换选中/聚焦不改它。 */
function findEditedDraftBatch(prev: ThreadDetail, next: ThreadDetail): string | null {
  const prevById = new Map(prev.batches.map((b) => [b.id, b]))
  let best: BatchDetail | null = null
  for (const d of next.batches) {
    if (d.status !== 'draft') continue
    const old = prevById.get(d.id)
    if (old && batchEditSignature(old) === batchEditSignature(d)) continue
    if (!best) {
      best = d
      continue
    }
    const ta = latestItemTime(d)
    const tb = latestItemTime(best)
    if (ta !== tb ? ta > tb : d.sortOrder > best.sortOrder) best = d
  }
  return best ? best.id : null
}

export const useStore = create<Store>((set, get) => {
  const stopToastTimer = (id: number) => {
    const handle = toastTimers.get(id)
    if (handle) window.clearTimeout(handle)
    toastTimers.delete(id)
  }

  const forgetToast = (id: number) => {
    stopToastTimer(id)
    toastRemaining.delete(id)
    toastStartedAt.delete(id)
  }

  const armToastTimer = (id: number, ttl: number) => {
    stopToastTimer(id)
    toastRemaining.set(id, ttl)
    toastStartedAt.set(id, Date.now())
    toastTimers.set(
      id,
      window.setTimeout(() => {
        forgetToast(id)
        set((state) => ({ toasts: state.toasts.filter((t) => t.id !== id) }))
      }, ttl),
    )
  }

  return {
  app: null,
  thread: null,
  ready: false,
  fatalError: null,
  busy: 0,
  toasts: [],
  selected: [],
  activeBatchId: null,
  lastEditedBatchId: null,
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
        lastEditedBatchId: null,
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
    const prevTracked = current && current.thread.id === thread.thread.id ? get().lastEditedBatchId : null
    const edited = current && current.thread.id === thread.thread.id ? findEditedDraftBatch(current, thread) : null
    const candidate = edited ?? prevTracked
    const lastEditedBatchId =
      candidate && drafts.some((d) => d.id === candidate) ? candidate : null
    set({
      thread,
      activeBatchId: stillThere ? active : (drafts[0]?.id ?? null),
      lastEditedBatchId,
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
    const ttl = action ? toastActionTtl : toastTtl
    // 被挤出队列的条目要连同计时器与冻结记录一起丢掉，否则残留 id 会留下空转的定时器。
    const commit = (next: Toast[]) => {
      for (const prev of get().toasts) {
        if (!next.some((t) => t.id === prev.id)) forgetToast(prev.id)
      }
      set({ toasts: next })
    }
    const duplicates = get().toasts.find((t) => t.message === message && t.tone === tone)
    // 同一句话连续触发（连点两次保存、批量失败）只留一条，用 ×N 计数。
    if (duplicates) {
      const merged: Toast = { ...duplicates, count: (duplicates.count ?? 1) + 1 }
      const rest = get().toasts.filter((t) => t.id !== duplicates.id)
      commit([...rest, merged].slice(-toastLimit))
      armToastTimer(merged.id, ttl)
      return
    }
    const toast: Toast = { id: ++toastId, message, tone, action, count: 1 }
    commit([...get().toasts, toast].slice(-toastLimit))
    armToastTimer(toast.id, ttl)
  },

  dismissToast: (id) => {
    if (id === undefined) {
      get().toasts.forEach((t) => forgetToast(t.id))
      set({ toasts: [] })
      return
    }
    forgetToast(id)
    set({ toasts: get().toasts.filter((t) => t.id !== id) })
  },

  holdToast: (id, hold) => {
    if (hold) {
      const started = toastStartedAt.get(id)
      if (started === undefined) return // 已经在暂停状态
      // 冻结：把"已过去的时间"从剩余时长里扣掉，停表。
      const left = Math.max(600, (toastRemaining.get(id) ?? toastTtl) - (Date.now() - started))
      stopToastTimer(id)
      toastRemaining.set(id, left)
      toastStartedAt.delete(id)
      return
    }
    if (!toastRemaining.has(id) || toastTimers.has(id)) return
    armToastTimer(id, toastRemaining.get(id) ?? toastTtl)
  },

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
  }
})

function threadHolds(thread: ThreadDetail, itemId: string): boolean {
  if (thread.inbox.some((i) => i.id === itemId)) return true
  return thread.batches.some(
    (b) => b.items.some((i) => i.id === itemId) || b.sections.some((s) => s.items.some((i) => i.id === itemId)),
  )
}

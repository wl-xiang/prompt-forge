import type { BatchDetail, ThreadDetail } from '@/types'

export interface DraftLayout {
  id: string
  items: string[]
  sections: { id: string; items: string[] }[]
}

export interface BoardLayout {
  inbox: string[]
  drafts: DraftLayout[]
}

export interface LayoutPayload {
  inbox: string[]
  batches: { id: string; items: string[]; sections: { id: string; items: string[] }[] }[]
}

export interface Target {
  kind: 'inbox' | 'ungrouped' | 'section'
  draftId?: string
  sectionId?: string
}

export function layoutFromThread(thread: ThreadDetail): BoardLayout {
  return {
    inbox: thread.inbox.map((i) => i.id),
    drafts: thread.batches
      .filter((b) => b.status === 'draft')
      .map((b) => ({
        id: b.id,
        items: b.items.map((i) => i.id),
        sections: b.sections.map((s) => ({ id: s.id, items: s.items.map((i) => i.id) })),
      })),
  }
}

export function toPayload(layout: BoardLayout): LayoutPayload {
  return {
    inbox: layout.inbox,
    batches: layout.drafts.map((d) => ({ id: d.id, items: d.items, sections: d.sections })),
  }
}

export function containerIdOf(target: Target): string {
  if (target.kind === 'inbox') return 'inbox'
  if (target.kind === 'ungrouped') return `batch:${target.draftId}`
  return `section:${target.sectionId}`
}

export function parseContainerId(id: string): Target {
  if (id === 'inbox') return { kind: 'inbox' }
  if (id.startsWith('batch:')) return { kind: 'ungrouped', draftId: id.slice(6) }
  return { kind: 'section', sectionId: id.slice(8) }
}

function containerIds(layout: BoardLayout, target: Target): string[] | null {
  if (target.kind === 'inbox') return layout.inbox
  const draft = layout.drafts.find((d) => d.id === target.draftId)
  if (!draft) return null
  if (target.kind === 'ungrouped') return draft.items
  const section = draft.sections.find((s) => s.id === target.sectionId)
  return section ? section.items : null
}

/** Remove an item from wherever it currently is. */
export function detach(layout: BoardLayout, itemId: string): void {
  layout.inbox = layout.inbox.filter((id) => id !== itemId)
  for (const d of layout.drafts) {
    d.items = d.items.filter((id) => id !== itemId)
    for (const s of d.sections) s.items = s.items.filter((id) => id !== itemId)
  }
}

/** Move an item into a target container at the given index. */
export function moveItem(layout: BoardLayout, itemId: string, target: Target, index: number): void {
  detach(layout, itemId)
  const list = containerIds(layout, target)
  if (!list) return
  const at = Math.max(0, Math.min(index, list.length))
  list.splice(at, 0, itemId)
}

export function moveSection(layout: BoardLayout, sectionId: string, batchId: string, toIndex: number): void {
  const draft = layout.drafts.find((d) => d.id === batchId)
  if (!draft) return
  const from = draft.sections.findIndex((s) => s.id === sectionId)
  if (from < 0) return
  const [moved] = draft.sections.splice(from, 1)
  const at = Math.max(0, Math.min(toIndex, draft.sections.length))
  draft.sections.splice(at, 0, moved)
}

export function findDraftByBatch(thread: ThreadDetail, batchId: string): BatchDetail | undefined {
  return thread.batches.find((b) => b.id === batchId)
}

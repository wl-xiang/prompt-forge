/**
 * 分栏拖动期间的全局标记。
 *
 * 条目折叠要按实测行数判断"有没有被裁"，但拖动分隔条时宽度每帧都在变：
 * 一边测、一边增删"展开全文"按钮，条目高度就跟着跳，整列看起来在抖。
 * 所以拖动期间冻结判定（只记一笔 pending），松手后统一重算一次。
 */

const RESIZE_END_EVENT = 'pf:resize-end'

export function setResizing(active: boolean): void {
  if (active) {
    document.body.dataset.pfResizing = '1'
    return
  }
  if (document.body.dataset.pfResizing !== '1') return
  delete document.body.dataset.pfResizing
  window.dispatchEvent(new Event(RESIZE_END_EVENT))
}

export function isResizing(): boolean {
  return document.body.dataset.pfResizing === '1'
}

export function onResizeEnd(handler: () => void): () => void {
  window.addEventListener(RESIZE_END_EVENT, handler)
  return () => window.removeEventListener(RESIZE_END_EVENT, handler)
}
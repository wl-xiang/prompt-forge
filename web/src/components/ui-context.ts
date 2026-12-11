import { createContext, useContext } from 'react'

export interface UiApi {
  openImport: () => void
  /** 传入 threadId 时先打开该 Thread，再弹出导出对话框。 */
  openExport: (threadId?: string) => void
  openSettings: () => void
  openPrompt: (batchId: string) => void
  openOptimize: (target: { batchId?: string; itemIds?: string[] }) => void
}

export const UiContext = createContext<UiApi | null>(null)

export function useUi(): UiApi {
  const ctx = useContext(UiContext)
  if (!ctx) throw new Error('UiContext missing')
  return ctx
}

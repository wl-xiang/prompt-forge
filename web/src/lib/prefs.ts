import { api } from '@/lib/api'
import { applyTheme } from '@/lib/theme'
import { useStore } from '@/store'
import type { Settings } from '@/types'

/** Save settings, apply the theme and keep the store in sync. */
export async function saveSettings(patch: Partial<Settings>): Promise<void> {
  const app = useStore.getState().app
  if (!app) return
  const next: Settings = { ...app.settings, ...patch }
  useStore.getState().setApp({ ...app, settings: next })
  applyTheme(next)
  try {
    const saved = await api.settings(next)
    useStore.getState().setApp(saved)
  } catch (err) {
    useStore.getState().notify((err as Error).message, 'error')
  }
}

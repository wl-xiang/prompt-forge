/** 自动命名格式，与后端 store.go 的 validNameFormats 一致。 */
export type NameFormat = 'increment' | 'timestamp'

export interface GenerateTitleOptions {
  format: NameFormat
  /** 同一范围内已有的标题（同 Workspace 的 Thread / 同 Thread 的 Batch），用于自增去重。 */
  existing?: string[]
  date?: Date
}

const pad = (value: number) => String(value).padStart(2, '0')

/**
 * 自动命名：
 * - increment：thread_1、thread_2…（取现有 thread_N 的最大序号 +1，重名自然自增）
 * - timestamp：thread_<mmdd_HHMMSS>，如 thread_1212_214733
 */
export function generatedThreadTitle({ format, existing = [], date = new Date() }: GenerateTitleOptions): string {
  if (format !== 'increment') {
    return `thread_${pad(date.getMonth() + 1)}${pad(date.getDate())}_${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`
  }
  let max = 0
  for (const title of existing) {
    const m = /^thread_(\d+)$/.exec(title.trim())
    if (m) {
      const n = Number(m[1])
      if (Number.isFinite(n) && n > max) max = n
    }
  }
  return `thread_${max + 1}`
}

/** 兼容旧调用：时间戳格式（设置页示例展示用）。 */
export function generatedTimestampTitle(date = new Date()): string {
  return generatedThreadTitle({ format: 'timestamp', date })
}

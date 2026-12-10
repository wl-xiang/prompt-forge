import { clsx, type ClassValue } from 'clsx'
import { twMerge } from 'tailwind-merge'

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

/** Turn "batch_12-04_21:30" into something readable in lists. */
export function shortBatchTitle(title: string): string {
  return title.replace(/^batch_/, '')
}

export function formatWhen(value?: string): string {
  if (!value) return ''
  const iso = value.length === 16 ? `${value}:00` : value
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return value
  const now = new Date()
  const sameYear = d.getFullYear() === now.getFullYear()
  const pad = (n: number) => String(n).padStart(2, '0')
  const date = `${sameYear ? '' : `${d.getFullYear()}-`}${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
  return `${date} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

export function charCount(s: string): number {
  return Array.from(s).length
}

/** Split pasted text into items, dropping list numbering. */
export function splitPasted(text: string): string[] {
  const lines = text.replace(/\r\n/g, '\n').split('\n')
  const out: string[] = []
  let current: string | null = null
  for (const raw of lines) {
    const line = raw.replace(/\s+$/, '')
    const numbered = line.match(/^\s*\d{1,3}[.、)]\s+(.*)$/)
    if (numbered) {
      if (current !== null) out.push(current)
      current = numbered[1]
      continue
    }
    if (current === null) {
      if (line.trim() !== '') {
        out.push(line)
      }
      continue
    }
    if (line.trim() === '') {
      // Blank line ends the current item only when the next line starts a new
      // item; keep it simple and treat it as a separator.
      out.push(current)
      current = null
      continue
    }
    current += `\n${line}`
  }
  if (current !== null) out.push(current)
  const cleaned = out.map((s) => s.trim()).filter((s) => s !== '')
  return cleaned.length > 0 ? cleaned : text.trim() ? [text.trim()] : []
}

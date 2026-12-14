import { useEffect, useRef, useState } from 'react'
import { MoveHorizontal } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Tooltip } from '@/components/ui/checkbox'

/** 水平拖动超过这个距离才交换，避免轻微抖动把左右位置来回翻。 */
const swapThreshold = 56

/**
 * 分栏拖动按钮：横向拖过阈值（或轻点）就把 Batch 编辑栏和待编排区换到另一边。
 * 拖动过程中每越过一次阈值就交换一次，继续拖可以再换回来。
 */
export function PaneSwapHandle({
  label,
  onSwap,
  className,
}: {
  label: string
  onSwap: () => void
  className?: string
}) {
  const drag = useRef<{ id: number; startX: number; moved: boolean } | null>(null)
  const [dragging, setDragging] = useState(false)

  // 拖动中途被卸载（切换 Thread 等）时把全局光标状态还原。
  useEffect(() => {
    return () => {
      document.body.style.userSelect = ''
      document.body.style.cursor = ''
    }
  }, [])

  const reset = () => {
    drag.current = null
    setDragging(false)
    document.body.style.userSelect = ''
    document.body.style.cursor = ''
  }

  const end = (event: React.PointerEvent<HTMLButtonElement>) => {
    const current = drag.current
    if (!current || current.id !== event.pointerId) return
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId)
    }
    const shouldSwap = !current.moved
    reset()
    // 没有拖动就当作点击：键盘/鼠标用户也能一键换边。
    if (shouldSwap) onSwap()
  }

  return (
    <Tooltip content={label}>
      <button
        type="button"
        aria-label={label}
        onPointerDown={(event) => {
          if (event.button !== 0) return
          event.preventDefault()
          drag.current = { id: event.pointerId, startX: event.clientX, moved: false }
          setDragging(true)
          event.currentTarget.setPointerCapture(event.pointerId)
          document.body.style.userSelect = 'none'
          document.body.style.cursor = 'col-resize'
        }}
        onPointerMove={(event) => {
          const current = drag.current
          if (!current || current.id !== event.pointerId) return
          if (Math.abs(event.clientX - current.startX) < swapThreshold) return
          current.startX = event.clientX
          current.moved = true
          onSwap()
        }}
        onPointerUp={end}
        onPointerCancel={reset}
        onLostPointerCapture={reset}
        className={cn(
          'flex size-6 shrink-0 touch-none items-center justify-center rounded-md text-muted-foreground/60 transition-colors hover:bg-accent hover:text-foreground',
          dragging ? 'cursor-grabbing bg-accent text-foreground' : 'cursor-grab',
          className,
        )}
      >
        <MoveHorizontal className="size-3.5" strokeWidth={1.9} />
      </button>
    </Tooltip>
  )
}
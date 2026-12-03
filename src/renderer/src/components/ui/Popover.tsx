import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import { createPortal } from 'react-dom'

interface Props {
  open: boolean
  onClose(): void
  anchor: RefObject<HTMLElement | null>
  children: ReactNode
  align?: 'start' | 'end'
  className?: string
}

/** Tetikleyicinin altında açılan, ekran dışına taşmayan katman. Dışarı tıklama ve Esc kapatır. */
export function Popover({ open, onClose, anchor, children, align = 'start', className = '' }: Props) {
  const ref = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null)

  useLayoutEffect(() => {
    if (!open || !anchor.current) return setPos(null)
    const place = () => {
      const a = anchor.current!.getBoundingClientRect()
      const el = ref.current
      const w = el?.offsetWidth ?? 220
      const h = el?.offsetHeight ?? 200
      let left = align === 'end' ? a.right - w : a.left
      let top = a.bottom + 4
      left = Math.max(8, Math.min(left, window.innerWidth - w - 8))
      if (top + h > window.innerHeight - 8) top = Math.max(8, a.top - h - 4)
      setPos({ top, left })
    }
    place()
    const raf = requestAnimationFrame(place) // içerik ölçüldükten sonra yeniden yerleştir
    return () => cancelAnimationFrame(raf)
  }, [open, anchor, align])

  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node
      if (ref.current?.contains(t) || anchor.current?.contains(t)) return
      onClose()
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        onClose()
      }
    }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey, true)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey, true)
    }
  }, [open, onClose, anchor])

  if (!open) return null
  return createPortal(
    <div
      ref={ref}
      style={{ top: pos?.top ?? -9999, left: pos?.left ?? -9999 }}
      className={`fixed z-50 min-w-44 rounded-lg border border-slate-200 bg-white p-1 text-[13px] shadow-xl shadow-slate-900/10 dark:border-slate-700 dark:bg-slate-900 ${className}`}
      onClick={(e) => e.stopPropagation()}
    >
      {children}
    </div>,
    document.body
  )
}

export function usePopover<T extends HTMLElement = HTMLButtonElement>() {
  const ref = useRef<T>(null)
  const [open, setOpen] = useState(false)
  return { ref, open, setOpen, toggle: () => setOpen((o) => !o), close: () => setOpen(false) }
}

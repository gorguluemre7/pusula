import { X } from 'lucide-react'
import { useEffect, type ReactNode } from 'react'

/** Ortada açılan pencere; Esc veya arka plana tıklama kapatır */
export function Dialog({
  title,
  icon,
  onClose,
  children,
  footer,
  width = 560
}: {
  title: ReactNode
  icon?: ReactNode
  onClose(): void
  children: ReactNode
  footer?: ReactNode
  width?: number
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        onClose()
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [onClose])
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-slate-900/30 dark:bg-black/50" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="flex max-h-[86vh] flex-col rounded-xl border border-slate-200 bg-white shadow-2xl dark:border-slate-700 dark:bg-slate-900" style={{ width }}>
        <div className="flex items-center gap-2 border-b border-slate-200 px-5 py-3 dark:border-slate-800">
          {icon && <span className="text-brand-600">{icon}</span>}
          <h2 className="text-[15px] font-semibold">{title}</h2>
          <button onClick={onClose} className="ml-auto rounded p-1 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800" aria-label="Kapat">
            <X size={16} />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto p-5">{children}</div>
        {footer && <div className="flex items-center justify-end gap-2 border-t border-slate-200 px-5 py-3 dark:border-slate-800">{footer}</div>}
      </div>
    </div>
  )
}

/** Genişliği belirtilmemiş alan stili (flex satırlarında) */
export const fieldCls =
  'min-w-0 rounded-md border border-slate-200 bg-transparent px-2 py-1.5 text-[13px] outline-none focus:border-brand-500 dark:border-slate-700 dark:bg-slate-900'
export const inputCls =
  'w-full rounded-md border border-slate-200 bg-transparent px-2 py-1.5 text-[13px] outline-none focus:border-brand-500 dark:border-slate-700 dark:bg-slate-900'
export const btnPrimary = 'rounded-md bg-brand-600 px-3 py-1.5 text-[13px] font-medium text-white hover:bg-brand-700 disabled:opacity-50'
export const btnGhost = 'rounded-md px-3 py-1.5 text-[13px] text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'

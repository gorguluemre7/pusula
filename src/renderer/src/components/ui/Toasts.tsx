import { CircleAlert, X } from 'lucide-react'
import { useUi } from '../../store'

export function Toasts() {
  const toasts = useUi((s) => s.toasts)
  const dismiss = useUi((s) => s.dismissToast)
  return (
    <div className="pointer-events-none fixed bottom-4 right-4 z-[60] flex flex-col items-end gap-2">
      {toasts.map((t) => (
        <div
          key={t.id}
          className={`pointer-events-auto flex max-w-md items-center gap-3 rounded-lg px-3.5 py-2.5 text-[13px] shadow-lg ${
            t.tone === 'error' ? 'bg-red-600 text-white' : 'bg-slate-900 text-slate-100 dark:bg-slate-100 dark:text-slate-900'
          }`}
        >
          {t.tone === 'error' && <CircleAlert size={16} className="shrink-0" />}
          <span className="flex-1">{t.message}</span>
          {t.action && (
            <button
              className="font-semibold text-brand-300 hover:underline dark:text-brand-700"
              onClick={() => {
                t.action!.run()
                dismiss(t.id)
              }}
            >
              {t.action.label}
            </button>
          )}
          <button onClick={() => dismiss(t.id)} className="opacity-60 hover:opacity-100" aria-label="Kapat">
            <X size={14} />
          </button>
        </div>
      ))}
    </div>
  )
}

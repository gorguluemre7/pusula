import type { ReactNode } from 'react'

export function MenuItem({
  icon,
  children,
  onClick,
  danger,
  active,
  hint
}: {
  icon?: ReactNode
  children: ReactNode
  onClick?(): void
  danger?: boolean
  active?: boolean
  hint?: ReactNode
}) {
  return (
    <button
      onClick={onClick}
      className={`flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left ${
        danger ? 'text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950/50' : 'hover:bg-slate-100 dark:hover:bg-slate-800'
      } ${active ? 'bg-slate-100 font-medium dark:bg-slate-800' : ''}`}
    >
      {icon && <span className="flex w-4 shrink-0 justify-center text-slate-500">{icon}</span>}
      <span className="flex-1 truncate">{children}</span>
      {hint && <span className="text-xs text-slate-400">{hint}</span>}
    </button>
  )
}

export const MenuSeparator = () => <div className="my-1 h-px bg-slate-200 dark:bg-slate-700" />
export const MenuLabel = ({ children }: { children: ReactNode }) => (
  <div className="px-2 pb-1 pt-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">{children}</div>
)

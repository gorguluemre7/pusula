import { ChevronRight, Compass, Folder, Home, Inbox, List as ListIcon, Monitor, Moon, Search, Sun, Trash2, UserCheck } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import type { HierarchyList, HierarchyWorkspace } from '../../../core/types'
import { tr } from '../i18n/tr'
import type { ThemeMode } from '../theme'

interface Props {
  tree: HierarchyWorkspace[]
  selectedListId: string | null
  onSelectList(id: string): void
  theme: ThemeMode
  onTheme(m: ThemeMode): void
}

export function Sidebar({ tree, selectedListId, onSelectList, theme, onTheme }: Props) {
  const ws = tree[0]
  return (
    <aside className="flex w-64 shrink-0 flex-col border-r border-slate-200 bg-slate-50 dark:border-slate-800 dark:bg-slate-900">
      <div className="flex items-center gap-2 px-4 py-3">
        <div className="grid size-7 place-items-center rounded-lg bg-brand-600 text-white">
          <Compass size={16} strokeWidth={2.25} />
        </div>
        <div className="min-w-0">
          <div className="text-sm font-semibold tracking-wide">{tr.appName}</div>
          <div className="truncate text-xs text-slate-500">{ws?.name}</div>
        </div>
      </div>

      <nav className="space-y-0.5 px-2">
        <NavItem icon={<Home size={16} />} label={tr.nav.home} active={!selectedListId} />
        <NavItem icon={<UserCheck size={16} />} label={tr.nav.myTasks} />
        <NavItem icon={<Inbox size={16} />} label={tr.nav.today} />
        <NavItem icon={<Search size={16} />} label={tr.nav.search} hint="Ctrl K" />
      </nav>

      <div className="mt-4 px-4 pb-1 text-[11px] font-semibold uppercase tracking-wider text-slate-400">{tr.nav.spaces}</div>
      <div className="flex-1 overflow-y-auto px-2 pb-2">
        {ws?.spaces.map((space) => (
          <Collapsible
            key={space.id}
            label={space.name}
            icon={<span className="grid size-5 place-items-center rounded text-[11px] font-bold text-white" style={{ background: space.color ?? '#64748b' }}>{space.name[0]}</span>}
          >
            {space.folders.map((f) => (
              <Collapsible key={f.id} label={f.name} icon={<Folder size={15} className="text-slate-400" />} depth={1}>
                {f.lists.map((l) => (
                  <ListRow key={l.id} list={l} depth={2} active={l.id === selectedListId} onClick={() => onSelectList(l.id)} />
                ))}
              </Collapsible>
            ))}
            {space.lists.map((l) => (
              <ListRow key={l.id} list={l} depth={1} active={l.id === selectedListId} onClick={() => onSelectList(l.id)} />
            ))}
          </Collapsible>
        ))}
      </div>

      <div className="flex items-center justify-between border-t border-slate-200 px-2 py-2 dark:border-slate-800">
        <NavItem icon={<Trash2 size={16} />} label={tr.nav.trash} compact />
        <div className="flex rounded-lg bg-slate-200/60 p-0.5 dark:bg-slate-800">
          {(
            [
              ['light', <Sun key="l" size={14} />, tr.theme.light],
              ['system', <Monitor key="s" size={14} />, tr.theme.system],
              ['dark', <Moon key="d" size={14} />, tr.theme.dark]
            ] as const
          ).map(([mode, icon, label]) => (
            <button
              key={mode}
              title={label}
              aria-label={label}
              onClick={() => onTheme(mode)}
              className={`rounded-md p-1.5 ${theme === mode ? 'bg-white text-brand-700 shadow-sm dark:bg-slate-700 dark:text-brand-300' : 'text-slate-500 hover:text-slate-700 dark:hover:text-slate-300'}`}
            >
              {icon}
            </button>
          ))}
        </div>
      </div>
    </aside>
  )
}

function NavItem({ icon, label, active, hint, compact }: { icon: ReactNode; label: string; active?: boolean; hint?: string; compact?: boolean }) {
  return (
    <button
      className={`flex ${compact ? 'w-auto' : 'w-full'} items-center gap-2.5 rounded-md px-2 py-1.5 text-left text-[13px] ${
        active ? 'bg-brand-100/70 font-medium text-brand-800 dark:bg-brand-900/40 dark:text-brand-200' : 'text-slate-600 hover:bg-slate-200/60 dark:text-slate-400 dark:hover:bg-slate-800'
      }`}
    >
      {icon}
      <span className="flex-1">{label}</span>
      {hint && <kbd className="rounded border border-slate-300 px-1 text-[10px] text-slate-400 dark:border-slate-700">{hint}</kbd>}
    </button>
  )
}

function Collapsible({ label, icon, depth = 0, children }: { label: string; icon: ReactNode; depth?: number; children: ReactNode }) {
  const [open, setOpen] = useState(true)
  return (
    <div>
      <button
        onClick={() => setOpen(!open)}
        className="group flex w-full items-center gap-1.5 rounded-md py-1.5 pr-2 text-left text-[13px] font-medium text-slate-700 hover:bg-slate-200/60 dark:text-slate-300 dark:hover:bg-slate-800"
        style={{ paddingLeft: 4 + depth * 14 }}
      >
        <ChevronRight size={14} className={`text-slate-400 transition-transform ${open ? 'rotate-90' : ''}`} />
        {icon}
        <span className="truncate">{label}</span>
      </button>
      {open && children}
    </div>
  )
}

function ListRow({ list, depth, active, onClick }: { list: HierarchyList; depth: number; active: boolean; onClick(): void }) {
  return (
    <button
      onClick={onClick}
      className={`flex w-full items-center gap-2 rounded-md py-1.5 pr-2 text-left text-[13px] ${
        active ? 'bg-brand-100/70 font-medium text-brand-800 dark:bg-brand-900/40 dark:text-brand-200' : 'text-slate-600 hover:bg-slate-200/60 dark:text-slate-400 dark:hover:bg-slate-800'
      }`}
      style={{ paddingLeft: 22 + depth * 14 }}
    >
      <ListIcon size={14} style={{ color: list.color ?? undefined }} className={list.color ? '' : 'text-slate-400'} />
      <span className="flex-1 truncate">{list.name}</span>
      {list.taskCount > 0 && <span className="text-xs text-slate-400">{list.taskCount}</span>}
    </button>
  )
}

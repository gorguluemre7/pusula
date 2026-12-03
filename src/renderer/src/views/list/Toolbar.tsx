import { ArrowDownUp, Check, Eye, EyeOff, Filter, Layers, Search, X } from 'lucide-react'
import type { ReactNode } from 'react'
import type { Status, Tag, User } from '../../../../core/types'
import { Avatar } from '../../components/ui/Avatar'
import { MenuItem, MenuLabel, MenuSeparator } from '../../components/ui/Menu'
import { Popover, usePopover } from '../../components/ui/Popover'
import { PRIORITIES } from '../../lib/constants'
import { PriorityIcon, StatusDot, TagChip } from './cells'
import type { GroupBy } from './TaskTable'
import { GROUP_LABELS, SORT_LABELS, activeFilterCount, type DueFilter, type SortKey, type ViewSettings } from './viewSettings'

const tbBtn = (active = false) =>
  `flex items-center gap-1.5 rounded-md px-2 py-1 text-[13px] ${
    active ? 'bg-brand-50 text-brand-700 dark:bg-brand-950/50 dark:text-brand-300' : 'text-slate-600 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800'
  }`

interface Props {
  view: ViewSettings
  onChange(v: ViewSettings): void
  text: string
  onText(t: string): void
  statuses: Status[]
  users: User[]
  tags: Tag[]
  hideGroup?: boolean
  extra?: ReactNode
}

export function Toolbar({ view, onChange, text, onText, statuses, users, tags, hideGroup, extra }: Props) {
  const fp = usePopover()
  const gp = usePopover()
  const sp = usePopover()
  const nFilters = activeFilterCount(view)
  const setF = <K extends keyof ViewSettings['filters']>(k: K, v: ViewSettings['filters'][K]) => onChange({ ...view, filters: { ...view.filters, [k]: v } })
  const toggleIn = <T,>(arr: T[], v: T) => (arr.includes(v) ? arr.filter((x) => x !== v) : [...arr, v])
  const statusNames = [...new Map(statuses.map((s) => [s.name.toLocaleLowerCase('tr'), s])).values()]
  const tick = (on: boolean) => (on ? <Check size={14} className="text-brand-600" /> : null)

  return (
    <div className="flex flex-wrap items-center gap-1">
      <div className="relative mr-1">
        <Search size={14} className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-slate-400" />
        <input
          value={text}
          onChange={(e) => onText(e.target.value)}
          placeholder="Görevlerde ara…"
          className="w-48 rounded-md border border-slate-200 bg-transparent py-1 pl-7 pr-6 text-[13px] outline-none focus:border-brand-400 focus:ring-2 focus:ring-brand-500/20 dark:border-slate-700"
        />
        {text && (
          <button onClick={() => onText('')} className="absolute right-1.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600" aria-label="Temizle">
            <X size={13} />
          </button>
        )}
      </div>

      <button ref={fp.ref} onClick={fp.toggle} className={tbBtn(nFilters > 0)}>
        <Filter size={14} /> Filtre{nFilters > 0 && <span className="rounded bg-brand-600 px-1 text-[11px] font-semibold text-white">{nFilters}</span>}
      </button>
      <Popover open={fp.open} onClose={fp.close} anchor={fp.ref} className="w-72">
        <div className="max-h-[70vh] overflow-y-auto">
          <MenuLabel>Durum</MenuLabel>
          {statusNames.map((s) => (
            <MenuItem key={s.id} icon={<StatusDot status={s} size={12} />} hint={tick(view.filters.statusNames.includes(s.name))} onClick={() => setF('statusNames', toggleIn(view.filters.statusNames, s.name))}>
              {s.name}
            </MenuItem>
          ))}
          <MenuSeparator />
          <MenuLabel>Öncelik</MenuLabel>
          {[...PRIORITIES.map((p) => [p.value, p.label] as const), [null, 'Öncelik yok'] as const].map(([v, label]) => (
            <MenuItem key={String(v)} icon={<PriorityIcon priority={v} size={13} />} hint={tick(view.filters.priorities.includes(v))} onClick={() => setF('priorities', toggleIn(view.filters.priorities, v))}>
              {label}
            </MenuItem>
          ))}
          <MenuSeparator />
          <MenuLabel>Atanan</MenuLabel>
          {users.map((u) => (
            <MenuItem key={u.id} icon={<Avatar user={u} size={16} />} hint={tick(view.filters.assigneeIds.includes(u.id))} onClick={() => setF('assigneeIds', toggleIn(view.filters.assigneeIds, u.id))}>
              {u.name}
            </MenuItem>
          ))}
          {tags.length > 0 && (
            <>
              <MenuSeparator />
              <MenuLabel>Etiket</MenuLabel>
              {tags.map((t) => (
                <MenuItem key={t.id} hint={tick(view.filters.tagIds.includes(t.id))} onClick={() => setF('tagIds', toggleIn(view.filters.tagIds, t.id))}>
                  <TagChip tag={t} />
                </MenuItem>
              ))}
            </>
          )}
          <MenuSeparator />
          <MenuLabel>Bitiş tarihi</MenuLabel>
          {(
            [
              ['overdue', 'Gecikenler'],
              ['today', 'Bugün'],
              ['week', 'Önümüzdeki 7 gün'],
              ['none', 'Tarihi olmayanlar']
            ] as [DueFilter, string][]
          ).map(([v, label]) => (
            <MenuItem key={v} hint={tick(view.filters.due === v)} onClick={() => setF('due', view.filters.due === v ? null : v)}>
              {label}
            </MenuItem>
          ))}
          {nFilters > 0 && (
            <>
              <MenuSeparator />
              <MenuItem icon={<X size={14} />} onClick={() => onChange({ ...view, filters: { statusNames: [], priorities: [], assigneeIds: [], tagIds: [], due: null } })}>
                Tüm filtreleri temizle
              </MenuItem>
            </>
          )}
        </div>
      </Popover>

      {!hideGroup && (
        <>
          <button ref={gp.ref} onClick={gp.toggle} className={tbBtn(view.groupBy !== 'status')}>
            <Layers size={14} /> Grupla: {GROUP_LABELS[view.groupBy]}
          </button>
          <Popover open={gp.open} onClose={gp.close} anchor={gp.ref}>
            {(Object.keys(GROUP_LABELS) as GroupBy[]).map((g) => (
              <MenuItem key={g} hint={tick(view.groupBy === g)} onClick={() => (gp.close(), onChange({ ...view, groupBy: g }))}>
                {GROUP_LABELS[g]}
              </MenuItem>
            ))}
          </Popover>
        </>
      )}

      <button ref={sp.ref} onClick={sp.toggle} className={tbBtn(view.sort !== 'position')}>
        <ArrowDownUp size={14} /> {view.sort === 'position' ? 'Sırala' : SORT_LABELS[view.sort]}
      </button>
      <Popover open={sp.open} onClose={sp.close} anchor={sp.ref}>
        {(Object.keys(SORT_LABELS) as SortKey[]).map((k) => (
          <MenuItem key={k} hint={tick(view.sort === k)} onClick={() => onChange({ ...view, sort: k })}>
            {SORT_LABELS[k]}
          </MenuItem>
        ))}
        {view.sort !== 'position' && (
          <>
            <MenuSeparator />
            <MenuItem hint={tick(view.sortDir === 'asc')} onClick={() => onChange({ ...view, sortDir: 'asc' })}>
              Artan
            </MenuItem>
            <MenuItem hint={tick(view.sortDir === 'desc')} onClick={() => onChange({ ...view, sortDir: 'desc' })}>
              Azalan
            </MenuItem>
          </>
        )}
      </Popover>

      <button onClick={() => onChange({ ...view, showDone: !view.showDone })} className={tbBtn(!view.showDone)} title="Tamamlanan görevler">
        {view.showDone ? <Eye size={14} /> : <EyeOff size={14} />} Tamamlananlar
      </button>
      {extra}
    </div>
  )
}

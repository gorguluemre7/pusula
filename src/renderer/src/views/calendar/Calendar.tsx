import { addDays, addMonths, addWeeks, endOfMonth, endOfWeek, format, isSameMonth, startOfMonth, startOfWeek } from 'date-fns'
import { tr } from 'date-fns/locale'
import { ChevronLeft, ChevronRight, Inbox, Plus, Diamond } from 'lucide-react'
import { useMemo, useState, type DragEvent } from 'react'
import { daysBetween, shiftByDays } from '../../../../core/recurrence'
import type { TaskFilterInput } from '../../../../core/schemas'
import type { Status, TaskSummary, User } from '../../../../core/types'
import { InlineInput } from '../../components/ui/InlineInput'
import { api, useAction, useTasks, useViewSettings, queryClient } from '../../lib/api'
import { toLocalDate, today } from '../../lib/dates'
import { useUi } from '../../store'
import { PriorityIcon, StatusDot } from '../list/cells'

const MIME = 'application/x-pusula-cal'
type Mode = 'month' | 'week'

export function Calendar({ scopeId, filter, listIds, singleListId, statuses }: { scopeId: string; filter: TaskFilterInput; listIds: string[]; singleListId: string | null; statuses: Status[]; users: User[] }) {
  const run = useAction()
  const { data: saved } = useViewSettings<{ mode: Mode }>(scopeId, 'calendar', { mode: 'month' })
  const mode = saved?.mode ?? 'month'
  const setMode = (m: Mode) => {
    queryClient.setQueryData(['view', scopeId, 'calendar'], { mode: m })
    void api.settings.setView(scopeId, 'calendar', { mode: m })
  }
  const [cursor, setCursor] = useState(() => new Date())
  const [overDay, setOverDay] = useState<string | null>(null)
  const [adding, setAdding] = useState<string | null>(null)
  const [showInbox, setShowInbox] = useState(true)

  const days = useMemo(() => {
    const start = mode === 'month' ? startOfWeek(startOfMonth(cursor), { weekStartsOn: 1 }) : startOfWeek(cursor, { weekStartsOn: 1 })
    const end = mode === 'month' ? endOfWeek(endOfMonth(cursor), { weekStartsOn: 1 }) : endOfWeek(cursor, { weekStartsOn: 1 })
    const out: Date[] = []
    for (let d = start; d <= end; d = addDays(d, 1)) out.push(d)
    return out
  }, [cursor, mode])
  const from = toLocalDate(days[0])
  const to = toLocalDate(days.at(-1)!)

  // Tarih aralığındaki tüm görevler (alt görevler ve tamamlananlar dahil)
  const base: TaskFilterInput = { ...filter, parentId: 'all', limit: 2000, sort: 'dueDate', sortDir: 'asc' }
  const { data: dated = [] } = useTasks({ ...base, includeDone: true, statusTypes: filter.statusTypes, dueFrom: from, dueTo: to })
  const { data: undated = [] } = useTasks({ ...base, noDueDate: true, includeDone: false, dueFrom: undefined, dueTo: undefined })

  const byDay = useMemo(() => {
    const m = new Map<string, TaskSummary[]>()
    for (const t of dated) {
      if (!t.dueDate) continue
      const k = t.dueDate.slice(0, 10)
      m.set(k, [...(m.get(k) ?? []), t])
    }
    for (const arr of m.values()) arr.sort((a, b) => (a.dueDate ?? '').localeCompare(b.dueDate ?? '') || (a.priority ?? 9) - (b.priority ?? 9))
    return m
  }, [dated])

  const all = useMemo(() => [...dated, ...undated], [dated, undated])
  const drop = async (e: DragEvent, day: string | null) => {
    e.preventDefault()
    setOverDay(null)
    const id = e.dataTransfer.getData(MIME)
    const t = all.find((x) => x.id === id)
    if (!t) return
    if (day === null) return void run(() => api.tasks.update(t.id, { dueDate: null }))
    if (t.dueDate?.slice(0, 10) === day) return
    const due = t.dueDate && t.dueDate.length > 10 ? `${day}${t.dueDate.slice(10)}` : day
    const patch: { dueDate: string; startDate?: string } = { dueDate: due }
    // Başlangıç tarihi varsa aradaki süre korunur
    if (t.startDate && t.dueDate) patch.startDate = shiftByDays(t.startDate, daysBetween(t.dueDate.slice(0, 10), day))
    await run(() => api.tasks.update(t.id, patch))
  }

  const addListId = singleListId ?? listIds[0]
  const todayStr = today()
  const title = mode === 'month' ? format(cursor, 'LLLL yyyy', { locale: tr }) : `${format(days[0], 'd MMM', { locale: tr })} – ${format(days.at(-1)!, 'd MMM yyyy', { locale: tr })}`
  const step = (n: number) => setCursor((c) => (mode === 'month' ? addMonths(c, n) : addWeeks(c, n)))
  const doneIds = new Set(statuses.filter((s) => s.type === 'done').map((s) => s.id))

  return (
    <div className="flex h-full gap-3">
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="mb-2 flex items-center gap-2">
          <button onClick={() => setCursor(new Date())} className="rounded-md border border-slate-200 px-2.5 py-1 text-[13px] hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-900">
            Bugün
          </button>
          <button onClick={() => step(-1)} className="rounded-md p-1 hover:bg-slate-100 dark:hover:bg-slate-800" aria-label="Önceki">
            <ChevronLeft size={16} />
          </button>
          <button onClick={() => step(1)} className="rounded-md p-1 hover:bg-slate-100 dark:hover:bg-slate-800" aria-label="Sonraki">
            <ChevronRight size={16} />
          </button>
          <h2 className="text-[15px] font-semibold capitalize">{title}</h2>
          <div className="ml-auto flex rounded-md bg-slate-100 p-0.5 text-[12px] dark:bg-slate-800">
            {(
              [
                ['month', 'Ay'],
                ['week', 'Hafta']
              ] as const
            ).map(([m, l]) => (
              <button key={m} onClick={() => setMode(m)} className={`rounded px-2.5 py-0.5 ${mode === m ? 'bg-white font-medium shadow-sm dark:bg-slate-700' : 'text-slate-500'}`}>
                {l}
              </button>
            ))}
          </div>
          <button onClick={() => setShowInbox(!showInbox)} title="Tarihsiz görevler" className={`flex items-center gap-1 rounded-md px-2 py-1 text-[12px] ${showInbox ? 'bg-brand-50 text-brand-700 dark:bg-brand-950/50 dark:text-brand-300' : 'text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800'}`}>
            <Inbox size={14} /> {undated.length}
          </button>
        </div>
        <div className="grid grid-cols-7 border-b border-slate-200 text-[11px] font-medium uppercase tracking-wide text-slate-400 dark:border-slate-800">
          {['Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt', 'Paz'].map((d) => (
            <div key={d} className="px-2 py-1">
              {d}
            </div>
          ))}
        </div>
        <div className={`grid flex-1 grid-cols-7 border-l border-slate-200 dark:border-slate-800 ${mode === 'month' ? 'auto-rows-fr' : ''}`}>
          {days.map((d) => {
            const key = toLocalDate(d)
            const items = byDay.get(key) ?? []
            const outside = mode === 'month' && !isSameMonth(d, cursor)
            const max = mode === 'month' ? 4 : 50
            return (
              <div
                key={key}
                onDragOver={(e) => {
                  if (!e.dataTransfer.types.includes(MIME)) return
                  e.preventDefault()
                  if (overDay !== key) setOverDay(key)
                }}
                onDrop={(e) => void drop(e, key)}
                onDoubleClick={() => addListId && setAdding(key)}
                className={`group relative flex min-h-24 flex-col border-b border-r border-slate-200 p-1 dark:border-slate-800 ${overDay === key ? 'bg-brand-50 dark:bg-brand-950/40' : outside ? 'bg-slate-50/70 dark:bg-slate-900/40' : ''}`}
              >
                <div className="mb-0.5 flex items-center justify-between px-1">
                  <span className={`grid size-6 place-items-center rounded-full text-[12px] ${key === todayStr ? 'bg-brand-600 font-semibold text-white' : outside ? 'text-slate-300 dark:text-slate-600' : 'text-slate-600 dark:text-slate-300'}`}>{d.getDate()}</span>
                  {addListId && (
                    <button onClick={() => setAdding(key)} className="rounded p-0.5 text-slate-400 opacity-0 hover:bg-slate-200 group-hover:opacity-100 dark:hover:bg-slate-800" aria-label="Görev ekle">
                      <Plus size={13} />
                    </button>
                  )}
                </div>
                <div className="min-h-0 space-y-0.5 overflow-hidden">
                  {items.slice(0, max).map((t) => (
                    <Chip key={t.id} task={t} done={doneIds.has(t.status.id) || t.status.type === 'done'} />
                  ))}
                  {items.length > max && (
                    <button onClick={() => (setCursor(d), setMode('week'))} className="px-1 text-[11px] text-slate-500 hover:underline">
                      +{items.length - max} daha
                    </button>
                  )}
                </div>
                {adding === key && addListId && (
                  <div className="absolute inset-x-1 top-8 z-10 rounded-md bg-white p-1 shadow-lg ring-1 ring-slate-200 dark:bg-slate-900 dark:ring-slate-700">
                    <InlineInput placeholder="Görev adı — Enter" onSubmit={(title) => (setAdding(null), void run(() => api.tasks.create({ listId: addListId, title, dueDate: key })))} onCancel={() => setAdding(null)} />
                  </div>
                )}
              </div>
            )
          })}
        </div>
      </div>
      {showInbox && (
        <div
          onDragOver={(e) => e.dataTransfer.types.includes(MIME) && e.preventDefault()}
          onDrop={(e) => void drop(e, null)}
          className="flex w-60 shrink-0 flex-col rounded-xl bg-slate-100/70 dark:bg-slate-900/70"
        >
          <div className="px-3 pb-1 pt-3 text-[12px] font-semibold text-slate-600 dark:text-slate-300">Tarihsiz görevler</div>
          <div className="px-3 pb-2 text-[11px] text-slate-400">Bir güne sürükleyerek planla</div>
          <div className="flex-1 space-y-1 overflow-y-auto px-2 pb-2">
            {undated.map((t) => (
              <Chip key={t.id} task={t} done={false} roomy />
            ))}
            {!undated.length && <div className="px-1 text-[12px] text-slate-400">Hepsi planlanmış 🎉</div>}
          </div>
        </div>
      )}
    </div>
  )
}

function Chip({ task, done, roomy }: { task: TaskSummary; done: boolean; roomy?: boolean }) {
  const openTask = useUi((s) => s.openTask)
  const time = task.dueDate && task.dueDate.length > 10 ? task.dueDate.slice(11, 16) : null
  return (
    <div
      draggable
      onDragStart={(e) => e.dataTransfer.setData(MIME, task.id)}
      onClick={(e) => (e.stopPropagation(), openTask(task.id))}
      onDoubleClick={(e) => e.stopPropagation()}
      title={task.title}
      className={`flex cursor-pointer items-center gap-1 rounded px-1.5 text-[12px] hover:ring-1 hover:ring-brand-300 ${roomy ? 'bg-white py-1.5 shadow-sm dark:bg-slate-950' : 'py-0.5'} ${done ? 'text-slate-400 line-through' : ''}`}
      style={roomy ? undefined : { background: `${task.status.color}22` }}
    >
      <StatusDot status={task.status} size={10} />
      {time && <span className="text-[11px] tabular-nums text-slate-500">{time}</span>}
      <span className="min-w-0 flex-1 truncate">
        {task.taskType === 'milestone' && <Diamond size={12} className="mr-1 inline -translate-y-px text-amber-500" />}
        {task.title}
      </span>
      {task.priority && task.priority <= 2 && <PriorityIcon priority={task.priority} size={11} />}
    </div>
  )
}

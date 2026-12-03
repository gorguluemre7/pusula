import { useQuery } from '@tanstack/react-query'
import { addDays, differenceInCalendarDays, format, getISOWeek, startOfMonth } from 'date-fns'
import { tr as trLocale } from 'date-fns/locale'
import { ChevronRight, Diamond } from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type PointerEvent as RPointerEvent } from 'react'
import { shiftByDays } from '../../../../core/recurrence'
import type { TaskFilterInput } from '../../../../core/schemas'
import type { TaskSummary } from '../../../../core/types'
import { api, useAction, useTasks, useViewSettings, queryClient } from '../../lib/api'
import { parseLocal, today, toLocalDate } from '../../lib/dates'
import { useUi } from '../../store'

type Zoom = 'day' | 'week' | 'month'
const DAY_W: Record<Zoom, number> = { day: 34, week: 14, month: 5 }
const ROW_H = 32
const LEFT_W = 300
const HEAD_H = 46

interface Row {
  task: TaskSummary
  depth: number
  start: string | null
  end: string | null
}
type Drag = { id: string; mode: 'move' | 'start' | 'end'; x0: number; delta: number } | null

const d10 = (s: string) => s.slice(0, 10)

/** Zaman çizelgesi (Gantt): çubuklar başlangıç–bitiş, kilometre taşları elmas, bağımlılıklar ok olarak çizilir */
export function Gantt({ scopeId, filter, listIds }: { scopeId: string; filter: TaskFilterInput; listIds: string[] }) {
  const run = useAction()
  const openTask = useUi((s) => s.openTask)
  const { data: zoomData } = useViewSettings<{ zoom: Zoom }>(scopeId, 'gantt', { zoom: 'week' })
  const zoom = zoomData?.zoom ?? 'week'
  const setZoom = (z: Zoom) => {
    queryClient.setQueryData(['view', scopeId, 'gantt'], { zoom: z })
    void api.settings.setView(scopeId, 'gantt', { zoom: z })
  }
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set())
  const [drag, setDrag] = useState<Drag>(null)
  const scroller = useRef<HTMLDivElement>(null)

  const { data: tasks = [] } = useTasks({ ...filter, parentId: 'all', includeDone: filter.includeDone ?? true, sort: filter.sort ?? 'position', limit: 5000 })
  const { data: edges = [] } = useQuery({ queryKey: ['deps', listIds], queryFn: () => api.reports.dependencyEdges(listIds), enabled: listIds.length > 0 })

  const rows = useMemo<Row[]>(() => {
    const ids = new Set(tasks.map((t) => t.id))
    const kids = new Map<string, TaskSummary[]>()
    for (const t of tasks) if (t.parentId && ids.has(t.parentId)) kids.set(t.parentId, [...(kids.get(t.parentId) ?? []), t])
    const out: Row[] = []
    const walk = (t: TaskSummary, depth: number) => {
      const start = t.startDate ? d10(t.startDate) : t.dueDate ? d10(t.dueDate) : null
      const end = t.dueDate ? d10(t.dueDate) : start
      out.push({ task: t, depth, start: t.taskType === 'milestone' ? end : start, end })
      if (!collapsed.has(t.id)) for (const c of kids.get(t.id) ?? []) walk(c, depth + 1)
    }
    // Üst satırlar başlangıç tarihine göre (tarihsizler sonda), eşitlikte liste sırası korunur
    const key = (t: TaskSummary) => (t.startDate ?? t.dueDate ?? '9999').slice(0, 10)
    const roots = tasks.filter((t) => !t.parentId || !ids.has(t.parentId))
    roots.sort((a, b) => key(a).localeCompare(key(b)))
    for (const t of roots) walk(t, 0)
    return out
  }, [tasks, collapsed])
  const hasKids = useMemo(() => new Set(tasks.filter((t) => t.parentId).map((t) => t.parentId!)), [tasks])

  const now = today()
  const range = useMemo(() => {
    const dates = rows.flatMap((r) => [r.start, r.end]).filter(Boolean) as string[]
    const min = [now, ...dates].sort()[0]
    const max = [now, ...dates].sort().at(-1)!
    const pad = zoom === 'day' ? 7 : zoom === 'week' ? 14 : 45
    const from = shiftByDays(min, -pad)
    const days = Math.max(differenceInCalendarDays(parseLocal(max), parseLocal(from)) + pad * 2, zoom === 'month' ? 180 : 60)
    return { from, days }
  }, [rows, now, zoom])
  const dayW = DAY_W[zoom]
  const x = (d: string) => differenceInCalendarDays(parseLocal(d), parseLocal(range.from)) * dayW
  const width = range.days * dayW

  // İlk açılışta bugüne kaydır
  useEffect(() => {
    const el = scroller.current
    if (el) el.scrollLeft = Math.max(0, x(now) - (el.clientWidth - LEFT_W) / 3)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [zoom, range.from])

  const shifted = (r: Row) => {
    if (!drag || drag.id !== r.task.id || !r.start || !r.end) return { start: r.start, end: r.end }
    const dd = drag.delta
    if (drag.mode === 'move') return { start: shiftByDays(r.start, dd), end: shiftByDays(r.end, dd) }
    if (drag.mode === 'start') {
      const s = shiftByDays(r.start, dd)
      return { start: s > r.end ? r.end : s, end: r.end }
    }
    const e = shiftByDays(r.end, dd)
    return { start: r.start, end: e < r.start ? r.start : e }
  }

  const onPointerDown = (e: RPointerEvent, r: Row, mode: 'move' | 'start' | 'end') => {
    if (e.button !== 0) return
    e.stopPropagation()
    ;(e.target as HTMLElement).setPointerCapture(e.pointerId)
    setDrag({ id: r.task.id, mode, x0: e.clientX, delta: 0 })
  }
  const onPointerMove = (e: RPointerEvent) => {
    if (!drag) return
    const delta = Math.round((e.clientX - drag.x0) / dayW)
    if (delta !== drag.delta) setDrag({ ...drag, delta })
  }
  const onPointerUp = (r: Row) => {
    if (!drag) return
    const d = drag
    setDrag(null)
    if (d.delta === 0) {
      if (d.mode === 'move') openTask(r.task.id)
      return
    }
    const t = r.task
    const patch: { startDate?: string | null; dueDate?: string | null } = {}
    if (d.mode === 'move') {
      if (t.startDate) patch.startDate = shiftByDays(t.startDate, d.delta)
      if (t.dueDate) patch.dueDate = shiftByDays(t.dueDate, d.delta)
    } else if (d.mode === 'start') {
      const base = t.startDate ?? t.dueDate!
      const s = shiftByDays(base, d.delta)
      patch.startDate = t.dueDate && d10(s) > d10(t.dueDate) ? t.dueDate : s
    } else {
      const base = t.dueDate ?? t.startDate!
      const e = shiftByDays(base, d.delta)
      patch.dueDate = t.startDate && d10(e) < d10(t.startDate) ? t.startDate : e
    }
    void run(() => api.tasks.update(t.id, patch))
  }
  /** Tarihsiz göreve çizelgede çift tıklayınca o güne planla */
  const scheduleAt = (r: Row, clientX: number, el: HTMLElement) => {
    if (r.start) return
    const left = el.getBoundingClientRect().left
    const day = toLocalDate(addDays(parseLocal(range.from), Math.floor((clientX - left) / dayW)))
    void run(() => api.tasks.update(r.task.id, r.task.taskType === 'milestone' ? { dueDate: day } : { startDate: day, dueDate: day }))
  }

  // Başlık: üst satır ay, alt satır gün / hafta
  const header = useMemo(() => {
    const months: { label: string; left: number; w: number }[] = []
    const ticks: { label: string; left: number; w: number; weekend?: boolean }[] = []
    const from = parseLocal(range.from)
    for (let i = 0; i < range.days; i++) {
      const d = addDays(from, i)
      if (i === 0 || d.getDate() === 1) {
        const m0 = i === 0 ? d : startOfMonth(d)
        const next = new Date(m0.getFullYear(), m0.getMonth() + 1, 1)
        const len = Math.min(differenceInCalendarDays(next, d), range.days - i)
        months.push({ label: format(d, zoom === 'month' ? 'MMM yy' : 'LLLL yyyy', { locale: trLocale }), left: i * dayW, w: len * dayW })
      }
      if (zoom === 'day') ticks.push({ label: String(d.getDate()), left: i * dayW, w: dayW, weekend: d.getDay() === 0 || d.getDay() === 6 })
      else if (zoom === 'week' && d.getDay() === 1) ticks.push({ label: `H${getISOWeek(d)}`, left: i * dayW, w: 7 * dayW })
    }
    return { months, ticks }
  }, [range, zoom, dayW])

  const rowIndex = new Map(rows.map((r, i) => [r.task.id, i]))
  const arrows = edges
    .map((e) => {
      const a = rowIndex.get(e.dependsOnId)
      const b = rowIndex.get(e.taskId)
      if (a === undefined || b === undefined) return null
      const ra = shifted(rows[a])
      const rb = shifted(rows[b])
      if (!ra.end || !rb.start) return null
      const x1 = x(ra.end) + dayW
      const y1 = a * ROW_H + ROW_H / 2
      const x2 = x(rb.start)
      const y2 = b * ROW_H + ROW_H / 2
      const late = d10(rb.start) < d10(ra.end)
      const mid = Math.max(x1 + 8, Math.min(x2 - 8, x1 + 8))
      const path = x2 - 8 > x1 ? `M${x1},${y1} H${mid} V${y2} H${x2 - 2}` : `M${x1},${y1} h8 V${(y1 + y2) / 2} H${x2 - 10} V${y2} H${x2 - 2}`
      return { key: `${e.dependsOnId}-${e.taskId}`, path, late }
    })
    .filter(Boolean) as { key: string; path: string; late: boolean }[]

  const undated = rows.filter((r) => !r.start).length

  return (
    <div className="flex h-full flex-col pt-1">
      <div className="mb-2 flex items-center gap-2 text-[12px]">
        <div className="flex rounded-lg bg-slate-100 p-0.5 dark:bg-slate-800">
          {(['day', 'week', 'month'] as Zoom[]).map((z) => (
            <button key={z} onClick={() => setZoom(z)} className={`rounded-md px-2.5 py-1 ${zoom === z ? 'bg-white font-medium shadow-sm dark:bg-slate-700' : 'text-slate-500'}`}>
              {z === 'day' ? 'Gün' : z === 'week' ? 'Hafta' : 'Ay'}
            </button>
          ))}
        </div>
        <button
          onClick={() => {
            const el = scroller.current
            if (el) el.scrollTo({ left: Math.max(0, x(now) - (el.clientWidth - LEFT_W) / 3), behavior: 'smooth' })
          }}
          className="rounded-md border border-slate-200 px-2.5 py-1 hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800"
        >
          Bugün
        </button>
        <span className="ml-2 text-slate-400">Çubuğu sürükleyerek taşı, kenarlarından uzat/kısalt. {undated > 0 && `${undated} tarihsiz görev: satırına çift tıklayarak planla.`}</span>
      </div>

      <div ref={scroller} className="relative flex-1 overflow-auto rounded-xl border border-slate-200 dark:border-slate-800" onPointerMove={onPointerMove}>
        <div style={{ width: LEFT_W + width, minHeight: '100%' }} className="relative">
          {/* Başlık */}
          <div className="sticky top-0 z-20 flex bg-white dark:bg-slate-950" style={{ height: HEAD_H }}>
            <div className="sticky left-0 z-30 flex shrink-0 items-end border-b border-r border-slate-200 bg-white px-3 pb-1.5 text-[11px] font-medium uppercase tracking-wide text-slate-400 dark:border-slate-800 dark:bg-slate-950" style={{ width: LEFT_W }}>
              Görev
            </div>
            <div className="relative border-b border-slate-200 dark:border-slate-800" style={{ width }}>
              {header.months.map((m) => (
                <div key={m.left} className="absolute top-0 truncate border-l border-slate-200 px-2 pt-1 text-[11px] font-medium capitalize text-slate-600 dark:border-slate-800 dark:text-slate-300" style={{ left: m.left, width: m.w, height: 22 }}>
                  {m.label}
                </div>
              ))}
              {header.ticks.map((t) => (
                <div key={t.left} className={`absolute bottom-0 border-l border-slate-100 text-center text-[10px] leading-6 text-slate-400 dark:border-slate-800/70 ${t.weekend ? 'bg-slate-50 dark:bg-slate-900' : ''}`} style={{ left: t.left, width: t.w, height: 24 }}>
                  {t.label}
                </div>
              ))}
              <div className="absolute bottom-0 h-6 w-px bg-red-500" style={{ left: x(now) + dayW / 2 }} />
            </div>
          </div>

          {/* Gövde */}
          <div className="relative">
            <div className="pointer-events-none absolute top-0 bottom-0" style={{ left: LEFT_W, width }}>
              {zoom === 'day' && header.ticks.filter((t) => t.weekend).map((t) => <div key={t.left} className="absolute top-0 bottom-0 bg-slate-50 dark:bg-slate-900/60" style={{ left: t.left, width: t.w }} />)}
              {zoom === 'week' && header.ticks.map((t) => <div key={t.left} className="absolute top-0 bottom-0 border-l border-slate-100 dark:border-slate-800/60" style={{ left: t.left }} />)}
              <div className="absolute top-0 bottom-0 w-px bg-red-500/70" style={{ left: x(now) + dayW / 2 }} />
              <svg className="absolute inset-0 overflow-visible" width={width} height={rows.length * ROW_H}>
                <defs>
                  <marker id="g-arrow" viewBox="0 0 6 6" refX="5" refY="3" markerWidth="6" markerHeight="6" orient="auto">
                    <path d="M0,0 L6,3 L0,6 z" fill="#94a3b8" />
                  </marker>
                  <marker id="g-arrow-late" viewBox="0 0 6 6" refX="5" refY="3" markerWidth="6" markerHeight="6" orient="auto">
                    <path d="M0,0 L6,3 L0,6 z" fill="#ef4444" />
                  </marker>
                </defs>
                {arrows.map((a) => (
                  <path key={a.key} d={a.path} fill="none" stroke={a.late ? '#ef4444' : '#94a3b8'} strokeWidth={1.5} markerEnd={`url(#${a.late ? 'g-arrow-late' : 'g-arrow'})`} />
                ))}
              </svg>
            </div>

            {rows.map((r) => {
              const t = r.task
              const s = shifted(r)
              const done = t.status.type === 'done'
              const milestone = t.taskType === 'milestone'
              return (
                <div key={t.id} className="group flex border-b border-slate-100 dark:border-slate-800/60" style={{ height: ROW_H }}>
                  <div
                    className="sticky left-0 z-10 flex shrink-0 cursor-pointer items-center gap-1.5 border-r border-slate-200 bg-white pr-2 text-[13px] group-hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-950 dark:group-hover:bg-slate-900"
                    style={{ width: LEFT_W, paddingLeft: 8 + r.depth * 16 }}
                    onClick={() => openTask(t.id)}
                  >
                    {hasKids.has(t.id) ? (
                      <button
                        onClick={(e) => {
                          e.stopPropagation()
                          setCollapsed((c) => {
                            const n = new Set(c)
                            if (n.has(t.id)) n.delete(t.id)
                            else n.add(t.id)
                            return n
                          })
                        }}
                        className="rounded p-0.5 text-slate-400 hover:bg-slate-200 dark:hover:bg-slate-700"
                      >
                        <ChevronRight size={13} className={collapsed.has(t.id) ? '' : 'rotate-90'} />
                      </button>
                    ) : (
                      <span className="w-[17px]" />
                    )}
                    {milestone ? <Diamond size={12} className="shrink-0 text-amber-500" /> : <span className="size-2 shrink-0 rounded-full" style={{ background: t.status.color }} />}
                    <span className={`truncate ${done ? 'text-slate-400 line-through' : ''}`}>{t.title}</span>
                    {!r.start && <span className="ml-auto shrink-0 text-[10px] text-slate-400">tarih yok</span>}
                  </div>
                  <div className="relative" style={{ width }} onDoubleClick={(e) => scheduleAt(r, e.clientX, e.currentTarget)}>
                    {s.start && s.end && !milestone && (
                      <div
                        className={`absolute top-[7px] flex h-[18px] cursor-grab items-center rounded-[5px] text-[11px] text-white shadow-sm active:cursor-grabbing ${done ? 'opacity-50' : ''} ${drag?.id === t.id ? 'ring-2 ring-brand-400' : ''}`}
                        style={{ left: x(s.start), width: Math.max(dayW, x(s.end) - x(s.start) + dayW), background: t.status.color }}
                        title={`${t.title}\n${s.start === s.end ? s.start : `${s.start} → ${s.end}`} · ${t.status.name}`}
                        onPointerDown={(e) => onPointerDown(e, r, 'move')}
                        onPointerUp={() => onPointerUp(r)}
                      >
                        <span className="absolute inset-y-0 left-0 w-1.5 cursor-ew-resize" onPointerDown={(e) => onPointerDown(e, r, 'start')} onPointerUp={(e) => { e.stopPropagation(); onPointerUp(r) }} />
                        {zoom !== 'month' && <span className="pointer-events-none truncate px-2">{x(s.end) - x(s.start) + dayW > 60 ? t.title : ''}</span>}
                        <span className="absolute inset-y-0 right-0 w-1.5 cursor-ew-resize" onPointerDown={(e) => onPointerDown(e, r, 'end')} onPointerUp={(e) => { e.stopPropagation(); onPointerUp(r) }} />
                      </div>
                    )}
                    {s.end && milestone && (
                      <div
                        className="absolute top-[8px] flex cursor-grab items-center gap-1.5 active:cursor-grabbing"
                        style={{ left: x(s.end) + dayW / 2 - 8 }}
                        title={`Kilometre taşı: ${t.title}\n${s.end}`}
                        onPointerDown={(e) => onPointerDown(e, r, 'move')}
                        onPointerUp={() => onPointerUp(r)}
                      >
                        <span className={`size-3.5 rotate-45 rounded-[3px] border-2 border-white dark:border-slate-950 ${done ? 'bg-emerald-500' : 'bg-amber-500'}`} />
                        <span className="whitespace-nowrap text-[11px] font-medium text-slate-600 dark:text-slate-300">{t.title}</span>
                      </div>
                    )}
                  </div>
                </div>
              )
            })}
            {rows.length === 0 && <div className="p-10 text-center text-sm text-slate-400">Bu kapsamda görev yok.</div>}
          </div>
        </div>
      </div>
    </div>
  )
}

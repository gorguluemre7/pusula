import { useQuery } from '@tanstack/react-query'
import { AlertTriangle, CalendarClock, CheckCircle2, Circle, Clock, Diamond, UserX } from 'lucide-react'
import { format } from 'date-fns'
import { tr as trLocale } from 'date-fns/locale'
import type { ReactNode } from 'react'
import type { Overview as OverviewData, User } from '../../../../core/types'
import { Avatar } from '../../components/ui/Avatar'
import { rangeLabel } from '../../components/SprintDialogs'
import { api } from '../../lib/api'
import { parseLocal, today } from '../../lib/dates'
import { formatMinutes, formatSeconds } from '../../lib/duration'
import { useUi } from '../../store'

export const useOverview = (listIds: string[], enabled = true) =>
  useQuery({ queryKey: ['overview', listIds], queryFn: () => api.reports.overview(listIds), enabled: enabled && listIds.length > 0 })

const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0)

function Card({ title, children, className = '' }: { title: string; children: ReactNode; className?: string }) {
  return (
    <section className={`rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900 ${className}`}>
      <h3 className="mb-3 text-[13px] font-semibold text-slate-700 dark:text-slate-200">{title}</h3>
      {children}
    </section>
  )
}

function Stat({ icon, label, value, sub, tone = '' }: { icon: ReactNode; label: string; value: ReactNode; sub?: ReactNode; tone?: string }) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white px-4 py-3 dark:border-slate-800 dark:bg-slate-900">
      <div className="flex items-center gap-1.5 text-[12px] text-slate-500">
        {icon}
        {label}
      </div>
      <div className={`mt-1 text-2xl font-semibold tabular-nums ${tone}`}>{value}</div>
      {sub && <div className="text-[11px] text-slate-500">{sub}</div>}
    </div>
  )
}

/** Yatay çubuk satırı: etiket metin renginde, renk yalnız işarette */
function BarRow({ label, value, max, color, hint, lead }: { label: string; value: number; max: number; color: string; hint?: string; lead?: ReactNode }) {
  return (
    <div className="group flex items-center gap-2 py-1 text-[12px]" title={hint ?? `${label}: ${value}`}>
      {lead}
      <span className="w-28 shrink-0 truncate text-slate-600 dark:text-slate-300">{label}</span>
      <div className="h-2 flex-1 rounded-full bg-slate-100 dark:bg-slate-800">
        <div className="h-2 rounded-full transition-[width] group-hover:opacity-80" style={{ width: `${Math.max(value ? 3 : 0, pct(value, max))}%`, background: color }} />
      </div>
      <span className="w-8 shrink-0 text-right tabular-nums text-slate-700 dark:text-slate-200">{value}</span>
    </div>
  )
}

export function ProgressBar({ done, total, className = '' }: { done: number; total: number; className?: string }) {
  return (
    <div className={`h-1.5 rounded-full bg-slate-100 dark:bg-slate-800 ${className}`} title={`${done}/${total} tamamlandı (%${pct(done, total)})`}>
      <div className="h-1.5 rounded-full bg-emerald-500" style={{ width: `${pct(done, total)}%` }} />
    </div>
  )
}

/** Kapsamın (liste / klasör / Alan) özet panosu — ClickUp "Overview" görünümünün karşılığı */
export function Overview({ listIds, users }: { listIds: string[]; users: User[] }) {
  const { data } = useOverview(listIds)
  const openTask = useUi((s) => s.openTask)
  const navigate = useUi((s) => s.navigate)
  if (!data) return null
  const o: OverviewData = data
  if (o.total === 0) return <div className="py-16 text-center text-sm text-slate-400">Bu kapsamda henüz görev yok.</div>

  const maxStatus = Math.max(...o.byStatus.map((s) => s.count))
  const maxAssignee = Math.max(1, ...o.byAssignee.map((a) => a.count), o.unassigned)
  const maxPriority = Math.max(1, ...o.byPriority.map((p) => p.count))
  const maxDaily = Math.max(1, ...o.daily.flatMap((d) => [d.created, d.completed]))
  const now = today()

  return (
    <div className="space-y-4 pt-2">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <Stat icon={<Circle size={13} />} label="Açık" value={o.open} sub={`toplam ${o.total}`} />
        <Stat icon={<CheckCircle2 size={13} />} label="Tamamlanan" value={`%${pct(o.done, o.total)}`} sub={`${o.done} görev`} />
        <Stat icon={<AlertTriangle size={13} />} label="Geciken" value={o.overdue} tone={o.overdue ? 'text-red-600 dark:text-red-400' : ''} />
        <Stat icon={<CalendarClock size={13} />} label="Bugün / 7 gün" value={`${o.dueToday} / ${o.dueThisWeek}`} />
        <Stat icon={<UserX size={13} />} label="Atanmamış" value={o.unassigned} sub="açık görev" />
        <Stat icon={<Clock size={13} />} label="Harcanan / tahmin" value={formatSeconds(o.spentSec) || '0'} sub={o.estimateMin ? `tahmin ${formatMinutes(o.estimateMin)}` : 'tahmin yok'} />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Durumlara göre">
          <div className="mb-3 flex h-3 gap-[2px] overflow-hidden rounded-full">
            {o.byStatus.map((s) => (
              <div key={s.key} title={`${s.label}: ${s.count} (%${pct(s.count, o.total)})`} style={{ flex: s.count, background: s.color }} />
            ))}
          </div>
          {o.byStatus.map((s) => (
            <BarRow key={s.key} label={s.label} value={s.count} max={maxStatus} color={s.color} lead={<span className="size-2 shrink-0 rounded-full" style={{ background: s.color }} />} />
          ))}
        </Card>

        <Card title="Kişilere göre iş yükü (açık görevler)">
          {o.byAssignee.map((a) => {
            const u = users.find((x) => x.id === a.key)
            return (
              <BarRow
                key={a.key}
                label={a.label}
                value={a.count}
                max={maxAssignee}
                color="var(--color-brand-500)"
                hint={`${a.label}: ${a.count} görev${a.estimateMin ? ` · tahmin ${formatMinutes(a.estimateMin)}` : ''}${a.spentSec ? ` · harcanan ${formatSeconds(a.spentSec)}` : ''}`}
                lead={u ? <Avatar user={u} size={18} /> : undefined}
              />
            )
          })}
          {o.unassigned > 0 && <BarRow label="Atanmamış" value={o.unassigned} max={maxAssignee} color="#94a3b8" lead={<span className="size-[18px] shrink-0" />} />}
          {!o.byAssignee.length && !o.unassigned && <div className="text-[12px] text-slate-400">Açık görev yok</div>}
        </Card>

        <Card title="Son 14 gün">
          <div className="flex h-32 items-end gap-1">
            {o.daily.map((d) => (
              <div key={d.date} className="group flex h-full flex-1 items-end justify-center gap-[2px]" title={`${format(parseLocal(d.date), 'd MMM', { locale: trLocale })}: ${d.created} oluşturuldu, ${d.completed} tamamlandı`}>
                <div className="w-1/2 max-w-2.5 rounded-t-[3px] bg-slate-300 group-hover:opacity-80 dark:bg-slate-600" style={{ height: `${pct(d.created, maxDaily)}%` }} />
                <div className="w-1/2 max-w-2.5 rounded-t-[3px] bg-emerald-500 group-hover:opacity-80" style={{ height: `${pct(d.completed, maxDaily)}%` }} />
              </div>
            ))}
          </div>
          <div className="mt-1 flex justify-between text-[10px] text-slate-400">
            <span>{format(parseLocal(o.daily[0].date), 'd MMM', { locale: trLocale })}</span>
            <span>bugün</span>
          </div>
          <div className="mt-2 flex gap-4 text-[11px] text-slate-500">
            <span className="flex items-center gap-1">
              <span className="size-2 rounded-sm bg-slate-300 dark:bg-slate-600" /> Oluşturulan
            </span>
            <span className="flex items-center gap-1">
              <span className="size-2 rounded-sm bg-emerald-500" /> Tamamlanan
            </span>
          </div>
        </Card>

        <Card title="Önceliğe göre (açık görevler)">
          {o.byPriority.map((p) => (
            <BarRow key={p.key} label={p.label} value={p.count} max={maxPriority} color={p.color} />
          ))}
          {!o.byPriority.length && <div className="text-[12px] text-slate-400">Açık görev yok</div>}
        </Card>
      </div>

      {(o.lists.length > 1 || o.lists.some((l) => l.startDate || l.dueDate)) && (
        <Card title="Listeler ve sprintler">
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {o.lists.map((l) => {
              const current = !!l.startDate && !!l.dueDate && l.startDate <= now && now <= l.dueDate
              return (
                <button key={l.id} onClick={() => navigate({ kind: 'list', id: l.id })} className="grid w-full grid-cols-[1fr_120px_160px_70px] items-center gap-3 py-2 text-left text-[12px] hover:bg-slate-50 dark:hover:bg-slate-800/40">
                  <span className="flex items-center gap-2 truncate font-medium">
                    {l.name}
                    {current && <span className="rounded bg-brand-100 px-1.5 text-[10px] text-brand-700 dark:bg-brand-950 dark:text-brand-300">şu an</span>}
                  </span>
                  <span className="text-slate-500">{rangeLabel(l.startDate, l.dueDate)}</span>
                  <span className="flex items-center gap-2">
                    <ProgressBar done={l.done} total={l.total} className="flex-1" />
                    <span className="w-14 text-right tabular-nums text-slate-500">
                      {l.done}/{l.total}
                    </span>
                  </span>
                  <span className={`text-right ${l.overdue ? 'text-red-600 dark:text-red-400' : 'text-slate-400'}`}>{l.overdue ? `${l.overdue} geciken` : '—'}</span>
                </button>
              )
            })}
          </div>
        </Card>
      )}

      {o.milestones.length > 0 && (
        <Card title="Kilometre taşları">
          <div className="space-y-1">
            {o.milestones.map((m) => (
              <button key={m.id} onClick={() => openTask(m.id)} className="flex w-full items-center gap-2 rounded px-1 py-1 text-left text-[13px] hover:bg-slate-50 dark:hover:bg-slate-800/40">
                <Diamond size={14} className={m.done ? 'fill-emerald-500 text-emerald-500' : 'text-amber-500'} />
                <span className={`flex-1 truncate ${m.done ? 'text-slate-400 line-through' : ''}`}>{m.title}</span>
                <span className={`text-[12px] ${!m.done && m.dueDate && m.dueDate.slice(0, 10) < now ? 'text-red-600' : 'text-slate-500'}`}>
                  {m.dueDate ? format(parseLocal(m.dueDate), 'd MMM yyyy', { locale: trLocale }) : 'tarih yok'}
                </span>
              </button>
            ))}
          </div>
        </Card>
      )}
    </div>
  )
}

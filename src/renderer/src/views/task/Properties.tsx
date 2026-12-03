import { Bell, Bot, Calendar, CheckSquare, ChevronDown, Hash, ListTodo, Pause, Play, Plus, Trash2, Type, X } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import type { CustomField, Status, TaskDetail, User } from '../../../../core/types'
import { describeRecurrence, type RecurrenceInput } from '../../../../core/recurrence'
import { AvatarStack } from '../../components/ui/Avatar'
import { MenuItem, MenuLabel, MenuSeparator } from '../../components/ui/Menu'
import { Popover, usePopover } from '../../components/ui/Popover'
import { api, useAction } from '../../lib/api'
import { priorityMeta } from '../../lib/constants'
import { formatClock, formatMinutes, formatSeconds, parseDuration } from '../../lib/duration'
import { plusDays, today } from '../../lib/dates'
import { DatePickerContent, DueLabel, PriorityIcon, PriorityMenuItems, StatusDot, TagChip, TagPickerContent, UserPickerContent } from '../list/cells'

export function PropRow({ icon, label, children }: { icon: ReactNode; label: string; children: ReactNode }) {
  return (
    <div className="grid min-h-8 grid-cols-[124px_1fr] items-center gap-2">
      <div className="flex items-center gap-2 text-[13px] text-slate-500">
        <span className="text-slate-400">{icon}</span>
        {label}
      </div>
      <div className="min-w-0">{children}</div>
    </div>
  )
}

export const valueBtn = 'flex min-h-7 max-w-full items-center gap-1.5 rounded-md px-1.5 text-left text-[13px] hover:bg-slate-100 dark:hover:bg-slate-800'
const empty = <span className="text-slate-400">Boş</span>
const input = 'w-full rounded-md border border-slate-200 bg-transparent px-2 py-1 dark:border-slate-700 dark:[color-scheme:dark]'

// ---------- Durum ----------
export function StatusControl({ task, statuses }: { task: TaskDetail; statuses: Status[] }) {
  const p = usePopover()
  const run = useAction()
  const doneStatus = statuses.find((s) => s.type === 'done')
  return (
    <div className="flex items-center gap-1.5">
      <button ref={p.ref} onClick={p.toggle} className="flex items-center gap-1.5 rounded px-2 py-1 text-[11px] font-semibold uppercase tracking-wide text-white" style={{ background: task.status.color }}>
        {task.status.name}
        <ChevronDown size={12} />
      </button>
      {doneStatus && task.status.type !== 'done' && (
        <button
          title="Tamamla"
          onClick={() => run(() => api.tasks.update(task.id, { status: doneStatus.id }))}
          className="flex items-center gap-1 rounded border border-slate-200 px-1.5 py-0.5 text-[12px] text-slate-500 hover:border-green-500 hover:text-green-600 dark:border-slate-700"
        >
          <CheckSquare size={13} /> Tamamla
        </button>
      )}
      <Popover open={p.open} onClose={p.close} anchor={p.ref}>
        {statuses.map((s) => (
          <MenuItem key={s.id} active={s.id === task.status.id} icon={<StatusDot status={s} size={12} />} onClick={() => (p.close(), void run(() => api.tasks.update(task.id, { status: s.id })))}>
            {s.name}
          </MenuItem>
        ))}
      </Popover>
    </div>
  )
}

// ---------- Atananlar ----------
export function AssigneesControl({ task, users }: { task: TaskDetail; users: User[] }) {
  const p = usePopover()
  const run = useAction()
  const assigned = users.filter((u) => task.assigneeIds.includes(u.id))
  return (
    <>
      <button ref={p.ref} onClick={p.toggle} className={valueBtn}>
        {assigned.length ? (
          <>
            <AvatarStack users={assigned} max={5} />
            <span className="truncate text-slate-600 dark:text-slate-300">{assigned.map((u) => u.name).join(', ')}</span>
          </>
        ) : (
          empty
        )}
      </button>
      <Popover open={p.open} onClose={p.close} anchor={p.ref}>
        <UserPickerContent
          users={users}
          selected={task.assigneeIds}
          onToggle={(id) => void run(() => api.tasks.update(task.id, task.assigneeIds.includes(id) ? { removeAssigneeIds: [id] } : { addAssigneeIds: [id] }))}
        />
      </Popover>
    </>
  )
}

// ---------- Tarihler ----------
export function DateButton({ value, onChange, placeholder, done }: { value: string | null; onChange(v: string | null): void; placeholder: string; done?: boolean }) {
  const p = usePopover()
  return (
    <>
      <button ref={p.ref} onClick={p.toggle} className={valueBtn}>
        {value ? <DueLabel due={value} done={done} /> : <span className="text-slate-400">{placeholder}</span>}
      </button>
      <Popover open={p.open} onClose={p.close} anchor={p.ref}>
        <DatePickerContent
          value={value}
          onChange={(v) => {
            onChange(v)
            if (!v || v.length === 10) p.close()
          }}
        />
      </Popover>
    </>
  )
}

export function DatesControl({ task }: { task: TaskDetail }) {
  const run = useAction()
  return (
    <div className="flex items-center gap-1">
      <DateButton value={task.startDate} placeholder="Başlangıç" onChange={(v) => void run(() => api.tasks.update(task.id, { startDate: v }))} />
      <span className="text-slate-300">→</span>
      <DateButton value={task.dueDate} placeholder="Bitiş" done={task.status.type === 'done'} onChange={(v) => void run(() => api.tasks.update(task.id, { dueDate: v }))} />
    </div>
  )
}

// ---------- Öncelik ----------
export function PriorityControl({ task }: { task: TaskDetail }) {
  const p = usePopover()
  const run = useAction()
  const m = priorityMeta(task.priority)
  return (
    <>
      <button ref={p.ref} onClick={p.toggle} className={valueBtn}>
        {m ? (
          <>
            <PriorityIcon priority={task.priority} /> {m.label}
          </>
        ) : (
          empty
        )}
      </button>
      <Popover open={p.open} onClose={p.close} anchor={p.ref}>
        <PriorityMenuItems current={task.priority} onPick={(v) => (p.close(), void run(() => api.tasks.update(task.id, { priority: v })))} />
      </Popover>
    </>
  )
}

// ---------- Etiketler ----------
export function TagsControl({ task, spaceId }: { task: TaskDetail; spaceId: string }) {
  const p = usePopover()
  const run = useAction()
  const names = task.tags.map((t) => t.name)
  return (
    <div className="flex flex-wrap items-center gap-1">
      {task.tags.map((t) => (
        <TagChip key={t.id} tag={t} onRemove={() => void run(() => api.tasks.update(task.id, { removeTags: [t.name] }))} />
      ))}
      <button ref={p.ref} onClick={p.toggle} className={`${valueBtn} text-slate-400`}>
        {task.tags.length ? <Plus size={13} /> : 'Boş'}
      </button>
      <Popover open={p.open} onClose={p.close} anchor={p.ref}>
        <TagPickerContent
          spaceId={spaceId}
          selected={names}
          onToggle={(name) => {
            const has = names.some((n) => n.toLocaleLowerCase('tr') === name.toLocaleLowerCase('tr'))
            void run(() => api.tasks.update(task.id, has ? { removeTags: [name] } : { addTags: [name] }))
          }}
        />
      </Popover>
    </div>
  )
}

// ---------- Tahmini süre ----------
export function EstimateControl({ task }: { task: TaskDetail }) {
  const run = useAction()
  const [v, setV] = useState(formatMinutes(task.estimateMin))
  const [bad, setBad] = useState(false)
  useEffect(() => setV(formatMinutes(task.estimateMin)), [task.estimateMin])
  const save = () => {
    if (!v.trim()) {
      if (task.estimateMin !== null) void run(() => api.tasks.update(task.id, { estimateMin: null }))
      return
    }
    const m = parseDuration(v)
    if (m === null) return setBad(true)
    setBad(false)
    if (m !== task.estimateMin) void run(() => api.tasks.update(task.id, { estimateMin: m }))
  }
  return (
    <input
      value={v}
      onChange={(e) => (setV(e.target.value), setBad(false))}
      onBlur={save}
      onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
      placeholder="Boş — ör. 2s 30dk"
      className={`w-40 rounded-md border bg-transparent px-1.5 py-1 text-[13px] outline-none placeholder:text-slate-400 hover:bg-slate-100 focus:bg-transparent dark:hover:bg-slate-800 ${bad ? 'border-red-400' : 'border-transparent focus:border-brand-400'}`}
    />
  )
}

// ---------- Zaman takibi ----------
export function TimeControl({ task }: { task: TaskDetail }) {
  const run = useAction()
  const { data: running } = useQuery({ queryKey: ['time', 'running'], queryFn: () => api.time.running() })
  const { data: entries = [] } = useQuery({ queryKey: ['time', 'list', task.id], queryFn: () => api.time.list(task.id) })
  const mine = running?.taskId === task.id
  const [, tick] = useState(0)
  useEffect(() => {
    if (!mine) return
    const t = setInterval(() => tick((n) => n + 1), 1000)
    return () => clearInterval(t)
  }, [mine])
  const elapsed = mine && running ? Math.floor((Date.now() - new Date(running.startedAt).getTime()) / 1000) : 0
  const add = usePopover()
  const list = usePopover()
  const [mins, setMins] = useState('')
  const [date, setDate] = useState(today())
  const [note, setNote] = useState('')
  const total = entries.reduce((n, e) => n + (e.endedAt ? e.durationSec : 0), 0) + elapsed

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <button
        onClick={() => run(() => (mine ? api.time.stop() : api.time.start(task.id)))}
        className={`flex items-center gap-1.5 rounded-md px-2 py-1 text-[12px] font-medium tabular-nums ${mine ? 'bg-red-50 text-red-600 dark:bg-red-950/50' : 'bg-brand-50 text-brand-700 hover:bg-brand-100 dark:bg-brand-950/50 dark:text-brand-300'}`}
      >
        {mine ? <Pause size={13} /> : <Play size={13} />}
        {mine ? formatClock(elapsed) : 'Başlat'}
      </button>
      <button ref={list.ref} onClick={() => entries.length && list.toggle()} className={valueBtn}>
        {total > 0 ? <span>{formatSeconds(total)}</span> : <span className="text-slate-400">Süre yok</span>}
        {task.estimateMin ? <span className="text-slate-400">/ {formatMinutes(task.estimateMin)}</span> : null}
      </button>
      <button ref={add.ref} onClick={add.toggle} className={`${valueBtn} text-slate-400`} title="Elle süre ekle">
        <Plus size={13} />
      </button>
      <Popover open={add.open} onClose={add.close} anchor={add.ref} className="w-64 p-2">
        <div className="space-y-2">
          <div className="text-[12px] font-medium text-slate-500">Elle süre ekle</div>
          <input autoFocus value={mins} onChange={(e) => setMins(e.target.value)} placeholder="Süre — ör. 1s 15dk" className={input} />
          <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className={input} />
          <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Not (isteğe bağlı)" className={input} />
          <button
            onClick={async () => {
              const m = parseDuration(mins)
              if (!m) return
              await run(() => api.time.log(task.id, { minutes: m, date, note }))
              setMins('')
              setNote('')
              add.close()
            }}
            className="w-full rounded-md bg-brand-600 py-1.5 text-[13px] font-medium text-white hover:bg-brand-700"
          >
            Kaydet
          </button>
        </div>
      </Popover>
      <Popover open={list.open} onClose={list.close} anchor={list.ref} className="w-80">
        <MenuLabel>Zaman kayıtları</MenuLabel>
        <div className="max-h-72 overflow-y-auto">
          {entries.map((e) => (
            <div key={e.id} className="group flex items-center gap-2 rounded-md px-2 py-1.5 hover:bg-slate-100 dark:hover:bg-slate-800">
              <div className="min-w-0 flex-1">
                <div>{e.endedAt ? formatSeconds(e.durationSec) : 'çalışıyor…'}</div>
                <div className="truncate text-xs text-slate-400">
                  {new Date(e.startedAt).toLocaleString('tr-TR', { dateStyle: 'medium', timeStyle: 'short' })}
                  {e.note && ` · ${e.note}`}
                </div>
              </div>
              <button onClick={() => run(() => api.time.remove(e.id))} className="text-slate-400 opacity-0 hover:text-red-600 group-hover:opacity-100" aria-label="Sil">
                <Trash2 size={13} />
              </button>
            </div>
          ))}
        </div>
      </Popover>
    </div>
  )
}

// ---------- Yinelenme ----------
const WEEKDAYS = ['Pz', 'Pt', 'Sa', 'Ça', 'Pe', 'Cu', 'Ct']

export function RecurrenceControl({ task }: { task: TaskDetail }) {
  const p = usePopover()
  const run = useAction()
  const [rule, setRule] = useState<RecurrenceInput>(task.recurrence ?? { freq: 'weekly', interval: 1 })
  useEffect(() => setRule(task.recurrence ?? { freq: 'weekly', interval: 1 }), [task.recurrence])
  const save = (r: RecurrenceInput | null) => {
    p.close()
    void run(() => api.tasks.update(task.id, { recurrence: r }))
  }
  return (
    <>
      <button ref={p.ref} onClick={p.toggle} className={valueBtn}>
        {task.recurrence ? <span>{describeRecurrence(task.recurrence)}</span> : empty}
      </button>
      <Popover open={p.open} onClose={p.close} anchor={p.ref} className="w-72 p-2">
        <div className="space-y-2 text-[13px]">
          <div className="grid grid-cols-4 gap-1">
            {(
              [
                ['daily', 'Günlük'],
                ['weekly', 'Haftalık'],
                ['monthly', 'Aylık'],
                ['yearly', 'Yıllık']
              ] as const
            ).map(([f, l]) => (
              <button key={f} onClick={() => setRule({ ...rule, freq: f })} className={`rounded-md py-1 ${rule.freq === f ? 'bg-brand-600 text-white' : 'bg-slate-100 dark:bg-slate-800'}`}>
                {l}
              </button>
            ))}
          </div>
          <label className="flex items-center gap-2">
            Her
            <input
              type="number"
              min={1}
              value={rule.interval ?? 1}
              onChange={(e) => setRule({ ...rule, interval: Math.max(1, Number(e.target.value)) })}
              className="w-16 rounded-md border border-slate-200 bg-transparent px-2 py-1 dark:border-slate-700"
            />
            {{ daily: 'günde', weekly: 'haftada', monthly: 'ayda', yearly: 'yılda' }[rule.freq]} bir
          </label>
          {rule.freq === 'weekly' && (
            <div className="flex gap-1">
              {WEEKDAYS.map((d, i) => {
                const on = rule.weekdays?.includes(i)
                return (
                  <button
                    key={d}
                    onClick={() => setRule({ ...rule, weekdays: on ? rule.weekdays!.filter((x) => x !== i) : [...(rule.weekdays ?? []), i] })}
                    className={`size-8 rounded-full text-[11px] ${on ? 'bg-brand-600 text-white' : 'bg-slate-100 dark:bg-slate-800'}`}
                  >
                    {d}
                  </button>
                )
              })}
            </div>
          )}
          <label className="flex items-center gap-2">
            Son tarih
            <input type="date" value={rule.until ?? ''} onChange={(e) => setRule({ ...rule, until: e.target.value || undefined })} className={`${input} flex-1`} />
          </label>
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={rule.from === 'completed'} onChange={(e) => setRule({ ...rule, from: e.target.checked ? 'completed' : 'due' })} className="accent-brand-600" />
            Tamamlandığı günden itibaren say
          </label>
          <div className="flex gap-1.5 pt-1">
            <button onClick={() => save(rule)} className="flex-1 rounded-md bg-brand-600 py-1.5 font-medium text-white hover:bg-brand-700">
              Kaydet
            </button>
            {task.recurrence && (
              <button onClick={() => save(null)} className="rounded-md px-2 text-red-600 hover:bg-red-50 dark:hover:bg-red-950">
                Kaldır
              </button>
            )}
          </div>
        </div>
      </Popover>
    </>
  )
}

// ---------- Hatırlatıcılar ----------
const localStamp = (d: Date) => {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}

export function RemindersControl({ task }: { task: TaskDetail }) {
  const run = useAction()
  const p = usePopover()
  const { data: reminders = [] } = useQuery({ queryKey: ['reminders', task.id], queryFn: () => api.reminders.list(task.id) })
  const [at, setAt] = useState('')
  const pending = reminders.filter((r) => !r.firedAt)
  const add = (v: string) => {
    p.close()
    void run(() => api.reminders.add(task.id, v))
  }
  return (
    <div className="flex flex-wrap items-center gap-1">
      {pending.map((r) => (
        <span key={r.id} className="inline-flex items-center gap-1 rounded bg-amber-50 px-1.5 py-0.5 text-[12px] text-amber-700 dark:bg-amber-950/50 dark:text-amber-300">
          <Bell size={11} />
          {new Date(r.remindAt).toLocaleString('tr-TR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}
          <button onClick={() => run(() => api.reminders.remove(r.id))} aria-label="Kaldır" className="opacity-60 hover:opacity-100">
            <X size={11} />
          </button>
        </span>
      ))}
      <button ref={p.ref} onClick={p.toggle} className={`${valueBtn} text-slate-400`}>
        {pending.length ? <Plus size={13} /> : 'Boş'}
      </button>
      <Popover open={p.open} onClose={p.close} anchor={p.ref} className="w-64">
        <MenuItem onClick={() => add(localStamp(new Date(Date.now() + 3600_000)))}>1 saat sonra</MenuItem>
        <MenuItem onClick={() => add(localStamp(new Date(Date.now() + 3 * 3600_000)))}>3 saat sonra</MenuItem>
        <MenuItem onClick={() => add(`${plusDays(1)}T09:00`)}>Yarın 09:00</MenuItem>
        {task.dueDate && <MenuItem onClick={() => add(task.dueDate!.length > 10 ? task.dueDate! : `${task.dueDate}T09:00`)}>Bitiş zamanında</MenuItem>}
        <MenuSeparator />
        <div className="flex gap-1 p-1">
          <input type="datetime-local" value={at} onChange={(e) => setAt(e.target.value)} className={`${input} min-w-0 flex-1 text-[12px]`} />
          <button disabled={!at} onClick={() => add(at.slice(0, 16))} className="rounded-md bg-brand-600 px-2 text-white disabled:opacity-40">
            Ekle
          </button>
        </div>
      </Popover>
    </div>
  )
}

// ---------- Özel alanlar ----------
export const FIELD_ICONS: Record<CustomField['type'], ReactNode> = {
  text: <Type size={14} />,
  number: <Hash size={14} />,
  date: <Calendar size={14} />,
  dropdown: <ListTodo size={14} />,
  checkbox: <CheckSquare size={14} />
}
export const FIELD_TYPE_LABELS: Record<CustomField['type'], string> = { text: 'Metin', number: 'Sayı', date: 'Tarih', dropdown: 'Açılır liste', checkbox: 'Onay kutusu' }

export function FieldValue({ taskId, field, value }: { taskId: string; field: CustomField; value: unknown }) {
  const run = useAction()
  const set = (v: unknown) => void run(() => api.fields.setValue(taskId, field.id, v))
  const dd = usePopover()
  const asText = value === null || value === undefined ? '' : String(value)
  const [text, setText] = useState(asText)
  useEffect(() => setText(asText), [asText])
  switch (field.type) {
    case 'checkbox':
      return <input type="checkbox" checked={value === true} onChange={(e) => set(e.target.checked)} className="ml-1.5 size-4 accent-brand-600" />
    case 'date':
      return <DateButton value={(value as string) ?? null} placeholder="Boş" onChange={set} />
    case 'dropdown': {
      const opt = field.options.find((o) => o.id === value)
      return (
        <>
          <button ref={dd.ref} onClick={dd.toggle} className={valueBtn}>
            {opt ? (
              <span className="rounded px-1.5 py-px text-[12px] font-medium text-white" style={{ background: opt.color }}>
                {opt.name}
              </span>
            ) : (
              empty
            )}
          </button>
          <Popover open={dd.open} onClose={dd.close} anchor={dd.ref}>
            {field.options.map((o) => (
              <MenuItem key={o.id} active={o.id === value} icon={<span className="size-2.5 rounded-full" style={{ background: o.color }} />} onClick={() => (dd.close(), set(o.id))}>
                {o.name}
              </MenuItem>
            ))}
            {opt && (
              <>
                <MenuSeparator />
                <MenuItem icon={<X size={14} />} onClick={() => (dd.close(), set(null))}>
                  Temizle
                </MenuItem>
              </>
            )}
          </Popover>
        </>
      )
    }
    default:
      return (
        <input
          value={text}
          inputMode={field.type === 'number' ? 'decimal' : undefined}
          onChange={(e) => setText(e.target.value)}
          onBlur={() => text !== asText && set(text)}
          onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
          placeholder="Boş"
          className="w-full rounded-md border border-transparent bg-transparent px-1.5 py-1 text-[13px] outline-none placeholder:text-slate-400 hover:bg-slate-100 focus:border-brand-400 focus:bg-transparent dark:hover:bg-slate-800"
        />
      )
  }
}

export function NewFieldForm({ listId, onDone }: { listId: string; onDone(): void }) {
  const run = useAction()
  const [name, setName] = useState('')
  const [type, setType] = useState<CustomField['type']>('text')
  const [options, setOptions] = useState('')
  return (
    <div className="space-y-2 text-[13px]">
      <input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="Alan adı" className={input} />
      <div className="grid grid-cols-2 gap-1">
        {(Object.keys(FIELD_TYPE_LABELS) as CustomField['type'][]).map((t) => (
          <button key={t} onClick={() => setType(t)} className={`flex items-center gap-1.5 rounded-md px-2 py-1 ${type === t ? 'bg-brand-600 text-white' : 'bg-slate-100 dark:bg-slate-800'}`}>
            {FIELD_ICONS[t]} {FIELD_TYPE_LABELS[t]}
          </button>
        ))}
      </div>
      {type === 'dropdown' && <input value={options} onChange={(e) => setOptions(e.target.value)} placeholder="Seçenekler (virgülle): Web, Telefon" className={input} />}
      <p className="text-[11px] text-slate-400">Alan bu listedeki tüm görevlerde görünür.</p>
      <button
        disabled={!name.trim()}
        onClick={async () => {
          await run(() =>
            api.fields.create(listId, {
              name,
              type,
              options:
                type === 'dropdown'
                  ? options
                      .split(',')
                      .map((x) => x.trim())
                      .filter(Boolean)
                  : undefined
            })
          )
          setName('')
          setOptions('')
          onDone()
        }}
        className="w-full rounded-md bg-brand-600 py-1.5 font-medium text-white hover:bg-brand-700 disabled:opacity-40"
      >
        Alan oluştur
      </button>
    </div>
  )
}

export function CustomFieldRows({ task }: { task: TaskDetail }) {
  const run = useAction()
  const p = usePopover()
  return (
    <>
      {task.customFields.map(({ field, value }) => (
        <PropRow key={field.id} icon={FIELD_ICONS[field.type]} label={field.name}>
          <div className="group flex items-center">
            <div className="min-w-0 flex-1">
              <FieldValue taskId={task.id} field={field} value={value} />
            </div>
            <button title="Alanı listeden kaldır" onClick={() => run(() => api.fields.remove(field.id))} className="p-1 text-slate-300 opacity-0 hover:text-red-500 group-hover:opacity-100">
              <Trash2 size={12} />
            </button>
          </div>
        </PropRow>
      ))}
      <div>
        <button ref={p.ref} onClick={p.toggle} className="flex items-center gap-1.5 rounded-md px-1 py-1 text-[12px] text-slate-400 hover:text-slate-700 dark:hover:text-slate-200">
          <Plus size={13} /> Özel alan ekle
        </button>
        <Popover open={p.open} onClose={p.close} anchor={p.ref} className="w-72 p-2">
          <NewFieldForm listId={task.listId} onDone={p.close} />
        </Popover>
      </div>
    </>
  )
}

// ---------- Ajan (Claude Code) ----------
const RUN_LABEL = { running: 'Çalışıyor', succeeded: 'Başarılı', failed: 'Başarısız', cancelled: 'İptal' } as const
const RUN_CLASS = { running: 'text-blue-600', succeeded: 'text-green-600', failed: 'text-red-600', cancelled: 'text-slate-400' } as const

export function AgentControl({ task, users }: { task: TaskDetail; users: User[] }) {
  const run = useAction()
  const agent = users.find((u) => u.isAgent)
  const { data: runs = [] } = useQuery({ queryKey: ['agent-runs', task.id], queryFn: () => api.agent.runs(task.id) })
  const [open, setOpen] = useState<string | null>(null)
  if (!agent) return null
  const assigned = task.assigneeIds.includes(agent.id)
  const active = runs.find((r) => r.status === 'running')
  const state = active
    ? 'Çalışıyor'
    : assigned
      ? task.status.type === 'open'
        ? 'Kuyrukta'
        : task.status.type === 'review'
          ? 'İncelemeni bekliyor'
          : task.status.type === 'done'
            ? 'Tamamlandı'
            : 'Atandı'
      : null
  return (
    <div className="space-y-1">
      <div className="flex flex-wrap items-center gap-1.5">
        {state && (
          <span
            className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[12px] font-medium ${active ? 'animate-pulse bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300' : 'bg-amber-50 text-amber-700 dark:bg-amber-950/50 dark:text-amber-300'}`}
          >
            <Bot size={12} /> {state}
          </span>
        )}
        <button
          onClick={() => run(() => api.tasks.update(task.id, assigned ? { removeAssigneeIds: [agent.id] } : { addAssigneeIds: [agent.id] }))}
          className={`${valueBtn} ${assigned ? 'text-slate-500' : 'text-brand-700 dark:text-brand-300'}`}
        >
          {assigned ? 'Claude Code’dan al' : 'Claude Code’a ata'}
        </button>
        {active && (
          <button onClick={() => run(() => api.agent.cancel(active.id))} className={`${valueBtn} text-red-600`}>
            Durdur
          </button>
        )}
      </div>
      {runs.length > 0 && (
        <div className="space-y-1">
          {runs.slice(0, 5).map((r) => (
            <div key={r.id} className="rounded-md border border-slate-200 text-[12px] dark:border-slate-800">
              <button onClick={() => setOpen(open === r.id ? null : r.id)} className="flex w-full items-center gap-2 px-2 py-1 text-left">
                <span className={`font-medium ${RUN_CLASS[r.status]}`}>{RUN_LABEL[r.status]}</span>
                <span className="text-slate-400">{new Date(r.startedAt).toLocaleString('tr-TR', { dateStyle: 'short', timeStyle: 'short' })}</span>
                <span className="min-w-0 flex-1 truncate text-slate-500">{r.summary}</span>
                <ChevronDown size={12} className={`text-slate-400 ${open === r.id ? 'rotate-180' : ''}`} />
              </button>
              {open === r.id && (
                <pre className="max-h-60 overflow-auto whitespace-pre-wrap border-t border-slate-200 bg-slate-50 px-2 py-1.5 font-mono text-[11px] text-slate-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400">
                  {r.workdir ? `📁 ${r.workdir}\n` : ''}
                  {r.log || '(günlük boş)'}
                  {r.summary ? `\n— ${r.summary}` : ''}
                </pre>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

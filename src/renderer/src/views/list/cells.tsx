import { CalendarDays, Check, Flag, FlagOff, Plus, Tag as TagIcon, UserPlus, X } from 'lucide-react'
import { useState } from 'react'
import type { Priority, Status, Tag, TaskSummary, User } from '../../../../core/types'
import { Avatar, AvatarStack } from '../../components/ui/Avatar'
import { InlineInput } from '../../components/ui/InlineInput'
import { MenuItem, MenuLabel, MenuSeparator } from '../../components/ui/Menu'
import { Popover, usePopover } from '../../components/ui/Popover'
import { api, useAction, useTags } from '../../lib/api'
import { PRIORITIES, priorityMeta } from '../../lib/constants'
import { DUE_TONE_CLASS, dueInfo, plusDays, today } from '../../lib/dates'

const cellBtn = 'flex h-7 w-full items-center gap-1.5 rounded px-1.5 text-left hover:bg-slate-100 dark:hover:bg-slate-800'

// ---------- Durum ----------
export function StatusDot({ status, size = 14 }: { status: Pick<Status, 'color' | 'type'>; size?: number }) {
  return status.type === 'done' ? (
    <span className="grid shrink-0 place-items-center rounded-full text-white" style={{ width: size, height: size, background: status.color }}>
      <Check size={size - 4} strokeWidth={3} />
    </span>
  ) : (
    <span
      className="block shrink-0 rounded-full border-2"
      style={{
        width: size,
        height: size,
        borderColor: status.color,
        background: status.type === 'open' ? 'transparent' : `linear-gradient(90deg, ${status.color} 50%, transparent 50%)`
      }}
    />
  )
}

export function StatusPicker({ task, statuses }: { task: TaskSummary; statuses: Status[] }) {
  const p = usePopover()
  const run = useAction()
  return (
    <>
      <button ref={p.ref} onClick={p.toggle} title={task.status.name} className="rounded p-0.5 hover:bg-slate-200 dark:hover:bg-slate-700">
        <StatusDot status={task.status} />
      </button>
      <Popover open={p.open} onClose={p.close} anchor={p.ref}>
        <MenuLabel>Durum</MenuLabel>
        {statuses.map((s) => (
          <MenuItem
            key={s.id}
            active={s.id === task.status.id}
            icon={<StatusDot status={s} size={12} />}
            onClick={() => {
              p.close()
              if (s.id !== task.status.id) void run(() => api.tasks.update(task.id, { status: s.id }))
            }}
          >
            {s.name}
          </MenuItem>
        ))}
      </Popover>
    </>
  )
}

export function StatusPill({ status }: { status: Pick<Status, 'name' | 'color'> }) {
  return (
    <span className="inline-flex items-center rounded px-1.5 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-white" style={{ background: status.color }}>
      {status.name}
    </span>
  )
}

// ---------- Öncelik ----------
export function PriorityIcon({ priority, size = 14 }: { priority: Priority | null; size?: number }) {
  const m = priorityMeta(priority)
  return m ? <Flag size={size} style={{ color: m.color }} fill={m.color} /> : <Flag size={size} className="text-slate-300 dark:text-slate-600" />
}

export function PriorityMenuItems({ current, onPick }: { current: Priority | null | undefined; onPick(p: Priority | null): void }) {
  return (
    <>
      {PRIORITIES.map((p) => (
        <MenuItem key={p.value} active={current === p.value} icon={<Flag size={14} style={{ color: p.color }} fill={p.color} />} onClick={() => onPick(p.value)}>
          {p.label}
        </MenuItem>
      ))}
      <MenuSeparator />
      <MenuItem icon={<FlagOff size={14} />} onClick={() => onPick(null)}>
        Temizle
      </MenuItem>
    </>
  )
}

export function PriorityCell({ task }: { task: TaskSummary }) {
  const p = usePopover()
  const run = useAction()
  const m = priorityMeta(task.priority)
  return (
    <>
      <button ref={p.ref} onClick={p.toggle} className={cellBtn}>
        <PriorityIcon priority={task.priority} />
        {m ? <span className="truncate text-slate-700 dark:text-slate-300">{m.label}</span> : <span className="text-slate-300 dark:text-slate-600">—</span>}
      </button>
      <Popover open={p.open} onClose={p.close} anchor={p.ref}>
        <PriorityMenuItems
          current={task.priority}
          onPick={(v) => {
            p.close()
            void run(() => api.tasks.update(task.id, { priority: v }))
          }}
        />
      </Popover>
    </>
  )
}

// ---------- Atananlar ----------
export function UserPickerContent({ users, selected, onToggle }: { users: User[]; selected: string[]; onToggle(id: string): void }) {
  const run = useAction()
  const [adding, setAdding] = useState(false)
  const [q, setQ] = useState('')
  const shown = users.filter((u) => u.name.toLocaleLowerCase('tr').includes(q.toLocaleLowerCase('tr')))
  return (
    <div className="w-60">
      <input
        autoFocus
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder="Kişi ara…"
        className="mb-1 w-full rounded-md border border-slate-200 bg-transparent px-2 py-1 outline-none focus:border-brand-400 dark:border-slate-700"
      />
      <div className="max-h-64 overflow-y-auto">
        {shown.map((u) => (
          <MenuItem key={u.id} icon={<Avatar user={u} size={18} />} onClick={() => onToggle(u.id)} hint={selected.includes(u.id) ? <Check size={14} className="text-brand-600" /> : null}>
            {u.name}
            {u.isMe && <span className="ml-1 text-xs text-slate-400">(ben)</span>}
          </MenuItem>
        ))}
      </div>
      <MenuSeparator />
      {adding ? (
        <div className="p-1">
          <InlineInput
            placeholder="Yeni kişinin adı"
            onSubmit={async (name) => {
              setAdding(false)
              const u = await run(() => api.users.create({ name }))
              if (u) onToggle(u.id)
            }}
            onCancel={() => setAdding(false)}
          />
        </div>
      ) : (
        <MenuItem icon={<UserPlus size={14} />} onClick={() => setAdding(true)}>
          Kişi ekle
        </MenuItem>
      )}
    </div>
  )
}

export function AssigneeCell({ task, users }: { task: TaskSummary; users: User[] }) {
  const p = usePopover()
  const run = useAction()
  const assigned = users.filter((u) => task.assigneeIds.includes(u.id))
  const toggle = (id: string) => {
    const next = task.assigneeIds.includes(id) ? task.assigneeIds.filter((x) => x !== id) : [...task.assigneeIds, id]
    void run(() => api.tasks.update(task.id, { assigneeIds: next }))
  }
  return (
    <>
      <button ref={p.ref} onClick={p.toggle} className={cellBtn}>
        {assigned.length ? <AvatarStack users={assigned} /> : <UserPlus size={15} className="text-slate-300 dark:text-slate-600" />}
      </button>
      <Popover open={p.open} onClose={p.close} anchor={p.ref}>
        <UserPickerContent users={users} selected={task.assigneeIds} onToggle={toggle} />
      </Popover>
    </>
  )
}

// ---------- Tarih ----------
export function DatePickerContent({ value, onChange }: { value: string | null; onChange(v: string | null): void }) {
  const date = value?.slice(0, 10) ?? ''
  const time = value && value.length > 10 ? value.slice(11, 16) : ''
  const quick: [string, string][] = [
    ['Bugün', today()],
    ['Yarın', plusDays(1)],
    ['3 gün sonra', plusDays(3)],
    ['Gelecek hafta', plusDays(7)],
    ['2 hafta sonra', plusDays(14)]
  ]
  return (
    <div className="w-56">
      {quick.map(([label, v]) => (
        <MenuItem key={label} active={date === v} onClick={() => onChange(time ? `${v}T${time}` : v)} hint={v.slice(5).split('-').reverse().join('.')}>
          {label}
        </MenuItem>
      ))}
      <MenuSeparator />
      <div className="flex gap-1 p-1">
        <input
          type="date"
          value={date}
          onChange={(e) => onChange(e.target.value ? (time ? `${e.target.value}T${time}` : e.target.value) : null)}
          className="min-w-0 flex-1 rounded-md border border-slate-200 bg-transparent px-1.5 py-1 dark:border-slate-700 dark:[color-scheme:dark]"
        />
        <input
          type="time"
          value={time}
          disabled={!date}
          onChange={(e) => onChange(e.target.value ? `${date}T${e.target.value}` : date)}
          className="w-[5.5rem] rounded-md border border-slate-200 bg-transparent px-1.5 py-1 disabled:opacity-40 dark:border-slate-700 dark:[color-scheme:dark]"
        />
      </div>
      {value && (
        <MenuItem icon={<X size={14} />} onClick={() => onChange(null)}>
          Tarihi kaldır
        </MenuItem>
      )}
    </div>
  )
}

export function DueLabel({ due, done }: { due: string; done?: boolean }) {
  const d = dueInfo(due, done)
  return <span className={`truncate ${DUE_TONE_CLASS[d.tone]}`}>{d.label}</span>
}

export function DueCell({ task }: { task: TaskSummary }) {
  const p = usePopover()
  const run = useAction()
  return (
    <>
      <button ref={p.ref} onClick={p.toggle} className={cellBtn}>
        {task.dueDate ? <DueLabel due={task.dueDate} done={task.status.type === 'done'} /> : <CalendarDays size={15} className="text-slate-300 dark:text-slate-600" />}
      </button>
      <Popover open={p.open} onClose={p.close} anchor={p.ref}>
        <DatePickerContent
          value={task.dueDate}
          onChange={(v) => {
            void run(() => api.tasks.update(task.id, { dueDate: v }))
            if (!v || v.length === 10) p.close()
          }}
        />
      </Popover>
    </>
  )
}

// ---------- Etiketler ----------
export function TagChip({ tag, onRemove }: { tag: Pick<Tag, 'name' | 'color'>; onRemove?(): void }) {
  return (
    <span
      className="inline-flex max-w-full items-center gap-0.5 truncate rounded px-1.5 py-px text-[11px] font-medium"
      style={{ background: `${tag.color}22`, color: tag.color }}
    >
      <span className="truncate">{tag.name}</span>
      {onRemove && (
        <button onClick={onRemove} className="opacity-60 hover:opacity-100" aria-label="Etiketi kaldır">
          <X size={10} />
        </button>
      )}
    </span>
  )
}

export function TagPickerContent({ spaceId, selected, onToggle }: { spaceId: string; selected: string[]; onToggle(name: string): void }) {
  const { data: tags = [] } = useTags(spaceId)
  const [q, setQ] = useState('')
  const shown = tags.filter((t) => t.name.toLocaleLowerCase('tr').includes(q.toLocaleLowerCase('tr')))
  const exact = tags.some((t) => t.name.toLocaleLowerCase('tr') === q.trim().toLocaleLowerCase('tr'))
  const sel = selected.map((s) => s.toLocaleLowerCase('tr'))
  return (
    <div className="w-56">
      <input
        autoFocus
        value={q}
        onChange={(e) => setQ(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && q.trim()) {
            onToggle(q.trim())
            setQ('')
          }
        }}
        placeholder="Etiket ara veya oluştur…"
        className="mb-1 w-full rounded-md border border-slate-200 bg-transparent px-2 py-1 outline-none focus:border-brand-400 dark:border-slate-700"
      />
      <div className="max-h-60 overflow-y-auto">
        {shown.map((t) => (
          <MenuItem key={t.id} onClick={() => onToggle(t.name)} hint={sel.includes(t.name.toLocaleLowerCase('tr')) ? <Check size={14} className="text-brand-600" /> : null}>
            <TagChip tag={t} />
          </MenuItem>
        ))}
        {q.trim() && !exact && (
          <MenuItem icon={<Plus size={14} />} onClick={() => (onToggle(q.trim()), setQ(''))}>
            “{q.trim()}” oluştur
          </MenuItem>
        )}
        {!shown.length && !q && <div className="px-2 py-1.5 text-xs text-slate-400">Henüz etiket yok. Yazıp Enter’a bas.</div>}
      </div>
    </div>
  )
}

export function TagsCell({ task, spaceId }: { task: TaskSummary; spaceId: string }) {
  const p = usePopover()
  const run = useAction()
  const names = task.tags.map((t) => t.name)
  const toggle = (name: string) => {
    const has = names.some((n) => n.toLocaleLowerCase('tr') === name.toLocaleLowerCase('tr'))
    void run(() => api.tasks.update(task.id, has ? { removeTags: [name] } : { addTags: [name] }))
  }
  return (
    <>
      <button ref={p.ref} onClick={p.toggle} className={`${cellBtn} overflow-hidden`}>
        {task.tags.length ? (
          <span className="flex min-w-0 gap-1 overflow-hidden">
            {task.tags.map((t) => (
              <TagChip key={t.id} tag={t} />
            ))}
          </span>
        ) : (
          <TagIcon size={14} className="text-slate-300 dark:text-slate-600" />
        )}
      </button>
      <Popover open={p.open} onClose={p.close} anchor={p.ref}>
        <TagPickerContent spaceId={spaceId} selected={names} onToggle={toggle} />
      </Popover>
    </>
  )
}

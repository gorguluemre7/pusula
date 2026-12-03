import { CheckSquare, ChevronLeft, ChevronRight, GitBranch, MessageSquare, Paperclip, Plus, Repeat, Diamond } from 'lucide-react'
import { useMemo, useState, type DragEvent } from 'react'
import { positionBetween } from '../../../../core/position'
import type { HierarchyList, Status, TaskSummary, User } from '../../../../core/types'
import { AvatarStack } from '../../components/ui/Avatar'
import { InlineInput } from '../../components/ui/InlineInput'
import { api, useAction } from '../../lib/api'
import { useUi } from '../../store'
import { DueLabel, PriorityIcon, StatusDot, TagChip } from '../list/cells'

const MIME = 'application/x-pusula-card'
const TYPE_ORDER = { open: 0, active: 1, review: 2, done: 3 } as const

interface Column {
  key: string
  name: string
  color: string
  type: Status['type']
  order: number
}

/** Kanban panosu — sütunlar durumlardır. Birden çok liste varsa aynı adlı durumlar tek sütunda birleşir. */
export function Board({
  tasks,
  statuses,
  users,
  lists,
  listIds,
  singleListId,
  showList
}: {
  tasks: TaskSummary[]
  statuses: Status[]
  users: User[]
  lists: Map<string, HierarchyList>
  listIds: string[]
  singleListId: string | null
  showList: boolean
}) {
  const run = useAction()
  const [drag, setDrag] = useState<string | null>(null)
  const [over, setOver] = useState<{ col: string; before: string | null } | null>(null)
  const [adding, setAdding] = useState<string | null>(null)
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set())

  const columns = useMemo(() => {
    const m = new Map<string, Column>()
    for (const s of statuses) {
      if (!listIds.includes(s.listId)) continue
      const key = s.name.toLocaleLowerCase('tr')
      const prev = m.get(key)
      const order = TYPE_ORDER[s.type] * 1000 + s.position
      if (!prev) m.set(key, { key, name: s.name, color: s.color, type: s.type, order })
      else prev.order = Math.min(prev.order, order)
    }
    return [...m.values()].sort((a, b) => a.order - b.order)
  }, [statuses, listIds])

  const byCol = useMemo(() => {
    const m = new Map<string, TaskSummary[]>()
    for (const t of tasks) {
      const k = t.status.name.toLocaleLowerCase('tr')
      m.set(k, [...(m.get(k) ?? []), t])
    }
    for (const arr of m.values()) arr.sort((a, b) => a.position - b.position)
    return m
  }, [tasks])

  const onDrop = async (e: DragEvent, col: Column) => {
    e.preventDefault()
    const id = e.dataTransfer.getData(MIME) || drag
    setDrag(null)
    setOver(null)
    const task = tasks.find((t) => t.id === id)
    if (!task) return
    const items = (byCol.get(col.key) ?? []).filter((t) => t.id !== id)
    const beforeId = over?.col === col.key ? over.before : null
    const i = beforeId ? items.findIndex((t) => t.id === beforeId) : items.length
    const position = positionBetween(items[i - 1]?.position, items[i]?.position)
    const patch: { status?: string; position: number } = { position }
    if (task.status.name.toLocaleLowerCase('tr') !== col.key) {
      // Görevin kendi listesinde aynı adlı durum yoksa aynı tipteki ilk duruma düşer
      const own = statuses.filter((s) => s.listId === task.listId)
      const target = own.find((s) => s.name.toLocaleLowerCase('tr') === col.key) ?? own.find((s) => s.type === col.type)
      if (!target) return
      patch.status = target.id
    }
    await run(() => api.tasks.update(task.id, patch))
  }

  const addListId = singleListId ?? listIds[0]

  return (
    <div className="flex h-full gap-3 pb-2">
      {columns.map((col) => {
        const items = byCol.get(col.key) ?? []
        if (collapsed.has(col.key))
          return (
            <button
              key={col.key}
              onClick={() => setCollapsed((c) => new Set([...c].filter((x) => x !== col.key)))}
              className="flex w-10 shrink-0 flex-col items-center gap-2 rounded-xl bg-slate-100/70 py-3 dark:bg-slate-900"
            >
              <ChevronRight size={14} className="text-slate-400" />
              <span className="text-[12px] font-semibold [writing-mode:vertical-rl]" style={{ color: col.color }}>
                {col.name} · {items.length}
              </span>
            </button>
          )
        return (
          <div
            key={col.key}
            onDragOver={(e) => {
              if (!e.dataTransfer.types.includes(MIME)) return
              e.preventDefault()
              const card = (e.target as HTMLElement).closest<HTMLElement>('[data-card]')
              let before: string | null = null
              if (card) {
                const r = card.getBoundingClientRect()
                const id = card.dataset.card!
                if (e.clientY < r.top + r.height / 2) before = id
                else {
                  const idx = items.findIndex((t) => t.id === id)
                  before = items[idx + 1]?.id ?? null
                }
              }
              if (over?.col !== col.key || over.before !== before) setOver({ col: col.key, before })
            }}
            onDragLeave={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver(null)
            }}
            onDrop={(e) => void onDrop(e, col)}
            className={`flex w-72 shrink-0 flex-col rounded-xl transition-colors ${over?.col === col.key ? 'bg-brand-50/70 ring-2 ring-brand-300 dark:bg-brand-950/30 dark:ring-brand-800' : 'bg-slate-100/70 dark:bg-slate-900/70'}`}
          >
            <div className="flex items-center gap-2 px-3 pb-2 pt-3">
              <span className="h-4 w-1 rounded-full" style={{ background: col.color }} />
              <span className="text-[12px] font-semibold uppercase tracking-wide text-slate-700 dark:text-slate-200">{col.name}</span>
              <span className="text-[12px] text-slate-400">{items.length}</span>
              <div className="ml-auto flex">
                <button onClick={() => setCollapsed((c) => new Set([...c, col.key]))} title="Daralt" className="rounded p-0.5 text-slate-400 hover:bg-slate-200 dark:hover:bg-slate-800">
                  <ChevronLeft size={14} />
                </button>
                {addListId && (
                  <button onClick={() => setAdding(col.key)} title="Görev ekle" className="rounded p-0.5 text-slate-400 hover:bg-slate-200 dark:hover:bg-slate-800">
                    <Plus size={14} />
                  </button>
                )}
              </div>
            </div>
            <div className="flex-1 space-y-2 overflow-y-auto px-2 pb-2">
              {items.map((t) => (
                <div key={t.id}>
                  {over?.col === col.key && over.before === t.id && drag !== t.id && <div className="mb-2 h-1 rounded-full bg-brand-500" />}
                  <Card task={t} users={users} list={showList ? lists.get(t.listId) : undefined} dragging={drag === t.id} onDragStart={(e) => (e.dataTransfer.setData(MIME, t.id), setDrag(t.id))} onDragEnd={() => (setDrag(null), setOver(null))} />
                </div>
              ))}
              {over?.col === col.key && over.before === null && drag && <div className="h-1 rounded-full bg-brand-500" />}
              {adding === col.key && addListId ? (
                <div className="rounded-lg bg-white p-1 shadow-sm dark:bg-slate-950">
                  <InlineInput
                    keepOpen
                    placeholder="Görev adı — Enter"
                    onSubmit={(title) => {
                      const st = statuses.find((s) => s.listId === addListId && s.name.toLocaleLowerCase('tr') === col.key) ?? statuses.find((s) => s.listId === addListId && s.type === col.type)
                      void run(() => api.tasks.create({ listId: addListId, title, status: st?.id }))
                    }}
                    onCancel={() => setAdding(null)}
                  />
                </div>
              ) : (
                addListId && (
                  <button onClick={() => setAdding(col.key)} className="flex w-full items-center gap-1 rounded-lg px-2 py-1.5 text-[12px] text-slate-400 hover:bg-slate-200/70 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200">
                    <Plus size={13} /> Görev ekle
                  </button>
                )
              )}
            </div>
          </div>
        )
      })}
      {!columns.length && <div className="p-6 text-slate-400">Bu kapsamda durum yok.</div>}
    </div>
  )
}

function Card({
  task,
  users,
  list,
  dragging,
  onDragStart,
  onDragEnd
}: {
  task: TaskSummary
  users: User[]
  list?: HierarchyList
  dragging: boolean
  onDragStart(e: DragEvent): void
  onDragEnd(): void
}) {
  const openTask = useUi((s) => s.openTask)
  const done = task.status.type === 'done'
  const assignees = users.filter((u) => task.assigneeIds.includes(u.id))
  const agent = assignees.some((u) => u.isAgent)
  return (
    <div
      data-card={task.id}
      draggable
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
      onClick={() => openTask(task.id)}
      className={`group cursor-pointer rounded-lg border bg-white p-2.5 shadow-sm transition hover:border-brand-300 hover:shadow dark:bg-slate-950 dark:hover:border-brand-700 ${dragging ? 'opacity-40' : ''} ${agent && !done ? 'border-amber-300 dark:border-amber-800' : 'border-slate-200 dark:border-slate-800'}`}
    >
      {list && <div className="mb-1 truncate text-[11px] text-slate-400">{list.name}</div>}
      <div className="flex items-start gap-1.5">
        <span className="mt-0.5">
          <StatusDot status={task.status} size={12} />
        </span>
        <div className={`min-w-0 flex-1 text-[13px] leading-snug ${done ? 'text-slate-400 line-through' : 'text-slate-800 dark:text-slate-100'}`}>
          {task.taskType === 'milestone' && <Diamond size={12} className="mr-1 inline -translate-y-px text-amber-500" />}
          {task.title}
        </div>
      </div>
      {task.tags.length > 0 && (
        <div className="mt-1.5 flex flex-wrap gap-1">
          {task.tags.slice(0, 4).map((tg) => (
            <TagChip key={tg.id} tag={tg} />
          ))}
        </div>
      )}
      <div className="mt-2 flex items-center gap-2 text-[11px] text-slate-400">
        {task.priority && <PriorityIcon priority={task.priority} size={12} />}
        {task.dueDate && <DueLabel due={task.dueDate} done={done} />}
        {task.subtaskCount > 0 && (
          <span className="flex items-center gap-0.5">
            <GitBranch size={11} /> {task.subtaskDoneCount}/{task.subtaskCount}
          </span>
        )}
        {task.checklistTotal > 0 && (
          <span className="flex items-center gap-0.5">
            <CheckSquare size={11} /> {task.checklistDone}/{task.checklistTotal}
          </span>
        )}
        {task.commentCount > 0 && (
          <span className="flex items-center gap-0.5">
            <MessageSquare size={11} /> {task.commentCount}
          </span>
        )}
        {task.attachmentCount > 0 && (
          <span className="flex items-center gap-0.5">
            <Paperclip size={11} /> {task.attachmentCount}
          </span>
        )}
        {task.isRecurring && <Repeat size={11} />}
        <span className="ml-auto">
          <AvatarStack users={assignees} size={20} max={3} />
        </span>
      </div>
    </div>
  )
}

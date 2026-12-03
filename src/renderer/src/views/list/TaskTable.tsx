import { ChevronRight, CircleCheck, Flag, GitBranch, ListChecks, Pencil, Plus, Trash2, UserPlus, X, AlignLeft, Diamond } from 'lucide-react'
import { useMemo, useState, type DragEvent, type ReactNode } from 'react'
import { positionBetween } from '../../../../core/position'
import type { HierarchyList, Priority, Status, StatusType, TaskSummary, User } from '../../../../core/types'
import type { TaskUpdateInput } from '../../../../core/schemas'
import { Avatar } from '../../components/ui/Avatar'
import { InlineInput } from '../../components/ui/InlineInput'
import { MenuItem, MenuLabel } from '../../components/ui/Menu'
import { Popover, usePopover } from '../../components/ui/Popover'
import { api, useAction, useTasks } from '../../lib/api'
import { PRIORITIES } from '../../lib/constants'
import { toast, useUi } from '../../store'
import { AssigneeCell, DueCell, PriorityCell, PriorityIcon, PriorityMenuItems, StatusDot, StatusPicker, TagsCell, UserPickerContent } from './cells'

export type GroupBy = 'status' | 'priority' | 'assignee' | 'none'

interface Group {
  key: string
  label: string
  color?: string
  icon?: ReactNode
  match(t: TaskSummary): boolean
  /** Bu gruba eklenen/taşınan göreve uygulanacak değişiklik */
  patch: { status?: string; priority?: Priority | null; assigneeId?: string | null }
}

const TYPE_ORDER: StatusType[] = ['open', 'active', 'review', 'done']

export interface TaskTableProps {
  tasks: TaskSummary[]
  groupBy: GroupBy
  statuses: Status[]
  users: User[]
  lists: Map<string, HierarchyList>
  /** Tek listeye bağlı görünümde o listenin kimliği (hızlı ekleme ve boş durum grupları için) */
  singleListId: string | null
  showListColumn?: boolean
  manualOrder: boolean
  emptyText?: string
}

export function TaskTable({ tasks, groupBy, statuses, users, lists, singleListId, showListColumn, manualOrder, emptyText }: TaskTableProps) {
  const run = useAction()
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set())
  const [dropHint, setDropHint] = useState<{ id: string; where: 'before' | 'after' } | { group: string } | null>(null)

  const statusesByList = useMemo(() => {
    const m = new Map<string, Status[]>()
    for (const s of statuses) m.set(s.listId, [...(m.get(s.listId) ?? []), s])
    return m
  }, [statuses])

  const groups = useMemo<Group[]>(() => {
    if (groupBy === 'status') {
      let defs: { name: string; color: string; type: StatusType }[]
      if (singleListId) defs = statusesByList.get(singleListId) ?? []
      else {
        const seen = new Map<string, { name: string; color: string; type: StatusType }>()
        for (const t of tasks) if (!seen.has(t.status.name.toLocaleLowerCase('tr'))) seen.set(t.status.name.toLocaleLowerCase('tr'), t.status)
        defs = [...seen.values()].sort((a, b) => TYPE_ORDER.indexOf(a.type) - TYPE_ORDER.indexOf(b.type) || a.name.localeCompare(b.name, 'tr'))
      }
      return defs.map((s) => ({
        key: `s:${s.name.toLocaleLowerCase('tr')}`,
        label: s.name,
        color: s.color,
        icon: <StatusDot status={s} size={12} />,
        match: (t) => t.status.name.toLocaleLowerCase('tr') === s.name.toLocaleLowerCase('tr'),
        patch: { status: s.name }
      }))
    }
    if (groupBy === 'priority')
      return [
        ...PRIORITIES.map((p) => ({
          key: `p:${p.value}`,
          label: p.label,
          color: p.color,
          icon: <PriorityIcon priority={p.value} size={13} />,
          match: (t: TaskSummary) => t.priority === p.value,
          patch: { priority: p.value }
        })),
        { key: 'p:none', label: 'Öncelik yok', icon: <PriorityIcon priority={null} size={13} />, match: (t: TaskSummary) => t.priority === null, patch: { priority: null } }
      ]
    if (groupBy === 'assignee')
      return [
        ...users.map((u) => ({
          key: `a:${u.id}`,
          label: u.name,
          icon: <Avatar user={u} size={18} />,
          match: (t: TaskSummary) => t.assigneeIds.includes(u.id),
          patch: { assigneeId: u.id }
        })),
        { key: 'a:none', label: 'Atanmamış', icon: <UserPlus size={14} className="text-slate-400" />, match: (t: TaskSummary) => t.assigneeIds.length === 0, patch: { assigneeId: null } }
      ]
    return [{ key: 'all', label: 'Görevler', match: () => true, patch: {} }]
  }, [groupBy, singleListId, statusesByList, tasks, users])

  const grouped = useMemo(() => groups.map((g) => ({ group: g, items: tasks.filter(g.match) })), [groups, tasks])
  // Atanan gruplamasında boş kişi grupları gizlenir (kalabalık olmasın); diğerlerinde tüm gruplar görünür
  const visible = grouped.filter((g) => groupBy !== 'assignee' || g.items.length > 0 || g.group.key === 'a:none')

  const toggleSel = (id: string) =>
    setSelected((s) => {
      const n = new Set(s)
      if (n.has(id)) n.delete(id)
      else n.add(id)
      return n
    })

  /** Grup değişikliğini görev güncellemesine çevirir */
  const groupPatch = (from: Group | undefined, to: Group): TaskUpdateInput | null => {
    if (from?.key === to.key) return {}
    if (to.patch.status !== undefined) return { status: to.patch.status }
    if (to.patch.priority !== undefined) return { priority: to.patch.priority }
    if (to.patch.assigneeId !== undefined) {
      const fromId = from?.patch.assigneeId
      if (to.patch.assigneeId === null) return { assigneeIds: [] }
      return { addAssigneeIds: [to.patch.assigneeId], removeAssigneeIds: fromId ? [fromId] : [] }
    }
    return {}
  }

  const onDrop = async (e: DragEvent, to: Group, items: TaskSummary[], targetId?: string, where?: 'before' | 'after') => {
    e.preventDefault()
    setDropHint(null)
    let payload: { id: string; group: string }
    try {
      payload = JSON.parse(e.dataTransfer.getData('application/x-pusula-task'))
    } catch {
      return
    }
    const task = tasks.find((t) => t.id === payload.id)
    if (!task) return
    const from = groups.find((g) => g.key === payload.group)
    const patch = groupPatch(from, to)
    if (!patch) return
    if (manualOrder) {
      const sibs = items.filter((t) => t.id !== task.id)
      let pos: number
      if (targetId) {
        const i = sibs.findIndex((t) => t.id === targetId)
        pos = where === 'before' ? positionBetween(sibs[i - 1]?.position, sibs[i]?.position) : positionBetween(sibs[i]?.position, sibs[i + 1]?.position)
      } else pos = positionBetween(sibs.at(-1)?.position, null)
      patch.position = pos
    }
    if (Object.keys(patch).length) await run(() => api.tasks.update(task.id, patch))
  }

  const cols = showListColumn ? 'grid-cols-[minmax(260px,1fr)_130px_96px_120px_104px_160px]' : 'grid-cols-[minmax(260px,1fr)_96px_120px_104px_180px]'

  if (!tasks.length && !singleListId)
    return <div className="rounded-lg border border-dashed border-slate-200 py-5 text-center text-[13px] text-slate-400 dark:border-slate-800">{emptyText ?? 'Görev yok'}</div>

  return (
    <div className="pb-4">
      {visible.map(({ group, items }) => {
        const isCollapsed = collapsed.has(group.key)
        return (
          <section key={group.key} className="mb-4">
            {groupBy !== 'none' && (
            <div
              className={`sticky top-0 z-10 flex items-center gap-2 bg-white/95 py-1.5 backdrop-blur dark:bg-slate-950/95 ${dropHint && 'group' in dropHint && dropHint.group === group.key ? 'ring-2 ring-brand-400' : ''}`}
              onDragOver={(e) => {
                if (!e.dataTransfer.types.includes('application/x-pusula-task')) return
                e.preventDefault()
                setDropHint({ group: group.key })
              }}
              onDragLeave={() => setDropHint(null)}
              onDrop={(e) => onDrop(e, group, items)}
            >
              <button
                onClick={() =>
                  setCollapsed((c) => {
                    const n = new Set(c)
                    if (n.has(group.key)) n.delete(group.key)
                    else n.add(group.key)
                    return n
                  })
                }
                className="rounded p-0.5 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <ChevronRight size={14} className={`transition-transform ${isCollapsed ? '' : 'rotate-90'}`} />
              </button>
              {groupBy === 'status' ? (
                <span className="inline-flex items-center gap-1.5 rounded px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-white" style={{ background: group.color }}>
                  {group.label}
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5 text-[13px] font-semibold">
                  {group.icon}
                  {group.label}
                </span>
              )}
              <span className="text-xs text-slate-400">{items.length}</span>
            </div>
            )}

            {!isCollapsed && (
              <div className="rounded-lg border border-slate-200 dark:border-slate-800">
                <div className={`grid ${cols} items-center gap-x-2 border-b border-slate-200 px-2 py-1 text-[11px] font-medium uppercase tracking-wide text-slate-400 dark:border-slate-800`}>
                  <span className="pl-7">Ad</span>
                  {showListColumn && <span>Liste</span>}
                  <span>Atanan</span>
                  <span>Bitiş</span>
                  <span>Öncelik</span>
                  <span>Etiketler</span>
                </div>
                {items.map((t) => (
                  <TaskRow
                    key={t.id}
                    task={t}
                    cols={cols}
                    depth={0}
                    users={users}
                    lists={lists}
                    statusesByList={statusesByList}
                    showListColumn={!!showListColumn}
                    selected={selected.has(t.id)}
                    onSelect={() => toggleSel(t.id)}
                    selectionActive={selected.size > 0}
                    drag={{
                      draggable: true,
                      onDragStart: (e: DragEvent) => {
                        e.dataTransfer.setData('application/x-pusula-task', JSON.stringify({ id: t.id, group: group.key }))
                        e.dataTransfer.effectAllowed = 'move'
                      },
                      onDragOver: (e: DragEvent) => {
                        if (!e.dataTransfer.types.includes('application/x-pusula-task')) return
                        e.preventDefault()
                        e.stopPropagation()
                        const r = (e.currentTarget as HTMLElement).getBoundingClientRect()
                        const where = e.clientY - r.top < r.height / 2 ? 'before' : 'after'
                        setDropHint({ id: t.id, where })
                      },
                      onDragLeave: () => setDropHint(null),
                      onDrop: (e: DragEvent) => {
                        e.stopPropagation()
                        const r = (e.currentTarget as HTMLElement).getBoundingClientRect()
                        void onDrop(e, group, items, t.id, e.clientY - r.top < r.height / 2 ? 'before' : 'after')
                      }
                    }}
                    dropHint={dropHint && 'id' in dropHint && dropHint.id === t.id && manualOrder ? dropHint.where : null}
                  />
                ))}
                {singleListId && <QuickAdd listId={singleListId} group={group} />}
                {!singleListId && items.length === 0 && <div className="px-9 py-2 text-[13px] text-slate-400">Görev yok</div>}
              </div>
            )}
          </section>
        )
      })}
      {selected.size > 0 && (
        <BulkBar
          ids={[...selected]}
          tasks={tasks}
          users={users}
          statuses={singleListId ? (statusesByList.get(singleListId) ?? []) : statuses}
          onClear={() => setSelected(new Set())}
        />
      )}
    </div>
  )
}

// ---------- Satır ----------
interface RowProps {
  task: TaskSummary
  cols: string
  depth: number
  users: User[]
  lists: Map<string, HierarchyList>
  statusesByList: Map<string, Status[]>
  showListColumn: boolean
  selected?: boolean
  selectionActive?: boolean
  onSelect?(): void
  drag?: Record<string, unknown>
  dropHint?: 'before' | 'after' | null
}

function TaskRow({ task, cols, depth, users, lists, statusesByList, showListColumn, selected, selectionActive, onSelect, drag, dropHint }: RowProps) {
  const openTask = useUi((s) => s.openTask)
  const openTaskId = useUi((s) => s.openTaskId)
  const run = useAction()
  const [expanded, setExpanded] = useState(false)
  const [renaming, setRenaming] = useState(false)
  const [addingSub, setAddingSub] = useState(false)
  const list = lists.get(task.listId)
  const done = task.status.type === 'done'
  return (
    <>
      <div
        {...drag}
        className={`group grid ${cols} items-center gap-x-2 border-b border-slate-100 px-2 py-0.5 last:border-b-0 dark:border-slate-800/70 ${
          selected ? 'bg-brand-50 dark:bg-brand-950/40' : openTaskId === task.id ? 'bg-slate-100 dark:bg-slate-800/60' : 'hover:bg-slate-50 dark:hover:bg-slate-900'
        } ${dropHint === 'before' ? 'shadow-[inset_0_2px_0_0_var(--color-brand-500)]' : dropHint === 'after' ? 'shadow-[inset_0_-2px_0_0_var(--color-brand-500)]' : ''}`}
      >
        <div className="flex min-w-0 items-center gap-1" style={{ paddingLeft: depth * 22 }}>
          {onSelect ? (
            <input
              type="checkbox"
              checked={!!selected}
              onChange={onSelect}
              className={`size-3.5 shrink-0 accent-brand-600 ${selected || selectionActive ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'}`}
              aria-label="Seç"
            />
          ) : (
            <span className="w-3.5" />
          )}
          <button
            onClick={() => setExpanded(!expanded)}
            className={`rounded p-0.5 text-slate-400 hover:bg-slate-200 dark:hover:bg-slate-700 ${task.subtaskCount ? '' : 'invisible'}`}
            aria-label="Alt görevler"
          >
            <ChevronRight size={13} className={`transition-transform ${expanded ? 'rotate-90' : ''}`} />
          </button>
          <StatusPicker task={task} statuses={statusesByList.get(task.listId) ?? []} />
          {renaming ? (
            <div className="flex-1 py-0.5">
              <InlineInput
                initial={task.title}
                onSubmit={(title) => {
                  setRenaming(false)
                  void run(() => api.tasks.update(task.id, { title }))
                }}
                onCancel={() => setRenaming(false)}
              />
            </div>
          ) : (
            <>
              <button
                onClick={() => openTask(task.id)}
                onDoubleClick={() => setRenaming(true)}
                className={`min-w-0 truncate py-1.5 text-left text-[13px] ${done ? 'text-slate-400 line-through' : 'text-slate-800 dark:text-slate-200'}`}
              >
                {task.taskType === 'milestone' && <Diamond size={12} className="mr-1 inline -translate-y-px text-amber-500" />}
                {task.title}
              </button>
              <span className="flex shrink-0 items-center gap-1.5 text-[11px] text-slate-400">
                {task.subtaskCount > 0 && (
                  <span className="flex items-center gap-0.5" title="Alt görevler">
                    <GitBranch size={11} />
                    {task.subtaskDoneCount}/{task.subtaskCount}
                  </span>
                )}
                {task.checklistTotal > 0 && (
                  <span className="flex items-center gap-0.5" title="Kontrol listesi">
                    <ListChecks size={11} />
                    {task.checklistDone}/{task.checklistTotal}
                  </span>
                )}
                {task.hasDescription && <AlignLeft size={11} aria-label="Açıklama var" />}
              </span>
              <span className="ml-auto flex shrink-0 items-center opacity-0 group-hover:opacity-100">
                <button title="Alt görev ekle" onClick={() => (setAddingSub(true), setExpanded(true))} className="rounded p-1 text-slate-400 hover:bg-slate-200 hover:text-slate-700 dark:hover:bg-slate-700">
                  <Plus size={13} />
                </button>
                <button title="Yeniden adlandır" onClick={() => setRenaming(true)} className="rounded p-1 text-slate-400 hover:bg-slate-200 hover:text-slate-700 dark:hover:bg-slate-700">
                  <Pencil size={12} />
                </button>
              </span>
            </>
          )}
        </div>
        {showListColumn && <span className="truncate text-xs text-slate-500">{list?.name}</span>}
        <AssigneeCell task={task} users={users} />
        <DueCell task={task} />
        <PriorityCell task={task} />
        <TagsCell task={task} spaceId={list?.spaceId ?? ''} />
      </div>
      {expanded && (
        <Subtasks
          parent={task}
          rowProps={{ cols, depth: depth + 1, users, lists, statusesByList, showListColumn }}
          adding={addingSub}
          setAdding={setAddingSub}
        />
      )}
    </>
  )
}

function Subtasks({
  parent,
  rowProps,
  adding,
  setAdding
}: {
  parent: TaskSummary
  rowProps: Omit<RowProps, 'task'>
  adding: boolean
  setAdding(v: boolean): void
}) {
  const run = useAction()
  const { data = [] } = useTasks({ parentId: parent.id })
  return (
    <>
      {data.map((t) => (
        <TaskRow key={t.id} task={t} {...rowProps} />
      ))}
      {adding && (
        <div className="border-b border-slate-100 px-2 py-1 dark:border-slate-800/70" style={{ paddingLeft: 8 + rowProps.depth * 22 + 40 }}>
          <InlineInput
            keepOpen
            placeholder="Alt görev adı — Enter ile ekle, Esc ile kapat"
            onSubmit={(title) => void run(() => api.tasks.create({ listId: parent.listId, parentId: parent.id, title }))}
            onCancel={() => setAdding(false)}
          />
        </div>
      )}
    </>
  )
}

function QuickAdd({ listId, group }: { listId: string; group: Group }) {
  const run = useAction()
  const [open, setOpen] = useState(false)
  if (!open)
    return (
      <button onClick={() => setOpen(true)} className="flex w-full items-center gap-2 px-2 py-1.5 pl-9 text-left text-[13px] text-slate-400 hover:bg-slate-50 hover:text-slate-600 dark:hover:bg-slate-900">
        <Plus size={14} /> Görev ekle
      </button>
    )
  return (
    <div className="px-2 py-1 pl-9">
      <InlineInput
        keepOpen
        placeholder="Görev adı — Enter ile ekle, Esc ile kapat"
        onSubmit={(title) =>
          void run(() =>
            api.tasks.create({
              listId,
              title,
              status: group.patch.status,
              priority: group.patch.priority ?? undefined,
              assigneeIds: group.patch.assigneeId ? [group.patch.assigneeId] : undefined
            })
          )
        }
        onCancel={() => setOpen(false)}
      />
    </div>
  )
}

// ---------- Toplu işlem çubuğu ----------
function BulkBar({ ids, tasks, users, statuses, onClear }: { ids: string[]; tasks: TaskSummary[]; users: User[]; statuses: Status[]; onClear(): void }) {
  const run = useAction()
  const st = usePopover()
  const pr = usePopover()
  const as = usePopover()
  const valid = ids.filter((id) => tasks.some((t) => t.id === id))
  const statusNames = [...new Map(statuses.map((s) => [s.name.toLocaleLowerCase('tr'), s])).values()]
  const btn = 'flex items-center gap-1.5 rounded-md px-2.5 py-1.5 hover:bg-white/10'
  return (
    <div className="fixed bottom-6 left-1/2 z-40 flex -translate-x-1/2 items-center gap-1 rounded-xl bg-slate-900 px-2 py-1.5 text-[13px] text-white shadow-2xl dark:bg-slate-800">
      <span className="px-2 font-medium">{valid.length} görev seçili</span>
      <span className="mx-1 h-5 w-px bg-white/20" />
      <button ref={st.ref} onClick={st.toggle} className={btn}>
        <CircleCheck size={14} /> Durum
      </button>
      <Popover open={st.open} onClose={st.close} anchor={st.ref}>
        <MenuLabel>Durumu değiştir</MenuLabel>
        {statusNames.map((s) => (
          <MenuItem key={s.id} icon={<StatusDot status={s} size={12} />} onClick={() => (st.close(), void run(() => api.tasks.bulkUpdate(valid, { status: s.name })))}>
            {s.name}
          </MenuItem>
        ))}
      </Popover>
      <button ref={pr.ref} onClick={pr.toggle} className={btn}>
        <Flag size={14} /> Öncelik
      </button>
      <Popover open={pr.open} onClose={pr.close} anchor={pr.ref}>
        <PriorityMenuItems current={undefined} onPick={(p) => (pr.close(), void run(() => api.tasks.bulkUpdate(valid, { priority: p })))} />
      </Popover>
      <button ref={as.ref} onClick={as.toggle} className={btn}>
        <UserPlus size={14} /> Ata
      </button>
      <Popover open={as.open} onClose={as.close} anchor={as.ref}>
        <UserPickerContent users={users} selected={[]} onToggle={(uid) => (as.close(), void run(() => api.tasks.bulkUpdate(valid, { addAssigneeIds: [uid] })))} />
      </Popover>
      <button
        className={`${btn} text-red-300`}
        onClick={async () => {
          await run(() => api.tasks.bulkRemove(valid))
          onClear()
          toast(`${valid.length} görev çöp kutusuna taşındı`, {
            action: { label: 'Geri al', run: () => void run(async () => Promise.all(valid.map((id) => api.tasks.restore(id)))) }
          })
        }}
      >
        <Trash2 size={14} /> Sil
      </button>
      <span className="mx-1 h-5 w-px bg-white/20" />
      <button onClick={onClear} className="rounded-md p-1.5 hover:bg-white/10" aria-label="Seçimi temizle">
        <X size={14} />
      </button>
    </div>
  )
}

import { useQuery } from '@tanstack/react-query'
import { ArrowRight, Ban, FileText, FolderOpen, GripVertical, Link2, Paperclip, Plus, Trash2, X, ImageIcon, File } from 'lucide-react'
import { useState, type DragEvent, type ReactNode } from 'react'
import { positionBetween } from '../../../../core/position'
import type { Status, TaskDetail, TaskRef, TaskSummary, User } from '../../../../core/types'
import { AvatarStack } from '../../components/ui/Avatar'
import { InlineInput } from '../../components/ui/InlineInput'
import { Popover, usePopover } from '../../components/ui/Popover'
import { api, useAction } from '../../lib/api'
import { useUi } from '../../store'
import { DueLabel, StatusDot, StatusPicker } from '../list/cells'

export function Section({ title, count, action, children }: { title: string; count?: ReactNode; action?: ReactNode; children: ReactNode }) {
  return (
    <section className="mt-6">
      <div className="mb-2 flex items-center gap-2">
        <h3 className="text-[13px] font-semibold text-slate-800 dark:text-slate-200">{title}</h3>
        {count !== undefined && <span className="text-xs text-slate-400">{count}</span>}
        <div className="ml-auto">{action}</div>
      </div>
      {children}
    </section>
  )
}

const addBtn = 'flex items-center gap-1 rounded-md px-1.5 py-1 text-[12px] text-slate-500 hover:bg-slate-100 hover:text-slate-800 dark:hover:bg-slate-800 dark:hover:text-slate-200'

// ---------- Alt görevler ----------
export function Subtasks({ task, statuses, users }: { task: TaskDetail; statuses: Status[]; users: User[] }) {
  const run = useAction()
  const openTask = useUi((s) => s.openTask)
  const [adding, setAdding] = useState(false)
  const done = task.subtasks.filter((s) => s.status.type === 'done').length
  return (
    <Section
      title="Alt görevler"
      count={task.subtasks.length ? `${done}/${task.subtasks.length}` : undefined}
      action={
        <button className={addBtn} onClick={() => setAdding(true)}>
          <Plus size={13} /> Ekle
        </button>
      }
    >
      {task.subtasks.length > 0 && (
        <div className="divide-y divide-slate-100 rounded-lg border border-slate-200 dark:divide-slate-800 dark:border-slate-800">
          {task.subtasks.map((s: TaskSummary) => (
            <div key={s.id} className="group flex items-center gap-2 px-2 py-1.5 hover:bg-slate-50 dark:hover:bg-slate-900">
              <StatusPicker task={s} statuses={statuses} />
              <button onClick={() => openTask(s.id)} className={`min-w-0 flex-1 truncate text-left text-[13px] ${s.status.type === 'done' ? 'text-slate-400 line-through' : ''}`}>
                {s.title}
              </button>
              {s.subtaskCount > 0 && <span className="text-[11px] text-slate-400">{s.subtaskDoneCount}/{s.subtaskCount}</span>}
              {s.dueDate && <DueLabel due={s.dueDate} done={s.status.type === 'done'} />}
              <AvatarStack users={users.filter((u) => s.assigneeIds.includes(u.id))} size={18} />
              <button onClick={() => run(() => api.tasks.remove(s.id))} className="text-slate-300 opacity-0 hover:text-red-500 group-hover:opacity-100" aria-label="Sil">
                <Trash2 size={13} />
              </button>
            </div>
          ))}
        </div>
      )}
      {adding && (
        <div className="mt-1.5">
          <InlineInput keepOpen placeholder="Alt görev adı — Enter ile ekle" onSubmit={(title) => void run(() => api.tasks.create({ listId: task.listId, parentId: task.id, title }))} onCancel={() => setAdding(false)} />
        </div>
      )}
      {!task.subtasks.length && !adding && <div className="text-[13px] text-slate-400">Alt görev yok</div>}
    </Section>
  )
}

// ---------- Kontrol listesi ----------
export function Checklist({ task }: { task: TaskDetail }) {
  const run = useAction()
  const [adding, setAdding] = useState(false)
  const [editing, setEditing] = useState<string | null>(null)
  const [dragId, setDragId] = useState<string | null>(null)
  const items = task.checklist
  const done = items.filter((c) => c.done).length
  const pct = items.length ? Math.round((done / items.length) * 100) : 0
  const onDrop = (e: DragEvent, targetId: string) => {
    e.preventDefault()
    if (!dragId || dragId === targetId) return
    const sibs = items.filter((c) => c.id !== dragId)
    const i = sibs.findIndex((c) => c.id === targetId)
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect()
    const before = e.clientY - r.top < r.height / 2
    const pos = before ? positionBetween(sibs[i - 1]?.position, sibs[i]?.position) : positionBetween(sibs[i]?.position, sibs[i + 1]?.position)
    setDragId(null)
    void run(() => api.checklist.update(dragId, { position: pos }))
  }
  return (
    <Section
      title="Kontrol listesi"
      count={items.length ? `${done}/${items.length}` : undefined}
      action={
        <button className={addBtn} onClick={() => setAdding(true)}>
          <Plus size={13} /> Madde
        </button>
      }
    >
      {items.length > 0 && (
        <div className="mb-2 h-1.5 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
          <div className="h-full rounded-full bg-green-500 transition-all" style={{ width: `${pct}%` }} />
        </div>
      )}
      <div>
        {items.map((c) => (
          <div
            key={c.id}
            draggable
            onDragStart={() => setDragId(c.id)}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => onDrop(e, c.id)}
            className="group flex items-center gap-2 rounded-md px-1 py-1 hover:bg-slate-50 dark:hover:bg-slate-900"
          >
            <GripVertical size={12} className="cursor-grab text-slate-300 opacity-0 group-hover:opacity-100" />
            <input type="checkbox" checked={c.done} onChange={(e) => run(() => api.checklist.update(c.id, { done: e.target.checked }))} className="size-4 accent-green-600" />
            {editing === c.id ? (
              <div className="flex-1">
                <InlineInput
                  initial={c.text}
                  onSubmit={(text) => {
                    setEditing(null)
                    void run(() => api.checklist.update(c.id, { text }))
                  }}
                  onCancel={() => setEditing(null)}
                />
              </div>
            ) : (
              <span onDoubleClick={() => setEditing(c.id)} className={`flex-1 text-[13px] ${c.done ? 'text-slate-400 line-through' : ''}`}>
                {c.text}
              </span>
            )}
            <button onClick={() => run(() => api.checklist.remove(c.id))} className="text-slate-300 opacity-0 hover:text-red-500 group-hover:opacity-100" aria-label="Sil">
              <X size={13} />
            </button>
          </div>
        ))}
      </div>
      {adding && (
        <div className="mt-1">
          <InlineInput keepOpen placeholder="Madde — Enter ile ekle" onSubmit={(text) => void run(() => api.checklist.add({ taskId: task.id, text }))} onCancel={() => setAdding(false)} />
        </div>
      )}
      {!items.length && !adding && <div className="text-[13px] text-slate-400">Madde yok</div>}
    </Section>
  )
}

// ---------- Görev arama (bağımlılık için) ----------
export function TaskSearchContent({ excludeIds, onPick }: { excludeIds: string[]; onPick(t: TaskSummary): void }) {
  const [q, setQ] = useState('')
  const { data = [] } = useQuery({ queryKey: ['task-search', q], queryFn: () => api.tasks.list({ text: q || undefined, parentId: 'all', limit: 12, sort: 'updatedAt', sortDir: 'desc' }) })
  const shown = data.filter((t) => !excludeIds.includes(t.id))
  return (
    <div className="w-80">
      <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Görev ara (ad veya #numara)…" className="mb-1 w-full rounded-md border border-slate-200 bg-transparent px-2 py-1 outline-none focus:border-brand-400 dark:border-slate-700" />
      <div className="max-h-72 overflow-y-auto">
        {shown.map((t) => (
          <button key={t.id} onClick={() => onPick(t)} className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left hover:bg-slate-100 dark:hover:bg-slate-800">
            <StatusDot status={t.status} size={12} />
            <span className="text-xs text-slate-400">#{t.num}</span>
            <span className="min-w-0 flex-1 truncate">{t.title}</span>
          </button>
        ))}
        {!shown.length && <div className="px-2 py-1.5 text-xs text-slate-400">Eşleşen görev yok</div>}
      </div>
    </div>
  )
}

// ---------- Bağımlılıklar ----------
export function Dependencies({ task }: { task: TaskDetail }) {
  const run = useAction()
  const openTask = useUi((s) => s.openTask)
  const waitP = usePopover()
  const blockP = usePopover()
  const exclude = [task.id, ...task.blockedBy.map((b) => b.id), ...task.blocking.map((b) => b.id)]
  const row = (r: TaskRef, onRemove: () => void) => (
    <div key={r.id} className="group flex items-center gap-2 rounded-md px-1.5 py-1 hover:bg-slate-50 dark:hover:bg-slate-900">
      <span className={`size-2 rounded-full ${r.statusType === 'done' ? 'bg-green-500' : 'bg-slate-300'}`} />
      <button onClick={() => openTask(r.id)} className={`min-w-0 flex-1 truncate text-left text-[13px] ${r.statusType === 'done' ? 'text-slate-400 line-through' : ''}`}>
        <span className="mr-1 text-xs text-slate-400">#{r.num}</span>
        {r.title}
      </button>
      <button onClick={onRemove} className="text-slate-300 opacity-0 hover:text-red-500 group-hover:opacity-100" aria-label="Kaldır">
        <X size={13} />
      </button>
    </div>
  )
  const openBlockers = task.blockedBy.filter((b) => b.statusType !== 'done').length
  return (
    <Section
      title="Bağımlılıklar"
      action={
        <div className="flex gap-1">
          <button ref={waitP.ref} className={addBtn} onClick={waitP.toggle}>
            <Ban size={12} /> Bekliyor
          </button>
          <button ref={blockP.ref} className={addBtn} onClick={blockP.toggle}>
            <ArrowRight size={12} /> Engelliyor
          </button>
        </div>
      }
    >
      <Popover open={waitP.open} onClose={waitP.close} anchor={waitP.ref} align="end">
        <TaskSearchContent excludeIds={exclude} onPick={(t) => (waitP.close(), void run(() => api.dependencies.add(task.id, t.id)))} />
      </Popover>
      <Popover open={blockP.open} onClose={blockP.close} anchor={blockP.ref} align="end">
        <TaskSearchContent excludeIds={exclude} onPick={(t) => (blockP.close(), void run(() => api.dependencies.add(t.id, task.id)))} />
      </Popover>
      {task.blockedBy.length > 0 && (
        <div className="mb-2">
          <div className={`mb-0.5 flex items-center gap-1 text-[12px] font-medium ${openBlockers ? 'text-red-600' : 'text-slate-500'}`}>
            <Ban size={12} /> Önce bunların bitmesini bekliyor {openBlockers ? `(${openBlockers} açık)` : ''}
          </div>
          {task.blockedBy.map((b) => row(b, () => void run(() => api.dependencies.remove(task.id, b.id))))}
        </div>
      )}
      {task.blocking.length > 0 && (
        <div>
          <div className="mb-0.5 flex items-center gap-1 text-[12px] font-medium text-slate-500">
            <Link2 size={12} /> Bu görevi bekleyenler
          </div>
          {task.blocking.map((b) => row(b, () => void run(() => api.dependencies.remove(b.id, task.id))))}
        </div>
      )}
      {!task.blockedBy.length && !task.blocking.length && <div className="text-[13px] text-slate-400">Bağımlılık yok</div>}
    </Section>
  )
}

// ---------- Ekler ----------
const fmtSize = (n: number) => (n < 1024 ? `${n} B` : n < 1024 ** 2 ? `${(n / 1024).toFixed(0)} KB` : `${(n / 1024 ** 2).toFixed(1)} MB`)

export function Attachments({ task }: { task: TaskDetail }) {
  const run = useAction()
  const { data: items = [] } = useQuery({ queryKey: ['attachments', task.id], queryFn: () => api.attachments.list(task.id) })
  const addPaths = async (paths: string[]) => {
    for (const p of paths) await run(() => api.attachments.add(task.id, p))
  }
  return (
    <Section
      title="Ekler"
      count={items.length || undefined}
      action={
        <button className={addBtn} onClick={async () => addPaths(await window.pusula.app.pickFiles())}>
          <Paperclip size={12} /> Dosya ekle
        </button>
      }
    >
      {items.length > 0 ? (
        <div className="grid grid-cols-2 gap-2">
          {items.map((a) => {
            const isImg = a.mime?.startsWith('image/')
            return (
              <div key={a.id} className="group flex items-center gap-2 rounded-lg border border-slate-200 p-2 dark:border-slate-800">
                <button onClick={() => window.pusula.app.openAttachment(a.path)} className="grid size-10 shrink-0 place-items-center overflow-hidden rounded bg-slate-100 dark:bg-slate-800" title="Aç">
                  {isImg ? <img src={`pusula-att://file/${a.taskId}/${a.path.split(/[\\/]/).pop()}`} alt="" className="size-full object-cover" /> : a.mime === 'application/pdf' ? <FileText size={18} className="text-red-500" /> : <File size={18} className="text-slate-400" />}
                </button>
                <div className="min-w-0 flex-1">
                  <button onClick={() => window.pusula.app.openAttachment(a.path)} className="block w-full truncate text-left text-[13px] hover:underline">
                    {a.fileName}
                  </button>
                  <div className="text-[11px] text-slate-400">{fmtSize(a.size)}</div>
                </div>
                <div className="flex flex-col opacity-0 group-hover:opacity-100">
                  <button onClick={() => window.pusula.app.showInFolder(a.path)} title="Klasörde göster" className="p-0.5 text-slate-400 hover:text-slate-700">
                    <FolderOpen size={13} />
                  </button>
                  <button onClick={() => run(() => api.attachments.remove(a.id))} title="Sil" className="p-0.5 text-slate-400 hover:text-red-600">
                    <Trash2 size={13} />
                  </button>
                </div>
              </div>
            )
          })}
        </div>
      ) : (
        <div className="flex items-center gap-2 rounded-lg border border-dashed border-slate-200 px-3 py-3 text-[13px] text-slate-400 dark:border-slate-800">
          <ImageIcon size={15} /> Dosyaları panele sürükleyip bırakabilirsin
        </div>
      )}
    </Section>
  )
}

// ---------- Belgeler ----------
export function TaskDocs({ task }: { task: TaskDetail }) {
  const run = useAction()
  const navigate = useUi((s) => s.navigate)
  const { data: docs = [] } = useQuery({ queryKey: ['docs', { taskId: task.id }], queryFn: () => api.docs.list({ taskId: task.id }) })
  return (
    <Section
      title="Belgeler"
      count={docs.length || undefined}
      action={
        <button
          className={addBtn}
          onClick={async () => {
            const d = await run(() => api.docs.create({ taskId: task.id, title: `${task.title} — not` }))
            if (d) navigate({ kind: 'doc', id: d.id })
          }}
        >
          <Plus size={12} /> Belge
        </button>
      }
    >
      {docs.length ? (
        <div className="space-y-1">
          {docs.map((d) => (
            <button key={d.id} onClick={() => navigate({ kind: 'doc', id: d.id })} className="flex w-full items-start gap-2 rounded-md border border-slate-200 px-2.5 py-2 text-left hover:bg-slate-50 dark:border-slate-800 dark:hover:bg-slate-900">
              <FileText size={15} className="mt-0.5 shrink-0 text-brand-600" />
              <div className="min-w-0">
                <div className="truncate text-[13px] font-medium">{d.title}</div>
                {d.excerpt && <div className="line-clamp-2 text-[12px] text-slate-500">{d.excerpt}</div>}
              </div>
            </button>
          ))}
        </div>
      ) : (
        <div className="text-[13px] text-slate-400">Bağlı belge yok</div>
      )}
    </Section>
  )
}

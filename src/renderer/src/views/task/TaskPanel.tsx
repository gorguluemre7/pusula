import { useQuery } from '@tanstack/react-query'
import { Bell, Bot, CalendarDays, ChevronRight, CircleDot, Copy, Flag, FolderInput, Hash, LayoutTemplate, Maximize2, Minimize2, MoreHorizontal, Repeat, Tag, Timer, Trash2, Users, X, Hourglass, Diamond, History } from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type DragEvent } from 'react'
import type { HierarchyWorkspace } from '../../../../core/types'
import { MarkdownEditor } from '../../components/MarkdownEditor'
import { MenuItem, MenuLabel, MenuSeparator } from '../../components/ui/Menu'
import { Popover, usePopover } from '../../components/ui/Popover'
import { api, useAction, useAllStatuses, useUsers } from '../../lib/api'
import { toast, useUi } from '../../store'
import { ActivityFeed } from './Activity'
import {
  AgentControl,
  AssigneesControl,
  CustomFieldRows,
  DatesControl,
  EstimateControl,
  PriorityControl,
  PropRow,
  RecurrenceControl,
  RemindersControl,
  StatusControl,
  TagsControl,
  TimeControl
} from './Properties'
import { Attachments, Checklist, Dependencies, Subtasks, TaskDocs } from './Sections'

export function TaskPanel({ taskId, tree }: { taskId: string; tree: HierarchyWorkspace[] }) {
  const openTask = useUi((s) => s.openTask)
  const run = useAction()
  const { data: task, error } = useQuery({ queryKey: ['task', taskId], queryFn: () => api.tasks.get(taskId) })
  const { data: statuses = [] } = useAllStatuses()
  const { data: users = [] } = useUsers()
  const [wide, setWide] = useState(false)
  const [dragOver, setDragOver] = useState(false)
  const [title, setTitle] = useState('')
  const titleRef = useRef<HTMLTextAreaElement>(null)
  const menu = usePopover()
  const move = usePopover()

  useEffect(() => setTitle(task?.title ?? ''), [task?.title])
  useEffect(() => {
    const el = titleRef.current
    if (el) {
      el.style.height = 'auto'
      el.style.height = `${el.scrollHeight}px`
    }
  }, [title])

  // Esc: panel kapanır (bir alan düzenlenmiyorsa)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return
      const t = e.target as HTMLElement
      if (t.closest('input,textarea,[contenteditable]')) return
      openTask(null)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [openTask])

  const place = useMemo(() => {
    for (const ws of tree)
      for (const s of ws.spaces) {
        for (const l of s.lists) if (l.id === task?.listId) return { space: s, folder: null, list: l }
        for (const f of s.folders) for (const l of f.lists) if (l.id === task?.listId) return { space: s, folder: f, list: l }
      }
    return null
  }, [tree, task?.listId])

  if (error) {
    return (
      <Drawer wide={wide} onClose={() => openTask(null)}>
        <div className="p-8 text-slate-500">Görev bulunamadı: {(error as Error).message}</div>
      </Drawer>
    )
  }
  if (!task) return <Drawer wide={wide} onClose={() => openTask(null)} />

  const listStatuses = statuses.filter((s) => s.listId === task.listId)
  const saveTitle = () => {
    const t = title.trim()
    if (!t) return setTitle(task.title)
    if (t !== task.title) void run(() => api.tasks.update(task.id, { title: t }))
  }
  const onDrop = async (e: DragEvent) => {
    e.preventDefault()
    setDragOver(false)
    const files = [...e.dataTransfer.files]
    for (const f of files) await run(() => api.attachments.add(task.id, window.pusula.app.pathForFile(f)))
    if (files.length) toast(`${files.length} dosya eklendi`)
  }

  return (
    <Drawer wide={wide} onClose={() => openTask(null)}>
      <div
        className="relative flex h-full flex-col"
        onDragOver={(e) => {
          if (e.dataTransfer.types.includes('Files')) {
            e.preventDefault()
            setDragOver(true)
          }
        }}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node)) setDragOver(false)
        }}
        onDrop={onDrop}
      >
        {dragOver && (
          <div className="pointer-events-none absolute inset-2 z-20 grid place-items-center rounded-xl border-2 border-dashed border-brand-500 bg-brand-50/80 text-sm font-medium text-brand-700 dark:bg-brand-950/80 dark:text-brand-300">
            Dosyaları eklemek için bırak
          </div>
        )}
        {/* Üst çubuk */}
        <div className="flex items-center gap-2 border-b border-slate-200 px-4 py-2 text-[12px] text-slate-500 dark:border-slate-800">
          <div className="flex min-w-0 flex-1 items-center gap-1 truncate">
            {place && (
              <>
                <span className="size-2 rounded-sm" style={{ background: place.space.color ?? '#64748b' }} />
                <span className="truncate">{place.space.name}</span>
                {place.folder && (
                  <>
                    <ChevronRight size={12} />
                    <span className="truncate">{place.folder.name}</span>
                  </>
                )}
                <ChevronRight size={12} />
                <span className="truncate">{place.list.name}</span>
              </>
            )}
            {task.parent && (
              <>
                <ChevronRight size={12} />
                <button onClick={() => openTask(task.parent!.id)} className="truncate hover:text-brand-600 hover:underline">
                  {task.parent.title}
                </button>
              </>
            )}
          </div>
          <button
            title="Numarayı kopyala"
            onClick={() => {
              void navigator.clipboard.writeText(`#${task.num}`)
              toast(`#${task.num} kopyalandı`)
            }}
            className="flex items-center gap-0.5 rounded px-1.5 py-0.5 font-mono hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <Hash size={11} />
            {task.num}
          </button>
          <button ref={move.ref} onClick={move.toggle} title="Başka listeye taşı" className="rounded p-1 hover:bg-slate-100 dark:hover:bg-slate-800">
            <FolderInput size={15} />
          </button>
          <Popover open={move.open} onClose={move.close} anchor={move.ref} align="end" className="max-h-96 w-64 overflow-y-auto">
            <MenuLabel>Taşı</MenuLabel>
            {tree.flatMap((ws) =>
              ws.spaces.map((s) => (
                <div key={s.id}>
                  <div className="px-2 pt-1.5 text-[11px] font-semibold text-slate-400">{s.name}</div>
                  {[...s.lists, ...s.folders.flatMap((f) => f.lists)].map((l) => (
                    <MenuItem key={l.id} active={l.id === task.listId} onClick={() => (move.close(), void run(() => api.tasks.move(task.id, { listId: l.id })))}>
                      {l.name}
                    </MenuItem>
                  ))}
                </div>
              ))
            )}
          </Popover>
          <button ref={menu.ref} onClick={menu.toggle} className="rounded p-1 hover:bg-slate-100 dark:hover:bg-slate-800" aria-label="İşlemler">
            <MoreHorizontal size={15} />
          </button>
          <Popover open={menu.open} onClose={menu.close} anchor={menu.ref} align="end">
            <div onClick={menu.close}>
              <MenuItem
                icon={<Copy size={14} />}
                onClick={async () => {
                  const tpl = await api.templates.saveTask(task.id, `__kopya__${task.id}`)
                  const copy = await run(() => api.templates.applyTask(tpl.id, { listId: task.listId, parentId: task.parent?.id ?? null, title: `${task.title} (kopya)` }))
                  await api.templates.remove(tpl.id)
                  if (copy) openTask(copy.id)
                }}
              >
                Kopyasını oluştur
              </MenuItem>
              <MenuItem
                icon={<LayoutTemplate size={14} />}
                onClick={async () => {
                  const t = await run(() => api.templates.saveTask(task.id))
                  if (t) toast(`"${t.name}" görev şablonu kaydedildi`)
                }}
              >
                Şablon olarak kaydet
              </MenuItem>
              <MenuSeparator />
              <MenuItem
                danger
                icon={<Trash2 size={14} />}
                onClick={async () => {
                  await run(() => api.tasks.remove(task.id))
                  openTask(null)
                  toast('Görev çöp kutusuna taşındı', { action: { label: 'Geri al', run: () => void run(() => api.tasks.restore(task.id)) } })
                }}
              >
                Sil
              </MenuItem>
            </div>
          </Popover>
          <button onClick={() => setWide(!wide)} title={wide ? 'Daralt' : 'Genişlet'} className="rounded p-1 hover:bg-slate-100 dark:hover:bg-slate-800">
            {wide ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
          </button>
          <button onClick={() => openTask(null)} title="Kapat (Esc)" className="rounded p-1 hover:bg-slate-100 dark:hover:bg-slate-800">
            <X size={16} />
          </button>
        </div>

        <div className="flex min-h-0 flex-1">
          {/* İçerik */}
          <div className="min-w-0 flex-1 overflow-y-auto px-6 pb-16 pt-4">
            <textarea
              ref={titleRef}
              value={title}
              rows={1}
              onChange={(e) => setTitle(e.target.value.replace(/\n/g, ''))}
              onBlur={saveTitle}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault()
                  e.currentTarget.blur()
                } else if (e.key === 'Escape') {
                  setTitle(task.title)
                  e.currentTarget.blur()
                }
              }}
              className={`w-full resize-none overflow-hidden bg-transparent text-xl font-semibold tracking-tight outline-none ${task.status.type === 'done' ? 'text-slate-400 line-through' : ''}`}
            />

            <div className="mt-3 grid gap-x-8 gap-y-0.5 xl:grid-cols-2">
              <PropRow icon={<CircleDot size={14} />} label="Durum">
                <StatusControl task={task} statuses={listStatuses} />
              </PropRow>
              <PropRow icon={<Users size={14} />} label="Atananlar">
                <AssigneesControl task={task} users={users} />
              </PropRow>
              <PropRow icon={<CalendarDays size={14} />} label="Tarihler">
                <DatesControl task={task} />
              </PropRow>
              <PropRow icon={<Flag size={14} />} label="Öncelik">
                <PriorityControl task={task} />
              </PropRow>
              <PropRow icon={<Tag size={14} />} label="Etiketler">
                <TagsControl task={task} spaceId={task.list.spaceId} />
              </PropRow>
              <PropRow icon={<Hourglass size={14} />} label="Tahmini süre">
                <EstimateControl task={task} />
              </PropRow>
              <PropRow icon={<Timer size={14} />} label="Zaman takibi">
                <TimeControl task={task} />
              </PropRow>
              <PropRow icon={<Repeat size={14} />} label="Yinelenme">
                <RecurrenceControl task={task} />
              </PropRow>
              <PropRow icon={<Bell size={14} />} label="Hatırlatıcı">
                <RemindersControl task={task} />
              </PropRow>
              <PropRow icon={<Bot size={14} />} label="Ajan">
                <AgentControl task={task} users={users} />
              </PropRow>
              <PropRow icon={<Diamond size={14} />} label="Tip">
                <div className="flex rounded-md bg-slate-100 p-0.5 text-[12px] dark:bg-slate-800">
                  {(['task', 'milestone'] as const).map((tt) => (
                    <button
                      key={tt}
                      onClick={() => tt !== task.taskType && void run(() => api.tasks.update(task.id, { taskType: tt }))}
                      className={`flex items-center gap-1 rounded px-2 py-0.5 ${task.taskType === tt ? 'bg-white font-medium shadow-sm dark:bg-slate-700' : 'text-slate-500'}`}
                    >
                      {tt === 'milestone' && <Diamond size={11} className="text-amber-500" />}
                      {tt === 'task' ? 'Görev' : 'Kilometre taşı'}
                    </button>
                  ))}
                </div>
              </PropRow>
            </div>
            <div className="mt-1">
              <CustomFieldRows task={task} />
            </div>

            <section className="mt-6">
              <h3 className="mb-1 text-[13px] font-semibold text-slate-800 dark:text-slate-200">Açıklama</h3>
              <MarkdownEditor value={task.description} onSave={(v) => void run(() => api.tasks.update(task.id, { description: v }))} />
            </section>

            <Subtasks task={task} statuses={listStatuses} users={users} />
            <Checklist task={task} />
            <Dependencies task={task} />
            <TimeInStatus taskId={task.id} statusKey={task.status.id + task.updatedAt} />
            <Attachments task={task} />
            <TaskDocs task={task} />
          </div>

          {/* Aktivite */}
          <div className="w-[360px] shrink-0 border-l border-slate-200 bg-slate-50/50 dark:border-slate-800 dark:bg-slate-900/40">
            <ActivityFeed task={task} users={users} />
          </div>
        </div>
      </div>
    </Drawer>
  )
}

function Drawer({ wide, onClose, children }: { wide: boolean; onClose(): void; children?: React.ReactNode }) {
  return (
    <>
      <div className="fixed inset-0 z-30 bg-slate-900/10 dark:bg-black/30" onClick={onClose} />
      <div
        className={`fixed bottom-0 right-0 top-0 z-30 flex flex-col border-l border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-950 ${wide ? 'w-[calc(100vw-16rem)]' : 'w-[min(1080px,88vw)]'}`}
      >
        {children}
      </div>
    </>
  )
}

/** Görevin her durumda geçirdiği süre (ClickUp "Time in Status") */
function TimeInStatus({ taskId, statusKey }: { taskId: string; statusKey: string }) {
  const { data = [] } = useQuery({ queryKey: ['timeInStatus', taskId, statusKey], queryFn: () => api.reports.timeInStatus(taskId) })
  if (!data.length) return null
  const total = data.reduce((a, d) => a + d.seconds, 0) || 1
  const fmt = (sec: number) => {
    const m = Math.round(sec / 60)
    if (m < 60) return `${m} dk`
    const h = Math.floor(m / 60)
    if (h < 24) return `${h} sa ${m % 60 ? `${m % 60} dk` : ''}`.trim()
    const d = Math.floor(h / 24)
    return `${d} gün${h % 24 ? ` ${h % 24} sa` : ''}`
  }
  return (
    <section className="mt-6">
      <h3 className="mb-2 flex items-center gap-1.5 text-[13px] font-semibold text-slate-800 dark:text-slate-200">
        <History size={14} className="text-slate-400" /> Durumda geçen süre
      </h3>
      <div className="mb-2 flex h-2 gap-[2px] overflow-hidden rounded-full">
        {data.map((d) => (
          <div key={d.status} style={{ flex: d.seconds || 1, background: d.color ?? '#94a3b8' }} title={`${d.status}: ${fmt(d.seconds)}`} />
        ))}
      </div>
      <div className="flex flex-wrap gap-x-4 gap-y-1 text-[12px] text-slate-600 dark:text-slate-300">
        {data.map((d) => (
          <span key={d.status} className="flex items-center gap-1.5">
            <span className="size-2 rounded-full" style={{ background: d.color ?? '#94a3b8' }} />
            {d.status}
            <span className="tabular-nums text-slate-400">
              {fmt(d.seconds)} · %{Math.round((d.seconds / total) * 100)}
              {d.current ? ' (şu an)' : ''}
            </span>
          </span>
        ))}
      </div>
    </section>
  )
}

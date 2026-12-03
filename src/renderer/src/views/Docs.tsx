import { useQuery } from '@tanstack/react-query'
import { ChevronRight, Eye, FilePlus, FileText, Pencil, Search, SquareCheck, Trash2 } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { HierarchyWorkspace } from '../../../core/types'
import type { DocSummary } from '../../../core/repos/docs'
import { Markdown } from '../components/Markdown'
import { api, refreshAll, useAction } from '../lib/api'
import { relativeTime } from '../lib/activity'
import { toast, useUi } from '../store'

export function DocsView({ tree, selectedId, spaceId }: { tree: HierarchyWorkspace[]; selectedId: string | null; spaceId?: string }) {
  const navigate = useUi((s) => s.navigate)
  const run = useAction()
  const [q, setQ] = useState('')
  const { data: docs = [] } = useQuery({ queryKey: ['docs', { all: true, q }], queryFn: () => api.docs.list(q ? { text: q } : {}) })
  const spaces = tree.flatMap((w) => w.spaces)
  const [scope, setScope] = useState<string | 'all'>(spaceId ?? 'all')
  const shown = scope === 'all' ? docs : docs.filter((d) => d.spaceId === scope)

  const byParent = useMemo(() => {
    const m = new Map<string | null, DocSummary[]>()
    const ids = new Set(shown.map((d) => d.id))
    for (const d of shown) {
      const key = d.parentId && ids.has(d.parentId) && !q ? d.parentId : null
      m.set(key, [...(m.get(key) ?? []), d])
    }
    return m
  }, [shown, q])

  const create = async (parentId?: string) => {
    const d = await run(() => api.docs.create({ title: 'Adsız belge', spaceId: scope === 'all' ? (spaces[0]?.id ?? null) : scope, parentId: parentId ?? null }))
    if (d) navigate({ kind: 'doc', id: d.id })
  }

  return (
    <div className="flex h-full">
      <div className="flex w-72 shrink-0 flex-col border-r border-slate-200 dark:border-slate-800">
        <div className="space-y-2 border-b border-slate-200 p-3 dark:border-slate-800">
          <div className="flex items-center justify-between">
            <h1 className="text-[15px] font-semibold">Belgeler</h1>
            <button onClick={() => create()} className="flex items-center gap-1 rounded-md bg-brand-600 px-2 py-1 text-[12px] font-medium text-white hover:bg-brand-700">
              <FilePlus size={13} /> Yeni
            </button>
          </div>
          <div className="relative">
            <Search size={13} className="absolute left-2 top-1/2 -translate-y-1/2 text-slate-400" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Belgelerde ara…" className="w-full rounded-md border border-slate-200 bg-transparent py-1 pl-7 pr-2 text-[13px] outline-none focus:border-brand-400 dark:border-slate-700" />
          </div>
          <select value={scope} onChange={(e) => setScope(e.target.value)} className="w-full rounded-md border border-slate-200 bg-transparent px-2 py-1 text-[13px] dark:border-slate-700 dark:bg-slate-950">
            <option value="all">Tüm Alanlar</option>
            {spaces.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </div>
        <div className="flex-1 overflow-y-auto p-2">
          <DocTree nodes={byParent.get(null) ?? []} byParent={byParent} selectedId={selectedId} depth={0} onAddChild={create} />
          {!shown.length && <div className="p-4 text-center text-[13px] text-slate-400">{q ? 'Eşleşen belge yok' : 'Henüz belge yok'}</div>}
        </div>
      </div>
      <div className="min-w-0 flex-1">
        {selectedId ? (
          <DocEditor key={selectedId} id={selectedId} tree={tree} />
        ) : (
          <div className="grid h-full place-items-center text-center text-slate-400">
            <div>
              <FileText size={36} className="mx-auto mb-2 opacity-40" />
              <p className="text-[13px]">Soldan bir belge seç veya yeni oluştur.</p>
              <p className="mt-1 text-[12px]">Claude Desktop’tan kaydettiğin iş planları ve dokümanlar burada görünür.</p>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}

function DocTree({
  nodes,
  byParent,
  selectedId,
  depth,
  onAddChild
}: {
  nodes: DocSummary[]
  byParent: Map<string | null, DocSummary[]>
  selectedId: string | null
  depth: number
  onAddChild(parentId: string): void
}) {
  const navigate = useUi((s) => s.navigate)
  const [closed, setClosed] = useState<Set<string>>(new Set())
  return (
    <>
      {nodes.map((d) => {
        const kids = byParent.get(d.id) ?? []
        const open = !closed.has(d.id)
        return (
          <div key={d.id}>
            <div
              onClick={() => navigate({ kind: 'doc', id: d.id })}
              className={`group flex cursor-pointer items-center gap-1 rounded-md py-1.5 pr-1.5 text-[13px] ${d.id === selectedId ? 'bg-brand-100/70 font-medium text-brand-800 dark:bg-brand-900/40 dark:text-brand-200' : 'text-slate-700 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'}`}
              style={{ paddingLeft: 4 + depth * 14 }}
            >
              <button
                onClick={(e) => {
                  e.stopPropagation()
                  setClosed((c) => {
                    const n = new Set(c)
                    if (n.has(d.id)) n.delete(d.id)
                    else n.add(d.id)
                    return n
                  })
                }}
                className={`rounded p-0.5 text-slate-400 ${kids.length ? '' : 'invisible'}`}
              >
                <ChevronRight size={12} className={open ? 'rotate-90' : ''} />
              </button>
              {d.taskId ? <SquareCheck size={14} className="shrink-0 text-slate-400" /> : <FileText size={14} className="shrink-0 text-slate-400" />}
              <span className="flex-1 truncate">{d.title}</span>
              <button
                title="Alt sayfa ekle"
                onClick={(e) => {
                  e.stopPropagation()
                  onAddChild(d.id)
                }}
                className="rounded p-0.5 text-slate-400 opacity-0 hover:bg-slate-200 group-hover:opacity-100 dark:hover:bg-slate-700"
              >
                <FilePlus size={12} />
              </button>
            </div>
            {open && kids.length > 0 && <DocTree nodes={kids} byParent={byParent} selectedId={selectedId} depth={depth + 1} onAddChild={onAddChild} />}
          </div>
        )
      })}
    </>
  )
}

function DocEditor({ id, tree }: { id: string; tree: HierarchyWorkspace[] }) {
  const navigate = useUi((s) => s.navigate)
  const openTask = useUi((s) => s.openTask)
  const run = useAction()
  const { data: doc } = useQuery({ queryKey: ['doc', id], queryFn: () => api.docs.get(id) })
  const [title, setTitle] = useState('')
  const [content, setContent] = useState('')
  const [mode, setMode] = useState<'edit' | 'view'>('view')
  const [saved, setSaved] = useState(true)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const loaded = useRef(false)

  useEffect(() => {
    if (!doc || (loaded.current && !saved)) return
    setTitle(doc.title)
    setContent(doc.content)
    if (!loaded.current) setMode(doc.content.trim() ? 'view' : 'edit')
    loaded.current = true
  }, [doc, saved])

  const save = (patch: { title?: string; content?: string }) => {
    setSaved(false)
    clearTimeout(timer.current)
    timer.current = setTimeout(async () => {
      try {
        await api.docs.update(id, patch.title !== undefined ? { title: patch.title.trim() || 'Adsız belge' } : { content: patch.content })
        setSaved(true)
        void refreshAll()
      } catch (e) {
        toast((e as Error).message, { tone: 'error' })
      }
    }, 600)
  }
  useEffect(() => () => clearTimeout(timer.current), [])

  if (!doc) return null
  const space = tree.flatMap((w) => w.spaces).find((s) => s.id === doc.spaceId)
  const list = space && [...space.lists, ...space.folders.flatMap((f) => f.lists)].find((l) => l.id === doc.listId)

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center gap-2 border-b border-slate-200 px-6 py-2 text-[12px] text-slate-500 dark:border-slate-800">
        <span className="font-mono">D{doc.num}</span>
        {space && <span>· {space.name}</span>}
        {list && <span>/ {list.name}</span>}
        {doc.taskId && (
          <button onClick={() => openTask(doc.taskId!)} className="flex items-center gap-1 text-brand-700 hover:underline dark:text-brand-300">
            <SquareCheck size={12} /> Göreve git
          </button>
        )}
        {doc.source !== 'app' && <span className="rounded bg-orange-50 px-1 text-[10px] font-semibold uppercase text-orange-700 dark:bg-orange-950/50 dark:text-orange-300">{doc.source === 'mcp' ? 'Claude' : 'CLI'}</span>}
        <span className="ml-auto">{saved ? `Kaydedildi · ${relativeTime(doc.updatedAt)}` : 'Kaydediliyor…'}</span>
        <div className="flex rounded-md bg-slate-100 p-0.5 dark:bg-slate-800">
          <button onClick={() => setMode('edit')} className={`flex items-center gap-1 rounded px-2 py-0.5 ${mode === 'edit' ? 'bg-white shadow-sm dark:bg-slate-700' : ''}`}>
            <Pencil size={11} /> Düzenle
          </button>
          <button onClick={() => setMode('view')} className={`flex items-center gap-1 rounded px-2 py-0.5 ${mode === 'view' ? 'bg-white shadow-sm dark:bg-slate-700' : ''}`}>
            <Eye size={11} /> Önizle
          </button>
        </div>
        <button
          title="Sil"
          onClick={async () => {
            await run(() => api.docs.remove(doc.id))
            navigate({ kind: 'docs' })
            toast('Belge çöp kutusuna taşındı', { action: { label: 'Geri al', run: () => void run(() => api.docs.restore(doc.id)) } })
          }}
          className="rounded p-1 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950"
        >
          <Trash2 size={14} />
        </button>
      </div>
      <div className="flex-1 overflow-y-auto">
        <div className="mx-auto max-w-3xl px-8 py-8">
          <input
            value={title}
            onChange={(e) => {
              setTitle(e.target.value)
              save({ title: e.target.value })
            }}
            placeholder="Başlık"
            className="mb-4 w-full bg-transparent text-3xl font-bold tracking-tight outline-none placeholder:text-slate-300"
          />
          {mode === 'edit' ? (
            <textarea
              autoFocus={!doc.content}
              value={content}
              onChange={(e) => {
                setContent(e.target.value)
                save({ content: e.target.value })
                e.target.style.height = 'auto'
                e.target.style.height = `${e.target.scrollHeight}px`
              }}
              ref={(el) => {
                if (el) {
                  el.style.height = 'auto'
                  el.style.height = `${Math.max(el.scrollHeight, 400)}px`
                }
              }}
              placeholder="Yazmaya başla… Markdown desteklenir: # başlık, - liste, - [ ] yapılacak, ```kod```"
              className="min-h-[400px] w-full resize-none bg-transparent font-mono text-[13.5px] leading-relaxed outline-none placeholder:text-slate-400"
            />
          ) : content.trim() ? (
            <div onDoubleClick={() => setMode('edit')}>
              <Markdown className="text-[14.5px]">{content}</Markdown>
            </div>
          ) : (
            <button onClick={() => setMode('edit')} className="text-slate-400">
              Boş belge — düzenlemek için tıkla
            </button>
          )}
        </div>
      </div>
    </div>
  )
}

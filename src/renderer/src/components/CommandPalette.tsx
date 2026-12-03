import { useQuery } from '@tanstack/react-query'
import { Bot, CalendarDays, FileText, Folder, Home, Keyboard, List as ListIcon, Moon, Plus, Search, Settings, SquareCheck, Sun, Timer, Trash2, UserCheck, CornerDownLeft, LayoutTemplate } from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { HierarchyWorkspace, Priority } from '../../../core/types'
import { api, useAction, useUsers } from '../lib/api'
import { plusDays, today, toLocalDate } from '../lib/dates'
import { PRIORITIES } from '../lib/constants'
import { toast, useUi, type Route } from '../store'
import type { ThemeMode } from '../theme'
import { StatusDot } from '../views/list/cells'

interface Item {
  id: string
  group: string
  icon: ReactNode
  label: ReactNode
  hint?: ReactNode
  run(): void | Promise<void>
}

const norm = (s: string) => s.toLocaleLowerCase('tr').replace(/ı/g, 'i').normalize('NFD').replace(/[̀-ͯ]/g, '')

/** Hızlı görev sözdizimi: "Rapor yaz !yüksek @yarın #müşteri +claude" */
export function parseQuickTask(input: string) {
  let priority: Priority | null = null
  let dueDate: string | null = null
  const tags: string[] = []
  let agent = false
  const words: string[] = []
  const WD = ['paz', 'pzt', 'sal', 'çar', 'per', 'cum', 'cmt']
  for (const w of input.split(/\s+/)) {
    const lw = w.toLocaleLowerCase('tr')
    if (/^!(1|2|3|4|acil|yüksek|yuksek|normal|düşük|dusuk)$/.test(lw)) {
      const v = lw.slice(1)
      priority = (/^\d$/.test(v) ? Number(v) : { acil: 1, yüksek: 2, yuksek: 2, normal: 3, düşük: 4, dusuk: 4 }[v]) as Priority
    } else if (/^@/.test(lw) && lw.length > 1) {
      const v = lw.slice(1)
      if (v === 'bugün' || v === 'bugun') dueDate = today()
      else if (v === 'yarın' || v === 'yarin') dueDate = plusDays(1)
      else if (/^\d{4}-\d{2}-\d{2}$/.test(v)) dueDate = v
      else if (/^\+\d+$/.test(v)) dueDate = plusDays(Number(v.slice(1)))
      else if (WD.includes(v)) {
        const d = new Date()
        const diff = (WD.indexOf(v) - d.getDay() + 7) % 7 || 7
        d.setDate(d.getDate() + diff)
        dueDate = toLocalDate(d)
      } else words.push(w)
    } else if (/^#[^\s#]+$/.test(w) && !/^#\d+$/.test(w)) tags.push(w.slice(1))
    else if (lw === '+claude' || lw === '+ajan') agent = true
    else words.push(w)
  }
  return { title: words.join(' ').trim(), priority, dueDate, tags, agent }
}

export function CommandPalette({ tree, theme, onTheme }: { tree: HierarchyWorkspace[]; theme: ThemeMode; onTheme(t: ThemeMode): void }) {
  const { palette, setPalette, navigate, openTask, route, setShortcutsOpen } = useUi()
  const run = useAction()
  const { data: users = [] } = useUsers()
  const [q, setQ] = useState('')
  const [sel, setSel] = useState(0)
  const inputRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const mode = palette ?? 'search'

  useEffect(() => {
    setQ('')
    setSel(0)
    setTimeout(() => inputRef.current?.focus(), 0)
  }, [palette])

  const allLists = useMemo(
    () =>
      tree.flatMap((ws) =>
        ws.spaces.flatMap((s) => [
          ...s.lists.map((l) => ({ list: l, space: s, folder: null as null | { name: string } })),
          ...s.folders.flatMap((f) => f.lists.map((l) => ({ list: l, space: s, folder: f })))
        ])
      ),
    [tree]
  )
  // Hızlı görevin hedef listesi: açık liste → kapsamın ilk listesi → ilk liste
  const defaultTarget = useMemo(() => {
    if (route.kind === 'list') return allLists.find((x) => x.list.id === route.id)
    if (route.kind === 'folder') return allLists.find((x) => x.folder && (x.folder as { id?: string }).id === route.id)
    if (route.kind === 'space') return allLists.find((x) => x.space.id === route.id)
    return allLists[0]
  }, [route, allLists])
  const [targetId, setTargetId] = useState<string | null>(null)
  const target = allLists.find((x) => x.list.id === targetId) ?? defaultTarget

  const text = q.trim()
  const numMatch = /^#?(\d+)$/.exec(text)
  const { data: tasks = [] } = useQuery({
    queryKey: ['palette-tasks', text],
    queryFn: () => api.tasks.list({ text: numMatch ? undefined : text, parentId: 'all', includeDone: true, limit: 8, sort: 'updatedAt', sortDir: 'desc' }),
    enabled: mode === 'search' && !!palette
  })
  const { data: byNum } = useQuery({ queryKey: ['palette-num', numMatch?.[1]], queryFn: () => api.tasks.get(Number(numMatch![1])).catch(() => null), enabled: !!numMatch && !!palette })
  const { data: docs = [] } = useQuery({ queryKey: ['palette-docs', text], queryFn: () => api.docs.list({ text: text || undefined, limit: 5 }), enabled: mode === 'search' && !!palette })
  const { data: templates = [] } = useQuery({ queryKey: ['templates'], queryFn: () => api.templates.list(), enabled: !!palette })
  const { data: running } = useQuery({ queryKey: ['time', 'running'], queryFn: () => api.time.running(), enabled: !!palette })

  const close = () => setPalette(null)
  const go = (r: Route) => () => (navigate(r), close())

  const items: Item[] = useMemo(() => {
    if (mode === 'new') {
      const p = parseQuickTask(q)
      if (!target) return []
      return [
        {
          id: 'create',
          group: 'Yeni görev',
          icon: <Plus size={15} />,
          label: p.title ? <b>{p.title}</b> : <span className="text-slate-400">Görev adını yaz…</span>,
          hint: `${target.space.name} / ${target.list.name}`,
          run: async () => {
            if (!p.title) return
            const agentUser = users.find((u) => u.isAgent)
            const t = await run(() =>
              api.tasks.create({ listId: target.list.id, title: p.title, priority: p.priority, dueDate: p.dueDate, tags: p.tags, assigneeIds: p.agent && agentUser ? [agentUser.id] : undefined })
            )
            if (t) toast(`#${t.num} oluşturuldu`, { action: { label: 'Aç', run: () => openTask(t.id) } })
            setQ('')
          }
        },
        ...allLists
          .filter((x) => x.list.id !== target.list.id)
          .slice(0, 30)
          .map((x) => ({ id: `t${x.list.id}`, group: 'Hedef liste', icon: <ListIcon size={15} />, label: x.list.name, hint: x.space.name, run: () => setTargetId(x.list.id) }))
      ]
    }
    const nq = norm(text)
    const match = (s: string) => !nq || norm(s).includes(nq)
    const out: Item[] = []
    if (byNum) out.push({ id: `n${byNum.id}`, group: 'Görev', icon: <StatusDot status={byNum.status} size={13} />, label: byNum.title, hint: `#${byNum.num}`, run: () => (openTask(byNum.id), close()) })
    for (const t of tasks)
      if (t.id !== byNum?.id) out.push({ id: `k${t.id}`, group: 'Görevler', icon: <StatusDot status={t.status} size={13} />, label: <span className={t.status.type === 'done' ? 'text-slate-400 line-through' : ''}>{t.title}</span>, hint: `#${t.num}`, run: () => (openTask(t.id), close()) })
    for (const d of docs) out.push({ id: `d${d.id}`, group: 'Belgeler', icon: <FileText size={15} />, label: d.title, hint: `D${d.num}`, run: go({ kind: 'doc', id: d.id }) })
    if (text) {
      for (const ws of tree)
        for (const s of ws.spaces) {
          if (match(s.name)) out.push({ id: `s${s.id}`, group: 'Konumlar', icon: <span className="size-3 rounded" style={{ background: s.color ?? '#64748b' }} />, label: s.name, hint: 'Alan', run: go({ kind: 'space', id: s.id }) })
          for (const f of s.folders) if (match(f.name)) out.push({ id: `f${f.id}`, group: 'Konumlar', icon: <Folder size={15} />, label: f.name, hint: s.name, run: go({ kind: 'folder', id: f.id }) })
        }
      for (const x of allLists) if (match(x.list.name)) out.push({ id: `l${x.list.id}`, group: 'Konumlar', icon: <ListIcon size={15} />, label: x.list.name, hint: x.folder ? `${x.space.name} / ${x.folder.name}` : x.space.name, run: go({ kind: 'list', id: x.list.id }) })
    }
    const cmds: Omit<Item, 'group'>[] = [
      { id: 'c-new', icon: <Plus size={15} />, label: 'Yeni görev', hint: 'N', run: () => setPalette('new') },
      {
        id: 'c-doc',
        icon: <FileText size={15} />,
        label: 'Yeni belge',
        run: async () => {
          const d = await run(() => api.docs.create({ title: 'Adsız belge', spaceId: defaultTarget?.space.id ?? null }))
          if (d) navigate({ kind: 'doc', id: d.id })
          close()
        }
      },
      { id: 'c-home', icon: <Home size={15} />, label: 'Ana sayfa', run: go({ kind: 'home' }) },
      { id: 'c-my', icon: <UserCheck size={15} />, label: 'Bana atananlar', run: go({ kind: 'my' }) },
      { id: 'c-docs', icon: <FileText size={15} />, label: 'Belgeler', run: go({ kind: 'docs' }) },
      { id: 'c-agent', icon: <Bot size={15} />, label: 'Claude Code ajanı', run: go({ kind: 'agent' }) },
      { id: 'c-trash', icon: <Trash2 size={15} />, label: 'Çöp kutusu', run: go({ kind: 'trash' }) },
      { id: 'c-settings', icon: <Settings size={15} />, label: 'Ayarlar', hint: 'Ctrl ,', run: go({ kind: 'settings' }) },
      { id: 'c-mcp', icon: <Bot size={15} />, label: 'Claude bağlantı ayarları (MCP)', run: go({ kind: 'settings', section: 'claude' }) },
      { id: 'c-theme', icon: theme === 'dark' ? <Sun size={15} /> : <Moon size={15} />, label: theme === 'dark' ? 'Açık temaya geç' : 'Koyu temaya geç', run: () => (onTheme(theme === 'dark' ? 'light' : 'dark'), close()) },
      { id: 'c-keys', icon: <Keyboard size={15} />, label: 'Klavye kısayolları', hint: '?', run: () => (close(), setShortcutsOpen(true)) }
    ]
    if (running) cmds.unshift({ id: 'c-stop', icon: <Timer size={15} />, label: 'Zamanlayıcıyı durdur', run: async () => (await run(() => api.time.stop()), close()) })
    if (route.kind === 'list') {
      const listId = route.id
      for (const t of templates.filter((x) => x.kind === 'task'))
        cmds.push({
          id: `tt${t.id}`,
          icon: <LayoutTemplate size={15} />,
          label: `Şablondan görev: ${t.name}`,
          run: async () => {
            const r = await run(() => api.templates.applyTask(t.id, { listId }))
            if (r) openTask(r.id)
            close()
          }
        })
    }
    const spaceId = defaultTarget?.space.id
    if (spaceId)
      for (const t of templates.filter((x) => x.kind === 'list'))
        cmds.push({
          id: `tl${t.id}`,
          icon: <LayoutTemplate size={15} />,
          label: `Şablondan liste: ${t.name}`,
          hint: defaultTarget?.space.name,
          run: async () => {
            const l = await run(() => api.templates.applyList(t.id, { spaceId }))
            if (l) navigate({ kind: 'list', id: (l as { id: string }).id })
            close()
          }
        })
    for (const c of cmds) if (match(String(typeof c.label === 'string' ? c.label : ''))) out.push({ ...c, group: 'Komutlar' })
    return out
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, q, text, tasks, docs, byNum, tree, allLists, target, templates, running, theme, route, users])

  useEffect(() => setSel((s) => Math.min(s, Math.max(0, items.length - 1))), [items.length])
  useEffect(() => {
    listRef.current?.querySelector(`[data-idx="${sel}"]`)?.scrollIntoView({ block: 'nearest' })
  }, [sel])

  if (!palette) return null
  const parsed = mode === 'new' ? parseQuickTask(q) : null

  let lastGroup = ''
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-slate-900/30 pt-[12vh] backdrop-blur-[1px] dark:bg-black/50" onMouseDown={close}>
      <div className="w-[640px] max-w-[92vw] overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl dark:border-slate-700 dark:bg-slate-900" onMouseDown={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-2 border-b border-slate-200 px-4 dark:border-slate-800">
          {mode === 'new' ? <Plus size={17} className="text-brand-600" /> : <Search size={17} className="text-slate-400" />}
          <input
            ref={inputRef}
            value={q}
            onChange={(e) => (setQ(e.target.value), setSel(0))}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') (e.preventDefault(), setSel((s) => Math.min(items.length - 1, s + 1)))
              else if (e.key === 'ArrowUp') (e.preventDefault(), setSel((s) => Math.max(0, s - 1)))
              else if (e.key === 'Enter') {
                e.preventDefault()
                void items[sel]?.run()
              } else if (e.key === 'Escape') {
                e.preventDefault()
                close()
              } else if (e.key === 'Tab') {
                e.preventDefault()
                setPalette(mode === 'new' ? 'search' : 'new')
              }
            }}
            placeholder={mode === 'new' ? 'Görev adı…  !yüksek  @yarın  #etiket  +claude' : 'Görev, belge, liste ara ya da komut yaz…  (#12 → göreve git)'}
            className="h-12 flex-1 bg-transparent text-[15px] outline-none placeholder:text-slate-400"
          />
          <kbd className="rounded border border-slate-200 px-1.5 text-[10px] text-slate-400 dark:border-slate-700">Tab: {mode === 'new' ? 'ara' : 'yeni görev'}</kbd>
        </div>
        {parsed && (parsed.priority || parsed.dueDate || parsed.tags.length > 0 || parsed.agent) && (
          <div className="flex flex-wrap gap-1.5 border-b border-slate-100 px-4 py-2 text-[12px] dark:border-slate-800">
            {parsed.priority && <span className="rounded px-1.5 py-0.5 font-medium text-white" style={{ background: PRIORITIES.find((p) => p.value === parsed.priority)?.color }}>{PRIORITIES.find((p) => p.value === parsed.priority)?.label}</span>}
            {parsed.dueDate && (
              <span className="flex items-center gap-1 rounded bg-slate-100 px-1.5 py-0.5 dark:bg-slate-800">
                <CalendarDays size={11} /> {parsed.dueDate}
              </span>
            )}
            {parsed.tags.map((t) => (
              <span key={t} className="rounded bg-brand-50 px-1.5 py-0.5 text-brand-700 dark:bg-brand-950 dark:text-brand-300">
                #{t}
              </span>
            ))}
            {parsed.agent && (
              <span className="flex items-center gap-1 rounded bg-amber-50 px-1.5 py-0.5 text-amber-700 dark:bg-amber-950 dark:text-amber-300">
                <Bot size={11} /> Claude Code
              </span>
            )}
          </div>
        )}
        <div ref={listRef} className="max-h-[52vh] overflow-y-auto p-1.5">
          {items.map((it, i) => {
            const header = it.group !== lastGroup ? it.group : null
            lastGroup = it.group
            return (
              <div key={it.id}>
                {header && <div className="px-2.5 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wide text-slate-400">{header}</div>}
                <button
                  data-idx={i}
                  onMouseMove={() => sel !== i && setSel(i)}
                  onClick={() => void it.run()}
                  className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-[13.5px] ${i === sel ? 'bg-brand-50 text-brand-900 dark:bg-brand-950/60 dark:text-brand-100' : 'text-slate-700 dark:text-slate-200'}`}
                >
                  <span className="grid w-5 shrink-0 place-items-center text-slate-400">{it.icon}</span>
                  <span className="min-w-0 flex-1 truncate">{it.label}</span>
                  {it.hint && <span className="shrink-0 text-[12px] text-slate-400">{it.hint}</span>}
                  {i === sel && <CornerDownLeft size={13} className="shrink-0 text-slate-400" />}
                </button>
              </div>
            )
          })}
          {!items.length && <div className="px-3 py-8 text-center text-[13px] text-slate-400">Sonuç yok</div>}
        </div>
        <div className="flex items-center gap-3 border-t border-slate-100 px-4 py-1.5 text-[11px] text-slate-400 dark:border-slate-800">
          <span>↑↓ gezin</span>
          <span>Enter seç</span>
          <span>Esc kapat</span>
          <span className="ml-auto flex items-center gap-1">
            <SquareCheck size={11} /> PUSULA
          </span>
        </div>
      </div>
    </div>
  )
}

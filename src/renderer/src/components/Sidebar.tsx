import {
  Bot,
  CalendarRange,
  CircleDot,
  Zap,
  ChevronRight,
  FileText,
  Compass,
  Folder,
  FolderPlus,
  Home,
  List as ListIcon,
  ListPlus,
  Monitor,
  Moon,
  MoreHorizontal,
  Pencil,
  Plus,
  Search,
  Settings,
  LayoutTemplate,
  Sun,
  Trash2,
  UserCheck
} from 'lucide-react'
import { useState, type DragEvent, type ReactNode } from 'react'
import { positionBetween } from '../../../core/position'
import type { HierarchyFolder, HierarchyList, HierarchySpace, HierarchyWorkspace } from '../../../core/types'
import { api, useAction } from '../lib/api'
import { SPACE_COLORS } from '../lib/constants'
import { tr } from '../i18n/tr'
import { toast, useUi, type Route } from '../store'
import type { ThemeMode } from '../theme'
import { InlineInput } from './ui/InlineInput'
import { MenuItem, MenuSeparator } from './ui/Menu'
import { Popover, usePopover } from './ui/Popover'
import { RunningTimer } from './Global'
import { rangeLabel } from './SprintDialogs'
import { today } from '../lib/dates'

type DragItem = { kind: 'space' | 'folder' | 'list'; id: string }
type Editing =
  | { mode: 'create-space' }
  | { mode: 'create-folder'; spaceId: string }
  | { mode: 'create-list'; spaceId: string; folderId: string | null }
  | { mode: 'rename'; kind: DragItem['kind']; id: string }
  | null
type DropHint = { id: string; where: 'before' | 'after' | 'inside' } | null

const DND_MIME = 'application/x-pusula-tree'

interface Props {
  tree: HierarchyWorkspace[]
  theme: ThemeMode
  onTheme(m: ThemeMode): void
  onSearch(): void
}

export function Sidebar({ tree, theme, onTheme, onSearch }: Props) {
  const route = useUi((s) => s.route)
  const navigate = useUi((s) => s.navigate)
  const run = useAction()
  const setDialog = useUi((s) => s.setDialog)
  const [editing, setEditing] = useState<Editing>(null)
  const [drop, setDrop] = useState<DropHint>(null)
  const ws = tree[0]
  const spaces = ws?.spaces ?? []

  const isActive = (r: Route) => JSON.stringify(r) === JSON.stringify(route)

  // ---------- oluştur / yeniden adlandır / sil ----------
  const submitEdit = async (name: string) => {
    const e = editing
    setEditing(null)
    if (!e) return
    if (e.mode === 'create-space') {
      const s = await run(() => api.spaces.create({ workspaceId: ws?.id, name, color: SPACE_COLORS[spaces.length % SPACE_COLORS.length] }))
      if (s) {
        const l = await run(() => api.lists.create({ spaceId: s.id, name: 'Görevler' }))
        if (l) navigate({ kind: 'list', id: l.id })
      }
    } else if (e.mode === 'create-folder') await run(() => api.folders.create({ spaceId: e.spaceId, name }))
    else if (e.mode === 'create-list') {
      const l = await run(() => api.lists.create({ spaceId: e.spaceId, folderId: e.folderId, name }))
      if (l) navigate({ kind: 'list', id: l.id })
    } else if (e.mode === 'rename') {
      if (e.kind === 'space') await run(() => api.spaces.update(e.id, { name }))
      if (e.kind === 'folder') await run(() => api.folders.update(e.id, { name }))
      if (e.kind === 'list') await run(() => api.lists.update(e.id, { name }))
    }
  }

  const remove = async (kind: DragItem['kind'], id: string, name: string) => {
    const fn = kind === 'space' ? api.spaces.remove : kind === 'folder' ? api.folders.remove : api.lists.remove
    await run(() => fn(id))
    if ('id' in route && route.id === id) navigate({ kind: 'home' })
    toast(`"${name}" çöp kutusuna taşındı`, { action: { label: 'Geri al', run: () => run(() => api.trash.restore(kind, id)) } })
  }

  // ---------- sürükle-bırak ----------
  const onDragStart = (item: DragItem) => (e: DragEvent) => {
    e.stopPropagation()
    e.dataTransfer.setData(DND_MIME, JSON.stringify(item))
    e.dataTransfer.effectAllowed = 'move'
  }
  const readDrag = (e: DragEvent): DragItem | null => {
    try {
      return JSON.parse(e.dataTransfer.getData(DND_MIME)) as DragItem
    } catch {
      return null
    }
  }
  const hintFor = (e: DragEvent, allowInside: boolean): 'before' | 'after' | 'inside' => {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect()
    const y = (e.clientY - r.top) / r.height
    if (allowInside && y > 0.25 && y < 0.75) return 'inside'
    return y < 0.5 ? 'before' : 'after'
  }
  const between = <T extends { id: string; position: number }>(siblings: T[], targetId: string, where: 'before' | 'after', draggedId: string) => {
    const sibs = siblings.filter((s) => s.id !== draggedId)
    const i = sibs.findIndex((s) => s.id === targetId)
    return where === 'before' ? positionBetween(sibs[i - 1]?.position, sibs[i]?.position) : positionBetween(sibs[i]?.position, sibs[i + 1]?.position)
  }
  const endPos = (items: { position: number }[]) => positionBetween(items.length ? Math.max(...items.map((x) => x.position)) : null, null)

  const dropOnSpace = (space: HierarchySpace, where: 'before' | 'after' | 'inside', item: DragItem) => {
    if (item.kind === 'space' && where !== 'inside' && item.id !== space.id)
      return run(() => api.spaces.update(item.id, { position: between(spaces, space.id, where, item.id) }))
    if (item.kind === 'list') return run(() => api.lists.update(item.id, { spaceId: space.id, folderId: null, position: endPos(space.lists) }))
    if (item.kind === 'folder') return run(() => api.folders.update(item.id, { spaceId: space.id, position: endPos(space.folders) }))
  }
  const dropOnFolder = (space: HierarchySpace, folder: HierarchyFolder, where: 'before' | 'after' | 'inside', item: DragItem) => {
    if (item.kind === 'list') {
      if (where === 'inside') return run(() => api.lists.update(item.id, { folderId: folder.id, position: endPos(folder.lists) }))
      return undefined
    }
    if (item.kind === 'folder' && item.id !== folder.id) {
      const pos = where === 'inside' ? endPos(space.folders) : between(space.folders, folder.id, where, item.id)
      return run(() => api.folders.update(item.id, { spaceId: space.id, position: pos }))
    }
  }
  const dropOnList = (siblings: HierarchyList[], list: HierarchyList, where: 'before' | 'after', item: DragItem) => {
    if (item.kind !== 'list' || item.id === list.id) return
    return run(() =>
      api.lists.update(item.id, { spaceId: list.spaceId, folderId: list.folderId, position: between(siblings, list.id, where === 'before' ? 'before' : 'after', item.id) })
    )
  }

  const dropProps = (id: string, allowInside: boolean, handler: (where: 'before' | 'after' | 'inside', item: DragItem) => unknown) => ({
    onDragOver: (e: DragEvent) => {
      if (!e.dataTransfer.types.includes(DND_MIME)) return
      e.preventDefault()
      e.stopPropagation()
      const where = hintFor(e, allowInside)
      if (drop?.id !== id || drop.where !== where) setDrop({ id, where })
    },
    onDragLeave: () => setDrop((d) => (d?.id === id ? null : d)),
    onDrop: (e: DragEvent) => {
      e.preventDefault()
      e.stopPropagation()
      const item = readDrag(e)
      const where = hintFor(e, allowInside)
      setDrop(null)
      if (item) void handler(where, item)
    }
  })
  const dropClass = (id: string) =>
    drop?.id === id
      ? drop.where === 'inside'
        ? 'bg-brand-100 ring-1 ring-brand-400 dark:bg-brand-900/40'
        : drop.where === 'before'
          ? 'shadow-[inset_0_2px_0_0_var(--color-brand-500)]'
          : 'shadow-[inset_0_-2px_0_0_var(--color-brand-500)]'
      : ''

  const renameInput = (_kind: DragItem['kind'], id: string, initial: string, depth: number) =>
    editing?.mode === 'rename' && editing.id === id ? (
      <div style={{ paddingLeft: 8 + depth * 14 }} className="py-0.5 pr-2">
        <InlineInput initial={initial} onSubmit={submitEdit} onCancel={() => setEditing(null)} />
      </div>
    ) : null

  const listRows = (lists: HierarchyList[], depth: number) =>
    lists.map((l) =>
      renameInput('list', l.id, l.name, depth) ?? (
        <ListRow
          key={l.id}
          list={l}
          depth={depth}
          active={isActive({ kind: 'list', id: l.id })}
          onClick={() => navigate({ kind: 'list', id: l.id })}
          dragProps={{ draggable: true, onDragStart: onDragStart({ kind: 'list', id: l.id }) }}
          dropProps={dropProps(l.id, false, (w, item) => dropOnList(lists, l, w as 'before' | 'after', item))}
          dropClass={dropClass(l.id)}
          menu={
            <>
              <MenuItem icon={<Pencil size={14} />} onClick={() => setEditing({ mode: 'rename', kind: 'list', id: l.id })}>
                Yeniden adlandır
              </MenuItem>
              <MenuItem icon={<CircleDot size={14} />} onClick={() => setDialog({ kind: 'statuses', listId: l.id })}>
                Durumları düzenle
              </MenuItem>
              <MenuItem icon={<CalendarRange size={14} />} onClick={() => setDialog({ kind: 'listDates', listId: l.id })}>
                Sprint tarihleri…
              </MenuItem>
              <MenuItem icon={<Zap size={14} />} onClick={() => navigate({ kind: 'settings', section: 'automations' })}>
                Otomasyonlar
              </MenuItem>
              <MenuItem
                icon={<LayoutTemplate size={14} />}
                onClick={async () => {
                  const t = await run(() => api.templates.saveList(l.id, undefined, { includeTasks: true }))
                  if (t) toast(`"${t.name}" liste şablonu kaydedildi (Ctrl+K ile uygula)`)
                }}
              >
                Şablon olarak kaydet
              </MenuItem>
              <MenuSeparator />
              <MenuItem danger icon={<Trash2 size={14} />} onClick={() => remove('list', l.id, l.name)}>
                Sil
              </MenuItem>
            </>
          }
        />
      )
    )

  const createListInput = (spaceId: string, folderId: string | null, depth: number) =>
    editing?.mode === 'create-list' && editing.spaceId === spaceId && editing.folderId === folderId ? (
      <div style={{ paddingLeft: 22 + depth * 14 }} className="py-0.5 pr-2">
        <InlineInput placeholder="Liste adı" onSubmit={submitEdit} onCancel={() => setEditing(null)} />
      </div>
    ) : null

  return (
    <aside className="flex w-64 shrink-0 flex-col border-r border-slate-200 bg-slate-50 dark:border-slate-800 dark:bg-slate-900">
      <div className="flex items-center gap-2 px-4 py-3">
        <div className="grid size-7 place-items-center rounded-lg bg-brand-600 text-white">
          <Compass size={16} strokeWidth={2.25} />
        </div>
        <div className="min-w-0">
          <div className="text-sm font-semibold tracking-wide">{tr.appName}</div>
          <div className="truncate text-xs text-slate-500">{ws?.name}</div>
        </div>
      </div>

      <nav className="space-y-0.5 px-2">
        <NavItem icon={<Home size={16} />} label={tr.nav.home} active={route.kind === 'home'} onClick={() => navigate({ kind: 'home' })} />
        <NavItem icon={<UserCheck size={16} />} label={tr.nav.myTasks} active={route.kind === 'my'} onClick={() => navigate({ kind: 'my' })} />
        <NavItem icon={<FileText size={16} />} label="Belgeler" active={route.kind === 'docs' || route.kind === 'doc'} onClick={() => navigate({ kind: 'docs' })} />
        <NavItem icon={<Bot size={16} />} label="Claude Code ajanı" active={route.kind === 'agent'} onClick={() => navigate({ kind: 'agent' })} />
        <NavItem icon={<Search size={16} />} label={tr.nav.search} hint="Ctrl K" onClick={onSearch} />
      </nav>

      <div className="group/h mt-4 flex items-center justify-between px-4 pb-1">
        <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">{tr.nav.spaces}</span>
        <button
          title="Yeni Alan"
          onClick={() => setEditing({ mode: 'create-space' })}
          className="rounded p-0.5 text-slate-400 opacity-0 hover:bg-slate-200 hover:text-slate-700 group-hover/h:opacity-100 dark:hover:bg-slate-800"
        >
          <Plus size={14} />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto px-2 pb-2">
        {spaces.map(
          (space) =>
            renameInput('space', space.id, space.name, 0) ?? (
              <Collapsible
                key={space.id}
                label={space.name}
                active={isActive({ kind: 'space', id: space.id })}
                onLabelClick={() => navigate({ kind: 'space', id: space.id })}
                icon={
                  <span className="grid size-5 shrink-0 place-items-center rounded text-[11px] font-bold text-white" style={{ background: space.color ?? '#64748b' }}>
                    {space.name[0]?.toLocaleUpperCase('tr')}
                  </span>
                }
                dragProps={{ draggable: true, onDragStart: onDragStart({ kind: 'space', id: space.id }) }}
                dropProps={dropProps(space.id, true, (w, item) => dropOnSpace(space, w, item))}
                dropClass={dropClass(space.id)}
                actions={
                  <>
                    <MenuItem icon={<ListPlus size={14} />} onClick={() => setEditing({ mode: 'create-list', spaceId: space.id, folderId: null })}>
                      Yeni liste
                    </MenuItem>
                    <MenuItem icon={<FolderPlus size={14} />} onClick={() => setEditing({ mode: 'create-folder', spaceId: space.id })}>
                      Yeni klasör
                    </MenuItem>
                    <MenuItem icon={<CalendarRange size={14} />} onClick={() => setDialog({ kind: 'sprints', spaceId: space.id, folderId: null })}>
                      Sprint listeleri oluştur…
                    </MenuItem>
                    <MenuSeparator />
                    <MenuItem icon={<Pencil size={14} />} onClick={() => setEditing({ mode: 'rename', kind: 'space', id: space.id })}>
                      Yeniden adlandır
                    </MenuItem>
                    <div className="flex flex-wrap gap-1 px-2 py-1.5">
                      {SPACE_COLORS.map((c) => (
                        <button
                          key={c}
                          aria-label={c}
                          onClick={() => run(() => api.spaces.update(space.id, { color: c }))}
                          className={`size-4 rounded-full ${space.color === c ? 'ring-2 ring-slate-400 ring-offset-1 dark:ring-offset-slate-900' : ''}`}
                          style={{ background: c }}
                        />
                      ))}
                    </div>
                    <MenuSeparator />
                    <MenuItem danger icon={<Trash2 size={14} />} onClick={() => remove('space', space.id, space.name)}>
                      Sil
                    </MenuItem>
                  </>
                }
              >
                {editing?.mode === 'create-folder' && editing.spaceId === space.id && (
                  <div style={{ paddingLeft: 22 }} className="py-0.5 pr-2">
                    <InlineInput placeholder="Klasör adı" onSubmit={submitEdit} onCancel={() => setEditing(null)} />
                  </div>
                )}
                {space.folders.map(
                  (f) =>
                    renameInput('folder', f.id, f.name, 1) ?? (
                      <Collapsible
                        key={f.id}
                        label={f.name}
                        depth={1}
                        active={isActive({ kind: 'folder', id: f.id })}
                        onLabelClick={() => navigate({ kind: 'folder', id: f.id })}
                        icon={<Folder size={15} className="shrink-0 text-slate-400" />}
                        dragProps={{ draggable: true, onDragStart: onDragStart({ kind: 'folder', id: f.id }) }}
                        dropProps={dropProps(f.id, true, (w, item) => dropOnFolder(space, f, w, item))}
                        dropClass={dropClass(f.id)}
                        actions={
                          <>
                            <MenuItem icon={<ListPlus size={14} />} onClick={() => setEditing({ mode: 'create-list', spaceId: space.id, folderId: f.id })}>
                              Yeni liste
                            </MenuItem>
                            <MenuItem icon={<CalendarRange size={14} />} onClick={() => setDialog({ kind: 'sprints', spaceId: space.id, folderId: f.id })}>
                              Sprint listeleri oluştur…
                            </MenuItem>
                            <MenuItem icon={<Pencil size={14} />} onClick={() => setEditing({ mode: 'rename', kind: 'folder', id: f.id })}>
                              Yeniden adlandır
                            </MenuItem>
                            <MenuSeparator />
                            <MenuItem danger icon={<Trash2 size={14} />} onClick={() => remove('folder', f.id, f.name)}>
                              Sil
                            </MenuItem>
                          </>
                        }
                      >
                        {listRows(f.lists, 2)}
                        {createListInput(space.id, f.id, 2)}
                        {f.lists.length === 0 && editing?.mode !== 'create-list' && (
                          <div className="py-1 text-xs text-slate-400" style={{ paddingLeft: 50 }}>
                            Boş klasör
                          </div>
                        )}
                      </Collapsible>
                    )
                )}
                {listRows(space.lists, 1)}
                {createListInput(space.id, null, 1)}
              </Collapsible>
            )
        )}
        {editing?.mode === 'create-space' && (
          <div className="px-1 py-1">
            <InlineInput placeholder="Alan adı" onSubmit={submitEdit} onCancel={() => setEditing(null)} />
          </div>
        )}
        {spaces.length === 0 && editing?.mode !== 'create-space' && (
          <button onClick={() => setEditing({ mode: 'create-space' })} className="m-2 text-[13px] text-brand-600 hover:underline">
            + İlk Alan’ı oluştur
          </button>
        )}
      </div>

      <RunningTimer />
      <div className="flex items-center justify-between border-t border-slate-200 px-2 py-2 dark:border-slate-800">
        <div className="flex">
          <NavItem icon={<Trash2 size={16} />} label="" compact active={route.kind === 'trash'} onClick={() => navigate({ kind: 'trash' })} title={tr.nav.trash} />
          <NavItem icon={<Settings size={16} />} label="" compact active={route.kind === 'settings'} onClick={() => navigate({ kind: 'settings' })} title="Ayarlar (Ctrl ,)" />
        </div>
        <div className="flex rounded-lg bg-slate-200/60 p-0.5 dark:bg-slate-800">
          {(
            [
              ['light', <Sun key="l" size={14} />, tr.theme.light],
              ['system', <Monitor key="s" size={14} />, tr.theme.system],
              ['dark', <Moon key="d" size={14} />, tr.theme.dark]
            ] as const
          ).map(([mode, icon, label]) => (
            <button
              key={mode}
              title={label}
              aria-label={label}
              onClick={() => onTheme(mode)}
              className={`rounded-md p-1.5 ${theme === mode ? 'bg-white text-brand-700 shadow-sm dark:bg-slate-700 dark:text-brand-300' : 'text-slate-500 hover:text-slate-700 dark:hover:text-slate-300'}`}
            >
              {icon}
            </button>
          ))}
        </div>
      </div>
    </aside>
  )
}

const rowBase = 'text-[13px] rounded-md'
const rowIdle = 'text-slate-600 hover:bg-slate-200/60 dark:text-slate-400 dark:hover:bg-slate-800'
const rowActive = 'bg-brand-100/70 font-medium text-brand-800 dark:bg-brand-900/40 dark:text-brand-200'

function NavItem({ icon, label, active, hint, compact, onClick, title }: { icon: ReactNode; label: string; active?: boolean; hint?: string; compact?: boolean; onClick?(): void; title?: string }) {
  return (
    <button onClick={onClick} title={title} aria-label={title} className={`flex ${compact ? 'w-auto' : 'w-full'} items-center gap-2.5 px-2 py-1.5 text-left ${rowBase} ${active ? rowActive : rowIdle}`}>
      {icon}
      {label && <span className="flex-1">{label}</span>}
      {hint && <kbd className="rounded border border-slate-300 px-1 text-[10px] text-slate-400 dark:border-slate-700">{hint}</kbd>}
    </button>
  )
}

function RowMenu({ children }: { children: ReactNode }) {
  const p = usePopover()
  return (
    <>
      <button
        ref={p.ref}
        onClick={(e) => {
          e.stopPropagation()
          p.toggle()
        }}
        className={`rounded p-0.5 text-slate-400 hover:bg-slate-300/60 hover:text-slate-700 dark:hover:bg-slate-700 dark:hover:text-slate-200 ${p.open ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'}`}
        aria-label="İşlemler"
      >
        <MoreHorizontal size={14} />
      </button>
      <Popover open={p.open} onClose={p.close} anchor={p.ref}>
        <div onClick={p.close}>{children}</div>
      </Popover>
    </>
  )
}

interface DnDProps {
  dragProps: { draggable: boolean; onDragStart(e: DragEvent): void }
  dropProps: { onDragOver(e: DragEvent): void; onDragLeave(): void; onDrop(e: DragEvent): void }
  dropClass: string
}

function Collapsible({
  label,
  icon,
  depth = 0,
  children,
  actions,
  active,
  onLabelClick,
  dragProps,
  dropProps,
  dropClass
}: { label: string; icon: ReactNode; depth?: number; children: ReactNode; actions: ReactNode; active: boolean; onLabelClick(): void } & DnDProps) {
  const [open, setOpen] = useState(true)
  return (
    <div>
      <div
        {...dragProps}
        {...dropProps}
        className={`group flex items-center gap-1 py-1 pr-1.5 ${rowBase} ${active ? rowActive : 'font-medium text-slate-700 hover:bg-slate-200/60 dark:text-slate-300 dark:hover:bg-slate-800'} ${dropClass}`}
        style={{ paddingLeft: 2 + depth * 14 }}
      >
        <button onClick={() => setOpen(!open)} className="rounded p-0.5 text-slate-400 hover:bg-slate-300/60 dark:hover:bg-slate-700" aria-label={open ? 'Daralt' : 'Genişlet'}>
          <ChevronRight size={14} className={`transition-transform ${open ? 'rotate-90' : ''}`} />
        </button>
        <button onClick={onLabelClick} className="flex min-w-0 flex-1 items-center gap-1.5 text-left">
          {icon}
          <span className="truncate">{label}</span>
        </button>
        <RowMenu>{actions}</RowMenu>
      </div>
      {open && children}
    </div>
  )
}

function ListRow({
  list,
  depth,
  active,
  onClick,
  menu,
  dragProps,
  dropProps,
  dropClass
}: { list: HierarchyList; depth: number; active: boolean; onClick(): void; menu: ReactNode } & DnDProps) {
  const now = today()
  const current = !!list.startDate && !!list.dueDate && list.startDate <= now && now <= list.dueDate
  return (
    <div
      {...dragProps}
      {...dropProps}
      onClick={onClick}
      title={list.startDate || list.dueDate ? `${list.name} · ${rangeLabel(list.startDate, list.dueDate)}${current ? ' (şu anki sprint)' : ''}` : undefined}
      className={`group flex cursor-pointer items-center gap-2 py-1.5 pr-1.5 ${rowBase} ${active ? rowActive : rowIdle} ${dropClass}`}
      style={{ paddingLeft: 24 + depth * 14 }}
    >
      <ListIcon size={14} style={{ color: list.color ?? undefined }} className={list.color ? 'shrink-0' : 'shrink-0 text-slate-400'} />
      <span className="flex-1 truncate">{list.name}</span>
      {current && <span className="size-1.5 shrink-0 rounded-full bg-brand-500" />}
      {list.taskCount > 0 && <span className="text-xs text-slate-400 group-hover:hidden">{list.taskCount}</span>}
      <RowMenu>{menu}</RowMenu>
    </div>
  )
}

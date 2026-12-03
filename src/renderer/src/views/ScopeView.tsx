import { CalendarDays, Columns3, List as ListIcon } from 'lucide-react'
import { useMemo, useState } from 'react'
import type { TaskFilterInput } from '../../../core/schemas'
import type { HierarchyList, HierarchyWorkspace } from '../../../core/types'
import { api, useAllStatuses, useTags, useTasks, useUsers, useViewSettings, queryClient } from '../lib/api'
import { TaskTable } from './list/TaskTable'
import { Board } from './board/Board'
import { Calendar } from './calendar/Calendar'
import { Toolbar } from './list/Toolbar'
import { DEFAULT_VIEW, toTaskFilter, type ViewSettings } from './list/viewSettings'

export type ScopeKind = 'list' | 'folder' | 'space'
export type ViewTab = 'list' | 'board' | 'calendar'

interface ScopeInfo {
  title: string
  crumbs: string[]
  color: string | null
  spaceId: string
  listIds: string[]
  filter: TaskFilterInput
}

export function resolveScope(tree: HierarchyWorkspace[], kind: ScopeKind, id: string): ScopeInfo | null {
  for (const ws of tree)
    for (const s of ws.spaces) {
      const all = [...s.lists, ...s.folders.flatMap((f) => f.lists)]
      if (kind === 'space' && s.id === id) return { title: s.name, crumbs: [], color: s.color, spaceId: s.id, listIds: all.map((l) => l.id), filter: { spaceId: id } }
      for (const f of s.folders)
        if (kind === 'folder' && f.id === id) return { title: f.name, crumbs: [s.name], color: s.color, spaceId: s.id, listIds: f.lists.map((l) => l.id), filter: { folderId: id } }
      const l = all.find((x) => x.id === id)
      if (kind === 'list' && l) {
        const folder = s.folders.find((f) => f.id === l.folderId)
        return { title: l.name, crumbs: folder ? [s.name, folder.name] : [s.name], color: l.color, spaceId: s.id, listIds: [l.id], filter: { listId: id } }
      }
    }
  return null
}

export function listMap(tree: HierarchyWorkspace[]): Map<string, HierarchyList> {
  const m = new Map<string, HierarchyList>()
  for (const ws of tree) for (const s of ws.spaces) for (const l of [...s.lists, ...s.folders.flatMap((f) => f.lists)]) m.set(l.id, l)
  return m
}

interface Props {
  tree: HierarchyWorkspace[]
  kind: ScopeKind
  id: string
}

export interface AltViewContext {
  filter: TaskFilterInput
  view: ViewSettings
  singleListId: string | null
  spaceId: string
}

export function ScopeView({ tree, kind, id }: Props) {
  const scope = useMemo(() => resolveScope(tree, kind, id), [tree, kind, id])
  const lists = useMemo(() => listMap(tree), [tree])
  const { data: view = DEFAULT_VIEW } = useViewSettings<ViewSettings>(id, 'list', DEFAULT_VIEW)
  const { data: tabData } = useViewSettings<{ tab: ViewTab }>(id, 'tab', { tab: 'list' })
  const tab = tabData?.tab ?? 'list'
  const { data: statuses = [] } = useAllStatuses()
  const { data: users = [] } = useUsers()
  const { data: tags = [] } = useTags(scope?.spaceId)
  const [text, setText] = useState('')

  const scopeStatuses = useMemo(() => statuses.filter((s) => scope?.listIds.includes(s.listId)), [statuses, scope])
  const filter = useMemo(() => (scope ? toTaskFilter(view, scope.filter, scopeStatuses, text) : {}), [scope, view, scopeStatuses, text])
  // Pano tamamlanan sütununu da gösterir
  const boardFilter = useMemo(() => (tab === 'board' && !filter.statusIds?.length ? { ...filter, includeDone: true } : filter), [tab, filter])
  const { data: tasks = [], isLoading } = useTasks(boardFilter, !!scope && tab !== 'calendar')

  if (!scope) return <div className="p-10 text-slate-400">Bu öğe bulunamadı. Silinmiş olabilir.</div>

  const saveView = (v: ViewSettings) => {
    queryClient.setQueryData(['view', id, 'list'], v)
    void api.settings.setView(id, 'list', v)
  }
  const setTab = (t: ViewTab) => {
    queryClient.setQueryData(['view', id, 'tab'], { tab: t })
    void api.settings.setView(id, 'tab', { tab: t })
  }
  const singleListId = kind === 'list' ? id : null

  return (
    <div className="flex h-full flex-col">
      <header className="border-b border-slate-200 px-6 pt-4 dark:border-slate-800">
        {scope.crumbs.length > 0 && <div className="mb-0.5 text-xs text-slate-400">{scope.crumbs.join(' / ')}</div>}
        <div className="flex items-center gap-2">
          {kind === 'space' && <span className="size-3 rounded" style={{ background: scope.color ?? '#64748b' }} />}
          <h1 className="text-lg font-semibold tracking-tight">{scope.title}</h1>
        </div>
        <div className="mt-2 flex gap-1">
          {(
            [
              ['list', <ListIcon key="l" size={14} />, 'Liste'],
              ['board', <Columns3 key="b" size={14} />, 'Pano'],
              ['calendar', <CalendarDays key="c" size={14} />, 'Takvim']
            ] as const
          ).map(([t, icon, label]) => (
            <button
              key={t}
              onClick={() => setTab(t)}
              className={`-mb-px flex items-center gap-1.5 border-b-2 px-3 py-2 text-[13px] ${
                tab === t ? 'border-brand-600 font-medium text-brand-700 dark:text-brand-300' : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
              }`}
            >
              {icon}
              {label}
            </button>
          ))}
        </div>
      </header>
      <div className="flex items-center justify-between gap-2 px-6 py-2.5">
        <Toolbar view={view} onChange={saveView} text={text} onText={setText} statuses={scopeStatuses} users={users} tags={tags} hideGroup={tab !== 'list'} />
      </div>
      <div className="flex-1 overflow-auto px-6 pb-24">
        {tab === 'board' ? (
          <Board tasks={tasks} statuses={statuses} users={users} lists={lists} listIds={scope.listIds} singleListId={singleListId} showList={kind !== 'list'} />
        ) : tab === 'calendar' ? (
          <Calendar scopeId={id} filter={filter} listIds={scope.listIds} singleListId={singleListId} statuses={scopeStatuses} users={users} />
        ) : (
          isLoading ? null : (
            <TaskTable
              tasks={tasks}
              groupBy={view.groupBy}
              statuses={statuses}
              users={users}
              lists={lists}
              singleListId={singleListId}
              showListColumn={kind !== 'list'}
              manualOrder={view.sort === 'position'}
              emptyText={text ? 'Aramayla eşleşen görev yok' : 'Bu kapsamda henüz görev yok'}
            />
          )
        )}
      </div>
    </div>
  )
}

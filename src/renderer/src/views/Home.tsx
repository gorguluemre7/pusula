import { AlarmClock, CalendarClock, CalendarDays, Sun } from 'lucide-react'
import { useMemo, type ReactNode } from 'react'
import type { TaskFilterInput } from '../../../core/schemas'
import type { HierarchyWorkspace } from '../../../core/types'
import { useAllStatuses, useTasks, useUsers } from '../lib/api'
import { plusDays, today } from '../lib/dates'
import { TaskTable } from './list/TaskTable'
import { listMap } from './ScopeView'

const greeting = () => {
  const h = new Date().getHours()
  return h < 6 ? 'İyi geceler' : h < 12 ? 'Günaydın' : h < 18 ? 'İyi günler' : 'İyi akşamlar'
}

export function Home({ tree }: { tree: HierarchyWorkspace[] }) {
  const { data: users = [] } = useUsers()
  const me = users.find((u) => u.isMe)
  const dateText = new Date().toLocaleDateString('tr-TR', { weekday: 'long', day: 'numeric', month: 'long' })
  return (
    <div className="mx-auto max-w-6xl px-8 py-8">
      <div className="text-sm capitalize text-slate-400">{dateText}</div>
      <h1 className="mb-6 text-2xl font-semibold tracking-tight">
        {greeting()}
        {me && me.name !== 'Ben' ? `, ${me.name}` : ''}
      </h1>
      <Section tree={tree} icon={<AlarmClock size={16} className="text-red-500" />} title="Geciken" filter={{ parentId: 'all', includeDone: false, dueTo: plusDays(-1), sort: 'dueDate' }} empty="Geciken görev yok 🎉" />
      <Section tree={tree} icon={<Sun size={16} className="text-amber-500" />} title="Bugün" filter={{ parentId: 'all', dueFrom: today(), dueTo: today(), sort: 'dueDate' }} empty="Bugün için görev yok" />
      <Section tree={tree} icon={<CalendarClock size={16} className="text-brand-600" />} title="Önümüzdeki 7 gün" filter={{ parentId: 'all', includeDone: false, dueFrom: plusDays(1), dueTo: plusDays(7), sort: 'dueDate' }} empty="Yaklaşan görev yok" />
    </div>
  )
}

export function MyTasks({ tree }: { tree: HierarchyWorkspace[] }) {
  const { data: users = [] } = useUsers()
  const me = users.find((u) => u.isMe)
  return (
    <div className="mx-auto max-w-6xl px-8 py-8">
      <h1 className="mb-6 text-2xl font-semibold tracking-tight">Bana atananlar</h1>
      {me && (
        <>
          <Section tree={tree} icon={<CalendarDays size={16} className="text-brand-600" />} title="Açık görevlerim" filter={{ parentId: 'all', includeDone: false, assigneeIds: [me.id], sort: 'dueDate' }} empty="Sana atanmış açık görev yok" grouped />
        </>
      )}
    </div>
  )
}

function Section({ tree, icon, title, filter, empty, grouped }: { tree: HierarchyWorkspace[]; icon: ReactNode; title: string; filter: TaskFilterInput; empty: string; grouped?: boolean }) {
  const { data: tasks = [], isLoading } = useTasks(filter)
  const { data: statuses = [] } = useAllStatuses()
  const { data: users = [] } = useUsers()
  const lists = useMemo(() => listMap(tree), [tree])
  return (
    <section className="mb-8">
      <h2 className="mb-2 flex items-center gap-2 text-[15px] font-semibold">
        {icon}
        {title}
        <span className="text-xs font-normal text-slate-400">{tasks.length}</span>
      </h2>
      {!isLoading && (
        <TaskTable tasks={tasks} groupBy={grouped ? 'status' : 'none'} statuses={statuses} users={users} lists={lists} singleListId={null} showListColumn manualOrder={false} emptyText={empty} />
      )}
    </section>
  )
}

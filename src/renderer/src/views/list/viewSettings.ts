import type { TaskFilterInput } from '../../../../core/schemas'
import type { Priority, Status } from '../../../../core/types'
import { plusDays, today } from '../../lib/dates'
import type { GroupBy } from './TaskTable'

export type SortKey = 'position' | 'dueDate' | 'priority' | 'title' | 'createdAt' | 'updatedAt'
export type DueFilter = 'overdue' | 'today' | 'week' | 'none' | null

export interface ViewSettings {
  groupBy: GroupBy
  sort: SortKey
  sortDir: 'asc' | 'desc'
  showDone: boolean
  filters: {
    statusNames: string[]
    priorities: (Priority | null)[]
    assigneeIds: string[]
    tagIds: string[]
    due: DueFilter
  }
}

export const DEFAULT_VIEW: ViewSettings = {
  groupBy: 'status',
  sort: 'position',
  sortDir: 'asc',
  showDone: true,
  filters: { statusNames: [], priorities: [], assigneeIds: [], tagIds: [], due: null }
}

export const SORT_LABELS: Record<SortKey, string> = {
  position: 'Manuel (sürükle-bırak)',
  dueDate: 'Bitiş tarihi',
  priority: 'Öncelik',
  title: 'Ad',
  createdAt: 'Oluşturma tarihi',
  updatedAt: 'Son güncelleme'
}
export const GROUP_LABELS: Record<GroupBy, string> = { status: 'Durum', priority: 'Öncelik', assignee: 'Atanan', none: 'Gruplama yok' }

export const activeFilterCount = (v: ViewSettings) =>
  v.filters.statusNames.length + v.filters.priorities.length + v.filters.assigneeIds.length + v.filters.tagIds.length + (v.filters.due ? 1 : 0)

/** Görünüm ayarlarını çekirdek filtresine çevirir */
export function toTaskFilter(v: ViewSettings, scope: TaskFilterInput, statuses: Status[], text: string): TaskFilterInput {
  const f: TaskFilterInput = { ...scope, sort: v.sort, sortDir: v.sortDir }
  if (!v.showDone) f.includeDone = false
  if (text.trim()) f.text = text
  const names = v.filters.statusNames.map((n) => n.toLocaleLowerCase('tr'))
  if (names.length) f.statusIds = statuses.filter((s) => names.includes(s.name.toLocaleLowerCase('tr'))).map((s) => s.id)
  if (v.filters.priorities.length) f.priorities = v.filters.priorities
  if (v.filters.assigneeIds.length) f.assigneeIds = v.filters.assigneeIds
  if (v.filters.tagIds.length) f.tagIds = v.filters.tagIds
  switch (v.filters.due) {
    case 'overdue':
      f.dueTo = plusDays(-1)
      f.includeDone = false
      break
    case 'today':
      f.dueFrom = today()
      f.dueTo = today()
      break
    case 'week':
      f.dueFrom = today()
      f.dueTo = plusDays(7)
      break
    case 'none':
      f.noDueDate = true
      break
  }
  return f
}

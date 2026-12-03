import type { AutomationActionInput, AutomationTriggerInput, Priority, Source, StatusType, TaskType } from './schemas'
import type { Recurrence } from './recurrence'

export type { Recurrence }

export type { Priority, Source, StatusType, TaskType }

export interface Workspace {
  id: string
  name: string
  position: number
  createdAt: string
  updatedAt: string
}

export interface Space {
  id: string
  workspaceId: string
  name: string
  color: string | null
  icon: string | null
  /** Ajanın çalışacağı proje klasörü */
  workdir: string | null
  position: number
  createdAt: string
  updatedAt: string
  deletedAt: string | null
}

export interface Folder {
  id: string
  spaceId: string
  name: string
  color: string | null
  position: number
  createdAt: string
  updatedAt: string
  deletedAt: string | null
}

export interface List {
  id: string
  spaceId: string
  folderId: string | null
  name: string
  color: string | null
  description: string
  /** Ajanın çalışacağı proje klasörü (boşsa Alan'ınki) */
  workdir: string | null
  /** Sprint / dönem aralığı */
  startDate: string | null
  dueDate: string | null
  position: number
  createdAt: string
  updatedAt: string
  deletedAt: string | null
}

export interface Status {
  id: string
  listId: string
  name: string
  color: string
  type: StatusType
  position: number
}

export interface User {
  id: string
  name: string
  email: string | null
  color: string
  isMe: boolean
  /** Yapay zekâ ajanı (ör. Claude Code) */
  isAgent: boolean
}

export interface Tag {
  id: string
  spaceId: string
  name: string
  color: string
}

export interface TaskRef {
  id: string
  num: number
  title: string
  statusType: StatusType
}

export interface TaskSummary {
  id: string
  num: number
  listId: string
  parentId: string | null
  title: string
  taskType: TaskType
  status: Pick<Status, 'id' | 'name' | 'color' | 'type'>
  priority: Priority | null
  startDate: string | null
  dueDate: string | null
  estimateMin: number | null
  position: number
  completedAt: string | null
  createdAt: string
  updatedAt: string
  deletedAt: string | null
  assigneeIds: string[]
  tags: Tag[]
  subtaskCount: number
  subtaskDoneCount: number
  checklistTotal: number
  checklistDone: number
  hasDescription: boolean
  /** Toplam harcanan süre (çalışan zamanlayıcı dahil), saniye */
  timeSpentSec: number
  /** Özel alan değerleri: alan kimliği → değer */
  customValues: Record<string, unknown>
  isRecurring: boolean
  commentCount: number
  attachmentCount: number
}

export interface ChecklistItem {
  id: string
  taskId: string
  text: string
  done: boolean
  position: number
}

export interface Comment {
  id: string
  taskId: string
  userId: string | null
  body: string
  source: Source
  createdAt: string
  updatedAt: string
}

export interface TaskDetail extends TaskSummary {
  description: string
  recurrence: Recurrence | null
  list: { id: string; name: string; spaceId: string; folderId: string | null }
  parent: TaskRef | null
  subtasks: TaskSummary[]
  checklist: ChecklistItem[]
  comments: Comment[]
  blockedBy: TaskRef[]
  blocking: TaskRef[]
  customFields: { field: CustomField; value: unknown }[]
}

export interface CustomFieldOption {
  id: string
  name: string
  color: string
}

export interface CustomField {
  id: string
  listId: string
  name: string
  type: 'text' | 'number' | 'date' | 'dropdown' | 'checkbox'
  options: CustomFieldOption[]
  position: number
}

export interface ActivityEntry {
  id: number
  taskId: string | null
  entityType: string
  entityId: string
  action: string
  field: string | null
  oldValue: string | null
  newValue: string | null
  userId: string | null
  source: Source
  createdAt: string
}

export interface HierarchyList extends List {
  taskCount: number
}
export interface HierarchyFolder extends Folder {
  lists: HierarchyList[]
}
export interface HierarchySpace extends Space {
  folders: HierarchyFolder[]
  /** Klasörsüz listeler */
  lists: HierarchyList[]
}
export interface HierarchyWorkspace extends Workspace {
  spaces: HierarchySpace[]
}

export interface TrashItem {
  type: 'space' | 'folder' | 'list' | 'task' | 'doc'
  id: string
  name: string
  deletedAt: string
}

// ---------- Otomasyonlar ----------
export type AutomationTrigger = AutomationTriggerInput
export type AutomationAction = AutomationActionInput
export interface AutomationConditions {
  priority?: Priority
  tag?: string
  assigneeId?: string
  taskType?: TaskType
}
export interface Automation {
  id: string
  name: string
  spaceId: string | null
  listId: string | null
  enabled: boolean
  trigger: AutomationTrigger
  conditions: AutomationConditions
  actions: AutomationAction[]
  runCount: number
  lastRunAt: string | null
  lastError: string | null
  position: number
  createdAt: string
  updatedAt: string
}

// ---------- Raporlar ----------
export interface OverviewCount {
  key: string
  label: string
  color: string
  count: number
}
export interface ListProgress {
  id: string
  name: string
  color: string | null
  startDate: string | null
  dueDate: string | null
  total: number
  done: number
  overdue: number
  estimateMin: number
  spentSec: number
}
export interface Overview {
  total: number
  open: number
  done: number
  overdue: number
  dueToday: number
  dueThisWeek: number
  unassigned: number
  milestones: { id: string; num: number; title: string; dueDate: string | null; done: boolean }[]
  byStatus: OverviewCount[]
  byPriority: OverviewCount[]
  byAssignee: (OverviewCount & { estimateMin: number; spentSec: number })[]
  lists: ListProgress[]
  /** Son 14 günde gün gün tamamlanan / oluşturulan görev sayısı */
  daily: { date: string; created: number; completed: number }[]
  estimateMin: number
  spentSec: number
}
export interface StatusDuration {
  status: string
  color: string | null
  seconds: number
  current: boolean
}
export interface DependencyEdge {
  taskId: string
  dependsOnId: string
}

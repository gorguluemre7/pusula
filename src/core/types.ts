import type { Priority, Source, StatusType } from './schemas'

export type { Priority, Source, StatusType }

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
  recurrence: string | null
  list: { id: string; name: string; spaceId: string; folderId: string | null }
  parent: TaskRef | null
  subtasks: TaskSummary[]
  checklist: ChecklistItem[]
  comments: Comment[]
  blockedBy: TaskRef[]
  blocking: TaskRef[]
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
  type: 'space' | 'folder' | 'list' | 'task'
  id: string
  name: string
  deletedAt: string
}

import { z } from 'zod'
import { RecurrenceSchema } from './recurrence'

// ---------- Ortak ----------
export const SOURCES = ['app', 'mcp', 'cli', 'automation'] as const
export type Source = (typeof SOURCES)[number]

export const STATUS_TYPES = ['open', 'active', 'review', 'done'] as const
export type StatusType = (typeof STATUS_TYPES)[number]

export const TASK_TYPES = ['task', 'milestone'] as const
export type TaskType = (typeof TASK_TYPES)[number]

/** 1 = Acil, 2 = Yüksek, 3 = Normal, 4 = Düşük, null = yok */
export type Priority = 1 | 2 | 3 | 4

const id = z.string().min(1)
const name = z.string().trim().min(1, 'Ad boş olamaz').max(200)
const color = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Renk #RRGGBB biçiminde olmalı')
/** Yerel tarih: YYYY-MM-DD veya YYYY-MM-DDTHH:mm */
export const localDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2})?$/, 'Tarih YYYY-MM-DD veya YYYY-MM-DDTHH:mm olmalı')
const priority = z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4)])

// ---------- Hiyerarşi ----------
export const WorkspaceCreate = z.object({ name })
export const WorkspaceUpdate = z.object({ name: name.optional(), position: z.number().optional() })

export const SpaceCreate = z.object({
  workspaceId: id.optional(),
  name,
  color: color.optional(),
  icon: z.string().max(40).optional()
})
export const SpaceUpdate = z.object({
  name: name.optional(),
  color: color.nullable().optional(),
  icon: z.string().max(40).nullable().optional(),
  workdir: z.string().max(1000).nullable().optional(),
  position: z.number().optional()
})

export const FolderCreate = z.object({ spaceId: id, name, color: color.optional() })
export const FolderUpdate = z.object({
  name: name.optional(),
  color: color.nullable().optional(),
  spaceId: id.optional(),
  position: z.number().optional()
})

export const StatusInput = z.object({
  name,
  color,
  type: z.enum(STATUS_TYPES)
})

export const ListCreate = z.object({
  spaceId: id,
  folderId: id.nullable().optional(),
  name,
  color: color.optional(),
  description: z.string().optional(),
  workdir: z.string().max(1000).nullable().optional(),
  /** Sprint / dönem aralığı */
  startDate: localDate.nullable().optional(),
  dueDate: localDate.nullable().optional(),
  /** Verilmezse varsayılan durumlar kullanılır */
  statuses: z.array(StatusInput).min(1).optional()
})
export const ListUpdate = z.object({
  name: name.optional(),
  color: color.nullable().optional(),
  description: z.string().optional(),
  workdir: z.string().max(1000).nullable().optional(),
  startDate: localDate.nullable().optional(),
  dueDate: localDate.nullable().optional(),
  spaceId: id.optional(),
  folderId: id.nullable().optional(),
  position: z.number().optional()
})

export const StatusUpdate = z.object({
  name: name.optional(),
  color: color.optional(),
  type: z.enum(STATUS_TYPES).optional(),
  position: z.number().optional()
})

// ---------- Kişiler & etiketler ----------
export const UserCreate = z.object({ name, email: z.string().email().optional(), color: color.optional() })
export const UserUpdate = z.object({
  name: name.optional(),
  email: z.string().email().nullable().optional(),
  color: color.optional()
})

export const TagCreate = z.object({ spaceId: id, name: name.max(60), color: color.optional() })
export const TagUpdate = z.object({ name: name.max(60).optional(), color: color.optional() })

// ---------- Görevler ----------
export const TaskCreate = z.object({
  listId: id,
  parentId: id.nullable().optional(),
  title: z.string().trim().min(1, 'Başlık boş olamaz').max(500),
  description: z.string().optional(),
  /** Durum kimliği veya adı. Verilmezse listenin ilk durumu. */
  status: z.string().optional(),
  priority: priority.nullable().optional(),
  startDate: localDate.nullable().optional(),
  dueDate: localDate.nullable().optional(),
  estimateMin: z.number().int().min(0).nullable().optional(),
  assigneeIds: z.array(id).optional(),
  /** Etiket adları; Alan içinde yoksa oluşturulur */
  tags: z.array(z.string().trim().min(1).max(60)).optional(),
  recurrence: RecurrenceSchema.nullable().optional(),
  /** Kilometre taşı: tek tarihli önemli hedef */
  taskType: z.enum(TASK_TYPES).optional(),
  /** Sona eklemek için boş bırak */
  position: z.number().optional()
})
export type TaskCreateInput = z.input<typeof TaskCreate>

export const TaskUpdate = z.object({
  title: z.string().trim().min(1).max(500).optional(),
  description: z.string().optional(),
  status: z.string().optional(),
  priority: priority.nullable().optional(),
  startDate: localDate.nullable().optional(),
  dueDate: localDate.nullable().optional(),
  estimateMin: z.number().int().min(0).nullable().optional(),
  assigneeIds: z.array(id).optional(),
  tags: z.array(z.string().trim().min(1).max(60)).optional(),
  /** Mevcut etiketlere ekle / çıkar (tags ile birlikte kullanılmaz) */
  addTags: z.array(z.string().trim().min(1).max(60)).optional(),
  removeTags: z.array(z.string().trim().min(1).max(60)).optional(),
  /** Mevcut atananlara ekle / çıkar */
  addAssigneeIds: z.array(id).optional(),
  removeAssigneeIds: z.array(id).optional(),
  recurrence: RecurrenceSchema.nullable().optional(),
  taskType: z.enum(TASK_TYPES).optional(),
  position: z.number().optional()
})
export type TaskUpdateInput = z.input<typeof TaskUpdate>

export const TaskMove = z.object({
  listId: id.optional(),
  /** null = üst seviyeye taşı */
  parentId: id.nullable().optional(),
  status: z.string().optional(),
  position: z.number().optional()
})
export type TaskMoveInput = z.input<typeof TaskMove>

export const TaskSortField = z.enum(['position', 'dueDate', 'priority', 'title', 'createdAt', 'updatedAt', 'status'])
export const TaskFilter = z.object({
  listId: id.optional(),
  folderId: id.optional(),
  spaceId: id.optional(),
  /** undefined = yalnız üst görevler, null da aynı; 'all' = alt görevler dahil, id = o görevin alt görevleri */
  parentId: z.union([id, z.null(), z.literal('all')]).optional(),
  text: z.string().optional(),
  statusIds: z.array(id).optional(),
  statusTypes: z.array(z.enum(STATUS_TYPES)).optional(),
  /** Tamamlananları dahil et (varsayılan: true) */
  includeDone: z.boolean().optional(),
  priorities: z.array(z.union([priority, z.null()])).optional(),
  assigneeIds: z.array(id).optional(),
  tagIds: z.array(id).optional(),
  dueFrom: localDate.optional(),
  dueTo: localDate.optional(),
  /** Bitiş tarihi olmayanlar */
  noDueDate: z.boolean().optional(),
  sort: TaskSortField.optional(),
  sortDir: z.enum(['asc', 'desc']).optional(),
  limit: z.number().int().min(1).max(5000).optional(),
  offset: z.number().int().min(0).optional()
})
export type TaskFilterInput = z.input<typeof TaskFilter>

// ---------- Diğer ----------
export const ChecklistAdd = z.object({ taskId: id, text: z.string().trim().min(1).max(500) })
export const ChecklistUpdate = z.object({
  text: z.string().trim().min(1).max(500).optional(),
  done: z.boolean().optional(),
  position: z.number().optional()
})
export const CommentAdd = z.object({ taskId: id, body: z.string().trim().min(1) })

/** Zod hatasını okunur Türkçe mesaja çevirir */
export function parse<T extends z.ZodType>(schema: T, value: unknown): z.output<T> {
  const r = schema.safeParse(value)
  if (r.success) return r.data
  const msg = r.error.issues.map((i) => (i.path.length ? `${i.path.join('.')}: ${i.message}` : i.message)).join('; ')
  const err = new Error(`Geçersiz veri — ${msg}`)
  err.name = 'ValidationError'
  throw err
}

// ---------- Otomasyonlar ----------
const statusName = z.string().trim().min(1).max(100)
export const AutomationTrigger = z.discriminatedUnion('type', [
  z.object({ type: z.literal('task_created') }),
  /** from / to: durum adları (boşsa herhangi biri) */
  z.object({ type: z.literal('status_changed'), from: statusName.optional(), to: statusName.optional() }),
  z.object({ type: z.literal('assignee_added'), userId: id.optional() }),
  z.object({ type: z.literal('priority_changed'), to: priority.nullable().optional() }),
  z.object({ type: z.literal('task_moved'), listId: id.optional() }),
  z.object({ type: z.literal('comment_added') }),
  /** Bir görevin tüm alt görevleri bitince; eylemler üst göreve uygulanır */
  z.object({ type: z.literal('subtasks_done') }),
  z.object({ type: z.literal('due_date_changed') })
])
export type AutomationTriggerInput = z.infer<typeof AutomationTrigger>

export const AutomationConditions = z.object({
  priority: priority.optional(),
  tag: z.string().trim().min(1).max(60).optional(),
  assigneeId: id.optional(),
  taskType: z.enum(TASK_TYPES).optional()
})

export const AutomationAction = z.discriminatedUnion('type', [
  z.object({ type: z.literal('set_status'), status: statusName }),
  z.object({ type: z.literal('set_priority'), priority: priority.nullable() }),
  z.object({ type: z.literal('add_assignee'), userId: id }),
  z.object({ type: z.literal('remove_assignee'), userId: id }),
  z.object({ type: z.literal('clear_assignees') }),
  z.object({ type: z.literal('add_tag'), tag: z.string().trim().min(1).max(60) }),
  z.object({ type: z.literal('remove_tag'), tag: z.string().trim().min(1).max(60) }),
  z.object({ type: z.literal('add_comment'), text: z.string().trim().min(1).max(5000) }),
  z.object({ type: z.literal('move_to_list'), listId: id }),
  /** Bitiş tarihini bugünden N gün sonraya ayarlar */
  z.object({ type: z.literal('set_due_in'), days: z.number().int().min(0).max(3650) }),
  z.object({ type: z.literal('create_subtask'), title: z.string().trim().min(1).max(500) })
])
export type AutomationActionInput = z.infer<typeof AutomationAction>

export const AutomationCreate = z.object({
  name: z.string().trim().min(1).max(200),
  spaceId: id.nullable().optional(),
  listId: id.nullable().optional(),
  enabled: z.boolean().optional(),
  trigger: AutomationTrigger,
  conditions: AutomationConditions.optional(),
  actions: z.array(AutomationAction).min(1).max(10)
})
export const AutomationUpdate = AutomationCreate.partial()
export type AutomationCreateInput = z.input<typeof AutomationCreate>

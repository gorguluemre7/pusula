import type { Ctx } from '../context'
import {
  TaskCreate,
  TaskFilter,
  TaskMove,
  TaskUpdate,
  parse,
  type TaskCreateInput,
  type TaskFilterInput,
  type TaskMoveInput,
  type TaskUpdateInput
} from '../schemas'
import type { ChecklistItem, Comment, Status, Tag, TaskDetail, TaskRef, TaskSummary } from '../types'
import { NotFoundError, ValidationError, jsonList, newId, nowIso } from '../util'
import { createListRepo, createStatusRepo } from './hierarchy'
import { daysBetween, localToday, nextOccurrence, shiftByDays, type Recurrence } from '../recurrence'
import type { CustomField } from '../types'

export const TAG_COLORS = ['#ef4444', '#f97316', '#eab308', '#22c55e', '#14b8a6', '#3b82f6', '#8b5cf6', '#ec4899', '#64748b']

/** tasks tablosunun ham satırı */
interface TaskRow {
  id: string
  task_type: string
  num: number
  list_id: string
  parent_id: string | null
  title: string
  description: string
  status_id: string
  priority: number | null
  start_date: string | null
  due_date: string | null
  estimate_min: number | null
  position: number
  recurrence: string | null
  completed_at: string | null
  deleted_at: string | null
  deleted_by: string | null
}

interface SummaryRow {
  id: string
  num: number
  listId: string
  parentId: string | null
  title: string
  statusId: string
  statusName: string
  statusColor: string
  statusType: Status['type']
  taskType: string
  priority: number | null
  startDate: string | null
  dueDate: string | null
  estimateMin: number | null
  position: number
  completedAt: string | null
  createdAt: string
  updatedAt: string
  deletedAt: string | null
  hasDescription: number
  subtaskCount: number
  subtaskDoneCount: number
  checklistTotal: number
  checklistDone: number
  timeSpentSec: number
  isRecurring: number
  commentCount: number
  attachmentCount: number
}

const BASE_FROM = `FROM tasks t
  JOIN statuses s ON s.id = t.status_id
  JOIN lists l ON l.id = t.list_id
  JOIN spaces sp ON sp.id = l.space_id
  LEFT JOIN folders f ON f.id = l.folder_id`

/** Görev ve bağlı olduğu liste/klasör/Alan silinmemiş */
const ALIVE = 't.deleted_at IS NULL AND l.deleted_at IS NULL AND sp.deleted_at IS NULL AND (f.id IS NULL OR f.deleted_at IS NULL)'

const SUMMARY_COLS = `t.id, t.num, t.list_id AS listId, t.parent_id AS parentId, t.title, t.task_type AS taskType,
  s.id AS statusId, s.name AS statusName, s.color AS statusColor, s.type AS statusType,
  t.priority, t.start_date AS startDate, t.due_date AS dueDate, t.estimate_min AS estimateMin,
  t.position, t.completed_at AS completedAt, t.created_at AS createdAt, t.updated_at AS updatedAt,
  t.deleted_at AS deletedAt,
  length(t.description) > 0 AS hasDescription,
  (SELECT COUNT(*) FROM tasks c WHERE c.parent_id = t.id AND c.deleted_at IS NULL) AS subtaskCount,
  (SELECT COUNT(*) FROM tasks c JOIN statuses cs ON cs.id = c.status_id
     WHERE c.parent_id = t.id AND c.deleted_at IS NULL AND cs.type = 'done') AS subtaskDoneCount,
  (SELECT COUNT(*) FROM checklist_items ci WHERE ci.task_id = t.id) AS checklistTotal,
  (SELECT COUNT(*) FROM checklist_items ci WHERE ci.task_id = t.id AND ci.done = 1) AS checklistDone,
  (SELECT COALESCE(SUM(COALESCE(te.duration_sec, CAST((julianday('now') - julianday(te.started_at)) * 86400 AS INTEGER))), 0)
     FROM time_entries te WHERE te.task_id = t.id) AS timeSpentSec,
  t.recurrence IS NOT NULL AS isRecurring,
  (SELECT COUNT(*) FROM comments cm WHERE cm.task_id = t.id) AS commentCount,
  (SELECT COUNT(*) FROM attachments at WHERE at.task_id = t.id) AS attachmentCount`

const SORTS: Record<string, (dir: string) => string> = {
  position: (d) => `t.position ${d}`,
  dueDate: (d) => `t.due_date IS NULL, t.due_date ${d}`,
  priority: (d) => `t.priority IS NULL, t.priority ${d}`,
  title: (d) => `t.title COLLATE NOCASE ${d}`,
  createdAt: (d) => `t.created_at ${d}`,
  updatedAt: (d) => `t.updated_at ${d}`,
  status: (d) => `s.position ${d}`
}

/** Serbest metni FTS5 sorgusuna çevirir: her kelime önek olarak, VE ile */
export function toFtsQuery(text: string): string | null {
  const tokens = text
    .normalize('NFC')
    .replace(/[ıİ]/g, 'i')
    .split(/\s+/)
    .map((t) => t.replace(/["*^():{}[\]\-+]/g, ''))
    .filter(Boolean)
  if (!tokens.length) return null
  return tokens.map((t) => `"${t}"*`).join(' ')
}

export function createTaskRepo(ctx: Ctx) {
  const { db } = ctx
  const statusRepo = createStatusRepo(ctx)
  const listRepo = createListRepo(ctx)

  // ---------- yardımcılar ----------
  const raw = (id: string): TaskRow => {
    const r = db.prepare('SELECT * FROM tasks WHERE id = ?').get(id) as TaskRow | undefined
    if (!r) throw new NotFoundError('Görev', id)
    return r
  }

  /** Görev kimliği, numarası (12) veya "#12" kabul eder */
  const resolveRef = (ref: string | number): string => {
    const s = String(ref).trim()
    const m = /^#?(\d+)$/.exec(s)
    const row = m
      ? (db.prepare('SELECT id FROM tasks WHERE num = ?').get(Number(m[1])) as { id: string } | undefined)
      : (db.prepare('SELECT id FROM tasks WHERE id = ?').get(s) as { id: string } | undefined)
    if (!row) throw new NotFoundError('Görev', s)
    return row.id
  }

  /** Durumu kimlik, ad (Türkçe duyarsız) veya tür (open/active/review/done) ile bulur */
  const resolveStatus = (listId: string, value?: string | null): Status => {
    const sts = statusRepo.list(listId)
    if (!sts.length) throw new ValidationError('Listenin hiç durumu yok')
    if (!value) return sts[0]
    const v = value.trim().toLocaleLowerCase('tr')
    const hit =
      sts.find((s) => s.id === value) ??
      sts.find((s) => s.name.toLocaleLowerCase('tr') === v) ??
      sts.find((s) => s.type === v)
    if (!hit) throw new ValidationError(`"${value}" durumu bu listede yok. Mevcut durumlar: ${sts.map((s) => s.name).join(', ')}`)
    return hit
  }

  /** Başka listeye taşınırken durumu eşle: aynı ad → aynı tür → ilk durum */
  const mapStatus = (fromStatusId: string, toListId: string): Status => {
    const from = statusRepo.get(fromStatusId)
    const sts = statusRepo.list(toListId)
    const name = from.name.toLocaleLowerCase('tr')
    return sts.find((s) => s.name.toLocaleLowerCase('tr') === name) ?? sts.find((s) => s.type === from.type) ?? sts[0]
  }

  const aliveList = (listId: string) => {
    const l = listRepo.get(listId)
    if (l.deletedAt) throw new ValidationError(`Liste silinmiş: ${l.name}`)
    return l
  }

  const nextNum = (): number => (db.prepare('SELECT COALESCE(MAX(num), 0) + 1 AS n FROM tasks').get() as { n: number }).n

  const nextPos = (listId: string, parentId: string | null): number =>
    ((db.prepare('SELECT MAX(position) AS p FROM tasks WHERE list_id = ? AND parent_id IS ?').get(listId, parentId) as {
      p: number | null
    }).p ?? 0) + 1024

  const descendantIds = (id: string): string[] =>
    (
      db
        .prepare(
          `WITH RECURSIVE d(id) AS (SELECT id FROM tasks WHERE parent_id = ?
             UNION ALL SELECT t.id FROM tasks t JOIN d ON t.parent_id = d.id)
           SELECT id FROM d`
        )
        .all(id) as { id: string }[]
    ).map((r) => r.id)

  const userNames = (ids: string[]): string[] =>
    ids.length
      ? (db.prepare('SELECT name FROM users WHERE id IN (SELECT value FROM json_each(?)) ORDER BY name').all(jsonList(ids)) as {
          name: string
        }[]).map((r) => r.name)
      : []

  const setAssignees = (taskId: string, userIds: string[]) => {
    const unique = [...new Set(userIds)]
    if (unique.length) {
      const found = (db.prepare('SELECT id FROM users WHERE id IN (SELECT value FROM json_each(?)) AND deleted_at IS NULL').all(jsonList(unique)) as { id: string }[]).map((r) => r.id)
      const missing = unique.filter((u) => !found.includes(u))
      if (missing.length) throw new NotFoundError('Kişi', missing.join(', '))
    }
    db.prepare('DELETE FROM task_assignees WHERE task_id = ?').run(taskId)
    const ins = db.prepare('INSERT INTO task_assignees (task_id, user_id) VALUES (?, ?)')
    for (const u of unique) ins.run(taskId, u)
  }

  /** Etiket adlarını Alan içinde bulur, yoksa oluşturur */
  const ensureTags = (spaceId: string, names: string[]): Tag[] => {
    const existing = db.prepare('SELECT id, space_id AS spaceId, name, color FROM tags WHERE space_id = ?').all(spaceId) as Tag[]
    const out: Tag[] = []
    for (const n of names) {
      const key = n.trim().toLocaleLowerCase('tr')
      let tag = existing.find((t) => t.name.toLocaleLowerCase('tr') === key)
      if (!tag) {
        tag = { id: newId(), spaceId, name: n.trim(), color: TAG_COLORS[existing.length % TAG_COLORS.length] }
        db.prepare('INSERT INTO tags (id, space_id, name, color) VALUES (?, ?, ?, ?)').run(tag.id, spaceId, tag.name, tag.color)
        existing.push(tag)
      }
      if (!out.some((t) => t.id === tag!.id)) out.push(tag)
    }
    return out
  }

  const currentTagNames = (taskId: string): string[] =>
    (db.prepare('SELECT g.name FROM task_tags tt JOIN tags g ON g.id = tt.tag_id WHERE tt.task_id = ? ORDER BY g.name').all(taskId) as {
      name: string
    }[]).map((r) => r.name)

  const setTags = (taskId: string, spaceId: string, names: string[]) => {
    const tags = ensureTags(spaceId, names)
    db.prepare('DELETE FROM task_tags WHERE task_id = ?').run(taskId)
    const ins = db.prepare('INSERT INTO task_tags (task_id, tag_id) VALUES (?, ?)')
    for (const t of tags) ins.run(taskId, t.id)
  }

  const hydrate = (rows: SummaryRow[]): TaskSummary[] => {
    if (!rows.length) return []
    const ids = jsonList(rows.map((r) => r.id))
    const assignees = db
      .prepare('SELECT task_id AS taskId, user_id AS userId FROM task_assignees WHERE task_id IN (SELECT value FROM json_each(?))')
      .all(ids) as { taskId: string; userId: string }[]
    const tags = db
      .prepare(
        `SELECT tt.task_id AS taskId, g.id, g.space_id AS spaceId, g.name, g.color
         FROM task_tags tt JOIN tags g ON g.id = tt.tag_id
         WHERE tt.task_id IN (SELECT value FROM json_each(?)) ORDER BY g.name`
      )
      .all(ids) as (Tag & { taskId: string })[]
    const aMap = new Map<string, string[]>()
    for (const a of assignees) aMap.set(a.taskId, [...(aMap.get(a.taskId) ?? []), a.userId])
    const tMap = new Map<string, Tag[]>()
    for (const { taskId, ...tag } of tags) tMap.set(taskId, [...(tMap.get(taskId) ?? []), tag])
    const cv = db
      .prepare('SELECT task_id AS taskId, field_id AS fieldId, value FROM custom_field_values WHERE task_id IN (SELECT value FROM json_each(?))')
      .all(ids) as { taskId: string; fieldId: string; value: string | null }[]
    const cvMap = new Map<string, Record<string, unknown>>()
    for (const v of cv) {
      const rec = cvMap.get(v.taskId) ?? {}
      rec[v.fieldId] = v.value === null ? null : JSON.parse(v.value)
      cvMap.set(v.taskId, rec)
    }
    return rows.map((r) => ({
      id: r.id,
      num: r.num,
      listId: r.listId,
      parentId: r.parentId,
      title: r.title,
      taskType: r.taskType === 'milestone' ? 'milestone' : 'task',
      status: { id: r.statusId, name: r.statusName, color: r.statusColor, type: r.statusType },
      priority: r.priority as TaskSummary['priority'],
      startDate: r.startDate,
      dueDate: r.dueDate,
      estimateMin: r.estimateMin,
      position: r.position,
      completedAt: r.completedAt,
      createdAt: r.createdAt,
      updatedAt: r.updatedAt,
      deletedAt: r.deletedAt,
      assigneeIds: aMap.get(r.id) ?? [],
      tags: tMap.get(r.id) ?? [],
      subtaskCount: r.subtaskCount,
      subtaskDoneCount: r.subtaskDoneCount,
      checklistTotal: r.checklistTotal,
      checklistDone: r.checklistDone,
      hasDescription: !!r.hasDescription,
      timeSpentSec: r.timeSpentSec,
      customValues: cvMap.get(r.id) ?? {},
      isRecurring: !!r.isRecurring,
      commentCount: r.commentCount,
      attachmentCount: r.attachmentCount
    }))
  }

  const buildWhere = (f: ReturnType<typeof TaskFilter.parse>) => {
    const where = [ALIVE]
    const params: unknown[] = []
    const add = (sql: string, ...p: unknown[]) => {
      where.push(sql)
      params.push(...p)
    }
    if (f.listId) add('t.list_id = ?', f.listId)
    if (f.folderId) add('l.folder_id = ?', f.folderId)
    if (f.spaceId) add('l.space_id = ?', f.spaceId)
    if (f.parentId === undefined || f.parentId === null) add('t.parent_id IS NULL')
    else if (f.parentId !== 'all') add('t.parent_id = ?', f.parentId)
    if (f.text?.trim()) {
      const q = toFtsQuery(f.text)
      const numMatch = /^#?(\d+)$/.exec(f.text.trim())
      if (q) add('(t.num IN (SELECT rowid FROM tasks_fts WHERE tasks_fts MATCH ?) OR t.num = ?)', q, numMatch ? Number(numMatch[1]) : -1)
    }
    if (f.statusIds?.length) add('t.status_id IN (SELECT value FROM json_each(?))', jsonList(f.statusIds))
    if (f.statusTypes?.length) add('s.type IN (SELECT value FROM json_each(?))', jsonList(f.statusTypes))
    if (f.includeDone === false) add("s.type <> 'done'")
    if (f.priorities?.length) {
      const nums = f.priorities.filter((p): p is 1 | 2 | 3 | 4 => p !== null)
      const withNull = f.priorities.includes(null)
      add(`(t.priority IN (SELECT value FROM json_each(?))${withNull ? ' OR t.priority IS NULL' : ''})`, JSON.stringify(nums))
    }
    if (f.assigneeIds?.length)
      add('EXISTS (SELECT 1 FROM task_assignees ta WHERE ta.task_id = t.id AND ta.user_id IN (SELECT value FROM json_each(?)))', jsonList(f.assigneeIds))
    if (f.tagIds?.length)
      add('EXISTS (SELECT 1 FROM task_tags tg WHERE tg.task_id = t.id AND tg.tag_id IN (SELECT value FROM json_each(?)))', jsonList(f.tagIds))
    if (f.dueFrom) add('t.due_date >= ?', f.dueFrom)
    if (f.dueTo) add(f.dueTo.length === 10 ? 'substr(t.due_date, 1, 10) <= ?' : 't.due_date <= ?', f.dueTo)
    if (f.noDueDate) add('t.due_date IS NULL')
    return { where: where.join(' AND '), params }
  }

  const refOf = (id: string): TaskRef =>
    db.prepare('SELECT t.id, t.num, t.title, s.type AS statusType FROM tasks t JOIN statuses s ON s.id = t.status_id WHERE t.id = ?').get(id) as TaskRef

  /** Yinelenen görev tamamlanınca sonraki tekrarı oluşturur (dates kaydırılır, kontrol listesi sıfırlanır) */
  const spawnRecurrence = (id: string): string | null => {
    const t = raw(id)
    if (!t.recurrence) return null
    const rule = JSON.parse(t.recurrence) as Recurrence
    const base = rule.from === 'completed' ? localToday() + (t.due_date && t.due_date.length > 10 ? t.due_date.slice(10) : '') : (t.due_date ?? t.start_date ?? localToday())
    const nextDue = nextOccurrence(rule, base)
    if (!nextDue) return null
    const delta = daysBetween(base, nextDue)
    const status = statusRepo.list(t.list_id)[0]
    const newId_ = newId()
    const now = nowIso()
    db.prepare(
      `INSERT INTO tasks (id, num, list_id, parent_id, title, description, status_id, priority, start_date, due_date,
         estimate_min, position, recurrence, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      newId_,
      nextNum(),
      t.list_id,
      t.parent_id,
      t.title,
      t.description,
      status.id,
      t.priority,
      t.start_date ? shiftByDays(t.start_date, delta) : null,
      t.due_date ? nextDue : rule.from === 'completed' || !t.start_date ? nextDue : null,
      t.estimate_min,
      t.position + 0.001,
      t.recurrence,
      now,
      now
    )
    db.prepare('INSERT INTO task_assignees (task_id, user_id) SELECT ?, user_id FROM task_assignees WHERE task_id = ?').run(newId_, id)
    db.prepare('INSERT INTO task_tags (task_id, tag_id) SELECT ?, tag_id FROM task_tags WHERE task_id = ?').run(newId_, id)
    db.prepare('INSERT INTO custom_field_values (task_id, field_id, value) SELECT ?, field_id, value FROM custom_field_values WHERE task_id = ?').run(newId_, id)
    for (const c of db.prepare('SELECT text, position FROM checklist_items WHERE task_id = ? ORDER BY position').all(id) as { text: string; position: number }[])
      db.prepare('INSERT INTO checklist_items (id, task_id, text, done, position, created_at) VALUES (?, ?, ?, 0, ?, ?)').run(newId(), newId_, c.text, c.position, now)
    // Tamamlanan kopya artık yinelenmez; kural yeni göreve geçti
    db.prepare('UPDATE tasks SET recurrence = NULL WHERE id = ?').run(id)
    const num = (db.prepare('SELECT num FROM tasks WHERE id = ?').get(newId_) as { num: number }).num
    ctx.log({ taskId: id, entityType: 'task', entityId: id, action: 'recurred', newValue: `#${num} ${nextDue}` })
    ctx.log({ taskId: newId_, entityType: 'task', entityId: newId_, action: 'created', newValue: t.title })
    return newId_
  }

  // ---------- genel API ----------
  const list = (filter: TaskFilterInput = {}): TaskSummary[] => {
    const f = parse(TaskFilter, filter)
    const { where, params } = buildWhere(f)
    const dir = f.sortDir === 'desc' ? 'DESC' : 'ASC'
    const order = `${SORTS[f.sort ?? 'position'](dir)}, t.position, t.num`
    const rows = db
      .prepare(`SELECT ${SUMMARY_COLS} ${BASE_FROM} WHERE ${where} ORDER BY ${order} LIMIT ? OFFSET ?`)
      .all(...params, f.limit ?? 1000, f.offset ?? 0) as SummaryRow[]
    return hydrate(rows)
  }

  const count = (filter: TaskFilterInput = {}): number => {
    const { where, params } = buildWhere(parse(TaskFilter, filter))
    return (db.prepare(`SELECT COUNT(*) AS n ${BASE_FROM} WHERE ${where}`).get(...params) as { n: number }).n
  }

  const summary = (id: string): TaskSummary => {
    const rows = db.prepare(`SELECT ${SUMMARY_COLS} ${BASE_FROM} WHERE t.id = ?`).all(id) as SummaryRow[]
    if (!rows.length) throw new NotFoundError('Görev', id)
    return hydrate(rows)[0]
  }

  const get = (ref: string | number): TaskDetail => {
    const id = resolveRef(ref)
    const base = summary(id)
    const r = raw(id)
    const l = listRepo.get(r.list_id)
    const subRows = db
      .prepare(`SELECT ${SUMMARY_COLS} ${BASE_FROM} WHERE t.parent_id = ? AND t.deleted_at IS NULL ORDER BY t.position, t.num`)
      .all(id) as SummaryRow[]
    const checklist = (db
      .prepare('SELECT id, task_id AS taskId, text, done, position FROM checklist_items WHERE task_id = ? ORDER BY position')
      .all(id) as (Omit<ChecklistItem, 'done'> & { done: number })[]).map((c) => ({ ...c, done: !!c.done }))
    const comments = db
      .prepare(
        `SELECT id, task_id AS taskId, user_id AS userId, body, source, created_at AS createdAt, updated_at AS updatedAt
         FROM comments WHERE task_id = ? ORDER BY created_at`
      )
      .all(id) as Comment[]
    const depRefs = (sql: string) =>
      db.prepare(sql).all(id) as TaskRef[]
    return {
      ...base,
      description: r.description,
      recurrence: r.recurrence ? (JSON.parse(r.recurrence) as Recurrence) : null,
      list: { id: l.id, name: l.name, spaceId: l.spaceId, folderId: l.folderId },
      parent: r.parent_id ? refOf(r.parent_id) : null,
      subtasks: hydrate(subRows),
      checklist,
      comments,
      blockedBy: depRefs(
        `SELECT t.id, t.num, t.title, s.type AS statusType FROM task_dependencies d
         JOIN tasks t ON t.id = d.depends_on_id JOIN statuses s ON s.id = t.status_id
         WHERE d.task_id = ? AND t.deleted_at IS NULL ORDER BY t.num`
      ),
      blocking: depRefs(
        `SELECT t.id, t.num, t.title, s.type AS statusType FROM task_dependencies d
         JOIN tasks t ON t.id = d.task_id JOIN statuses s ON s.id = t.status_id
         WHERE d.depends_on_id = ? AND t.deleted_at IS NULL ORDER BY t.num`
      ),
      customFields: (
        db.prepare('SELECT id, list_id AS listId, name, type, options, position FROM custom_fields WHERE list_id = ? ORDER BY position').all(r.list_id) as (Omit<CustomField, 'options'> & { options: string })[]
      ).map((f) => ({ field: { ...f, options: JSON.parse(f.options) }, value: base.customValues[f.id] ?? null }))
    }
  }

  const create = (input: TaskCreateInput): TaskDetail =>
    ctx.tx(() => {
      const d = parse(TaskCreate, input)
      let listId = d.listId
      let parentId: string | null = null
      if (d.parentId) {
        parentId = resolveRef(d.parentId)
        const p = raw(parentId)
        if (p.deleted_at) throw new ValidationError('Üst görev silinmiş')
        listId = p.list_id
      }
      const list = aliveList(listId)
      const status = resolveStatus(listId, d.status)
      const id = newId()
      const now = nowIso()
      db.prepare(
        `INSERT INTO tasks (id, num, list_id, parent_id, title, description, status_id, priority, start_date, due_date,
           estimate_min, position, recurrence, completed_at, created_at, updated_at, task_type)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        id,
        nextNum(),
        listId,
        parentId,
        d.title,
        d.description ?? '',
        status.id,
        d.priority ?? null,
        d.startDate ?? null,
        d.dueDate ?? null,
        d.estimateMin ?? null,
        d.position ?? nextPos(listId, parentId),
        d.recurrence ? JSON.stringify(d.recurrence) : null,
        status.type === 'done' ? now : null,
        now,
        now,
        d.taskType ?? 'task'
      )
      if (d.assigneeIds?.length) setAssignees(id, d.assigneeIds)
      if (d.tags?.length) setTags(id, list.spaceId, d.tags)
      ctx.log({ taskId: id, entityType: 'task', entityId: id, action: 'created', newValue: d.title })
      return get(id)
    })

  const update = (ref: string | number, input: TaskUpdateInput): TaskDetail =>
    ctx.tx(() => {
      const id = resolveRef(ref)
      const before = raw(id)
      const d = parse(TaskUpdate, input)
      // Ekle/çıkar biçimindeki alanları tam listeye çevir
      if (d.addAssigneeIds || d.removeAssigneeIds) {
        const cur = d.assigneeIds ?? (db.prepare('SELECT user_id AS u FROM task_assignees WHERE task_id = ?').all(id) as { u: string }[]).map((r) => r.u)
        d.assigneeIds = [...new Set([...cur, ...(d.addAssigneeIds ?? [])])].filter((u) => !d.removeAssigneeIds?.includes(u))
      }
      if (d.addTags || d.removeTags) {
        const rm = (d.removeTags ?? []).map((t) => t.toLocaleLowerCase('tr'))
        d.tags = [...(d.tags ?? currentTagNames(id)), ...(d.addTags ?? [])].filter((t) => !rm.includes(t.toLocaleLowerCase('tr')))
      }
      const sets: string[] = []
      const vals: unknown[] = []
      const change = (field: string, column: string, oldV: unknown, newV: unknown, log = true) => {
        if (newV === undefined || newV === oldV) return
        sets.push(`${column} = ?`)
        vals.push(newV)
        if (log) ctx.log({ taskId: id, entityType: 'task', entityId: id, action: 'updated', field, oldValue: oldV, newValue: newV })
      }
      change('title', 'title', before.title, d.title)
      change('description', 'description', before.description, d.description)
      change('priority', 'priority', before.priority, d.priority)
      change('startDate', 'start_date', before.start_date, d.startDate)
      change('dueDate', 'due_date', before.due_date, d.dueDate)
      change('estimateMin', 'estimate_min', before.estimate_min, d.estimateMin)
      change('taskType', 'task_type', before.task_type, d.taskType)
      change('position', 'position', before.position, d.position, false)
      if (d.recurrence !== undefined) change('recurrence', 'recurrence', before.recurrence, d.recurrence ? JSON.stringify(d.recurrence) : null)
      let completedNow = false

      if (d.status !== undefined) {
        const next = resolveStatus(before.list_id, d.status)
        if (next.id !== before.status_id) {
          const prev = statusRepo.get(before.status_id)
          sets.push('status_id = ?', 'completed_at = ?')
          vals.push(next.id, next.type === 'done' ? (before.completed_at ?? nowIso()) : null)
          ctx.log({ taskId: id, entityType: 'task', entityId: id, action: 'updated', field: 'status', oldValue: prev.name, newValue: next.name })
          completedNow = next.type === 'done' && prev.type !== 'done'
        }
      }
      if (d.assigneeIds !== undefined) {
        const prevIds = (db.prepare('SELECT user_id AS u FROM task_assignees WHERE task_id = ?').all(id) as { u: string }[]).map((r) => r.u)
        const same = prevIds.length === new Set(d.assigneeIds).size && d.assigneeIds.every((u) => prevIds.includes(u))
        if (!same) {
          const oldNames = userNames(prevIds)
          setAssignees(id, d.assigneeIds)
          ctx.log({ taskId: id, entityType: 'task', entityId: id, action: 'updated', field: 'assignees', oldValue: oldNames, newValue: userNames(d.assigneeIds) })
          sets.push('updated_at = updated_at')
        }
      }
      if (d.tags !== undefined) {
        const oldTags = currentTagNames(id)
        setTags(id, listRepo.get(before.list_id).spaceId, d.tags)
        const newTags = currentTagNames(id)
        if (oldTags.join('\u0000') !== newTags.join('\u0000')) {
          ctx.log({ taskId: id, entityType: 'task', entityId: id, action: 'updated', field: 'tags', oldValue: oldTags, newValue: newTags })
          sets.push('updated_at = updated_at')
        }
      }
      const real = sets.filter((s) => s !== 'updated_at = updated_at')
      if (sets.length) {
        db.prepare(`UPDATE tasks SET ${[...real, 'updated_at = ?'].join(', ')} WHERE id = ?`).run(...vals, nowIso(), id)
      }
      if (completedNow) spawnRecurrence(id)
      return get(id)
    })

  const move = (ref: string | number, input: TaskMoveInput): TaskDetail =>
    ctx.tx(() => {
      const id = resolveRef(ref)
      const t = raw(id)
      const d = parse(TaskMove, input)
      let listId = t.list_id
      let parentId = t.parent_id

      if (d.parentId !== undefined) {
        if (d.parentId === null) parentId = null
        else {
          const pid = resolveRef(d.parentId)
          if (pid === id || descendantIds(id).includes(pid)) throw new ValidationError('Görev kendi alt görevinin altına taşınamaz')
          const p = raw(pid)
          if (d.listId && d.listId !== p.list_id) throw new ValidationError('Üst görev hedef listede değil')
          parentId = pid
          listId = p.list_id
        }
      }
      if (d.listId && d.parentId === undefined && d.listId !== t.list_id) {
        listId = d.listId
        parentId = null // başka listeye taşınan alt görev üst seviyeye çıkar
      } else if (d.listId && d.parentId === null) listId = d.listId

      const target = aliveList(listId)
      const listChanged = listId !== t.list_id
      const status = d.status ? resolveStatus(listId, d.status) : listChanged ? mapStatus(t.status_id, listId) : statusRepo.get(t.status_id)
      const placeChanged = listChanged || parentId !== t.parent_id
      const position = d.position ?? (placeChanged ? nextPos(listId, parentId) : t.position)
      const now = nowIso()

      db.prepare(
        `UPDATE tasks SET list_id = ?, parent_id = ?, status_id = ?, position = ?,
           completed_at = ?, updated_at = ? WHERE id = ?`
      ).run(listId, parentId, status.id, position, status.type === 'done' ? (t.completed_at ?? now) : null, now, id)

      if (listChanged) {
        const fromList = listRepo.get(t.list_id)
        for (const did of descendantIds(id)) {
          const dt = raw(did)
          db.prepare('UPDATE tasks SET list_id = ?, status_id = ? WHERE id = ?').run(listId, mapStatus(dt.status_id, listId).id, did)
        }
        if (fromList.spaceId !== target.spaceId) {
          // Etiketler Alan'a bağlıdır: yeni Alan'da aynı adlı etiketlere bağla
          for (const tid of [id, ...descendantIds(id)]) {
            const names = currentTagNames(tid)
            if (names.length) setTags(tid, target.spaceId, names)
          }
        }
        ctx.log({ taskId: id, entityType: 'task', entityId: id, action: 'moved', field: 'list', oldValue: fromList.name, newValue: target.name })
      }
      if (parentId !== t.parent_id)
        ctx.log({
          taskId: id,
          entityType: 'task',
          entityId: id,
          action: 'moved',
          field: 'parent',
          oldValue: t.parent_id ? refOf(t.parent_id).title : null,
          newValue: parentId ? refOf(parentId).title : null
        })
      const prevType = statusRepo.get(t.status_id).type
      if (status.type === 'done' && prevType !== 'done') spawnRecurrence(id)
      if (status.id !== t.status_id && !listChanged)
        ctx.log({ taskId: id, entityType: 'task', entityId: id, action: 'updated', field: 'status', oldValue: statusRepo.get(t.status_id).name, newValue: status.name })
      return get(id)
    })

  /** Çöp kutusuna taşır (alt görevlerle birlikte) */
  const remove = (ref: string | number): void =>
    ctx.tx(() => {
      const id = resolveRef(ref)
      const t = raw(id)
      if (t.deleted_at) return
      const now = nowIso()
      db.prepare('UPDATE tasks SET deleted_at = ?, deleted_by = ? WHERE id IN (SELECT value FROM json_each(?)) AND deleted_at IS NULL').run(
        now,
        id,
        jsonList([id, ...descendantIds(id)])
      )
      ctx.log({ taskId: id, entityType: 'task', entityId: id, action: 'deleted', oldValue: t.title })
    })

  /** Çöp kutusundan geri alır; aynı anda silinen alt görevler de döner */
  const restore = (ref: string | number): TaskDetail =>
    ctx.tx(() => {
      const id = resolveRef(ref)
      const t = raw(id)
      if (!t.deleted_at) return get(id)
      const ids = [id, ...descendantIds(id)]
      db.prepare(
        'UPDATE tasks SET deleted_at = NULL, deleted_by = NULL WHERE id IN (SELECT value FROM json_each(?)) AND deleted_by IS ?'
      ).run(jsonList(ids), t.deleted_by)
      if (t.parent_id && raw(t.parent_id).deleted_at) db.prepare('UPDATE tasks SET parent_id = NULL WHERE id = ?').run(id)
      ctx.log({ taskId: id, entityType: 'task', entityId: id, action: 'restored' })
      return get(id)
    })

  /** Birden çok görevi aynı değişiklikle günceller (tek transaction) */
  const bulkUpdate = (refs: (string | number)[], input: TaskUpdateInput): TaskSummary[] =>
    ctx.tx(() => refs.map((r) => summary(update(r, input).id)))
  const bulkMove = (refs: (string | number)[], input: TaskMoveInput): TaskSummary[] =>
    ctx.tx(() => refs.map((r) => summary(move(r, input).id)))
  const bulkRemove = (refs: (string | number)[]): void => ctx.tx(() => refs.forEach((r) => remove(r)))

  return { list, count, get, summary, create, update, move, remove, restore, bulkUpdate, bulkMove, bulkRemove, resolveRef, resolveStatus }
}

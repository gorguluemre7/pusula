import type { Ctx, TaskEvent } from '../context'
import { localToday, shiftByDays } from '../recurrence'
import { AutomationCreate, AutomationUpdate, parse, type AutomationCreateInput } from '../schemas'
import type { Automation, AutomationAction, AutomationConditions, AutomationTrigger } from '../types'
import { NotFoundError, newId, nowIso } from '../util'
import type { createCommentRepo } from './misc'
import type { createTaskRepo } from './tasks'

interface Row {
  id: string
  name: string
  space_id: string | null
  list_id: string | null
  enabled: number
  trigger: string
  conditions: string
  actions: string
  run_count: number
  last_run_at: string | null
  last_error: string | null
  position: number
  created_at: string
  updated_at: string
}

const map = (r: Row): Automation => ({
  id: r.id,
  name: r.name,
  spaceId: r.space_id,
  listId: r.list_id,
  enabled: !!r.enabled,
  trigger: JSON.parse(r.trigger) as AutomationTrigger,
  conditions: JSON.parse(r.conditions) as AutomationConditions,
  actions: JSON.parse(r.actions) as AutomationAction[],
  runCount: r.run_count,
  lastRunAt: r.last_run_at,
  lastError: r.last_error,
  position: r.position,
  createdAt: r.created_at,
  updatedAt: r.updated_at
})

const lower = (s: unknown) => String(s ?? '').trim().toLocaleLowerCase('tr')
const asList = (v: unknown): string[] => (Array.isArray(v) ? v.map(String) : [])

export function createAutomationRepo(ctx: Ctx) {
  const { db } = ctx
  const get = (id: string): Automation => {
    const r = db.prepare('SELECT * FROM automations WHERE id = ?').get(id) as Row | undefined
    if (!r) throw new NotFoundError('Otomasyon', id)
    return map(r)
  }
  /** Liste verilirse listenin kendisi + Alan'ı + genel kurallar */
  const list = (opts: { listId?: string; spaceId?: string } = {}): Automation[] => {
    const rows = db.prepare('SELECT * FROM automations ORDER BY position, created_at').all() as Row[]
    if (!opts.listId && !opts.spaceId) return rows.map(map)
    const spaceId = opts.spaceId ?? (opts.listId ? (db.prepare('SELECT space_id AS s FROM lists WHERE id = ?').get(opts.listId) as { s: string } | undefined)?.s : undefined)
    return rows
      .filter((r) => (r.list_id ? r.list_id === opts.listId : r.space_id ? r.space_id === spaceId : true))
      .map(map)
  }
  /** Liste seçildiyse Alan'ı listeden türetilir */
  const scopeOf = (listId: string | null | undefined, spaceId: string | null | undefined) => {
    if (listId) {
      const l = db.prepare('SELECT space_id AS s FROM lists WHERE id = ?').get(listId) as { s: string } | undefined
      if (!l) throw new NotFoundError('Liste', listId)
      return { listId, spaceId: l.s }
    }
    return { listId: null, spaceId: spaceId ?? null }
  }

  return {
    get,
    list,
    create: (input: AutomationCreateInput): Automation =>
      ctx.tx(() => {
        const d = parse(AutomationCreate, input)
        const sc = scopeOf(d.listId, d.spaceId)
        const id = newId()
        const now = nowIso()
        const pos = (db.prepare('SELECT COALESCE(MAX(position), 0) + 1024 AS p FROM automations').get() as { p: number }).p
        db.prepare(
          `INSERT INTO automations (id, space_id, list_id, name, enabled, trigger, conditions, actions, position, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).run(id, sc.spaceId, sc.listId, d.name, d.enabled === false ? 0 : 1, JSON.stringify(d.trigger), JSON.stringify(d.conditions ?? {}), JSON.stringify(d.actions), pos, now, now)
        return get(id)
      }),
    update: (id: string, input: Partial<AutomationCreateInput>): Automation =>
      ctx.tx(() => {
        const before = get(id)
        const d = parse(AutomationUpdate, input)
        const sc = d.listId !== undefined || d.spaceId !== undefined ? scopeOf(d.listId ?? null, d.spaceId ?? null) : { listId: before.listId, spaceId: before.spaceId }
        db.prepare(
          `UPDATE automations SET name = ?, space_id = ?, list_id = ?, enabled = ?, trigger = ?, conditions = ?, actions = ?,
             last_error = CASE WHEN ? THEN NULL ELSE last_error END, updated_at = ? WHERE id = ?`
        ).run(
          d.name ?? before.name,
          sc.spaceId,
          sc.listId,
          (d.enabled ?? before.enabled) ? 1 : 0,
          JSON.stringify(d.trigger ?? before.trigger),
          JSON.stringify(d.conditions ?? before.conditions),
          JSON.stringify(d.actions ?? before.actions),
          d.trigger || d.actions ? 1 : 0,
          nowIso(),
          id
        )
        return get(id)
      }),
    remove: (id: string): void => {
      db.prepare('DELETE FROM automations WHERE id = ?').run(id)
    }
  }
}

type TaskRepo = ReturnType<typeof createTaskRepo>
type CommentRepo = ReturnType<typeof createCommentRepo>

interface TaskInfo {
  id: string
  list_id: string
  parent_id: string | null
  priority: number | null
  task_type: string
  space_id: string
  status_type: string
}

/**
 * Otomasyon motoru: her başarılı transaction sonunda görev olaylarını kurallarla eşleştirir ve eylemleri çalıştırır.
 * Eylemlerin ürettiği olaylar da işlenir (zincir), ancak sonsuz döngüyü önlemek için derinlik ve kural+görev tekrarı sınırlıdır.
 */
export function startAutomationEngine(ctx: Ctx, deps: { tasks: TaskRepo; comments: CommentRepo }) {
  const { db } = ctx
  const MAX_DEPTH = 4
  let depth = 0
  let fired = new Set<string>()

  const info = (id: string): TaskInfo | undefined =>
    db
      .prepare(
        `SELECT t.id, t.list_id, t.parent_id, t.priority, t.task_type, l.space_id, s.type AS status_type
         FROM tasks t JOIN lists l ON l.id = t.list_id JOIN statuses s ON s.id = t.status_id
         WHERE t.id = ? AND t.deleted_at IS NULL`
      )
      .get(id) as TaskInfo | undefined

  const userName = (id: string) => (db.prepare('SELECT name FROM users WHERE id = ?').get(id) as { name: string } | undefined)?.name

  /** Olay tetikleyiciyle eşleşiyorsa eylemlerin uygulanacağı görevi döndürür */
  const match = (tr: AutomationTrigger, ev: TaskEvent, t: TaskInfo): string | null => {
    switch (tr.type) {
      case 'task_created':
        return ev.action === 'created' ? t.id : null
      case 'status_changed':
        if (ev.action !== 'updated' || ev.field !== 'status') return null
        if (tr.from && lower(tr.from) !== lower(ev.oldValue)) return null
        if (tr.to && lower(tr.to) !== lower(ev.newValue)) return null
        return t.id
      case 'assignee_added': {
        if (ev.field !== 'assignees') return null
        const before = asList(ev.oldValue)
        const added = asList(ev.newValue).filter((n) => !before.includes(n))
        if (!added.length) return null
        if (tr.userId) {
          const n = userName(tr.userId)
          return n && added.includes(n) ? t.id : null
        }
        return t.id
      }
      case 'priority_changed':
        if (ev.field !== 'priority') return null
        return tr.to === undefined || (ev.newValue ?? null) === tr.to ? t.id : null
      case 'task_moved':
        if (ev.action !== 'moved') return null
        return !tr.listId || tr.listId === t.list_id ? t.id : null
      case 'comment_added':
        return ev.action === 'comment_created' ? t.id : null
      case 'due_date_changed':
        return ev.field === 'dueDate' ? t.id : null
      case 'subtasks_done': {
        if (ev.field !== 'status' || !t.parent_id || t.status_type !== 'done') return null
        const open = db
          .prepare(
            `SELECT COUNT(*) AS n FROM tasks c JOIN statuses s ON s.id = c.status_id
             WHERE c.parent_id = ? AND c.deleted_at IS NULL AND s.type <> 'done'`
          )
          .get(t.parent_id) as { n: number }
        return open.n === 0 ? t.parent_id : null
      }
    }
  }

  const conditionsOk = (c: AutomationConditions, taskId: string): boolean => {
    const t = info(taskId)
    if (!t) return false
    if (c.priority !== undefined && t.priority !== c.priority) return false
    if (c.taskType && t.task_type !== c.taskType) return false
    if (c.assigneeId && !db.prepare('SELECT 1 FROM task_assignees WHERE task_id = ? AND user_id = ?').get(taskId, c.assigneeId)) return false
    if (c.tag) {
      const has = (db.prepare('SELECT g.name FROM task_tags tt JOIN tags g ON g.id = tt.tag_id WHERE tt.task_id = ?').all(taskId) as { name: string }[]).some(
        (g) => lower(g.name) === lower(c.tag)
      )
      if (!has) return false
    }
    return true
  }

  const run = (a: AutomationAction, taskId: string) => {
    const { tasks, comments } = deps
    switch (a.type) {
      case 'set_status':
        return tasks.update(taskId, { status: a.status })
      case 'set_priority':
        return tasks.update(taskId, { priority: a.priority })
      case 'add_assignee':
        return tasks.update(taskId, { addAssigneeIds: [a.userId] })
      case 'remove_assignee':
        return tasks.update(taskId, { removeAssigneeIds: [a.userId] })
      case 'clear_assignees':
        return tasks.update(taskId, { assigneeIds: [] })
      case 'add_tag':
        return tasks.update(taskId, { addTags: [a.tag] })
      case 'remove_tag':
        return tasks.update(taskId, { removeTags: [a.tag] })
      case 'add_comment':
        return comments.add({ taskId, body: a.text })
      case 'move_to_list':
        return tasks.move(taskId, { listId: a.listId })
      case 'set_due_in':
        return tasks.update(taskId, { dueDate: shiftByDays(localToday(), a.days) })
      case 'create_subtask': {
        const t = info(taskId)
        if (!t) return
        return tasks.create({ listId: t.list_id, parentId: taskId, title: a.title })
      }
    }
  }

  ctx.onTaskEvents((events) => {
    if (depth >= MAX_DEPTH) return
    const rows = db.prepare('SELECT * FROM automations WHERE enabled = 1 ORDER BY position').all() as Row[]
    if (!rows.length) return
    const rules = rows.map(map)
    depth++
    try {
      for (const ev of events) {
        const t = info(ev.taskId)
        if (!t) continue
        for (const rule of rules) {
          if (rule.listId ? rule.listId !== t.list_id : rule.spaceId ? rule.spaceId !== t.space_id : false) continue
          let target: string | null
          try {
            target = match(rule.trigger, ev, t)
          } catch {
            target = null
          }
          if (!target) continue
          const key = `${rule.id}:${target}`
          if (fired.has(key) || !conditionsOk(rule.conditions, target)) continue
          fired.add(key)
          try {
            ctx.withSource('automation', () =>
              ctx.tx(() => {
                for (const a of rule.actions) run(a, target)
                ctx.log({ taskId: target, entityType: 'task', entityId: target, action: 'automation', newValue: rule.name })
              })
            )
            db.prepare('UPDATE automations SET run_count = run_count + 1, last_run_at = ?, last_error = NULL WHERE id = ?').run(nowIso(), rule.id)
          } catch (e) {
            db.prepare('UPDATE automations SET last_error = ?, last_run_at = ? WHERE id = ?').run((e as Error).message, nowIso(), rule.id)
          }
        }
      }
    } finally {
      depth--
      if (depth === 0) fired = new Set()
    }
  })
}

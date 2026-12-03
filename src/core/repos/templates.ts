import type { Ctx } from '../context'
import type { Recurrence } from '../recurrence'
import type { CustomField, Priority, StatusType, TaskDetail } from '../types'
import { NotFoundError, ValidationError, newId, nowIso } from '../util'
import { createFieldRepo } from './fields'
import { createListRepo, createStatusRepo } from './hierarchy'
import { createTaskRepo } from './tasks'

export interface TaskTemplatePayload {
  title: string
  description: string
  priority: Priority | null
  estimateMin: number | null
  tags: string[]
  checklist: string[]
  recurrence: Recurrence | null
  subtasks: TaskTemplatePayload[]
}
export interface ListTemplatePayload {
  name: string
  description: string
  statuses: { name: string; color: string; type: StatusType }[]
  fields: { name: string; type: CustomField['type']; options: string[] }[]
  tasks: TaskTemplatePayload[]
}
export interface Template {
  id: string
  kind: 'list' | 'task'
  name: string
  payload: TaskTemplatePayload | ListTemplatePayload
  createdAt: string
  updatedAt: string
}

export function createTemplateRepo(ctx: Ctx) {
  const { db } = ctx
  const tasks = createTaskRepo(ctx)
  const lists = createListRepo(ctx)
  const statuses = createStatusRepo(ctx)
  const fields = createFieldRepo(ctx)

  const get = (id: string): Template => {
    const r = db.prepare('SELECT id, kind, name, payload, created_at AS createdAt, updated_at AS updatedAt FROM templates WHERE id = ?').get(id) as
      | (Omit<Template, 'payload'> & { payload: string })
      | undefined
    if (!r) throw new NotFoundError('Şablon', id)
    return { ...r, payload: JSON.parse(r.payload) }
  }

  const snapshot = (t: TaskDetail): TaskTemplatePayload => ({
    title: t.title,
    description: t.description,
    priority: t.priority,
    estimateMin: t.estimateMin,
    tags: t.tags.map((x) => x.name),
    checklist: t.checklist.map((c) => c.text),
    recurrence: t.recurrence,
    subtasks: t.subtasks.map((s) => snapshot(tasks.get(s.id)))
  })

  const insert = (kind: Template['kind'], name: string, payload: unknown): Template => {
    const id = newId()
    const now = nowIso()
    db.prepare('INSERT INTO templates (id, kind, name, payload, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)').run(id, kind, name, JSON.stringify(payload), now, now)
    return get(id)
  }

  const instantiate = (p: TaskTemplatePayload, listId: string, parentId: string | null, title?: string): TaskDetail => {
    const t = tasks.create({
      listId,
      parentId,
      title: title ?? p.title,
      description: p.description,
      priority: p.priority,
      estimateMin: p.estimateMin,
      tags: p.tags,
      recurrence: p.recurrence
    })
    for (const text of p.checklist) {
      const pos = ((db.prepare('SELECT MAX(position) AS p FROM checklist_items WHERE task_id = ?').get(t.id) as { p: number | null }).p ?? 0) + 1024
      db.prepare('INSERT INTO checklist_items (id, task_id, text, done, position, created_at) VALUES (?, ?, ?, 0, ?, ?)').run(newId(), t.id, text, pos, nowIso())
    }
    for (const s of p.subtasks) instantiate(s, listId, t.id)
    return tasks.get(t.id)
  }

  return {
    get,
    list: (kind?: Template['kind']): Template[] =>
      (
        (kind
          ? db.prepare('SELECT id, kind, name, payload, created_at AS createdAt, updated_at AS updatedAt FROM templates WHERE kind = ? ORDER BY name').all(kind)
          : db.prepare('SELECT id, kind, name, payload, created_at AS createdAt, updated_at AS updatedAt FROM templates ORDER BY kind, name').all()) as (Omit<Template, 'payload'> & {
          payload: string
        })[]
      ).map((r) => ({ ...r, payload: JSON.parse(r.payload) })),
    /** Görevi (alt görevleri ve kontrol listesiyle) şablon olarak kaydeder */
    saveTask: (taskRef: string | number, name?: string): Template =>
      ctx.tx(() => {
        const t = tasks.get(taskRef)
        return insert('task', name?.trim() || t.title, snapshot(t))
      }),
    /** Listeyi durumları, özel alanları ve üst görevleriyle şablon olarak kaydeder */
    saveList: (listId: string, name?: string, opts: { includeTasks?: boolean } = {}): Template =>
      ctx.tx(() => {
        const l = lists.get(listId)
        const payload: ListTemplatePayload = {
          name: l.name,
          description: l.description,
          statuses: statuses.list(listId).map(({ name: n, color, type }) => ({ name: n, color, type })),
          fields: fields.list(listId).map((f) => ({ name: f.name, type: f.type, options: f.options.map((o) => o.name) })),
          tasks: opts.includeTasks === false ? [] : tasks.list({ listId }).map((t) => snapshot(tasks.get(t.id)))
        }
        return insert('list', name?.trim() || l.name, payload)
      }),
    rename: (id: string, name: string): Template => {
      get(id)
      if (!name.trim()) throw new ValidationError('Ad boş olamaz')
      db.prepare('UPDATE templates SET name = ?, updated_at = ? WHERE id = ?').run(name.trim(), nowIso(), id)
      return get(id)
    },
    remove: (id: string): void => {
      get(id)
      db.prepare('DELETE FROM templates WHERE id = ?').run(id)
    },
    applyTask: (id: string, target: { listId: string; parentId?: string | null; title?: string }): TaskDetail =>
      ctx.tx(() => {
        const t = get(id)
        if (t.kind !== 'task') throw new ValidationError('Bu bir görev şablonu değil')
        return instantiate(t.payload as TaskTemplatePayload, target.listId, target.parentId ? tasks.resolveRef(target.parentId) : null, target.title)
      }),
    applyList: (id: string, target: { spaceId: string; folderId?: string | null; name?: string }) =>
      ctx.tx(() => {
        const t = get(id)
        if (t.kind !== 'list') throw new ValidationError('Bu bir liste şablonu değil')
        const p = t.payload as ListTemplatePayload
        const l = lists.create({ spaceId: target.spaceId, folderId: target.folderId ?? null, name: target.name?.trim() || p.name, description: p.description, statuses: p.statuses })
        for (const f of p.fields) fields.create(l.id, { name: f.name, type: f.type, options: f.options.length ? f.options : undefined })
        for (const task of p.tasks) instantiate(task, l.id, null)
        return l
      })
  }
}

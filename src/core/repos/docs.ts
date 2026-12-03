import { z } from 'zod'
import type { Ctx } from '../context'
import { parse } from '../schemas'
import { NotFoundError, ValidationError, newId, nowIso } from '../util'
import { toFtsQuery } from './tasks'

export interface Doc {
  id: string
  num: number
  spaceId: string | null
  listId: string | null
  taskId: string | null
  parentId: string | null
  title: string
  content: string
  position: number
  source: string
  createdAt: string
  updatedAt: string
  deletedAt: string | null
}
export type DocSummary = Omit<Doc, 'content'> & { excerpt: string; childCount: number }

export const DocCreate = z.object({
  title: z.string().trim().min(1, 'Başlık boş olamaz').max(300),
  content: z.string().optional(),
  spaceId: z.string().nullable().optional(),
  listId: z.string().nullable().optional(),
  taskId: z.string().nullable().optional(),
  /** Alt sayfa olarak eklemek için üst belge */
  parentId: z.string().nullable().optional()
})
export const DocUpdate = z.object({
  title: z.string().trim().min(1).max(300).optional(),
  content: z.string().optional(),
  /** İçeriğin sonuna ekler (ajan günlükleri için) */
  appendContent: z.string().optional(),
  spaceId: z.string().nullable().optional(),
  listId: z.string().nullable().optional(),
  taskId: z.string().nullable().optional(),
  parentId: z.string().nullable().optional(),
  position: z.number().optional()
})
export const DocFilter = z.object({
  spaceId: z.string().optional(),
  listId: z.string().optional(),
  taskId: z.string().optional(),
  /** null = yalnız kök belgeler */
  parentId: z.string().nullable().optional(),
  text: z.string().optional(),
  limit: z.number().int().min(1).max(500).optional()
})

const COLS = `d.id, d.num, d.space_id AS spaceId, d.list_id AS listId, d.task_id AS taskId, d.parent_id AS parentId,
  d.title, d.position, d.source, d.created_at AS createdAt, d.updated_at AS updatedAt, d.deleted_at AS deletedAt`

export function createDocRepo(ctx: Ctx) {
  const { db } = ctx

  /** Belge kimliği, numarası (12) veya "D12" kabul eder */
  const resolveRef = (ref: string | number): string => {
    const s = String(ref).trim()
    const m = /^[dD#]?(\d+)$/.exec(s)
    const row = m
      ? (db.prepare('SELECT id FROM docs WHERE num = ?').get(Number(m[1])) as { id: string } | undefined)
      : (db.prepare('SELECT id FROM docs WHERE id = ?').get(s) as { id: string } | undefined)
    if (!row) throw new NotFoundError('Belge', s)
    return row.id
  }

  const get = (ref: string | number): Doc => {
    const id = resolveRef(ref)
    return db.prepare(`SELECT ${COLS}, d.content FROM docs d WHERE d.id = ?`).get(id) as Doc
  }

  /** Görev → liste → Alan zincirinden yerleşimi tamamlar */
  const placement = (d: { spaceId?: string | null; listId?: string | null; taskId?: string | null; parentId?: string | null }) => {
    let { spaceId = null, listId = null } = d
    let taskId = d.taskId ?? null
    if (taskId) {
      const t = db.prepare('SELECT t.id, t.list_id AS listId, l.space_id AS spaceId FROM tasks t JOIN lists l ON l.id = t.list_id WHERE t.id = ? OR t.num = ?').get(taskId, Number(String(taskId).replace('#', '')) || -1) as
        | { id: string; listId: string; spaceId: string }
        | undefined
      if (!t) throw new NotFoundError('Görev', taskId)
      taskId = t.id
      listId = t.listId
      spaceId = t.spaceId
    } else if (listId) {
      const l = db.prepare('SELECT space_id AS spaceId FROM lists WHERE id = ?').get(listId) as { spaceId: string } | undefined
      if (!l) throw new NotFoundError('Liste', listId)
      spaceId = l.spaceId
    } else if (spaceId && !db.prepare('SELECT 1 FROM spaces WHERE id = ?').get(spaceId)) throw new NotFoundError('Alan', spaceId)
    let parentId = d.parentId ?? null
    if (parentId) {
      parentId = resolveRef(parentId)
      const p = get(parentId)
      if (!spaceId && !listId && !taskId) ({ spaceId, listId, taskId } = p)
    }
    return { spaceId, listId, taskId, parentId }
  }

  const list = (filter: z.input<typeof DocFilter> = {}): DocSummary[] => {
    const f = parse(DocFilter, filter)
    const where = ['d.deleted_at IS NULL']
    const params: unknown[] = []
    if (f.spaceId) (where.push('d.space_id = ?'), params.push(f.spaceId))
    if (f.listId) (where.push('d.list_id = ?'), params.push(f.listId))
    if (f.taskId) (where.push('d.task_id = ?'), params.push(f.taskId))
    if (f.parentId === null) where.push('d.parent_id IS NULL')
    else if (f.parentId) (where.push('d.parent_id = ?'), params.push(f.parentId))
    if (f.text?.trim()) {
      const q = toFtsQuery(f.text)
      if (q) (where.push('d.num IN (SELECT rowid FROM docs_fts WHERE docs_fts MATCH ?)'), params.push(q))
    }
    return db
      .prepare(
        `SELECT ${COLS}, substr(d.content, 1, 240) AS excerpt,
           (SELECT COUNT(*) FROM docs c WHERE c.parent_id = d.id AND c.deleted_at IS NULL) AS childCount
         FROM docs d WHERE ${where.join(' AND ')} ORDER BY d.position, d.num LIMIT ?`
      )
      .all(...params, f.limit ?? 500) as DocSummary[]
  }

  return {
    resolveRef,
    get,
    list,
    create: (input: z.input<typeof DocCreate>): Doc =>
      ctx.tx(() => {
        const d = parse(DocCreate, input)
        const p = placement(d)
        const id = newId()
        const now = nowIso()
        const num = (db.prepare('SELECT COALESCE(MAX(num), 0) + 1 AS n FROM docs').get() as { n: number }).n
        const pos = ((db.prepare('SELECT MAX(position) AS p FROM docs WHERE parent_id IS ?').get(p.parentId) as { p: number | null }).p ?? 0) + 1024
        db.prepare(
          `INSERT INTO docs (id, num, space_id, list_id, task_id, parent_id, title, content, position, source, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).run(id, num, p.spaceId, p.listId, p.taskId, p.parentId, d.title, d.content ?? '', pos, ctx.source, now, now)
        ctx.log({ taskId: p.taskId, entityType: 'doc', entityId: id, action: 'created', newValue: d.title })
        return get(id)
      }),
    update: (ref: string | number, input: z.input<typeof DocUpdate>): Doc =>
      ctx.tx(() => {
        const before = get(ref)
        const d = parse(DocUpdate, input)
        if (d.content !== undefined && d.appendContent !== undefined) throw new ValidationError('content ve appendContent birlikte kullanılamaz')
        const content = d.appendContent !== undefined ? `${before.content}${before.content && !before.content.endsWith('\n') ? '\n' : ''}${d.appendContent}` : d.content
        let place: ReturnType<typeof placement> | null = null
        if (d.spaceId !== undefined || d.listId !== undefined || d.taskId !== undefined || d.parentId !== undefined) {
          const parentId = d.parentId === undefined ? before.parentId : d.parentId
          if (parentId) {
            const pid = resolveRef(parentId)
            // döngü kontrolü
            let cur: string | null = pid
            while (cur) {
              if (cur === before.id) throw new ValidationError('Belge kendi alt sayfasının altına taşınamaz')
              cur = (db.prepare('SELECT parent_id AS p FROM docs WHERE id = ?').get(cur) as { p: string | null } | undefined)?.p ?? null
            }
          }
          place = placement({
            spaceId: d.spaceId === undefined ? before.spaceId : d.spaceId,
            listId: d.listId === undefined ? (d.spaceId !== undefined ? null : before.listId) : d.listId,
            taskId: d.taskId === undefined ? (d.spaceId !== undefined || d.listId !== undefined ? null : before.taskId) : d.taskId,
            parentId
          })
        }
        db.prepare(
          `UPDATE docs SET title = ?, content = ?, space_id = ?, list_id = ?, task_id = ?, parent_id = ?, position = ?, updated_at = ? WHERE id = ?`
        ).run(
          d.title ?? before.title,
          content ?? before.content,
          place ? place.spaceId : before.spaceId,
          place ? place.listId : before.listId,
          place ? place.taskId : before.taskId,
          place ? place.parentId : before.parentId,
          d.position ?? before.position,
          nowIso(),
          before.id
        )
        return get(before.id)
      }),
    remove: (ref: string | number): void =>
      ctx.tx(() => {
        const d = get(ref)
        db.prepare('UPDATE docs SET deleted_at = ? WHERE id = ?').run(nowIso(), d.id)
        ctx.log({ taskId: d.taskId, entityType: 'doc', entityId: d.id, action: 'deleted', oldValue: d.title })
      }),
    restore: (ref: string | number): Doc =>
      ctx.tx(() => {
        const id = resolveRef(ref)
        db.prepare('UPDATE docs SET deleted_at = NULL WHERE id = ?').run(id)
        return get(id)
      })
  }
}

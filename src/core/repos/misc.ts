import type { Ctx } from '../context'
import { ChecklistAdd, ChecklistUpdate, CommentAdd, TagCreate, TagUpdate, UserCreate, UserUpdate, parse } from '../schemas'
import type { ActivityEntry, ChecklistItem, Comment, Tag, TrashItem, User } from '../types'
import { NotFoundError, ValidationError, newId, nowIso } from '../util'
import { TAG_COLORS } from './tasks'
import type { z } from 'zod'

const USER_COLORS = ['#6366f1', '#0ea5e9', '#10b981', '#f59e0b', '#ef4444', '#ec4899', '#8b5cf6', '#14b8a6']

const taskTitle = (ctx: Ctx, taskId: string): string => {
  const r = ctx.db.prepare('SELECT title FROM tasks WHERE id = ?').get(taskId) as { title: string } | undefined
  if (!r) throw new NotFoundError('Görev', taskId)
  return r.title
}
const touchTask = (ctx: Ctx, taskId: string) => ctx.db.prepare('UPDATE tasks SET updated_at = ? WHERE id = ?').run(nowIso(), taskId)

// ---------- Kişiler ----------
export function createUserRepo(ctx: Ctx) {
  const { db } = ctx
  const COLS = 'id, name, email, color, is_me AS isMe, is_agent AS isAgent'
  type Row = Omit<User, 'isMe' | 'isAgent'> & { isMe: number; isAgent: number }
  const map = (u: Row): User => ({ ...u, isMe: !!u.isMe, isAgent: !!u.isAgent })
  const get = (id: string): User => {
    const u = db.prepare(`SELECT ${COLS} FROM users WHERE id = ?`).get(id) as Row | undefined
    if (!u) throw new NotFoundError('Kişi', id)
    return map(u)
  }
  return {
    get,
    list: (): User[] =>
      (db.prepare(`SELECT ${COLS} FROM users WHERE deleted_at IS NULL ORDER BY is_me DESC, is_agent, name`).all() as Row[]).map(map),
    me: (): User | null => {
      const id = ctx.meId()
      return id ? get(id) : null
    },
    /** Ada göre arar (Türkçe duyarsız, tam eşleşme öncelikli) */
    findByName: (name: string): User[] => {
      const all = (db.prepare(`SELECT ${COLS} FROM users WHERE deleted_at IS NULL`).all() as Row[]).map(map)
      const n = name.trim().toLocaleLowerCase('tr')
      const exact = all.filter((u) => u.name.toLocaleLowerCase('tr') === n)
      return exact.length ? exact : all.filter((u) => u.name.toLocaleLowerCase('tr').includes(n))
    },
    create: (input: z.input<typeof UserCreate>, opts: { isMe?: boolean; isAgent?: boolean } = {}): User =>
      ctx.tx(() => {
        const d = parse(UserCreate, input)
        const id = newId()
        const n = (db.prepare('SELECT COUNT(*) AS n FROM users').get() as { n: number }).n
        if (opts.isMe) db.prepare('UPDATE users SET is_me = 0').run()
        db.prepare('INSERT INTO users (id, name, email, color, is_me, is_agent, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)').run(
          id,
          d.name,
          d.email ?? null,
          d.color ?? USER_COLORS[n % USER_COLORS.length],
          opts.isMe ? 1 : 0,
          opts.isAgent ? 1 : 0,
          nowIso()
        )
        return get(id)
      }),
    update: (id: string, input: z.input<typeof UserUpdate>): User =>
      ctx.tx(() => {
        get(id)
        const d = parse(UserUpdate, input)
        if (d.name !== undefined) db.prepare('UPDATE users SET name = ? WHERE id = ?').run(d.name, id)
        if (d.email !== undefined) db.prepare('UPDATE users SET email = ? WHERE id = ?').run(d.email, id)
        if (d.color !== undefined) db.prepare('UPDATE users SET color = ? WHERE id = ?').run(d.color, id)
        return get(id)
      }),
    /** Kişiyi pasifleştirir ve görev atamalarını kaldırır. "Ben" silinemez. */
    remove: (id: string): void =>
      ctx.tx(() => {
        const u = get(id)
        if (u.isMe) throw new ValidationError('Kendi kullanıcınız silinemez')
        db.prepare('UPDATE users SET deleted_at = ? WHERE id = ?').run(nowIso(), id)
        db.prepare('DELETE FROM task_assignees WHERE user_id = ?').run(id)
      })
  }
}

// ---------- Etiketler ----------
export function createTagRepo(ctx: Ctx) {
  const { db } = ctx
  const COLS = 'id, space_id AS spaceId, name, color'
  const get = (id: string): Tag => {
    const t = db.prepare(`SELECT ${COLS} FROM tags WHERE id = ?`).get(id) as Tag | undefined
    if (!t) throw new NotFoundError('Etiket', id)
    return t
  }
  return {
    get,
    list: (spaceId?: string): Tag[] =>
      (spaceId
        ? db.prepare(`SELECT ${COLS} FROM tags WHERE space_id = ? ORDER BY name`).all(spaceId)
        : db.prepare(`SELECT ${COLS} FROM tags ORDER BY name`).all()) as Tag[],
    create: (input: z.input<typeof TagCreate>): Tag =>
      ctx.tx(() => {
        const d = parse(TagCreate, input)
        const dup = db.prepare('SELECT id FROM tags WHERE space_id = ? AND name = ?').get(d.spaceId, d.name)
        if (dup) throw new ValidationError(`"${d.name}" etiketi zaten var`)
        const n = (db.prepare('SELECT COUNT(*) AS n FROM tags WHERE space_id = ?').get(d.spaceId) as { n: number }).n
        const id = newId()
        db.prepare('INSERT INTO tags (id, space_id, name, color) VALUES (?, ?, ?, ?)').run(
          id,
          d.spaceId,
          d.name,
          d.color ?? TAG_COLORS[n % TAG_COLORS.length]
        )
        return get(id)
      }),
    update: (id: string, input: z.input<typeof TagUpdate>): Tag =>
      ctx.tx(() => {
        get(id)
        const d = parse(TagUpdate, input)
        if (d.name !== undefined) db.prepare('UPDATE tags SET name = ? WHERE id = ?').run(d.name, id)
        if (d.color !== undefined) db.prepare('UPDATE tags SET color = ? WHERE id = ?').run(d.color, id)
        return get(id)
      }),
    remove: (id: string): void => {
      get(id)
      db.prepare('DELETE FROM tags WHERE id = ?').run(id)
    }
  }
}

// ---------- Kontrol listesi ----------
export function createChecklistRepo(ctx: Ctx) {
  const { db } = ctx
  const get = (id: string): ChecklistItem => {
    const c = db.prepare('SELECT id, task_id AS taskId, text, done, position FROM checklist_items WHERE id = ?').get(id) as
      | (Omit<ChecklistItem, 'done'> & { done: number })
      | undefined
    if (!c) throw new NotFoundError('Kontrol maddesi', id)
    return { ...c, done: !!c.done }
  }
  return {
    get,
    add: (input: z.input<typeof ChecklistAdd>): ChecklistItem =>
      ctx.tx(() => {
        const d = parse(ChecklistAdd, input)
        taskTitle(ctx, d.taskId)
        const p = (db.prepare('SELECT MAX(position) AS p FROM checklist_items WHERE task_id = ?').get(d.taskId) as { p: number | null }).p
        const id = newId()
        db.prepare('INSERT INTO checklist_items (id, task_id, text, done, position, created_at) VALUES (?, ?, ?, 0, ?, ?)').run(
          id,
          d.taskId,
          d.text,
          (p ?? 0) + 1024,
          nowIso()
        )
        touchTask(ctx, d.taskId)
        ctx.log({ taskId: d.taskId, entityType: 'checklist', entityId: id, action: 'created', newValue: d.text })
        return get(id)
      }),
    update: (id: string, input: z.input<typeof ChecklistUpdate>): ChecklistItem =>
      ctx.tx(() => {
        const before = get(id)
        const d = parse(ChecklistUpdate, input)
        if (d.text !== undefined) db.prepare('UPDATE checklist_items SET text = ? WHERE id = ?').run(d.text, id)
        if (d.position !== undefined) db.prepare('UPDATE checklist_items SET position = ? WHERE id = ?').run(d.position, id)
        if (d.done !== undefined && d.done !== before.done) {
          db.prepare('UPDATE checklist_items SET done = ? WHERE id = ?').run(d.done ? 1 : 0, id)
          ctx.log({ taskId: before.taskId, entityType: 'checklist', entityId: id, action: d.done ? 'checked' : 'unchecked', newValue: before.text })
        }
        touchTask(ctx, before.taskId)
        return get(id)
      }),
    remove: (id: string): void =>
      ctx.tx(() => {
        const c = get(id)
        db.prepare('DELETE FROM checklist_items WHERE id = ?').run(id)
        touchTask(ctx, c.taskId)
        ctx.log({ taskId: c.taskId, entityType: 'checklist', entityId: id, action: 'deleted', oldValue: c.text })
      })
  }
}

// ---------- Yorumlar ----------
export function createCommentRepo(ctx: Ctx) {
  const { db } = ctx
  const COLS = 'id, task_id AS taskId, user_id AS userId, body, source, created_at AS createdAt, updated_at AS updatedAt'
  const get = (id: string): Comment => {
    const c = db.prepare(`SELECT ${COLS} FROM comments WHERE id = ?`).get(id) as Comment | undefined
    if (!c) throw new NotFoundError('Yorum', id)
    return c
  }
  return {
    get,
    list: (taskId: string): Comment[] => db.prepare(`SELECT ${COLS} FROM comments WHERE task_id = ? ORDER BY created_at`).all(taskId) as Comment[],
    add: (input: z.input<typeof CommentAdd>): Comment =>
      ctx.tx(() => {
        const d = parse(CommentAdd, input)
        taskTitle(ctx, d.taskId)
        const id = newId()
        const now = nowIso()
        db.prepare('INSERT INTO comments (id, task_id, user_id, body, source, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)').run(
          id,
          d.taskId,
          ctx.meId(),
          d.body,
          ctx.source,
          now,
          now
        )
        touchTask(ctx, d.taskId)
        ctx.log({ taskId: d.taskId, entityType: 'comment', entityId: id, action: 'created' })
        return get(id)
      }),
    update: (id: string, body: string): Comment =>
      ctx.tx(() => {
        get(id)
        if (!body.trim()) throw new ValidationError('Yorum boş olamaz')
        db.prepare('UPDATE comments SET body = ?, updated_at = ? WHERE id = ?').run(body.trim(), nowIso(), id)
        return get(id)
      }),
    remove: (id: string): void =>
      ctx.tx(() => {
        const c = get(id)
        db.prepare('DELETE FROM comments WHERE id = ?').run(id)
        ctx.log({ taskId: c.taskId, entityType: 'comment', entityId: id, action: 'deleted' })
      })
  }
}

// ---------- Bağımlılıklar ----------
export function createDependencyRepo(ctx: Ctx) {
  const { db } = ctx
  /** taskId, dependsOnId tamamlanmadan başlayamaz */
  return {
    add: (taskId: string, dependsOnId: string): void =>
      ctx.tx(() => {
        if (taskId === dependsOnId) throw new ValidationError('Görev kendisine bağımlı olamaz')
        taskTitle(ctx, taskId)
        const depTitle = taskTitle(ctx, dependsOnId)
        // Döngü kontrolü: dependsOnId zaten (dolaylı olarak) taskId'ye bağımlı mı?
        const cycle = db
          .prepare(
            `WITH RECURSIVE chain(id) AS (SELECT depends_on_id FROM task_dependencies WHERE task_id = ?
               UNION SELECT d.depends_on_id FROM task_dependencies d JOIN chain c ON d.task_id = c.id)
             SELECT 1 FROM chain WHERE id = ? LIMIT 1`
          )
          .get(dependsOnId, taskId)
        if (cycle) throw new ValidationError('Bu bağımlılık döngü oluşturur')
        const r = db.prepare('INSERT OR IGNORE INTO task_dependencies (task_id, depends_on_id, created_at) VALUES (?, ?, ?)').run(taskId, dependsOnId, nowIso())
        if (r.changes) ctx.log({ taskId, entityType: 'task', entityId: taskId, action: 'dependency_added', newValue: depTitle })
      }),
    remove: (taskId: string, dependsOnId: string): void =>
      ctx.tx(() => {
        const r = db.prepare('DELETE FROM task_dependencies WHERE task_id = ? AND depends_on_id = ?').run(taskId, dependsOnId)
        if (r.changes)
          ctx.log({ taskId, entityType: 'task', entityId: taskId, action: 'dependency_removed', oldValue: taskTitle(ctx, dependsOnId) })
      })
  }
}

// ---------- Aktivite ----------
export function createActivityRepo(ctx: Ctx) {
  return {
    list: (taskId: string, limit = 200): ActivityEntry[] =>
      ctx.db
        .prepare(
          `SELECT id, task_id AS taskId, entity_type AS entityType, entity_id AS entityId, action, field,
             old_value AS oldValue, new_value AS newValue, user_id AS userId, source, created_at AS createdAt
           FROM activity WHERE task_id = ? ORDER BY id DESC LIMIT ?`
        )
        .all(taskId, limit) as ActivityEntry[]
  }
}

// ---------- Ayarlar ----------
export function createSettingsRepo(ctx: Ctx) {
  const { db } = ctx
  return {
    get: <T = unknown>(key: string, fallback?: T): T | undefined => {
      const r = db.prepare('SELECT value FROM settings WHERE key = ?').get(key) as { value: string } | undefined
      return r ? (JSON.parse(r.value) as T) : fallback
    },
    set: (key: string, value: unknown): void => {
      db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(key, JSON.stringify(value))
    },
    getView: (scopeId: string, view: string): unknown => {
      const r = db.prepare('SELECT settings FROM view_settings WHERE scope_id = ? AND view = ?').get(scopeId, view) as { settings: string } | undefined
      return r ? JSON.parse(r.settings) : null
    },
    setView: (scopeId: string, view: string, settings: unknown): void => {
      db.prepare(
        'INSERT INTO view_settings (scope_id, view, settings) VALUES (?, ?, ?) ON CONFLICT(scope_id, view) DO UPDATE SET settings = excluded.settings'
      ).run(scopeId, view, JSON.stringify(settings))
    }
  }
}

// ---------- Çöp kutusu ----------
const TRASH_TABLES = { space: 'spaces', folder: 'folders', list: 'lists', task: 'tasks', doc: 'docs' } as const

export function createTrashRepo(ctx: Ctx) {
  const { db } = ctx
  return {
    /** Doğrudan silinmiş öğeler (silinmiş üst öğenin altında kalanlar ayrıca listelenmez) */
    list: (): TrashItem[] =>
      db
        .prepare(
          `SELECT 'space' AS type, id, name, deleted_at AS deletedAt FROM spaces WHERE deleted_at IS NOT NULL
           UNION ALL SELECT 'folder', id, name, deleted_at FROM folders WHERE deleted_at IS NOT NULL
           UNION ALL SELECT 'list', id, name, deleted_at FROM lists WHERE deleted_at IS NOT NULL
           UNION ALL SELECT 'task', id, title, deleted_at FROM tasks
             WHERE deleted_at IS NOT NULL AND (deleted_by IS NULL OR deleted_by = id)
           UNION ALL SELECT 'doc', id, title, deleted_at FROM docs WHERE deleted_at IS NOT NULL
           ORDER BY deletedAt DESC`
        )
        .all() as TrashItem[],
    /** Görev dışı öğeleri geri alır (görevler için tasks.restore kullanılır) */
    restore: (type: Exclude<TrashItem['type'], 'task'>, id: string): void =>
      ctx.tx(() => {
        const r = db.prepare(`UPDATE ${TRASH_TABLES[type]} SET deleted_at = NULL WHERE id = ?`).run(id)
        if (!r.changes) throw new NotFoundError('Öğe', id)
        ctx.log({ entityType: type, entityId: id, action: 'restored' })
      }),
    /** Kalıcı olarak siler */
    purge: (type: TrashItem['type'], id: string): void =>
      ctx.tx(() => {
        const r = db.prepare(`DELETE FROM ${TRASH_TABLES[type]} WHERE id = ? AND deleted_at IS NOT NULL`).run(id)
        if (!r.changes) throw new NotFoundError('Çöp kutusundaki öğe', id)
      }),
    empty: (): void =>
      ctx.tx(() => {
        for (const table of ['docs', 'tasks', 'lists', 'folders', 'spaces']) db.prepare(`DELETE FROM ${table} WHERE deleted_at IS NOT NULL`).run()
      })
  }
}

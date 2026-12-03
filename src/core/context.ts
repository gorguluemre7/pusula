import type { DB } from './db/connection'
import type { Source } from './schemas'
import { nowIso } from './util'

/** Tüm depoların paylaştığı bağlam: bağlantı + değişikliği yapan kaynak (uygulama / MCP / CLI). */
export interface Ctx {
  db: DB
  source: Source
  /** Yerel "ben" kullanıcısının kimliği (yoksa null) */
  meId(): string | null
  /** Fonksiyonu tek transaction içinde çalıştırır (iç içe çağrılar savepoint olur) */
  tx<T>(fn: () => T): T
  log(entry: ActivityInput): void
  /** En dıştaki transaction başarıyla bitince görev olaylarını alır */
  onTaskEvents(fn: (events: TaskEvent[]) => void): void
  /** fn içindeki değişiklikleri başka kaynak adına kaydeder (ör. otomasyon) */
  withSource<T>(src: Source, fn: () => T): T
}

export interface ActivityInput {
  taskId?: string | null
  entityType: 'workspace' | 'space' | 'folder' | 'list' | 'status' | 'task' | 'comment' | 'checklist' | 'tag' | 'user' | 'time' | 'doc' | 'agent' | 'field' | 'attachment' | 'reminder'
  entityId: string
  action: string
  field?: string
  oldValue?: unknown
  newValue?: unknown
}

const str = (v: unknown): string | null =>
  v === undefined || v === null ? null : typeof v === 'string' ? v : JSON.stringify(v)

/** Bir görevde olan değişiklik; otomasyon motoru transaction tamamlanınca bunları işler */
export interface TaskEvent {
  taskId: string
  action: string
  field?: string
  oldValue?: unknown
  newValue?: unknown
  source: Source
}

export function createCtx(db: DB, source: Source): Ctx {
  const meStmt = db.prepare('SELECT id FROM users WHERE is_me = 1 AND deleted_at IS NULL LIMIT 1')
  const logStmt = db.prepare(
    `INSERT INTO activity (task_id, entity_type, entity_id, action, field, old_value, new_value, user_id, source, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  )
  let depth = 0
  let pending: TaskEvent[] = []
  const listeners: ((events: TaskEvent[]) => void)[] = []
  const flush = () => {
    if (depth > 0 || !pending.length) return
    const events = pending
    pending = []
    for (const l of listeners) l(events)
  }
  const ctx: Ctx = {
    db,
    source,
    meId: () => (meStmt.get() as { id: string } | undefined)?.id ?? null,
    tx: <T>(fn: () => T): T => {
      depth++
      let ok = false
      try {
        const r = db.transaction(fn)()
        ok = true
        return r
      } finally {
        depth--
        if (depth === 0) {
          if (ok) flush()
          else pending = []
        }
      }
    },
    log: (e) => {
      logStmt.run(
        e.taskId ?? null,
        e.entityType,
        e.entityId,
        e.action,
        e.field ?? null,
        str(e.oldValue),
        str(e.newValue),
        ctx.meId(),
        ctx.source,
        nowIso()
      )
      if (e.taskId && (e.entityType === 'task' || e.entityType === 'comment'))
        pending.push({
          taskId: e.taskId,
          action: e.entityType === 'comment' ? `comment_${e.action}` : e.action,
          field: e.field,
          oldValue: e.oldValue,
          newValue: e.newValue,
          source: ctx.source
        })
      if (depth === 0) queueMicrotask(flush)
    },
    onTaskEvents: (fn) => {
      listeners.push(fn)
    },
    withSource: (src, fn) => {
      const prev = ctx.source
      ctx.source = src
      try {
        return fn()
      } finally {
        ctx.source = prev
      }
    }
  }
  return ctx
}

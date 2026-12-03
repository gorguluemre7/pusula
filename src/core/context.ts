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

export function createCtx(db: DB, source: Source): Ctx {
  const meStmt = db.prepare('SELECT id FROM users WHERE is_me = 1 AND deleted_at IS NULL LIMIT 1')
  const logStmt = db.prepare(
    `INSERT INTO activity (task_id, entity_type, entity_id, action, field, old_value, new_value, user_id, source, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  )
  const ctx: Ctx = {
    db,
    source,
    meId: () => (meStmt.get() as { id: string } | undefined)?.id ?? null,
    tx: <T>(fn: () => T): T => db.transaction(fn)(),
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
        source,
        nowIso()
      )
    }
  }
  return ctx
}

import type { Ctx } from '../context'
import { newId, nowIso, ValidationError } from '../util'

export const EXPORT_FORMAT = 'pusula-export'

/** Dışa aktarılmayan / içe alınmayan tablolar */
const SKIP = new Set(['settings', 'agent_runs', 'attachments'])
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi

export interface ExportFile {
  format: typeof EXPORT_FORMAT
  schemaVersion: number
  exportedAt: string
  app: string
  tables: Record<string, Record<string, unknown>[]>
}

export interface TransferResult {
  workspaces: number
  lists: number
  tasks: number
  docs: number
}

export function createTransferRepo(ctx: Ctx) {
  const { db } = ctx
  const tableNames = (): string[] =>
    (db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '%_fts%' ORDER BY rowid").all() as { name: string }[])
      .map((r) => r.name)
      .filter((n) => !SKIP.has(n))
  const columns = (t: string): string[] => (db.prepare(`PRAGMA table_info(${t})`).all() as { name: string }[]).map((c) => c.name)

  return {
    /** Tüm veriyi (ekler ve ajan geçmişi hariç) JSON nesnesi olarak döndürür */
    exportData: (): ExportFile => ({
      format: EXPORT_FORMAT,
      schemaVersion: db.pragma('user_version', { simple: true }) as number,
      exportedAt: nowIso(),
      app: 'PUSULA',
      tables: Object.fromEntries(tableNames().map((t) => [t, db.prepare(`SELECT * FROM ${t}`).all() as Record<string, unknown>[]]))
    }),

    /**
     * Dışa aktarılmış veriyi mevcut verinin YANINA ekler:
     * tüm kimlikler yenilenir, görev/belge numaraları kaydırılır, kişiler ada göre eşleşir.
     */
    importData: (file: ExportFile): TransferResult =>
      ctx.tx(() => {
        if (!file || file.format !== EXPORT_FORMAT || typeof file.tables !== 'object') throw new ValidationError('Bu bir PUSULA dışa aktarma dosyası değil')
        const current = db.pragma('user_version', { simple: true }) as number
        if (file.schemaVersion > current) throw new ValidationError('Dosya daha yeni bir PUSULA sürümünden; önce uygulamayı güncelleyin')
        db.pragma('defer_foreign_keys = ON')
        const T = file.tables

        // Kimlik eşlemesi: kişiler ada göre mevcutlarla eşleşir, diğer her şey yeni kimlik alır
        const map = new Map<string, string>()
        const existingUsers = db.prepare('SELECT id, name, is_me AS isMe FROM users WHERE deleted_at IS NULL').all() as { id: string; name: string; isMe: number }[]
        const skipUsers = new Set<string>()
        for (const u of (T.users ?? []) as { id: string; name: string; is_me?: number }[]) {
          const hit = u.is_me ? existingUsers.find((e) => e.isMe) : existingUsers.find((e) => e.name.toLocaleLowerCase('tr') === String(u.name).toLocaleLowerCase('tr'))
          if (hit) {
            map.set(u.id.toLowerCase(), hit.id)
            skipUsers.add(u.id)
          }
        }
        for (const rows of Object.values(T)) for (const r of rows) if (typeof r.id === 'string' && !map.has(r.id.toLowerCase())) map.set(r.id.toLowerCase(), newId())
        const remap = (v: unknown): unknown => (typeof v === 'string' ? v.replace(UUID, (m) => map.get(m.toLowerCase()) ?? m) : v)

        const maxTask = (db.prepare('SELECT COALESCE(MAX(num), 0) AS n FROM tasks').get() as { n: number }).n
        const maxDoc = (db.prepare('SELECT COALESCE(MAX(num), 0) AS n FROM docs').get() as { n: number }).n
        const result: TransferResult = { workspaces: 0, lists: 0, tasks: 0, docs: 0 }

        for (const t of tableNames()) {
          const rows = T[t]
          if (!rows?.length) continue
          const cols = columns(t)
          for (const row of rows) {
            if (t === 'users' && skipUsers.has(row.id as string)) continue
            const r: Record<string, unknown> = {}
            for (const c of cols) if (c in row) r[c] = remap(row[c])
            if (t === 'users') r.is_me = 0
            if (t === 'tasks') r.num = Number(row.num) + maxTask
            if (t === 'docs') r.num = Number(row.num) + maxDoc
            if (t === 'workspaces') r.name = `${row.name} (içe aktarıldı)`
            const keys = Object.keys(r)
            db.prepare(`INSERT OR IGNORE INTO ${t} (${keys.join(', ')}) VALUES (${keys.map(() => '?').join(', ')})`).run(...keys.map((k) => r[k]))
          }
          if (t === 'workspaces') result.workspaces = rows.length
          if (t === 'lists') result.lists = rows.filter((r) => !r.deleted_at).length
          if (t === 'tasks') result.tasks = rows.filter((r) => !r.deleted_at).length
          if (t === 'docs') result.docs = rows.filter((r) => !r.deleted_at).length
        }
        ctx.log({ entityType: 'workspace', entityId: 'import', action: 'imported', newValue: result })
        return result
      })
  }
}

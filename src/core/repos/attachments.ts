import { copyFileSync, existsSync, mkdirSync, rmSync, statSync } from 'node:fs'
import { basename, extname, join } from 'node:path'
import type { Ctx } from '../context'
import { attachmentsDir } from '../paths'
import { NotFoundError, newId, nowIso } from '../util'
import { createTaskRepo } from './tasks'

export interface Attachment {
  id: string
  taskId: string
  fileName: string
  mime: string | null
  size: number
  createdAt: string
  /** Diskteki tam yol */
  path: string
}

const MIME: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.pdf': 'application/pdf',
  '.txt': 'text/plain',
  '.md': 'text/markdown',
  '.json': 'application/json',
  '.csv': 'text/csv',
  '.zip': 'application/zip',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
}

type Row = Omit<Attachment, 'path'> & { storedName: string }

/** Ekler veri klasörüne kopyalanır: <veri>/attachments/<görev kimliği>/<rastgele><uzantı> */
export function createAttachmentRepo(ctx: Ctx) {
  const { db } = ctx
  const tasks = createTaskRepo(ctx)
  const COLS = 'id, task_id AS taskId, file_name AS fileName, stored_name AS storedName, mime, size, created_at AS createdAt'
  const withPath = ({ storedName, ...r }: Row): Attachment => ({ ...r, path: join(attachmentsDir(), r.taskId, storedName) })
  const get = (id: string): Attachment => {
    const r = db.prepare(`SELECT ${COLS} FROM attachments WHERE id = ?`).get(id) as Row | undefined
    if (!r) throw new NotFoundError('Ek', id)
    return withPath(r)
  }
  return {
    get,
    list: (taskRef: string | number): Attachment[] =>
      (db.prepare(`SELECT ${COLS} FROM attachments WHERE task_id = ? ORDER BY created_at`).all(tasks.resolveRef(taskRef)) as Row[]).map(withPath),
    add: (taskRef: string | number, sourcePath: string): Attachment =>
      ctx.tx(() => {
        const taskId = tasks.resolveRef(taskRef)
        if (!existsSync(sourcePath)) throw new NotFoundError('Dosya', sourcePath)
        const ext = extname(sourcePath).toLowerCase()
        const id = newId()
        const stored = `${id}${ext}`
        const dir = join(attachmentsDir(), taskId)
        mkdirSync(dir, { recursive: true })
        copyFileSync(sourcePath, join(dir, stored))
        db.prepare('INSERT INTO attachments (id, task_id, file_name, stored_name, mime, size, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)').run(
          id,
          taskId,
          basename(sourcePath),
          stored,
          MIME[ext] ?? null,
          statSync(sourcePath).size,
          nowIso()
        )
        ctx.log({ taskId, entityType: 'attachment', entityId: id, action: 'created', newValue: basename(sourcePath) })
        return get(id)
      }),
    remove: (id: string): void =>
      ctx.tx(() => {
        const a = get(id)
        db.prepare('DELETE FROM attachments WHERE id = ?').run(id)
        rmSync(a.path, { force: true })
        ctx.log({ taskId: a.taskId, entityType: 'attachment', entityId: id, action: 'deleted', oldValue: a.fileName })
      })
  }
}

import { existsSync, mkdirSync, readdirSync, statSync, unlinkSync } from 'node:fs'
import { join } from 'node:path'
import type { DB } from './db/connection'
import { backupsDir } from './paths'
import { localToday } from './recurrence'

export interface BackupInfo {
  file: string
  name: string
  size: number
  createdAt: string
}

const PATTERN = /^pusula-(\d{4}-\d{2}-\d{2})(?:-(\d{6}))?\.db$/

/** Yedekleri listeler (yeniden eskiye) */
export function listBackups(dir = backupsDir()): BackupInfo[] {
  if (!existsSync(dir)) return []
  return readdirSync(dir)
    .filter((n) => PATTERN.test(n))
    .map((name) => {
      const file = join(dir, name)
      const st = statSync(file)
      return { file, name, size: st.size, createdAt: st.mtime.toISOString() }
    })
    .sort((a, b) => b.name.localeCompare(a.name))
}

/** Tutarlı anlık yedek (SQLite online backup API). manual=true ise saat damgalı ayrı dosya. */
export async function backupNow(db: DB, opts: { dir?: string; manual?: boolean; keep?: number } = {}): Promise<BackupInfo> {
  const dir = opts.dir ?? backupsDir()
  mkdirSync(dir, { recursive: true })
  const d = new Date()
  const pad = (n: number) => String(n).padStart(2, '0')
  const stamp = opts.manual ? `-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}` : ''
  const name = `pusula-${localToday()}${stamp}.db`
  const file = join(dir, name)
  await db.backup(file)
  pruneBackups(dir, opts.keep ?? 7)
  const st = statSync(file)
  return { file, name, size: st.size, createdAt: st.mtime.toISOString() }
}

/** Günlük otomatik yedeklerden en yeni `keep` gün tutulur; elle alınanlar ayrıca en fazla 10 adet */
export function pruneBackups(dir = backupsDir(), keep = 7): void {
  const all = listBackups(dir)
  const daily = all.filter((b) => !PATTERN.exec(b.name)![2])
  const manual = all.filter((b) => PATTERN.exec(b.name)![2])
  for (const b of [...daily.slice(keep), ...manual.slice(10)]) {
    try {
      unlinkSync(b.file)
    } catch {
      /* kullanımda olabilir */
    }
  }
}

/** Bugünün otomatik yedeği yoksa alır */
export async function ensureDailyBackup(db: DB, dir = backupsDir()): Promise<BackupInfo | null> {
  const name = `pusula-${localToday()}.db`
  if (existsSync(join(dir, name))) return null
  return backupNow(db, { dir })
}

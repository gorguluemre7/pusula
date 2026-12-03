import { homedir } from 'node:os'
import { join } from 'node:path'

/** Veri klasörü: PUSULA_DATA ortam değişkeni veya %APPDATA%\PUSULA */
export function dataDir(): string {
  if (process.env.PUSULA_DATA) return process.env.PUSULA_DATA
  const base = process.env.APPDATA ?? join(homedir(), 'AppData', 'Roaming')
  return join(base, 'PUSULA')
}

export const dbPath = (): string => process.env.PUSULA_DB ?? join(dataDir(), 'data.db')
export const attachmentsDir = (): string => join(dataDir(), 'attachments')
export const backupsDir = (): string => join(dataDir(), 'backups')

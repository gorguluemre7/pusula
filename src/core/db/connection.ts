import Database from 'better-sqlite3'
import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { migrate } from './migrate'

export type DB = Database.Database

/**
 * Veritabanını açar, ayarları uygular ve migration'ları çalıştırır.
 * WAL modu sayesinde uygulama, MCP sunucusu ve CLI aynı dosyayı aynı anda kullanabilir.
 */
export function openDatabase(file: string): DB {
  if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true })
  const db = new Database(file)
  db.pragma('journal_mode = WAL')
  db.pragma('synchronous = NORMAL')
  db.pragma('foreign_keys = ON')
  db.pragma('busy_timeout = 5000')
  try {
    migrate(db)
  } catch (e) {
    db.close()
    throw e
  }
  return db
}

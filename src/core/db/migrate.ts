import type { Database } from 'better-sqlite3'
import { migrations } from './migrations'

/** Şema sürümü PRAGMA user_version'da tutulur. Her migration kendi transaction'ında çalışır. */
export function migrate(db: Database): number {
  const current = db.pragma('user_version', { simple: true }) as number
  if (current > migrations.length) {
    throw new Error(
      `Veritabanı şema sürümü (${current}) bu uygulamanın desteklediğinden (${migrations.length}) yeni. Uygulamayı güncelleyin.`
    )
  }
  for (let v = current; v < migrations.length; v++) {
    db.transaction(() => {
      db.exec(migrations[v])
      db.pragma(`user_version = ${v + 1}`)
    })()
  }
  return migrations.length
}

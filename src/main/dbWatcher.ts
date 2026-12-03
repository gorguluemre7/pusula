import type { BrowserWindow } from 'electron'
import type { DB } from '../core'

/**
 * PRAGMA data_version yalnız BAŞKA bağlantıların (MCP, CLI) yaptığı değişikliklerde artar.
 * Değişiklik görülünce renderer'a 'db:changed' gönderilir ve ekran yenilenir.
 */
export function watchExternalChanges(db: DB, getWindow: () => BrowserWindow | null, intervalMs = 1500): () => void {
  let last = db.pragma('data_version', { simple: true })
  const timer = setInterval(() => {
    try {
      const v = db.pragma('data_version', { simple: true })
      if (v !== last) {
        last = v
        getWindow()?.webContents.send('db:changed')
      }
    } catch {
      // veritabanı kilitliyse bir sonraki turda tekrar dene
    }
  }, intervalMs)
  return () => clearInterval(timer)
}

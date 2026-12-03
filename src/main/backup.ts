import type { DB } from '../core/db/connection'
import { ensureDailyBackup } from '../core/backup'

/** Açılışta ve saatte bir: bugünün yedeği yoksa al (7 gün saklanır) */
export function startBackups(db: DB): () => void {
  const run = () => ensureDailyBackup(db).catch((e) => console.error('[yedek]', e))
  const first = setTimeout(run, 10_000)
  const timer = setInterval(run, 60 * 60 * 1000)
  return () => {
    clearTimeout(first)
    clearInterval(timer)
  }
}

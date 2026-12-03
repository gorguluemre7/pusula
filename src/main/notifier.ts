import { Notification } from 'electron'
import type { Core } from '../core'
import { localNow, localToday, shiftByDays } from '../core/recurrence'

export type AppCommand =
  | { type: 'openTask'; id: string }
  | { type: 'navigate'; route: { kind: string; [k: string]: unknown } }
  | { type: 'quickAdd' }
  | { type: 'palette' }

export const SETTINGS_DEFAULTS = {
  'app.closeToTray': true,
  'notify.reminders': true,
  'notify.morning': true,
  'notify.morningTime': '09:00',
  'notify.agent': true
} as const

/**
 * Arka plan bildirimleri (pencere kapalıyken de çalışır):
 * - zamanı gelen hatırlatıcılar
 * - günlük sabah özeti (bugün + geciken)
 * - Claude Code ajanının bitirdiği / takıldığı işler
 */
export function startNotifier(core: Core, command: (c: AppCommand) => void, intervalMs = 20_000): () => void {
  const setting = <K extends keyof typeof SETTINGS_DEFAULTS>(k: K) => core.settings.get(k, SETTINGS_DEFAULTS[k]) as (typeof SETTINGS_DEFAULTS)[K]
  const seenRuns = new Set(core.agent.recent(50).filter((r) => r.status !== 'running').map((r) => r.id))

  const show = (title: string, body: string, onClick: () => void) => {
    if (!Notification.isSupported()) return
    const n = new Notification({ title, body, silent: false })
    n.on('click', onClick)
    n.show()
  }

  const tick = () => {
    try {
      // Hatırlatıcılar
      for (const r of core.reminders.due(localNow())) {
        core.reminders.markFired(r.id)
        if (!setting('notify.reminders')) continue
        try {
          const t = core.tasks.get(r.taskId)
          const due = t.dueDate ? ` · Bitiş: ${t.dueDate.replace('T', ' ')}` : ''
          show(`⏰ ${t.title}`, `#${t.num} hatırlatma${due}`, () => command({ type: 'openTask', id: t.id }))
        } catch {
          /* görev silinmiş olabilir */
        }
      }

      // Sabah özeti
      const now = localNow()
      const today = localToday()
      if (setting('notify.morning') && now.slice(11, 16) >= setting('notify.morningTime') && core.settings.get('notify.lastMorning') !== today) {
        core.settings.set('notify.lastMorning', today)
        const me = core.users.me()
        const mine = me ? { assigneeIds: [me.id] } : {}
        const overdue = core.tasks.count({ ...mine, parentId: 'all', dueTo: shiftByDays(today, -1) })
        const dueToday = core.tasks.count({ ...mine, parentId: 'all', dueFrom: today, dueTo: today })
        const queue = core.agent.queue({ limit: 500 }).length
        if (overdue + dueToday + queue > 0) {
          const parts = [dueToday && `${dueToday} görev bugün`, overdue && `${overdue} geciken`, queue && `${queue} iş Claude Code kuyruğunda`].filter(Boolean)
          show('Günaydın! PUSULA günlük özet', parts.join(' · '), () => command({ type: 'navigate', route: { kind: 'home' } }))
        }
      }

      // Ajan sonuçları
      for (const r of core.agent.recent(20)) {
        if (r.status === 'running' || seenRuns.has(r.id)) continue
        seenRuns.add(r.id)
        if (!setting('notify.agent')) continue
        const head = r.status === 'succeeded' ? '✅ Claude Code bitirdi' : r.status === 'failed' ? '⚠️ Claude Code takıldı' : '⏹ Ajan işi durduruldu'
        show(`${head}: #${r.taskNum}`, `${r.taskTitle}${r.summary ? `\n${r.summary.slice(0, 140)}` : ''}`, () => command({ type: 'openTask', id: r.taskId }))
      }
    } catch (e) {
      console.error('[notifier]', e)
    }
  }

  const timer = setInterval(tick, intervalMs)
  setTimeout(tick, 3000)
  return () => clearInterval(timer)
}

import type { Ctx } from '../context'
import { localDate, parse } from '../schemas'
import { localNow } from '../recurrence'
import { NotFoundError, newId, nowIso } from '../util'
import { createTaskRepo } from './tasks'

export interface Reminder {
  id: string
  taskId: string
  taskNum: number
  taskTitle: string
  /** Yerel saat: YYYY-MM-DDTHH:mm */
  remindAt: string
  firedAt: string | null
}

const COLS = 'r.id, r.task_id AS taskId, t.num AS taskNum, t.title AS taskTitle, r.remind_at AS remindAt, r.fired_at AS firedAt'

export function createReminderRepo(ctx: Ctx) {
  const { db } = ctx
  const tasks = createTaskRepo(ctx)
  const get = (id: string): Reminder => {
    const r = db.prepare(`SELECT ${COLS} FROM reminders r JOIN tasks t ON t.id = r.task_id WHERE r.id = ?`).get(id) as Reminder | undefined
    if (!r) throw new NotFoundError('Hatırlatıcı', id)
    return r
  }
  return {
    list: (taskRef: string | number): Reminder[] =>
      db.prepare(`SELECT ${COLS} FROM reminders r JOIN tasks t ON t.id = r.task_id WHERE r.task_id = ? ORDER BY r.remind_at`).all(tasks.resolveRef(taskRef)) as Reminder[],
    add: (taskRef: string | number, remindAt: string): Reminder =>
      ctx.tx(() => {
        const taskId = tasks.resolveRef(taskRef)
        let at = parse(localDate, remindAt)
        if (at.length === 10) at += 'T09:00'
        const id = newId()
        db.prepare('INSERT INTO reminders (id, task_id, remind_at, created_at) VALUES (?, ?, ?, ?)').run(id, taskId, at, nowIso())
        ctx.log({ taskId, entityType: 'reminder', entityId: id, action: 'created', newValue: at })
        return get(id)
      }),
    remove: (id: string): void => {
      get(id)
      db.prepare('DELETE FROM reminders WHERE id = ?').run(id)
    },
    /** Zamanı gelmiş, henüz gösterilmemiş hatırlatıcılar (silinmiş/tamamlanmış görevler hariç) */
    due: (now: string = localNow()): Reminder[] =>
      db
        .prepare(
          `SELECT ${COLS} FROM reminders r JOIN tasks t ON t.id = r.task_id JOIN statuses s ON s.id = t.status_id
           WHERE r.fired_at IS NULL AND r.remind_at <= ? AND t.deleted_at IS NULL AND s.type <> 'done' ORDER BY r.remind_at`
        )
        .all(now) as Reminder[],
    markFired: (id: string): void => {
      db.prepare('UPDATE reminders SET fired_at = ? WHERE id = ?').run(nowIso(), id)
    },
    /** Hatırlatmayı ertele (dakika) */
    snooze: (id: string, minutes: number): Reminder => {
      const d = new Date(Date.now() + minutes * 60000)
      const pad = (n: number) => String(n).padStart(2, '0')
      const at = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
      db.prepare('UPDATE reminders SET remind_at = ?, fired_at = NULL WHERE id = ?').run(at, id)
      return get(id)
    }
  }
}

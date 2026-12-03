import { z } from 'zod'
import type { Ctx } from '../context'
import { parse, localDate } from '../schemas'
import { parseLocal } from '../recurrence'
import { NotFoundError, ValidationError, newId, nowIso } from '../util'
import { createTaskRepo } from './tasks'

export interface TimeEntry {
  id: string
  taskId: string
  taskNum: number
  taskTitle: string
  userId: string | null
  startedAt: string
  endedAt: string | null
  /** Bitmiş kayıtta süre; çalışan zamanlayıcıda şu ana kadar geçen süre */
  durationSec: number
  note: string
  source: string
}

export const TimeLog = z.object({
  minutes: z.number().positive('Süre 0’dan büyük olmalı').max(24 * 60 * 7),
  /** Kaydın günü (YYYY-MM-DD); verilmezse şimdi biten kayıt */
  date: localDate.optional(),
  note: z.string().max(1000).optional()
})

const COLS = `e.id, e.task_id AS taskId, t.num AS taskNum, t.title AS taskTitle, e.user_id AS userId, e.started_at AS startedAt,
  e.ended_at AS endedAt,
  COALESCE(e.duration_sec, CAST((julianday('now') - julianday(e.started_at)) * 86400 AS INTEGER)) AS durationSec,
  e.note, e.source`

export function createTimeRepo(ctx: Ctx) {
  const { db } = ctx
  const tasks = createTaskRepo(ctx)
  const get = (id: string): TimeEntry => {
    const e = db.prepare(`SELECT ${COLS} FROM time_entries e JOIN tasks t ON t.id = e.task_id WHERE e.id = ?`).get(id) as TimeEntry | undefined
    if (!e) throw new NotFoundError('Zaman kaydı', id)
    return e
  }
  const runningRow = () =>
    db.prepare(`SELECT ${COLS} FROM time_entries e JOIN tasks t ON t.id = e.task_id WHERE e.ended_at IS NULL AND e.user_id IS ? LIMIT 1`).get(ctx.meId()) as
      | TimeEntry
      | undefined

  const stop = (note?: string): TimeEntry | null =>
    ctx.tx(() => {
      const r = runningRow()
      if (!r) return null
      const end = new Date()
      const dur = Math.max(1, Math.round((end.getTime() - new Date(r.startedAt).getTime()) / 1000))
      db.prepare('UPDATE time_entries SET ended_at = ?, duration_sec = ?, note = CASE WHEN ? IS NULL THEN note ELSE ? END WHERE id = ?').run(end.toISOString(), dur, note ?? null, note ?? null, r.id)
      ctx.log({ taskId: r.taskId, entityType: 'time', entityId: r.id, action: 'time_logged', newValue: dur })
      return get(r.id)
    })

  return {
    get,
    running: (): TimeEntry | null => runningRow() ?? null,
    /** Zamanlayıcıyı başlatır; çalışan başka zamanlayıcı varsa önce durdurur */
    start: (taskRef: string | number, note?: string): TimeEntry =>
      ctx.tx(() => {
        const taskId = tasks.resolveRef(taskRef)
        stop()
        const id = newId()
        const now = nowIso()
        db.prepare('INSERT INTO time_entries (id, task_id, user_id, started_at, note, source, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)').run(id, taskId, ctx.meId(), now, note ?? '', ctx.source, now)
        return get(id)
      }),
    stop,
    /** Elle süre kaydı */
    log: (taskRef: string | number, input: z.input<typeof TimeLog>): TimeEntry =>
      ctx.tx(() => {
        const taskId = tasks.resolveRef(taskRef)
        const d = parse(TimeLog, input)
        const sec = Math.round(d.minutes * 60)
        const end = d.date ? new Date(parseLocal(`${d.date}T09:00`).getTime() + sec * 1000) : new Date()
        const start = new Date(end.getTime() - sec * 1000)
        const id = newId()
        db.prepare('INSERT INTO time_entries (id, task_id, user_id, started_at, ended_at, duration_sec, note, source, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)').run(
          id,
          taskId,
          ctx.meId(),
          start.toISOString(),
          end.toISOString(),
          sec,
          d.note ?? '',
          ctx.source,
          nowIso()
        )
        ctx.log({ taskId, entityType: 'time', entityId: id, action: 'time_logged', newValue: sec })
        return get(id)
      }),
    list: (taskRef: string | number): TimeEntry[] =>
      db.prepare(`SELECT ${COLS} FROM time_entries e JOIN tasks t ON t.id = e.task_id WHERE e.task_id = ? ORDER BY e.started_at DESC`).all(tasks.resolveRef(taskRef)) as TimeEntry[],
    update: (id: string, input: { minutes?: number; note?: string }): TimeEntry =>
      ctx.tx(() => {
        const e = get(id)
        if (input.minutes !== undefined) {
          if (!e.endedAt) throw new ValidationError('Çalışan zamanlayıcının süresi değiştirilemez')
          if (input.minutes <= 0) throw new ValidationError('Süre 0’dan büyük olmalı')
          const sec = Math.round(input.minutes * 60)
          db.prepare('UPDATE time_entries SET duration_sec = ?, started_at = ? WHERE id = ?').run(sec, new Date(new Date(e.endedAt).getTime() - sec * 1000).toISOString(), id)
        }
        if (input.note !== undefined) db.prepare('UPDATE time_entries SET note = ? WHERE id = ?').run(input.note, id)
        return get(id)
      }),
    remove: (id: string): void => {
      get(id)
      db.prepare('DELETE FROM time_entries WHERE id = ?').run(id)
    },
    /** Tarih aralığındaki kayıtlar (rapor için); from/to: YYYY-MM-DD yerel */
    report: (from: string, to: string): TimeEntry[] => {
      const a = parseLocal(from).toISOString()
      const b = new Date(parseLocal(to).getTime() + 86400000).toISOString()
      return db.prepare(`SELECT ${COLS} FROM time_entries e JOIN tasks t ON t.id = e.task_id WHERE e.started_at >= ? AND e.started_at < ? ORDER BY e.started_at`).all(a, b) as TimeEntry[]
    }
  }
}

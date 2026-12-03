import type { Ctx } from '../context'
import { localToday, shiftByDays } from '../recurrence'
import type { DependencyEdge, ListProgress, Overview, OverviewCount, StatusDuration } from '../types'
import { NotFoundError, jsonList } from '../util'

const PRIORITY_META: Record<string, { label: string; color: string }> = {
  '1': { label: 'Acil', color: '#ef4444' },
  '2': { label: 'Yüksek', color: '#f59e0b' },
  '3': { label: 'Normal', color: '#3b82f6' },
  '4': { label: 'Düşük', color: '#94a3b8' },
  none: { label: 'Önceliksiz', color: '#cbd5e1' }
}

const SPENT = `(SELECT COALESCE(SUM(COALESCE(te.duration_sec, CAST((julianday('now') - julianday(te.started_at)) * 86400 AS INTEGER))), 0)
  FROM time_entries te WHERE te.task_id = t.id)`

export function createReportRepo(ctx: Ctx) {
  const { db } = ctx

  /** Kapsamdaki (liste kimlikleri) görevlerin özet istatistikleri — "Genel bakış" görünümü ve MCP için */
  const overview = (listIds: string[]): Overview => {
    const ids = jsonList(listIds)
    const today = localToday()
    const weekEnd = shiftByDays(today, 6)
    const base = `FROM tasks t JOIN statuses s ON s.id = t.status_id
      WHERE t.deleted_at IS NULL AND t.list_id IN (SELECT value FROM json_each(?))`
    const tot = db
      .prepare(
        `SELECT COUNT(*) AS total,
           SUM(s.type = 'done') AS done,
           SUM(s.type <> 'done' AND t.due_date IS NOT NULL AND substr(t.due_date, 1, 10) < ?) AS overdue,
           SUM(s.type <> 'done' AND substr(t.due_date, 1, 10) = ?) AS dueToday,
           SUM(s.type <> 'done' AND substr(t.due_date, 1, 10) BETWEEN ? AND ?) AS dueThisWeek,
           SUM(s.type <> 'done' AND NOT EXISTS (SELECT 1 FROM task_assignees a WHERE a.task_id = t.id)) AS unassigned,
           COALESCE(SUM(t.estimate_min), 0) AS estimateMin,
           COALESCE(SUM(${SPENT}), 0) AS spentSec
         ${base}`
      )
      .get(today, today, today, weekEnd, ids) as Record<string, number | null>
    const n = (k: string) => Number(tot[k] ?? 0)

    const byStatus = (
      db
        .prepare(
          `SELECT lower(s.name) AS key, s.name AS label, s.color AS color, COUNT(*) AS count,
             MIN(CASE s.type WHEN 'open' THEN 0 WHEN 'active' THEN 1 WHEN 'review' THEN 2 ELSE 3 END) AS ord, MIN(s.position) AS pos
           ${base} GROUP BY lower(s.name) ORDER BY ord, pos`
        )
        .all(ids) as (OverviewCount & { ord: number })[]
    ).map(({ key, label, color, count }) => ({ key, label, color, count }))

    const byPriority = (
      db.prepare(`SELECT COALESCE(CAST(t.priority AS TEXT), 'none') AS key, COUNT(*) AS count ${base} AND s.type <> 'done' GROUP BY key ORDER BY key`).all(ids) as {
        key: string
        count: number
      }[]
    ).map((r) => ({ ...r, ...PRIORITY_META[r.key] }))

    const byAssignee = db
      .prepare(
        `SELECT u.id AS key, u.name AS label, u.color AS color, COUNT(*) AS count,
           COALESCE(SUM(t.estimate_min), 0) AS estimateMin, COALESCE(SUM(${SPENT}), 0) AS spentSec
         FROM tasks t JOIN statuses s ON s.id = t.status_id
           JOIN task_assignees a ON a.task_id = t.id JOIN users u ON u.id = a.user_id
         WHERE t.deleted_at IS NULL AND s.type <> 'done' AND t.list_id IN (SELECT value FROM json_each(?))
         GROUP BY u.id ORDER BY count DESC`
      )
      .all(ids) as Overview['byAssignee']

    const lists = db
      .prepare(
        `SELECT l.id, l.name, l.color, l.start_date AS startDate, l.due_date AS dueDate,
           COUNT(t.id) AS total, COALESCE(SUM(s.type = 'done'), 0) AS done,
           COALESCE(SUM(s.type <> 'done' AND t.due_date IS NOT NULL AND substr(t.due_date, 1, 10) < ?), 0) AS overdue,
           COALESCE(SUM(t.estimate_min), 0) AS estimateMin,
           COALESCE(SUM(CASE WHEN t.id IS NULL THEN 0 ELSE ${SPENT} END), 0) AS spentSec
         FROM lists l
           LEFT JOIN tasks t ON t.list_id = l.id AND t.deleted_at IS NULL
           LEFT JOIN statuses s ON s.id = t.status_id
         WHERE l.id IN (SELECT value FROM json_each(?)) AND l.deleted_at IS NULL
         GROUP BY l.id ORDER BY l.start_date IS NULL, l.start_date, l.position`
      )
      .all(today, ids) as ListProgress[]

    const from = shiftByDays(today, -13)
    const created = new Map(
      (db.prepare(`SELECT date(t.created_at, 'localtime') AS d, COUNT(*) AS c ${base} AND date(t.created_at, 'localtime') >= ? GROUP BY d`).all(ids, from) as {
        d: string
        c: number
      }[]).map((r) => [r.d, r.c])
    )
    const completed = new Map(
      (db
        .prepare(`SELECT date(t.completed_at, 'localtime') AS d, COUNT(*) AS c ${base} AND t.completed_at IS NOT NULL AND date(t.completed_at, 'localtime') >= ? GROUP BY d`)
        .all(ids, from) as { d: string; c: number }[]).map((r) => [r.d, r.c])
    )
    const daily = Array.from({ length: 14 }, (_, i) => {
      const date = shiftByDays(from, i)
      return { date, created: created.get(date) ?? 0, completed: completed.get(date) ?? 0 }
    })

    const milestones = (
      db.prepare(`SELECT t.id, t.num, t.title, t.due_date AS dueDate, s.type = 'done' AS done ${base} AND t.task_type = 'milestone' ORDER BY t.due_date IS NULL, t.due_date`).all(ids) as {
        id: string
        num: number
        title: string
        dueDate: string | null
        done: number
      }[]
    ).map((m) => ({ ...m, done: !!m.done }))

    return {
      total: n('total'),
      done: n('done'),
      open: n('total') - n('done'),
      overdue: n('overdue'),
      dueToday: n('dueToday'),
      dueThisWeek: n('dueThisWeek'),
      unassigned: n('unassigned'),
      estimateMin: n('estimateMin'),
      spentSec: n('spentSec'),
      byStatus,
      byPriority,
      byAssignee,
      lists,
      daily,
      milestones
    }
  }

  /** Görevin her durumda ne kadar kaldığı (aktivite geçmişinden hesaplanır) */
  const timeInStatus = (taskId: string): StatusDuration[] => {
    const t = db
      .prepare('SELECT t.created_at AS createdAt, t.list_id AS listId, s.name AS status FROM tasks t JOIN statuses s ON s.id = t.status_id WHERE t.id = ?')
      .get(taskId) as { createdAt: string; listId: string; status: string } | undefined
    if (!t) throw new NotFoundError('Görev', taskId)
    const changes = db
      .prepare("SELECT old_value AS oldV, new_value AS newV, created_at AS at FROM activity WHERE task_id = ? AND field = 'status' AND action IN ('updated', 'moved') ORDER BY id")
      .all(taskId) as { oldV: string | null; newV: string | null; at: string }[]
    const colors = new Map(
      (db.prepare('SELECT name, color FROM statuses WHERE list_id = ?').all(t.listId) as { name: string; color: string }[]).map((s) => [s.name.toLocaleLowerCase('tr'), s.color])
    )
    const totals = new Map<string, number>()
    const order: string[] = []
    const add = (name: string, ms: number) => {
      if (!totals.has(name)) order.push(name)
      totals.set(name, (totals.get(name) ?? 0) + Math.max(0, ms))
    }
    let current = changes[0]?.oldV ?? t.status
    let since = Date.parse(t.createdAt)
    for (const c of changes) {
      const at = Date.parse(c.at)
      add(current, at - since)
      current = c.newV ?? current
      since = at
    }
    add(current, Date.now() - since)
    return order.map((name) => ({
      status: name,
      color: colors.get(name.toLocaleLowerCase('tr')) ?? null,
      seconds: Math.round((totals.get(name) ?? 0) / 1000),
      current: name === current
    }))
  }

  /** Kapsamdaki görevler arasındaki bağımlılıklar (Gantt okları için) */
  const dependencyEdges = (listIds: string[]): DependencyEdge[] =>
    db
      .prepare(
        `SELECT d.task_id AS taskId, d.depends_on_id AS dependsOnId FROM task_dependencies d
         JOIN tasks a ON a.id = d.task_id JOIN tasks b ON b.id = d.depends_on_id
         WHERE a.deleted_at IS NULL AND b.deleted_at IS NULL
           AND a.list_id IN (SELECT value FROM json_each(?)) AND b.list_id IN (SELECT value FROM json_each(?))`
      )
      .all(jsonList(listIds), jsonList(listIds)) as DependencyEdge[]

  return { overview, timeInStatus, dependencyEdges }
}

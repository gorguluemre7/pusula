import { z } from 'zod'
import type { Ctx } from '../context'
import { shiftByDays } from '../recurrence'
import { localDate, parse } from '../schemas'
import type { List } from '../types'
import { ValidationError } from '../util'
import { createListRepo, createStatusRepo } from './hierarchy'
import type { createTaskRepo } from './tasks'

export const SprintCreate = z
  .object({
    spaceId: z.string().min(1).optional(),
    folderId: z.string().min(1).nullable().optional(),
    /** Liste adı öneki: "Sprint" → "Sprint 1", "Sprint 2" … */
    prefix: z.string().trim().min(1).max(100).default('Sprint'),
    count: z.number().int().min(1).max(52),
    startDate: localDate,
    /** Bir sprintin gün sayısı (7 = haftalık) */
    lengthDays: z.number().int().min(1).max(120).default(7),
    /** Numaralandırmanın başlangıcı */
    startIndex: z.number().int().min(1).optional(),
    /** Durumları kopyalanacak liste */
    statusesFromListId: z.string().min(1).optional()
  })
  .refine((d) => d.spaceId || d.folderId, 'Alan veya klasör gerekli')
export type SprintCreateInput = z.input<typeof SprintCreate>

export function createSprintRepo(ctx: Ctx, deps: { tasks: ReturnType<typeof createTaskRepo> }) {
  const { db } = ctx
  const lists = createListRepo(ctx)
  const statuses = createStatusRepo(ctx)

  /** Aynı klasördeki (klasörsüzse Alan'daki) listeler, sprint sırasına göre */
  const siblings = (l: List): List[] =>
    lists
      .list({ spaceId: l.spaceId, folderId: l.folderId })
      .sort((a, b) => (a.startDate ?? '9999').localeCompare(b.startDate ?? '9999') || a.position - b.position)

  return {
    /** Ardışık tarihli sprint listeleri oluşturur (ClickUp Sprints gibi) */
    create: (input: SprintCreateInput): List[] =>
      ctx.tx(() => {
        const d = parse(SprintCreate, input)
        let spaceId = d.spaceId
        if (d.folderId) spaceId = (db.prepare('SELECT space_id AS s FROM folders WHERE id = ?').get(d.folderId) as { s: string } | undefined)?.s
        if (!spaceId) throw new ValidationError('Alan bulunamadı')
        const existing = lists.list({ spaceId, folderId: d.folderId ?? null }).filter((l) => l.name.startsWith(d.prefix + ' ')).length
        const first = d.startIndex ?? existing + 1
        const src = d.statusesFromListId ? statuses.list(d.statusesFromListId) : []
        const day0 = d.startDate.slice(0, 10)
        const out: List[] = []
        for (let i = 0; i < d.count; i++) {
          const start = shiftByDays(day0, i * d.lengthDays)
          out.push(
            lists.create({
              spaceId,
              folderId: d.folderId ?? null,
              name: `${d.prefix} ${first + i}`,
              startDate: start,
              dueDate: shiftByDays(start, d.lengthDays - 1),
              ...(src.length ? { statuses: src.map((s) => ({ name: s.name, color: s.color, type: s.type })) } : {})
            })
          )
        }
        return out
      }),

    /** Sıradaki sprint listesi (yoksa null) */
    next: (listId: string): List | null => {
      const l = lists.get(listId)
      const sib = siblings(l)
      const i = sib.findIndex((x) => x.id === listId)
      return i >= 0 && i < sib.length - 1 ? sib[i + 1] : null
    },

    /** Bitmemiş üst seviye görevleri sonraki (veya verilen) listeye taşır */
    rollover: (fromListId: string, toListId?: string): { moved: number; toListId: string } =>
      ctx.tx(() => {
        const from = lists.get(fromListId)
        let target = toListId
        if (!target) {
          const sib = siblings(from)
          const i = sib.findIndex((x) => x.id === fromListId)
          target = sib[i + 1]?.id
        }
        if (!target) throw new ValidationError('Sonraki sprint listesi yok; önce yeni bir sprint oluşturun')
        if (target === fromListId) throw new ValidationError('Hedef liste kaynakla aynı')
        const ids = (
          db
            .prepare(
              `SELECT t.id FROM tasks t JOIN statuses s ON s.id = t.status_id
               WHERE t.list_id = ? AND t.parent_id IS NULL AND t.deleted_at IS NULL AND s.type <> 'done' ORDER BY t.position`
            )
            .all(fromListId) as { id: string }[]
        ).map((r) => r.id)
        if (ids.length) deps.tasks.bulkMove(ids, { listId: target })
        return { moved: ids.length, toListId: target }
      })
  }
}

import { z } from 'zod'
import type { Ctx } from '../context'
import { localDate, parse } from '../schemas'
import type { CustomField, CustomFieldOption } from '../types'
import { NotFoundError, ValidationError, newId, nowIso } from '../util'
import { createTaskRepo } from './tasks'

const OPTION_COLORS = ['#3b82f6', '#22c55e', '#f59e0b', '#ef4444', '#a855f7', '#14b8a6', '#ec4899', '#64748b']
const FIELD_TYPES = ['text', 'number', 'date', 'dropdown', 'checkbox'] as const

const OptionInput = z.union([z.string().trim().min(1), z.object({ id: z.string().optional(), name: z.string().trim().min(1), color: z.string().optional() })])
export const FieldCreate = z.object({
  name: z.string().trim().min(1, 'Ad boş olamaz').max(100),
  type: z.enum(FIELD_TYPES),
  options: z.array(OptionInput).optional()
})
export const FieldUpdate = z.object({
  name: z.string().trim().min(1).max(100).optional(),
  options: z.array(OptionInput).optional(),
  position: z.number().optional()
})

type Row = Omit<CustomField, 'options'> & { options: string }
const map = (r: Row): CustomField => ({ ...r, options: JSON.parse(r.options) as CustomFieldOption[] })

export function createFieldRepo(ctx: Ctx) {
  const { db } = ctx
  const tasks = createTaskRepo(ctx)
  const get = (id: string): CustomField => {
    const r = db.prepare('SELECT id, list_id AS listId, name, type, options, position FROM custom_fields WHERE id = ?').get(id) as Row | undefined
    if (!r) throw new NotFoundError('Özel alan', id)
    return map(r)
  }
  const normOptions = (opts: z.output<typeof OptionInput>[] | undefined, prev: CustomFieldOption[] = []): CustomFieldOption[] =>
    (opts ?? []).map((o, i) => {
      const obj = typeof o === 'string' ? { name: o } : o
      const existing = prev.find((p) => p.id === obj.id) ?? prev.find((p) => p.name === obj.name)
      return { id: existing?.id ?? newId(), name: obj.name, color: obj.color ?? existing?.color ?? OPTION_COLORS[i % OPTION_COLORS.length] }
    })

  /** Değeri alan türüne göre doğrular ve normalleştirir */
  const coerce = (f: CustomField, value: unknown): unknown => {
    if (value === null || value === undefined || value === '') return null
    switch (f.type) {
      case 'text':
        return String(value)
      case 'number': {
        const n = typeof value === 'number' ? value : Number(String(value).replace(',', '.'))
        if (!Number.isFinite(n)) throw new ValidationError(`"${f.name}" için sayı gerekli`)
        return n
      }
      case 'date':
        return parse(localDate, value)
      case 'checkbox':
        return value === true || value === 'true' || value === 1 || value === '1'
      case 'dropdown': {
        const s = String(value)
        const o = f.options.find((x) => x.id === s) ?? f.options.find((x) => x.name.toLocaleLowerCase('tr') === s.toLocaleLowerCase('tr'))
        if (!o) throw new ValidationError(`"${f.name}" için geçersiz seçenek. Seçenekler: ${f.options.map((x) => x.name).join(', ')}`)
        return o.id
      }
    }
  }

  return {
    get,
    list: (listId: string): CustomField[] =>
      (db.prepare('SELECT id, list_id AS listId, name, type, options, position FROM custom_fields WHERE list_id = ? ORDER BY position').all(listId) as Row[]).map(map),
    create: (listId: string, input: z.input<typeof FieldCreate>): CustomField =>
      ctx.tx(() => {
        const d = parse(FieldCreate, input)
        if (d.type === 'dropdown' && !d.options?.length) throw new ValidationError('Açılır liste için en az bir seçenek gerekli')
        const pos = ((db.prepare('SELECT MAX(position) AS p FROM custom_fields WHERE list_id = ?').get(listId) as { p: number | null }).p ?? 0) + 1024
        const id = newId()
        db.prepare('INSERT INTO custom_fields (id, list_id, name, type, options, position, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)').run(
          id,
          listId,
          d.name,
          d.type,
          JSON.stringify(normOptions(d.options)),
          pos,
          nowIso()
        )
        return get(id)
      }),
    update: (id: string, input: z.input<typeof FieldUpdate>): CustomField =>
      ctx.tx(() => {
        const f = get(id)
        const d = parse(FieldUpdate, input)
        if (d.name !== undefined) db.prepare('UPDATE custom_fields SET name = ? WHERE id = ?').run(d.name, id)
        if (d.position !== undefined) db.prepare('UPDATE custom_fields SET position = ? WHERE id = ?').run(d.position, id)
        if (d.options !== undefined) {
          const opts = normOptions(d.options, f.options)
          db.prepare('UPDATE custom_fields SET options = ? WHERE id = ?').run(JSON.stringify(opts), id)
          // silinen seçenekleri kullanan değerleri temizle
          const ids = opts.map((o) => o.id)
          for (const v of db.prepare('SELECT task_id AS t, value FROM custom_field_values WHERE field_id = ?').all(id) as { t: string; value: string }[])
            if (!ids.includes(JSON.parse(v.value))) db.prepare('DELETE FROM custom_field_values WHERE field_id = ? AND task_id = ?').run(id, v.t)
        }
        return get(id)
      }),
    remove: (id: string): void => {
      get(id)
      db.prepare('DELETE FROM custom_fields WHERE id = ?').run(id)
    },
    /** Görevin özel alan değerini ayarlar (null temizler) */
    setValue: (taskRef: string | number, fieldId: string, value: unknown): unknown =>
      ctx.tx(() => {
        const taskId = tasks.resolveRef(taskRef)
        const f = get(fieldId)
        const v = coerce(f, value)
        const old = db.prepare('SELECT value FROM custom_field_values WHERE task_id = ? AND field_id = ?').get(taskId, fieldId) as { value: string } | undefined
        if (v === null) db.prepare('DELETE FROM custom_field_values WHERE task_id = ? AND field_id = ?').run(taskId, fieldId)
        else
          db.prepare('INSERT INTO custom_field_values (task_id, field_id, value) VALUES (?, ?, ?) ON CONFLICT(task_id, field_id) DO UPDATE SET value = excluded.value').run(
            taskId,
            fieldId,
            JSON.stringify(v)
          )
        db.prepare('UPDATE tasks SET updated_at = ? WHERE id = ?').run(nowIso(), taskId)
        const label = (x: unknown) => (f.type === 'dropdown' ? f.options.find((o) => o.id === x)?.name : x)
        ctx.log({ taskId, entityType: 'field', entityId: fieldId, action: 'updated', field: f.name, oldValue: old ? label(JSON.parse(old.value)) : null, newValue: label(v) })
        return v
      })
  }
}

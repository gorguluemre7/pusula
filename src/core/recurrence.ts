import { z } from 'zod'

/** Yinelenme kuralı. Görev tamamlanınca bir sonraki tekrarı yeni görev olarak oluşturulur. */
export const RecurrenceSchema = z.object({
  freq: z.enum(['daily', 'weekly', 'monthly', 'yearly']),
  interval: z.number().int().min(1).max(365).default(1),
  /** Haftalık için günler: 0 = Pazar … 6 = Cumartesi */
  weekdays: z.array(z.number().int().min(0).max(6)).optional(),
  /** Bu tarihten sonra tekrar oluşturma (YYYY-MM-DD) */
  until: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  /** Sonraki tarih bitiş tarihinden mi, tamamlanma gününden mi hesaplansın */
  from: z.enum(['due', 'completed']).default('due')
})
export type Recurrence = z.output<typeof RecurrenceSchema>
export type RecurrenceInput = z.input<typeof RecurrenceSchema>

const pad = (n: number) => String(n).padStart(2, '0')

/** "YYYY-MM-DD" veya "YYYY-MM-DDTHH:mm" → yerel Date */
export function parseLocal(s: string): Date {
  const [d, t] = s.split('T')
  const [y, m, day] = d.split('-').map(Number)
  const [hh, mm] = t ? t.split(':').map(Number) : [0, 0]
  return new Date(y, m - 1, day, hh, mm)
}

/** Date → giriş biçimini koruyarak yerel tarih metni */
export function formatLocal(date: Date, withTime: boolean): string {
  const d = `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
  return withTime ? `${d}T${pad(date.getHours())}:${pad(date.getMinutes())}` : d
}

export const localToday = (): string => formatLocal(new Date(), false)
export const localNow = (): string => formatLocal(new Date(), true)

function addMonthsClamped(d: Date, months: number, dayOfMonth: number): Date {
  const r = new Date(d.getFullYear(), d.getMonth() + months, 1, d.getHours(), d.getMinutes())
  const last = new Date(r.getFullYear(), r.getMonth() + 1, 0).getDate()
  r.setDate(Math.min(dayOfMonth, last))
  return r
}

/** Bir sonraki tekrar tarihi; kural bittiyse null */
export function nextOccurrence(rule: RecurrenceInput, base: string): string | null {
  const r = RecurrenceSchema.parse(rule)
  const withTime = base.length > 10
  const b = parseLocal(base)
  let next: Date
  switch (r.freq) {
    case 'daily':
      next = new Date(b.getFullYear(), b.getMonth(), b.getDate() + r.interval, b.getHours(), b.getMinutes())
      break
    case 'weekly': {
      const days = r.weekdays?.length ? [...new Set(r.weekdays)].sort() : [b.getDay()]
      const startOfWeek = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate() - d.getDay())
      const baseWeek = startOfWeek(b).getTime()
      next = b
      for (let i = 1; i <= 7 * r.interval + 7; i++) {
        const c = new Date(b.getFullYear(), b.getMonth(), b.getDate() + i, b.getHours(), b.getMinutes())
        const weeks = Math.round((startOfWeek(c).getTime() - baseWeek) / (7 * 86400000))
        if (days.includes(c.getDay()) && weeks % r.interval === 0) {
          next = c
          break
        }
      }
      break
    }
    case 'monthly':
      next = addMonthsClamped(b, r.interval, b.getDate())
      break
    case 'yearly':
      next = addMonthsClamped(b, 12 * r.interval, b.getDate())
      break
  }
  if (r.until && formatLocal(next, false) > r.until) return null
  return formatLocal(next, withTime)
}

/** İki yerel tarih arasındaki gün farkı (başlangıç tarihini aynı oranda kaydırmak için) */
export function shiftByDays(value: string, days: number): string {
  const d = parseLocal(value)
  d.setDate(d.getDate() + days)
  return formatLocal(d, value.length > 10)
}

export function daysBetween(a: string, b: string): number {
  const da = parseLocal(a.slice(0, 10))
  const db = parseLocal(b.slice(0, 10))
  return Math.round((db.getTime() - da.getTime()) / 86400000)
}

const WEEKDAY_NAMES = ['Pazar', 'Pazartesi', 'Salı', 'Çarşamba', 'Perşembe', 'Cuma', 'Cumartesi']

/** Kuralı Türkçe açıklar: "Her 2 haftada bir (Pazartesi, Cuma)" */
export function describeRecurrence(rule: RecurrenceInput): string {
  const r = RecurrenceSchema.parse(rule)
  const unit = { daily: 'günde', weekly: 'haftada', monthly: 'ayda', yearly: 'yılda' }[r.freq]
  const head = r.interval === 1 ? { daily: 'Her gün', weekly: 'Her hafta', monthly: 'Her ay', yearly: 'Her yıl' }[r.freq] : `Her ${r.interval} ${unit} bir`
  const days = r.freq === 'weekly' && r.weekdays?.length ? ` (${[...r.weekdays].sort().map((d) => WEEKDAY_NAMES[d]).join(', ')})` : ''
  const until = r.until ? `, ${r.until.split('-').reverse().join('.')} tarihine kadar` : ''
  return head + days + until
}

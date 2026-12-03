import { addDays, differenceInCalendarDays, format, parseISO } from 'date-fns'
import { tr as trLocale } from 'date-fns/locale'

const pad = (n: number) => String(n).padStart(2, '0')

/** Yerel tarih: YYYY-MM-DD */
export const toLocalDate = (d: Date): string => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
export const today = (): string => toLocalDate(new Date())
export const plusDays = (n: number): string => toLocalDate(addDays(new Date(), n))

/** Saklanan yerel tarih ("YYYY-MM-DD" veya "YYYY-MM-DDTHH:mm") → Date */
export const parseLocal = (s: string): Date => parseISO(s)

export type DueTone = 'overdue' | 'today' | 'soon' | 'later' | 'done'

export function dueInfo(due: string, done = false): { label: string; tone: DueTone } {
  const d = parseLocal(due)
  const diff = differenceInCalendarDays(d, new Date())
  const time = due.length > 10 ? ` ${format(d, 'HH:mm')}` : ''
  let label: string
  if (diff === 0) label = 'Bugün'
  else if (diff === 1) label = 'Yarın'
  else if (diff === -1) label = 'Dün'
  else if (diff > 1 && diff < 7) label = format(d, 'EEEE', { locale: trLocale })
  else label = format(d, d.getFullYear() === new Date().getFullYear() ? 'd MMM' : 'd MMM yyyy', { locale: trLocale })
  const tone: DueTone = done ? 'done' : diff < 0 ? 'overdue' : diff === 0 ? 'today' : diff < 3 ? 'soon' : 'later'
  return { label: label + time, tone }
}

export const DUE_TONE_CLASS: Record<DueTone, string> = {
  overdue: 'text-red-600 dark:text-red-400',
  today: 'text-amber-600 dark:text-amber-400',
  soon: 'text-slate-700 dark:text-slate-300',
  later: 'text-slate-500 dark:text-slate-400',
  done: 'text-slate-400 line-through'
}

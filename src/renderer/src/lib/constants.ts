import type { Priority } from '../../../core/types'

export const PRIORITIES: { value: Priority; label: string; color: string }[] = [
  { value: 1, label: 'Acil', color: '#dc2626' },
  { value: 2, label: 'Yüksek', color: '#f59e0b' },
  { value: 3, label: 'Normal', color: '#3b82f6' },
  { value: 4, label: 'Düşük', color: '#94a3b8' }
]
export const priorityMeta = (p: Priority | null) => PRIORITIES.find((x) => x.value === p)

export const SPACE_COLORS = ['#0d9488', '#6366f1', '#ec4899', '#f59e0b', '#10b981', '#3b82f6', '#ef4444', '#8b5cf6']
export const PALETTE = ['#64748b', '#ef4444', '#f97316', '#eab308', '#22c55e', '#14b8a6', '#3b82f6', '#6366f1', '#a855f7', '#ec4899']

import type { ActivityEntry, User } from '../../../core/types'
import { priorityMeta } from './constants'

const FIELD_LABELS: Record<string, string> = {
  title: 'başlığı',
  description: 'açıklamayı',
  priority: 'önceliği',
  startDate: 'başlangıç tarihini',
  dueDate: 'bitiş tarihini',
  estimateMin: 'tahmini süreyi',
  status: 'durumu',
  assignees: 'atananları',
  tags: 'etiketleri',
  recurrence: 'yinelenmeyi',
  list: 'listeyi',
  parent: 'üst görevi',
  taskType: 'görev tipini',
  statuses: 'durumları'
}

const fmt = (field: string | null, raw: string | null): string => {
  if (raw === null || raw === '' || raw === '[]') return '—'
  if (field === 'priority') return priorityMeta(Number(raw) as 1)?.label ?? raw
  if (field === 'assignees' || field === 'tags') {
    try {
      return (JSON.parse(raw) as string[]).join(', ') || '—'
    } catch {
      return raw
    }
  }
  if (field === 'estimateMin') return `${raw} dk`
  if (field === 'taskType') return raw === 'milestone' ? 'Kilometre taşı' : 'Görev'
  if (raw.length > 60) return raw.slice(0, 57) + '…'
  return raw
}

export const SOURCE_LABEL: Record<string, string> = { app: '', mcp: 'Claude (MCP)', cli: 'CLI', automation: 'Otomasyon' }

/** Aktivite kaydını Türkçe cümleye çevirir */
export function describeActivity(a: ActivityEntry): string {
  switch (`${a.entityType}:${a.action}`) {
    case 'task:created':
      return 'görevi oluşturdu'
    case 'task:automation':
      return `otomasyonu çalıştı: ${a.newValue}`
    case 'task:deleted':
      return 'görevi çöp kutusuna taşıdı'
    case 'task:restored':
      return 'görevi geri aldı'
    case 'task:recurred':
      return `sonraki tekrarı oluşturdu (${a.newValue})`
    case 'task:moved':
      return a.field === 'list' ? `görevi “${a.oldValue}” listesinden “${a.newValue}” listesine taşıdı` : `üst görevi ${fmt(null, a.oldValue)} → ${fmt(null, a.newValue)} yaptı`
    case 'task:dependency_added':
      return `bağımlılık ekledi: ${a.newValue}`
    case 'task:dependency_removed':
      return `bağımlılığı kaldırdı: ${a.oldValue}`
    case 'task:updated':
      if (a.field === 'description') return 'açıklamayı güncelledi'
      return `${FIELD_LABELS[a.field ?? ''] ?? a.field} ${fmt(a.field, a.oldValue)} → ${fmt(a.field, a.newValue)} yaptı`
    case 'comment:created':
      return 'yorum yaptı'
    case 'comment:deleted':
      return 'bir yorumu sildi'
    case 'checklist:created':
      return `kontrol maddesi ekledi: ${a.newValue}`
    case 'checklist:checked':
      return `maddeyi tamamladı${a.newValue ? `: ${a.newValue}` : ''}`
    case 'checklist:unchecked':
      return `maddeyi geri açtı: ${a.newValue}`
    case 'checklist:deleted':
      return `kontrol maddesini sildi: ${a.oldValue}`
    case 'time:time_logged': {
      const sec = Number(a.newValue)
      return `${Math.max(1, Math.round(sec / 60))} dk süre kaydetti`
    }
    case 'field:updated':
      return `“${a.field}” alanını ${fmt(null, a.oldValue)} → ${fmt(null, a.newValue)} yaptı`
    case 'attachment:created':
      return `dosya ekledi: ${a.newValue}`
    case 'attachment:deleted':
      return `dosyayı sildi: ${a.oldValue}`
    case 'reminder:created':
      return `hatırlatıcı kurdu: ${a.newValue?.replace('T', ' ')}`
    case 'doc:created':
      return `belge oluşturdu: ${a.newValue}`
    case 'agent:agent_claimed':
      return 'işi aldı ve çalışmaya başladı'
    case 'agent:agent_completed':
      return 'işi tamamladı'
    case 'agent:agent_failed':
      return `işi tamamlayamadı: ${a.newValue}`
    default:
      return `${a.action}${a.field ? ` (${a.field})` : ''}`
  }
}

export function actorName(a: ActivityEntry, users: User[]): string {
  if (a.entityType === 'agent') return 'Claude Code'
  if (a.source === 'mcp') return 'Claude'
  if (a.source === 'automation') return 'Otomasyon'
  return users.find((u) => u.id === a.userId)?.name ?? 'Biri'
}

export function relativeTime(iso: string): string {
  const diff = (Date.now() - new Date(iso).getTime()) / 1000
  if (diff < 60) return 'az önce'
  if (diff < 3600) return `${Math.floor(diff / 60)} dk önce`
  if (diff < 86400) return `${Math.floor(diff / 3600)} sa önce`
  if (diff < 7 * 86400) return `${Math.floor(diff / 86400)} gün önce`
  return new Date(iso).toLocaleDateString('tr-TR', { day: 'numeric', month: 'short', year: 'numeric' })
}

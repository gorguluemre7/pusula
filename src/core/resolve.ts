import type { Core } from './index'
import type { Priority } from './types'
import { localToday, shiftByDays } from './recurrence'
import { NotFoundError, ValidationError } from './util'

/**
 * MCP ve CLI için ad tabanlı çözümleme: kullanıcılar kimlik yerine
 * "Görevler" listesi, "Claude Code" kişisi, "yarın" tarihi gibi değerler yazabilir.
 */
const lower = (s: string) => s.toLocaleLowerCase('tr').trim()
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export function createResolver(core: Core) {
  const spaceId = (ref: string): string => {
    if (UUID.test(ref)) return core.spaces.get(ref).id
    const hits = core.spaces.list().filter((s) => lower(s.name) === lower(ref))
    if (hits.length === 1) return hits[0].id
    const partial = core.spaces.list().filter((s) => lower(s.name).includes(lower(ref)))
    if (partial.length === 1) return partial[0].id
    throw new NotFoundError('Alan', `"${ref}". Mevcut alanlar: ${core.spaces.list().map((s) => s.name).join(', ') || '(yok)'}`)
  }

  const listId = (ref: string, inSpace?: string): string => {
    if (UUID.test(ref)) return core.lists.get(ref).id
    // "Alan / Liste" veya "Alan / Klasör / Liste" yazımı
    const parts = ref.split('/').map((p) => p.trim()).filter(Boolean)
    let sid = inSpace ? spaceId(inSpace) : undefined
    let name = ref.trim()
    let folderName: string | undefined
    if (parts.length >= 2) {
      sid = spaceId(parts[0])
      name = parts[parts.length - 1]
      if (parts.length === 3) folderName = parts[1]
    }
    const all = core.lists.list(sid ? { spaceId: sid } : {})
    const folders = new Map(sid ? core.folders.list(sid).map((f) => [f.id, f.name]) : core.spaces.list().flatMap((s) => core.folders.list(s.id)).map((f) => [f.id, f.name] as const))
    let hits = all.filter((l) => lower(l.name) === lower(name))
    if (folderName) hits = hits.filter((l) => l.folderId && lower(folders.get(l.folderId) ?? '') === lower(folderName!))
    if (hits.length === 1) return hits[0].id
    if (hits.length > 1) {
      const spaces = new Map(core.spaces.list().map((s) => [s.id, s.name]))
      throw new ValidationError(`"${ref}" adında birden çok liste var; "Alan / Liste" biçiminde yazın veya kimlik kullanın: ${hits.map((l) => `${spaces.get(l.spaceId)} / ${l.name} (${l.id})`).join('; ')}`)
    }
    const partial = all.filter((l) => lower(l.name).includes(lower(name)))
    if (partial.length === 1) return partial[0].id
    throw new NotFoundError('Liste', `"${ref}". Mevcut listeler: ${all.map((l) => l.name).join(', ') || '(yok)'}`)
  }

  const folderId = (ref: string, inSpace: string): string => {
    if (UUID.test(ref)) return core.folders.get(ref).id
    const hits = core.folders.list(inSpace).filter((f) => lower(f.name) === lower(ref))
    if (hits.length === 1) return hits[0].id
    throw new NotFoundError('Klasör', `"${ref}"`)
  }

  const userId = (ref: string): string => {
    const r = lower(ref)
    if (UUID.test(ref)) return core.users.get(ref).id
    if (['ben', 'me', 'bana', 'kendim', 'self'].includes(r)) {
      const me = core.users.me()
      if (me) return me.id
    }
    if (['claude', 'claude code', 'claude-code', 'agent', 'ajan', 'ai'].includes(r)) return core.agent.ensureAgentUser().id
    const hits = core.users.findByName(ref)
    if (hits.length >= 1) return hits[0].id
    throw new NotFoundError('Kişi', `"${ref}". Kişiler: ${core.users.list().map((u) => u.name).join(', ')}`)
  }

  return {
    spaceId,
    listId,
    folderId,
    userId,
    userIds: (refs?: string[] | null) => (refs ?? []).map(userId)
  }
}

/** "yarın", "bugün", "+3", "pazartesi", "2026-12-31", "2026-12-31 14:00" → yerel tarih */
export function parseDateInput(v: string | null | undefined): string | null | undefined {
  if (v === undefined) return undefined
  if (v === null || v === '' || lower(v) === 'yok' || lower(v) === 'none') return null
  const s = lower(v)
  const today = localToday()
  if (s === 'bugün' || s === 'bugun' || s === 'today') return today
  if (s === 'yarın' || s === 'yarin' || s === 'tomorrow') return shiftByDays(today, 1)
  if (s === 'dün' || s === 'yesterday') return shiftByDays(today, -1)
  if (/^\+\d+$/.test(s)) return shiftByDays(today, Number(s.slice(1)))
  if (/^\+\d+\s*(g|d|gün|day|days)$/.test(s)) return shiftByDays(today, parseInt(s.slice(1)))
  if (/^\+\d+\s*(h|hafta|w|week|weeks)$/.test(s)) return shiftByDays(today, parseInt(s.slice(1)) * 7)
  const days: Record<string, number> = { pazar: 0, sunday: 0, pazartesi: 1, monday: 1, salı: 2, sali: 2, tuesday: 2, çarşamba: 3, carsamba: 3, wednesday: 3, perşembe: 4, persembe: 4, thursday: 4, cuma: 5, friday: 5, cumartesi: 6, saturday: 6 }
  if (s in days) {
    const d = new Date()
    const diff = (days[s] - d.getDay() + 7) % 7 || 7
    return shiftByDays(today, diff)
  }
  const m = /^(\d{4}-\d{2}-\d{2})(?:[ t](\d{1,2}):(\d{2}))?$/.exec(s)
  if (m) return m[2] ? `${m[1]}T${m[2].padStart(2, '0')}:${m[3]}` : m[1]
  const tr = /^(\d{1,2})[./](\d{1,2})[./](\d{4})$/.exec(s)
  if (tr) return `${tr[3]}-${tr[2].padStart(2, '0')}-${tr[1].padStart(2, '0')}`
  throw new ValidationError(`Tarih anlaşılamadı: "${v}". Örnek: 2026-12-31, "2026-12-31 14:00", bugün, yarın, +3, cuma`)
}

export function parsePriorityInput(v: string | number | null | undefined): Priority | null | undefined {
  if (v === undefined) return undefined
  if (v === null || v === '') return null
  if (typeof v === 'number') return v as Priority
  const s = lower(v)
  const map: Record<string, Priority> = { '1': 1, acil: 1, urgent: 1, '2': 2, yüksek: 2, yuksek: 2, high: 2, '3': 3, normal: 3, '4': 4, düşük: 4, dusuk: 4, low: 4 }
  if (s in map) return map[s]
  if (s === 'yok' || s === 'none') return null
  throw new ValidationError(`Öncelik anlaşılamadı: "${v}". Değerler: acil, yüksek, normal, düşük`)
}

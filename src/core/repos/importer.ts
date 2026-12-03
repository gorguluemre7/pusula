import type { Ctx } from '../context'
import type { Priority, Status } from '../types'
import { formatLocal } from '../recurrence'
import { createFolderRepo, createListRepo, createSpaceRepo, createStatusRepo } from './hierarchy'
import { createTaskRepo } from './tasks'
import { createChecklistRepo, createCommentRepo, createUserRepo } from './misc'
import { createTimeRepo } from './time'

/** İçe aktarılan sütunların PUSULA alanlarıyla eşleşmesi (değer: CSV başlığı) */
export interface ImportMapping {
  title: string
  description?: string
  status?: string
  priority?: string
  dueDate?: string
  startDate?: string
  assignees?: string
  tags?: string
  space?: string
  folder?: string
  list?: string
  taskId?: string
  parentId?: string
  estimate?: string
  timeSpent?: string
  checklists?: string
  comments?: string
}

export interface ImportOptions {
  /** hierarchy: Space/Folder/List sütunlarından yapı kur. single: hepsini tek listeye koy. */
  mode: 'hierarchy' | 'single'
  workspaceId?: string
  /** hierarchy modunda Alan sütunu yoksa kullanılacak Alan */
  spaceId?: string
  /** single modunda hedef liste */
  listId?: string
}

export interface ImportResult {
  tasks: number
  lists: number
  spaces: number
  folders: number
  users: number
  skipped: number
  errors: string[]
}

/** ClickUp CSV alan adları → otomatik eşleşme */
export const CLICKUP_GUESS: Record<keyof ImportMapping, string[]> = {
  title: ['Task Name', 'Name', 'Title', 'Görev', 'Başlık'],
  description: ['Task Content', 'Description', 'Content', 'Açıklama'],
  status: ['Status', 'Durum'],
  priority: ['Priority', 'Öncelik'],
  dueDate: ['Due Date', 'Due Date Text', 'Bitiş'],
  startDate: ['Start Date', 'Start Date Text', 'Başlangıç'],
  assignees: ['Assignees', 'Assignee', 'Atananlar'],
  tags: ['Tags', 'Etiketler'],
  space: ['Space Name', 'Space', 'Alan'],
  folder: ['Folder Name', 'Folder', 'Klasör'],
  list: ['List Name', 'List', 'Liste'],
  taskId: ['Task ID', 'Task Custom ID', 'ID'],
  parentId: ['Parent ID', 'Parent'],
  estimate: ['Time Estimated', 'Time Estimate'],
  timeSpent: ['Time Spent', 'Time Tracked'],
  checklists: ['Checklists', 'Checklist'],
  comments: ['Comments', 'Yorumlar']
}

export function guessMapping(headers: string[]): Partial<ImportMapping> {
  const out: Partial<ImportMapping> = {}
  const lower = headers.map((h) => h.toLowerCase())
  for (const [key, names] of Object.entries(CLICKUP_GUESS) as [keyof ImportMapping, string[]][]) {
    const i = names.map((n) => lower.indexOf(n.toLowerCase())).find((x) => x >= 0)
    if (i !== undefined) out[key] = headers[i]
  }
  return out
}

// ---------- Değer dönüştürücüler ----------
export function parseDateValue(v: string): string | null {
  v = v.trim()
  if (!v || v === 'null' || v === '-') return null
  if (/^\d{10,13}$/.test(v)) {
    const d = new Date(v.length === 10 ? Number(v) * 1000 : Number(v))
    return isNaN(d.getTime()) ? null : formatLocal(d, false)
  }
  if (/^\d{4}-\d{2}-\d{2}/.test(v)) return v.slice(0, 10)
  const tr = /^(\d{1,2})[./](\d{1,2})[./](\d{4})/.exec(v)
  if (tr) return `${tr[3]}-${tr[2].padStart(2, '0')}-${tr[1].padStart(2, '0')}`
  const d = new Date(v.replace(/(\d+)(st|nd|rd|th)/g, '$1').replace(/^[A-Za-z]+,\s*/, ''))
  return isNaN(d.getTime()) ? null : formatLocal(d, false)
}

export function parsePriority(v: string): Priority | null {
  const s = v.trim().toLowerCase()
  if (!s) return null
  if (/^[1-4]$/.test(s)) return Number(s) as Priority
  if (/urgent|acil/.test(s)) return 1
  if (/high|yüksek|yuksek/.test(s)) return 2
  if (/normal/.test(s)) return 3
  if (/low|düşük|dusuk/.test(s)) return 4
  return null
}

export function parseList(v: string): string[] {
  const s = v.trim()
  if (!s || s === '[]') return []
  try {
    const j = JSON.parse(s)
    if (Array.isArray(j)) return j.map((x) => (typeof x === 'string' ? x : (x?.name ?? x?.username ?? String(x)))).filter(Boolean)
  } catch {
    /* JSON değil */
  }
  return s
    .replace(/^\[|\]$/g, '')
    .split(/[,;]/)
    .map((x) => x.trim().replace(/^["']|["']$/g, ''))
    .filter(Boolean)
}

/** Milisaniye veya "1h 30m" / "1s 30dk" → dakika */
export function parseMinutes(v: string): number | null {
  const s = v.trim().toLowerCase()
  if (!s || s === '0') return null
  if (/^\d+$/.test(s)) {
    const n = Number(s)
    return n > 10000 ? Math.round(n / 60000) : n
  }
  let m = 0
  const h = /(\d+(?:[.,]\d+)?)\s*(h|s|sa|saat)\b/.exec(s)
  const mm = /(\d+)\s*(m|dk|min|dakika)\b/.exec(s)
  const d = /(\d+)\s*(d|g|gün)\b/.exec(s)
  if (d) m += Number(d[1]) * 8 * 60
  if (h) m += Math.round(Number(h[1].replace(',', '.')) * 60)
  if (mm) m += Number(mm[1])
  return m || null
}

function parseChecklist(v: string): string[] {
  const s = v.trim()
  if (!s || s === '{}' || s === '[]') return []
  const out: string[] = []
  const walk = (x: unknown) => {
    if (typeof x === 'string') out.push(x)
    else if (Array.isArray(x)) x.forEach(walk)
    else if (x && typeof x === 'object') {
      const o = x as Record<string, unknown>
      if (typeof o.name === 'string') out.push(o.name)
      else Object.values(o).forEach(walk)
    }
  }
  try {
    walk(JSON.parse(s))
  } catch {
    out.push(...s.split(/\r?\n|;/).map((x) => x.replace(/^[-*\s[\]x]+/, '').trim()))
  }
  return out.filter(Boolean)
}

function parseComments(v: string): string[] {
  const s = v.trim()
  if (!s || s === '[]') return []
  try {
    const j = JSON.parse(s)
    if (Array.isArray(j))
      return j
        .map((c) => (typeof c === 'string' ? c : [c.text ?? c.comment ?? c.comment_text ?? '', c.by || c.user ? `— ${c.by ?? c.user}` : ''].join(' ').trim()))
        .filter(Boolean)
  } catch {
    /* düz metin */
  }
  return [s]
}

export function guessStatusType(name: string): Status['type'] {
  const s = name.toLowerCase()
  if (/complete|done|closed|finish|tamam|bitti|kapal/.test(s)) return 'done'
  if (/review|qa|test|incele|onay/.test(s)) return 'review'
  if (/progress|doing|devam|active|aktif|work|yapılıyor/.test(s)) return 'active'
  return 'open'
}
const TYPE_COLORS: Record<Status['type'], string> = { open: '#94a3b8', active: '#3b82f6', review: '#a855f7', done: '#22c55e' }
const TYPE_ORDER = { open: 0, active: 1, review: 2, done: 3 }

export function createImporter(ctx: Ctx) {
  const spaces = createSpaceRepo(ctx)
  const folders = createFolderRepo(ctx)
  const lists = createListRepo(ctx)
  const statuses = createStatusRepo(ctx)
  const tasks = createTaskRepo(ctx)
  const users = createUserRepo(ctx)
  const checklist = createChecklistRepo(ctx)
  const comments = createCommentRepo(ctx)
  const time = createTimeRepo(ctx)

  return {
    guessMapping,
    /** CSV satırlarını içe aktarır (tek işlem; hata olursa hiçbir şey eklenmez) */
    rows: (rows: Record<string, string>[], map: ImportMapping, opts: ImportOptions): ImportResult =>
      ctx.tx(() => {
        const r: ImportResult = { tasks: 0, lists: 0, spaces: 0, folders: 0, users: 0, skipped: 0, errors: [] }
        const get = (row: Record<string, string>, k: keyof ImportMapping) => (map[k] ? (row[map[k]!] ?? '').trim() : '')
        const valid = rows.filter((row) => get(row, 'title'))
        r.skipped = rows.length - valid.length

        // Kişiler (ada göre; yoksa oluştur)
        const userIds = new Map<string, string>()
        const userFor = (name: string) => {
          const key = name.toLocaleLowerCase('tr')
          if (userIds.has(key)) return userIds.get(key)!
          const found = users.findByName(name)[0]
          const id = found ? found.id : (r.users++, users.create({ name: name.slice(0, 200) }).id)
          userIds.set(key, id)
          return id
        }

        // Hedef listeyi bul/oluştur
        const spaceCache = new Map<string, string>()
        const folderCache = new Map<string, string>()
        const listCache = new Map<string, string>()
        const listStatuses = new Map<string, Status[]>()
        const createdLists = new Set<string>()
        const spaceFor = (name: string): string => {
          if (!name) {
            if (opts.spaceId) return opts.spaceId
            name = 'İçe aktarılan'
          }
          const key = name.toLocaleLowerCase('tr')
          if (spaceCache.has(key)) return spaceCache.get(key)!
          const found = spaces.list(opts.workspaceId).find((s) => s.name.toLocaleLowerCase('tr') === key)
          const id = found ? found.id : (r.spaces++, spaces.create({ workspaceId: opts.workspaceId, name }).id)
          spaceCache.set(key, id)
          return id
        }
        const listFor = (row: Record<string, string>): string => {
          if (opts.mode === 'single') return opts.listId!
          const spaceId = spaceFor(get(row, 'space'))
          const folderName = get(row, 'folder')
          let folderId: string | null = null
          if (folderName && folderName !== 'hidden') {
            const fk = `${spaceId}/${folderName.toLocaleLowerCase('tr')}`
            if (!folderCache.has(fk)) {
              const found = folders.list(spaceId).find((f) => f.name.toLocaleLowerCase('tr') === folderName.toLocaleLowerCase('tr'))
              folderCache.set(fk, found ? found.id : (r.folders++, folders.create({ spaceId, name: folderName }).id))
            }
            folderId = folderCache.get(fk)!
          }
          const listName = get(row, 'list') || 'Görevler'
          const lk = `${spaceId}/${folderId}/${listName.toLocaleLowerCase('tr')}`
          if (!listCache.has(lk)) {
            const found = lists.list({ spaceId }).find((l) => l.folderId === folderId && l.name.toLocaleLowerCase('tr') === listName.toLocaleLowerCase('tr'))
            if (found) listCache.set(lk, found.id)
            else {
              // Listenin durumlarını CSV'deki değerlerden kur
              const names = [...new Set(valid.filter((x) => listKey(x) === listKey(row)).map((x) => get(x, 'status')).filter(Boolean))]
              const sts = names.map((n) => ({ name: n.slice(0, 60), type: guessStatusType(n), color: TYPE_COLORS[guessStatusType(n)] })).sort((a, b) => TYPE_ORDER[a.type] - TYPE_ORDER[b.type])
              if (sts.length && !sts.some((s) => s.type === 'done')) sts.push({ name: 'Tamamlandı', type: 'done', color: TYPE_COLORS.done })
              const l = lists.create({ spaceId, folderId, name: listName, statuses: sts.length ? sts : undefined })
              r.lists++
              createdLists.add(l.id)
              listCache.set(lk, l.id)
            }
          }
          return listCache.get(lk)!
        }
        const listKey = (x: Record<string, string>) => `${get(x, 'space')}/${get(x, 'folder')}/${get(x, 'list') || 'Görevler'}`
        const statusFor = (listId: string, name: string): string | undefined => {
          if (!name) return undefined
          if (!listStatuses.has(listId)) listStatuses.set(listId, statuses.list(listId))
          const all = listStatuses.get(listId)!
          const hit = all.find((s) => s.name.toLocaleLowerCase('tr') === name.toLocaleLowerCase('tr'))
          if (hit) return hit.id
          const type = guessStatusType(name)
          if (!createdLists.has(listId)) {
            // Var olan listede aynı tipte durum varsa onu kullan, yoksa ekle
            const sameType = all.find((s) => s.type === type)
            if (sameType) return sameType.id
          }
          const s = statuses.create(listId, { name: name.slice(0, 60), type, color: TYPE_COLORS[type] })
          all.push(s)
          return s.id
        }

        // Üst görevler önce gelsin
        const byId = new Map(valid.map((row) => [get(row, 'taskId'), row]))
        const ordered: Record<string, string>[] = []
        const seen = new Set<Record<string, string>>()
        const visit = (row: Record<string, string>, depth = 0) => {
          if (seen.has(row) || depth > 50) return
          const parent = byId.get(get(row, 'parentId'))
          if (parent && parent !== row) visit(parent, depth + 1)
          seen.add(row)
          ordered.push(row)
        }
        valid.forEach((row) => visit(row))

        const newIds = new Map<string, string>()
        for (const row of ordered) {
          try {
            const parentNew = newIds.get(get(row, 'parentId'))
            const listId = parentNew ? tasks.get(parentNew).listId : listFor(row)
            const t = tasks.create({
              listId,
              parentId: parentNew ?? null,
              title: get(row, 'title').slice(0, 500),
              description: get(row, 'description'),
              status: statusFor(listId, get(row, 'status')),
              priority: parsePriority(get(row, 'priority')),
              dueDate: parseDateValue(get(row, 'dueDate')),
              startDate: parseDateValue(get(row, 'startDate')),
              estimateMin: parseMinutes(get(row, 'estimate')),
              assigneeIds: [...new Set(parseList(get(row, 'assignees')).map(userFor))],
              tags: parseList(get(row, 'tags')).map((x) => x.slice(0, 60))
            })
            r.tasks++
            if (get(row, 'taskId')) newIds.set(get(row, 'taskId'), t.id)
            for (const text of parseChecklist(get(row, 'checklists'))) checklist.add({ taskId: t.id, text: text.slice(0, 500) })
            for (const body of parseComments(get(row, 'comments'))) comments.add({ taskId: t.id, body })
            const spent = parseMinutes(get(row, 'timeSpent'))
            if (spent) time.log(t.id, { minutes: spent, note: 'ClickUp’tan aktarıldı' })
          } catch (e) {
            r.errors.push(`"${get(row, 'title')}": ${(e as Error).message}`)
            if (r.errors.length > 50) break
          }
        }
        return r
      })
  }
}

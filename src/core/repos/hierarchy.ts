import type { Ctx } from '../context'
import {
  FolderCreate,
  FolderUpdate,
  ListCreate,
  ListUpdate,
  SpaceCreate,
  SpaceUpdate,
  StatusInput,
  StatusUpdate,
  WorkspaceCreate,
  WorkspaceUpdate,
  parse
} from '../schemas'
import type {
  Folder,
  HierarchyFolder,
  HierarchyList,
  HierarchySpace,
  HierarchyWorkspace,
  List,
  Space,
  Status,
  Workspace
} from '../types'
import { NotFoundError, ValidationError, newId, nowIso } from '../util'
import type { z } from 'zod'

export const DEFAULT_STATUSES: z.input<typeof StatusInput>[] = [
  { name: 'Yapılacak', color: '#94a3b8', type: 'open' },
  { name: 'Devam ediyor', color: '#3b82f6', type: 'active' },
  { name: 'İncelemede', color: '#a855f7', type: 'review' },
  { name: 'Tamamlandı', color: '#22c55e', type: 'done' }
]

const WS_COLS = 'id, name, position, created_at AS createdAt, updated_at AS updatedAt'
const SPACE_COLS = `id, workspace_id AS workspaceId, name, color, icon, workdir, position,
  created_at AS createdAt, updated_at AS updatedAt, deleted_at AS deletedAt`
const FOLDER_COLS = `id, space_id AS spaceId, name, color, position,
  created_at AS createdAt, updated_at AS updatedAt, deleted_at AS deletedAt`
const LIST_COLS = `id, space_id AS spaceId, folder_id AS folderId, name, color, description, workdir,
  start_date AS startDate, due_date AS dueDate, position,
  created_at AS createdAt, updated_at AS updatedAt, deleted_at AS deletedAt`
const STATUS_COLS = 'id, list_id AS listId, name, color, type, position'

/** Bir tablodaki eşdüzey öğelerin en büyük sırası + 1024 */
function nextPosition(ctx: Ctx, table: string, where: string, ...params: unknown[]): number {
  const row = ctx.db.prepare(`SELECT MAX(position) AS p FROM ${table} WHERE ${where}`).get(...params) as {
    p: number | null
  }
  return (row.p ?? 0) + 1024
}

/** Güncellenecek alanlardan SET cümlesi kurar (camelCase → snake_case) */
function buildSet(patch: Record<string, unknown>, map: Record<string, string>): { sql: string; values: unknown[] } {
  const parts: string[] = []
  const values: unknown[] = []
  for (const [k, v] of Object.entries(patch)) {
    if (v === undefined || !(k in map)) continue
    parts.push(`${map[k]} = ?`)
    values.push(v)
  }
  return { sql: parts.join(', '), values }
}

export function createWorkspaceRepo(ctx: Ctx) {
  const { db } = ctx
  const get = (id: string): Workspace => {
    const w = db.prepare(`SELECT ${WS_COLS} FROM workspaces WHERE id = ?`).get(id) as Workspace | undefined
    if (!w) throw new NotFoundError('Çalışma alanı', id)
    return w
  }
  return {
    list: (): Workspace[] => db.prepare(`SELECT ${WS_COLS} FROM workspaces ORDER BY position`).all() as Workspace[],
    get,
    create: (input: z.input<typeof WorkspaceCreate>): Workspace =>
      ctx.tx(() => {
        const d = parse(WorkspaceCreate, input)
        const id = newId()
        const now = nowIso()
        db.prepare('INSERT INTO workspaces (id, name, position, created_at, updated_at) VALUES (?, ?, ?, ?, ?)').run(
          id,
          d.name,
          nextPosition(ctx, 'workspaces', '1'),
          now,
          now
        )
        ctx.log({ entityType: 'workspace', entityId: id, action: 'created', newValue: d.name })
        return get(id)
      }),
    update: (id: string, input: z.input<typeof WorkspaceUpdate>): Workspace =>
      ctx.tx(() => {
        get(id)
        const d = parse(WorkspaceUpdate, input)
        const { sql, values } = buildSet(d, { name: 'name', position: 'position' })
        if (sql) db.prepare(`UPDATE workspaces SET ${sql}, updated_at = ? WHERE id = ?`).run(...values, nowIso(), id)
        return get(id)
      }),
    /** Kalıcı silme (içindeki her şeyle birlikte). Son çalışma alanı silinemez. */
    remove: (id: string): void =>
      ctx.tx(() => {
        get(id)
        const n = (db.prepare('SELECT COUNT(*) AS n FROM workspaces').get() as { n: number }).n
        if (n <= 1) throw new ValidationError('Son çalışma alanı silinemez')
        db.prepare('DELETE FROM workspaces WHERE id = ?').run(id)
      })
  }
}

export function createSpaceRepo(ctx: Ctx) {
  const { db } = ctx
  const get = (id: string): Space => {
    const s = db.prepare(`SELECT ${SPACE_COLS} FROM spaces WHERE id = ?`).get(id) as Space | undefined
    if (!s) throw new NotFoundError('Alan', id)
    return s
  }
  return {
    get,
    list: (workspaceId?: string): Space[] =>
      (workspaceId
        ? db.prepare(`SELECT ${SPACE_COLS} FROM spaces WHERE workspace_id = ? AND deleted_at IS NULL ORDER BY position`).all(workspaceId)
        : db.prepare(`SELECT ${SPACE_COLS} FROM spaces WHERE deleted_at IS NULL ORDER BY position`).all()) as Space[],
    create: (input: z.input<typeof SpaceCreate>): Space =>
      ctx.tx(() => {
        const d = parse(SpaceCreate, input)
        const wsId =
          d.workspaceId ??
          (db.prepare('SELECT id FROM workspaces ORDER BY position LIMIT 1').get() as { id: string } | undefined)?.id
        if (!wsId) throw new ValidationError('Önce bir çalışma alanı oluşturulmalı')
        const id = newId()
        const now = nowIso()
        db.prepare(
          `INSERT INTO spaces (id, workspace_id, name, color, icon, position, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
        ).run(id, wsId, d.name, d.color ?? null, d.icon ?? null, nextPosition(ctx, 'spaces', 'workspace_id = ?', wsId), now, now)
        ctx.log({ entityType: 'space', entityId: id, action: 'created', newValue: d.name })
        return get(id)
      }),
    update: (id: string, input: z.input<typeof SpaceUpdate>): Space =>
      ctx.tx(() => {
        get(id)
        const d = parse(SpaceUpdate, input)
        const { sql, values } = buildSet(d, { name: 'name', color: 'color', icon: 'icon', workdir: 'workdir', position: 'position' })
        if (sql) db.prepare(`UPDATE spaces SET ${sql}, updated_at = ? WHERE id = ?`).run(...values, nowIso(), id)
        return get(id)
      }),
    remove: (id: string): void =>
      ctx.tx(() => {
        get(id)
        db.prepare('UPDATE spaces SET deleted_at = ? WHERE id = ? AND deleted_at IS NULL').run(nowIso(), id)
        ctx.log({ entityType: 'space', entityId: id, action: 'deleted' })
      })
  }
}

export function createFolderRepo(ctx: Ctx) {
  const { db } = ctx
  const get = (id: string): Folder => {
    const f = db.prepare(`SELECT ${FOLDER_COLS} FROM folders WHERE id = ?`).get(id) as Folder | undefined
    if (!f) throw new NotFoundError('Klasör', id)
    return f
  }
  return {
    get,
    list: (spaceId: string): Folder[] =>
      db.prepare(`SELECT ${FOLDER_COLS} FROM folders WHERE space_id = ? AND deleted_at IS NULL ORDER BY position`).all(spaceId) as Folder[],
    create: (input: z.input<typeof FolderCreate>): Folder =>
      ctx.tx(() => {
        const d = parse(FolderCreate, input)
        createSpaceRepo(ctx).get(d.spaceId)
        const id = newId()
        const now = nowIso()
        db.prepare(
          `INSERT INTO folders (id, space_id, name, color, position, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)`
        ).run(id, d.spaceId, d.name, d.color ?? null, nextPosition(ctx, 'folders', 'space_id = ?', d.spaceId), now, now)
        ctx.log({ entityType: 'folder', entityId: id, action: 'created', newValue: d.name })
        return get(id)
      }),
    /** spaceId değişirse içindeki listeler de taşınır */
    update: (id: string, input: z.input<typeof FolderUpdate>): Folder =>
      ctx.tx(() => {
        const before = get(id)
        const d = parse(FolderUpdate, input)
        if (d.spaceId && d.spaceId !== before.spaceId) {
          createSpaceRepo(ctx).get(d.spaceId)
          db.prepare('UPDATE lists SET space_id = ? WHERE folder_id = ?').run(d.spaceId, id)
        }
        const { sql, values } = buildSet(d, { name: 'name', color: 'color', spaceId: 'space_id', position: 'position' })
        if (sql) db.prepare(`UPDATE folders SET ${sql}, updated_at = ? WHERE id = ?`).run(...values, nowIso(), id)
        return get(id)
      }),
    remove: (id: string): void =>
      ctx.tx(() => {
        get(id)
        db.prepare('UPDATE folders SET deleted_at = ? WHERE id = ? AND deleted_at IS NULL').run(nowIso(), id)
        ctx.log({ entityType: 'folder', entityId: id, action: 'deleted' })
      })
  }
}

export function createStatusRepo(ctx: Ctx) {
  const { db } = ctx
  const get = (id: string): Status => {
    const s = db.prepare(`SELECT ${STATUS_COLS} FROM statuses WHERE id = ?`).get(id) as Status | undefined
    if (!s) throw new NotFoundError('Durum', id)
    return s
  }
  const list = (listId: string): Status[] =>
    db.prepare(`SELECT ${STATUS_COLS} FROM statuses WHERE list_id = ? ORDER BY position`).all(listId) as Status[]

  return {
    get,
    list,
    /** Tüm listelerin durumları (Alan görünümünde farklı listelerin görevleri için) */
    all: (): Status[] => db.prepare(`SELECT ${STATUS_COLS} FROM statuses ORDER BY list_id, position`).all() as Status[],
    create: (listId: string, input: z.input<typeof StatusInput>): Status =>
      ctx.tx(() => {
        const d = parse(StatusInput, input)
        const id = newId()
        db.prepare('INSERT INTO statuses (id, list_id, name, color, type, position) VALUES (?, ?, ?, ?, ?, ?)').run(
          id,
          listId,
          d.name,
          d.color,
          d.type,
          nextPosition(ctx, 'statuses', 'list_id = ?', listId)
        )
        return get(id)
      }),
    update: (id: string, input: z.input<typeof StatusUpdate>): Status =>
      ctx.tx(() => {
        const before = get(id)
        const d = parse(StatusUpdate, input)
        const { sql, values } = buildSet(d, { name: 'name', color: 'color', type: 'type', position: 'position' })
        if (sql) db.prepare(`UPDATE statuses SET ${sql} WHERE id = ?`).run(...values, id)
        // "Tamamlandı" türü değiştiyse görevlerin completed_at alanını eşitle
        if (d.type && (d.type === 'done') !== (before.type === 'done')) {
          if (d.type === 'done') db.prepare('UPDATE tasks SET completed_at = ? WHERE status_id = ? AND completed_at IS NULL').run(nowIso(), id)
          else db.prepare('UPDATE tasks SET completed_at = NULL WHERE status_id = ?').run(id)
        }
        return get(id)
      }),
    /** Durumu siler; bu durumdaki görevler moveToId'ye (verilmezse ilk diğer duruma) aktarılır */
    remove: (id: string, moveToId?: string): void =>
      ctx.tx(() => {
        const s = get(id)
        const others = list(s.listId).filter((x) => x.id !== id)
        if (others.length === 0) throw new ValidationError('Listenin son durumu silinemez')
        const target = moveToId ? others.find((o) => o.id === moveToId) : others[0]
        if (!target) throw new ValidationError('Hedef durum aynı listede olmalı')
        db.prepare('UPDATE tasks SET status_id = ?, completed_at = CASE WHEN ? = \'done\' THEN COALESCE(completed_at, ?) ELSE NULL END WHERE status_id = ?').run(
          target.id,
          target.type,
          nowIso(),
          id
        )
        db.prepare('DELETE FROM statuses WHERE id = ?').run(id)
      }),
    /**
     * Kaynak listenin durum düzenini hedef listelere uygular (ClickUp'taki "Alan durumları" gibi).
     * Aynı adlı durumlar güncellenir, eksikler eklenir; fazlalar silinir ve görevleri aynı tipteki duruma taşınır.
     */
    applyToLists: (sourceListId: string, targetListIds: string[]): number =>
      ctx.tx(() => {
        const src = list(sourceListId)
        if (!src.length) throw new ValidationError('Kaynak listenin durumu yok')
        const key = (n: string) => n.trim().toLocaleLowerCase('tr')
        let changed = 0
        for (const listId of new Set(targetListIds)) {
          if (listId === sourceListId) continue
          const cur = list(listId)
          const byName = new Map(cur.map((c) => [key(c.name), c]))
          const kept: Status[] = []
          src.forEach((s, i) => {
            const pos = (i + 1) * 1024
            const ex = byName.get(key(s.name))
            if (ex) {
              db.prepare('UPDATE statuses SET name = ?, color = ?, type = ?, position = ? WHERE id = ?').run(s.name, s.color, s.type, pos, ex.id)
              if ((s.type === 'done') !== (ex.type === 'done')) {
                if (s.type === 'done') db.prepare('UPDATE tasks SET completed_at = ? WHERE status_id = ? AND completed_at IS NULL').run(nowIso(), ex.id)
                else db.prepare('UPDATE tasks SET completed_at = NULL WHERE status_id = ?').run(ex.id)
              }
              kept.push({ ...ex, name: s.name, color: s.color, type: s.type })
              byName.delete(key(s.name))
            } else {
              const nid = newId()
              db.prepare('INSERT INTO statuses (id, list_id, name, color, type, position) VALUES (?, ?, ?, ?, ?, ?)').run(nid, listId, s.name, s.color, s.type, pos)
              kept.push({ id: nid, listId, name: s.name, color: s.color, type: s.type, position: pos })
            }
          })
          for (const extra of byName.values()) {
            const target = kept.find((k) => k.type === extra.type) ?? kept[0]
            db.prepare("UPDATE tasks SET status_id = ?, completed_at = CASE WHEN ? = 'done' THEN COALESCE(completed_at, ?) ELSE NULL END WHERE status_id = ?").run(
              target.id,
              target.type,
              nowIso(),
              extra.id
            )
            db.prepare('DELETE FROM statuses WHERE id = ?').run(extra.id)
          }
          ctx.log({ entityType: 'list', entityId: listId, action: 'updated', field: 'statuses', newValue: src.map((s) => s.name) })
          changed++
        }
        return changed
      }),
    /** Durumları verilen sıraya dizer */
    reorder: (listId: string, orderedIds: string[]): Status[] =>
      ctx.tx(() => {
        const stmt = db.prepare('UPDATE statuses SET position = ? WHERE id = ? AND list_id = ?')
        orderedIds.forEach((sid, i) => stmt.run((i + 1) * 1024, sid, listId))
        return list(listId)
      })
  }
}

export function createListRepo(ctx: Ctx) {
  const { db } = ctx
  const statuses = createStatusRepo(ctx)
  const get = (id: string): List => {
    const l = db.prepare(`SELECT ${LIST_COLS} FROM lists WHERE id = ?`).get(id) as List | undefined
    if (!l) throw new NotFoundError('Liste', id)
    return l
  }
  /** Klasör verildiyse Alan'ı klasörden türetir ve tutarlılığı doğrular */
  const resolvePlacement = (spaceId: string | undefined, folderId: string | null | undefined) => {
    if (folderId) {
      const f = createFolderRepo(ctx).get(folderId)
      if (spaceId && spaceId !== f.spaceId) throw new ValidationError('Klasör belirtilen Alan’a ait değil')
      return { spaceId: f.spaceId, folderId }
    }
    if (spaceId) createSpaceRepo(ctx).get(spaceId)
    return { spaceId, folderId: folderId ?? null }
  }

  return {
    get,
    list: (opts: { spaceId?: string; folderId?: string | null } = {}): List[] => {
      const where = ['deleted_at IS NULL']
      const params: unknown[] = []
      if (opts.spaceId) {
        where.push('space_id = ?')
        params.push(opts.spaceId)
      }
      if (opts.folderId !== undefined) {
        where.push(opts.folderId === null ? 'folder_id IS NULL' : 'folder_id = ?')
        if (opts.folderId !== null) params.push(opts.folderId)
      }
      return db.prepare(`SELECT ${LIST_COLS} FROM lists WHERE ${where.join(' AND ')} ORDER BY position`).all(...params) as List[]
    },
    /** Ada göre arar (büyük/küçük harf ve Türkçe karakter duyarsız) */
    findByName: (name: string): List[] => {
      const needle = name.trim().toLocaleLowerCase('tr')
      const all = db.prepare(`SELECT ${LIST_COLS} FROM lists WHERE deleted_at IS NULL`).all() as List[]
      const exact = all.filter((l) => l.name.toLocaleLowerCase('tr') === needle)
      return exact.length ? exact : all.filter((l) => l.name.toLocaleLowerCase('tr').includes(needle))
    },
    create: (input: z.input<typeof ListCreate>): List =>
      ctx.tx(() => {
        const d = parse(ListCreate, input)
        const place = resolvePlacement(d.spaceId, d.folderId)
        const id = newId()
        const now = nowIso()
        db.prepare(
          `INSERT INTO lists (id, space_id, folder_id, name, color, description, workdir, start_date, due_date, position, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).run(
          id,
          place.spaceId,
          place.folderId,
          d.name,
          d.color ?? null,
          d.description ?? '',
          d.workdir ?? null,
          d.startDate ?? null,
          d.dueDate ?? null,
          nextPosition(ctx, 'lists', 'space_id = ? AND folder_id IS ?', place.spaceId, place.folderId),
          now,
          now
        )
        for (const s of d.statuses ?? DEFAULT_STATUSES) statuses.create(id, s)
        ctx.log({ entityType: 'list', entityId: id, action: 'created', newValue: d.name })
        return get(id)
      }),
    update: (id: string, input: z.input<typeof ListUpdate>): List =>
      ctx.tx(() => {
        const before = get(id)
        const d = parse(ListUpdate, input)
        const patch: Record<string, unknown> = { ...d }
        if (d.spaceId !== undefined || d.folderId !== undefined) {
          const movedSpace = d.spaceId !== undefined && d.spaceId !== before.spaceId
          const folderId = d.folderId !== undefined ? d.folderId : movedSpace ? null : before.folderId
          const spaceId = d.spaceId ?? (folderId ? undefined : before.spaceId)
          const place = resolvePlacement(spaceId, folderId)
          patch.spaceId = place.spaceId
          patch.folderId = place.folderId
        }
        const { sql, values } = buildSet(patch, {
          name: 'name',
          color: 'color',
          description: 'description',
          workdir: 'workdir',
          startDate: 'start_date',
          dueDate: 'due_date',
          spaceId: 'space_id',
          folderId: 'folder_id',
          position: 'position'
        })
        if (sql) db.prepare(`UPDATE lists SET ${sql}, updated_at = ? WHERE id = ?`).run(...values, nowIso(), id)
        if (d.name && d.name !== before.name)
          ctx.log({ entityType: 'list', entityId: id, action: 'updated', field: 'name', oldValue: before.name, newValue: d.name })
        return get(id)
      }),
    remove: (id: string): void =>
      ctx.tx(() => {
        get(id)
        db.prepare('UPDATE lists SET deleted_at = ? WHERE id = ? AND deleted_at IS NULL').run(nowIso(), id)
        ctx.log({ entityType: 'list', entityId: id, action: 'deleted' })
      })
  }
}

/** Sol kenar çubuğu ve MCP list_hierarchy için tüm ağaç */
export function createHierarchyRepo(ctx: Ctx) {
  const { db } = ctx
  return {
    tree: (): HierarchyWorkspace[] => {
      const workspaces = db.prepare(`SELECT ${WS_COLS} FROM workspaces ORDER BY position`).all() as Workspace[]
      const spaces = db.prepare(`SELECT ${SPACE_COLS} FROM spaces WHERE deleted_at IS NULL ORDER BY position`).all() as Space[]
      const folders = db.prepare(`SELECT ${FOLDER_COLS} FROM folders WHERE deleted_at IS NULL ORDER BY position`).all() as Folder[]
      const lists = db
        .prepare(
          `SELECT l.id, l.space_id AS spaceId, l.folder_id AS folderId, l.name, l.color, l.description, l.workdir,
             l.start_date AS startDate, l.due_date AS dueDate, l.position,
             l.created_at AS createdAt, l.updated_at AS updatedAt, l.deleted_at AS deletedAt,
             (SELECT COUNT(*) FROM tasks t JOIN statuses s ON s.id = t.status_id
               WHERE t.list_id = l.id AND t.deleted_at IS NULL AND s.type <> 'done') AS taskCount
           FROM lists l WHERE l.deleted_at IS NULL ORDER BY l.position`
        )
        .all() as HierarchyList[]

      const foldersBySpace = new Map<string, HierarchyFolder[]>()
      const folderMap = new Map<string, HierarchyFolder>()
      for (const f of folders) {
        const hf: HierarchyFolder = { ...f, lists: [] }
        folderMap.set(f.id, hf)
        foldersBySpace.set(f.spaceId, [...(foldersBySpace.get(f.spaceId) ?? []), hf])
      }
      const looseBySpace = new Map<string, HierarchyList[]>()
      for (const l of lists) {
        if (l.folderId) folderMap.get(l.folderId)?.lists.push(l)
        else looseBySpace.set(l.spaceId, [...(looseBySpace.get(l.spaceId) ?? []), l])
      }
      return workspaces.map((w) => ({
        ...w,
        spaces: spaces
          .filter((s) => s.workspaceId === w.id)
          .map((s): HierarchySpace => ({ ...s, folders: foldersBySpace.get(s.id) ?? [], lists: looseBySpace.get(s.id) ?? [] }))
      }))
    }
  }
}

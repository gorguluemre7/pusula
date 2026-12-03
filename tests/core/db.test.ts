import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { createCore, openCore } from '../../src/core'
import { openDatabase } from '../../src/core/db/connection'
import { migrations } from '../../src/core/db/migrations'

const tmpDirs: string[] = []
const tmpFile = () => {
  const dir = mkdtempSync(join(tmpdir(), 'pusula-test-'))
  tmpDirs.push(dir)
  return join(dir, 'data.db')
}
afterEach(() => {
  for (const d of tmpDirs.splice(0)) rmSync(d, { recursive: true, force: true })
})

describe('veritabanı', () => {
  it('migration’ları uygular ve şema sürümünü kaydeder', () => {
    const db = openDatabase(':memory:')
    expect(db.pragma('user_version', { simple: true })).toBe(migrations.length)
    const tables = (db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as { name: string }[]).map((t) => t.name)
    for (const t of ['workspaces', 'spaces', 'folders', 'lists', 'statuses', 'tasks', 'comments', 'activity', 'time_entries', 'custom_fields', 'tasks_fts'])
      expect(tables).toContain(t)
    db.close()
  })

  it('dosya veritabanında WAL ve yabancı anahtarlar açık; yeniden açmak güvenli', () => {
    const file = tmpFile()
    const db1 = openDatabase(file)
    expect(db1.pragma('journal_mode', { simple: true })).toBe('wal')
    expect(db1.pragma('foreign_keys', { simple: true })).toBe(1)
    db1.close()
    const db2 = openDatabase(file) // migration tekrar çalışmamalı
    expect(db2.pragma('user_version', { simple: true })).toBe(migrations.length)
    db2.close()
  })

  it('daha yeni şema sürümünü reddeder', () => {
    const file = tmpFile()
    const db = openDatabase(file)
    db.pragma(`user_version = ${migrations.length + 5}`)
    db.close()
    expect(() => openDatabase(file)).toThrow(/yeni/)
  })

  it('ilk açılışta varsayılan verileri bir kez oluşturur', () => {
    const file = tmpFile()
    const a = openCore('app', file)
    a.db.close()
    const b = openCore('mcp', file)
    expect(b.core.workspaces.list()).toHaveLength(1)
    expect(b.core.users.list().map((u) => u.name)).toEqual(['Ben', 'Claude Code'])
    expect(b.core.users.me()?.name).toBe('Ben')
    const tree = b.core.hierarchy.tree()
    expect(tree[0].spaces[0].name).toBe('Genel')
    expect(tree[0].spaces[0].lists[0].name).toBe('Görevler')
    b.db.close()
  })

  it('iki bağlantı aynı dosyayı paylaşır; değişiklik data_version ile fark edilir', () => {
    const file = tmpFile()
    const app = openCore('app', file)
    const mcp = openCore('mcp', file)
    const listId = app.core.lists.list()[0].id
    const v1 = app.db.pragma('data_version', { simple: true })
    mcp.core.tasks.create({ listId, title: 'MCP’den gelen görev' })
    const v2 = app.db.pragma('data_version', { simple: true })
    expect(v2).not.toBe(v1)
    const tasks = app.core.tasks.list({ listId })
    expect(tasks.map((t) => t.title)).toEqual(['MCP’den gelen görev'])
    const act = createCore(app.db).activity.list(tasks[0].id)
    expect(act[0].source).toBe('mcp')
    app.db.close()
    mcp.db.close()
  })
})

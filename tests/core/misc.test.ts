import { describe, expect, it } from 'vitest'
import { createCore } from '../../src/core'
import { setup } from '../helpers'

describe('kontrol listesi', () => {
  it('ekler, işaretler, siler ve görev özetine yansır', () => {
    const { core, listId } = setup()
    const t = core.tasks.create({ listId, title: 'T' })
    const a = core.checklist.add({ taskId: t.id, text: 'Bir' })
    core.checklist.add({ taskId: t.id, text: 'İki' })
    core.checklist.update(a.id, { done: true })
    let s = core.tasks.summary(t.id)
    expect([s.checklistDone, s.checklistTotal]).toEqual([1, 2])
    core.checklist.remove(a.id)
    s = core.tasks.summary(t.id)
    expect([s.checklistDone, s.checklistTotal]).toEqual([0, 1])
    expect(core.activity.list(t.id).map((x) => x.action)).toEqual(expect.arrayContaining(['checked', 'deleted']))
  })
})

describe('yorumlar', () => {
  it('kaynağı ve yazarı kaydeder', () => {
    const { db, core, listId, meId } = setup()
    const t = core.tasks.create({ listId, title: 'T' })
    core.comments.add({ taskId: t.id, body: 'Uygulamadan' })
    createCore(db, 'mcp').comments.add({ taskId: t.id, body: 'Claude’dan' })
    const list = core.tasks.get(t.id).comments
    expect(list.map((c) => [c.body, c.source, c.userId])).toEqual([
      ['Uygulamadan', 'app', meId],
      ['Claude’dan', 'mcp', meId]
    ])
    expect(() => core.comments.add({ taskId: t.id, body: '   ' })).toThrow()
  })
})

describe('bağımlılıklar', () => {
  it('ekler, iki yönlü gösterir ve döngüyü engeller', () => {
    const { core, listId } = setup()
    const a = core.tasks.create({ listId, title: 'A' })
    const b = core.tasks.create({ listId, title: 'B' })
    const c = core.tasks.create({ listId, title: 'C' })
    core.dependencies.add(b.id, a.id) // B, A'yı bekler
    core.dependencies.add(c.id, b.id) // C, B'yi bekler
    expect(core.tasks.get(b.id).blockedBy.map((r) => r.title)).toEqual(['A'])
    expect(core.tasks.get(a.id).blocking.map((r) => r.title)).toEqual(['B'])
    expect(() => core.dependencies.add(a.id, c.id)).toThrow(/döngü/)
    expect(() => core.dependencies.add(a.id, a.id)).toThrow()
    core.dependencies.remove(b.id, a.id)
    expect(core.tasks.get(b.id).blockedBy).toHaveLength(0)
  })
})

describe('kişiler', () => {
  it('oluşturur, ada göre bulur; silinen kişinin atamaları kalkar; "Ben" silinemez', () => {
    const { core, listId, meId } = setup()
    const ayse = core.users.create({ name: 'Ayşe Demir' })
    expect(core.users.findByName('ayşe')).toHaveLength(1)
    const t = core.tasks.create({ listId, title: 'T', assigneeIds: [ayse.id, meId] })
    core.users.remove(ayse.id)
    expect(core.tasks.get(t.id).assigneeIds).toEqual([meId])
    expect(core.users.list().map((u) => u.name)).toEqual(['Ben', 'Claude Code'])
    expect(() => core.users.remove(meId)).toThrow(/silinemez/)
    expect(() => core.tasks.create({ listId, title: 'x', assigneeIds: ['yok'] })).toThrow(/Kişi bulunamadı/)
  })
})

describe('etiketler', () => {
  it('aynı Alan’da yinelenen adı reddeder', () => {
    const { core, spaceId } = setup()
    core.tags.create({ spaceId, name: 'Önemli' })
    expect(() => core.tags.create({ spaceId, name: 'Önemli' })).toThrow(/zaten var/)
  })
})

describe('ayarlar', () => {
  it('JSON değer ve görünüm ayarı saklar', () => {
    const { core, listId } = setup()
    expect(core.settings.get('theme', 'system')).toBe('system')
    core.settings.set('theme', 'dark')
    expect(core.settings.get('theme')).toBe('dark')
    core.settings.setView(listId, 'list', { groupBy: 'status' })
    expect(core.settings.getView(listId, 'list')).toEqual({ groupBy: 'status' })
  })
})

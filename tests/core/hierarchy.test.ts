import { describe, expect, it } from 'vitest'
import { setup } from '../helpers'

describe('hiyerarşi', () => {
  it('liste varsayılan durumlarla oluşturulur', () => {
    const { core, spaceId } = setup()
    const list = core.lists.create({ spaceId, name: 'Sprint 1' })
    const sts = core.statuses.list(list.id)
    expect(sts.map((s) => s.name)).toEqual(['Yapılacak', 'Devam ediyor', 'İncelemede', 'Tamamlandı'])
    expect(sts.map((s) => s.type)).toEqual(['open', 'active', 'review', 'done'])
  })

  it('özel durumlarla liste oluşturulabilir', () => {
    const { core, spaceId } = setup()
    const list = core.lists.create({
      spaceId,
      name: 'Hata takibi',
      statuses: [
        { name: 'Yeni', color: '#ef4444', type: 'open' },
        { name: 'Çözüldü', color: '#22c55e', type: 'done' }
      ]
    })
    expect(core.statuses.list(list.id).map((s) => s.name)).toEqual(['Yeni', 'Çözüldü'])
  })

  it('klasörlü ve klasörsüz listelerle ağacı kurar', () => {
    const { core, spaceId } = setup()
    const folder = core.folders.create({ spaceId, name: 'Projeler' })
    const inFolder = core.lists.create({ spaceId, folderId: folder.id, name: 'Web sitesi' })
    const tree = core.hierarchy.tree()
    const space = tree[0].spaces.find((s) => s.id === spaceId)!
    expect(space.folders).toHaveLength(1)
    expect(space.folders[0].lists.map((l) => l.id)).toEqual([inFolder.id])
    expect(space.lists.map((l) => l.name)).toEqual(['Görevler'])
  })

  it('klasör başka Alan’a aitse liste oluşturmayı reddeder', () => {
    const { core, spaceId } = setup()
    const other = core.spaces.create({ name: 'Kişisel' })
    const folder = core.folders.create({ spaceId: other.id, name: 'X' })
    expect(() => core.lists.create({ spaceId, folderId: folder.id, name: 'Y' })).toThrow(/Alan/)
  })

  it('listeyi klasöre ve başka Alan’a taşır', () => {
    const { core, spaceId, listId } = setup()
    const folder = core.folders.create({ spaceId, name: 'Arşiv' })
    expect(core.lists.update(listId, { folderId: folder.id }).folderId).toBe(folder.id)
    const other = core.spaces.create({ name: 'Kişisel' })
    const moved = core.lists.update(listId, { spaceId: other.id })
    expect(moved.spaceId).toBe(other.id)
    expect(moved.folderId).toBeNull() // başka Alan'a geçince klasörden çıkar
  })

  it('klasör taşınınca içindeki listeler de taşınır', () => {
    const { core, spaceId } = setup()
    const folder = core.folders.create({ spaceId, name: 'F' })
    const l = core.lists.create({ spaceId, folderId: folder.id, name: 'L' })
    const other = core.spaces.create({ name: 'S2' })
    core.folders.update(folder.id, { spaceId: other.id })
    expect(core.lists.get(l.id).spaceId).toBe(other.id)
  })

  it('soft delete ağaçtan gizler, çöp kutusundan geri alınır, kalıcı silinebilir', () => {
    const { core, spaceId, listId } = setup()
    core.tasks.create({ listId, title: 'Görev' })
    core.lists.remove(listId)
    expect(core.hierarchy.tree()[0].spaces[0].lists).toHaveLength(0)
    expect(core.tasks.list({ spaceId })).toHaveLength(0)
    expect(core.trash.list()).toEqual([expect.objectContaining({ type: 'list', id: listId })])

    core.trash.restore('list', listId)
    expect(core.hierarchy.tree()[0].spaces[0].lists).toHaveLength(1)
    expect(core.tasks.list({ spaceId })).toHaveLength(1)

    core.lists.remove(listId)
    core.trash.purge('list', listId)
    expect(core.trash.list()).toHaveLength(0)
    expect(() => core.lists.get(listId)).toThrow(/bulunamadı/)
  })

  it('ağaçta açık görev sayısını verir', () => {
    const { core, listId } = setup()
    core.tasks.create({ listId, title: 'A' })
    core.tasks.create({ listId, title: 'B', status: 'Tamamlandı' })
    expect(core.hierarchy.tree()[0].spaces[0].lists[0].taskCount).toBe(1)
  })

  it('durum silinince görevler başka duruma aktarılır; son durum silinemez', () => {
    const { core, listId } = setup()
    const sts = core.statuses.list(listId)
    const t = core.tasks.create({ listId, title: 'X', status: 'İncelemede' })
    core.statuses.remove(sts[2].id, sts[3].id)
    const after = core.tasks.get(t.id)
    expect(after.status.name).toBe('Tamamlandı')
    expect(after.completedAt).not.toBeNull()
    for (const s of core.statuses.list(listId).slice(1)) core.statuses.remove(s.id)
    expect(() => core.statuses.remove(core.statuses.list(listId)[0].id)).toThrow(/son durumu/)
  })

  it('durumları yeniden sıralar', () => {
    const { core, listId } = setup()
    const ids = core.statuses.list(listId).map((s) => s.id)
    const reordered = core.statuses.reorder(listId, [...ids].reverse())
    expect(reordered.map((s) => s.id)).toEqual([...ids].reverse())
  })

  it('listeyi ada göre Türkçe duyarsız bulur', () => {
    const { core, spaceId } = setup()
    core.lists.create({ spaceId, name: 'İş Planı' })
    expect(core.lists.findByName('iş planı')).toHaveLength(1)
    expect(core.lists.findByName('plan')).toHaveLength(1)
  })

  it('geçersiz girdide okunur hata verir', () => {
    const { core } = setup()
    expect(() => core.spaces.create({ name: '  ' })).toThrow(/Ad boş olamaz/)
    expect(() => core.spaces.create({ name: 'A', color: 'kırmızı' })).toThrow(/Renk/)
  })
})

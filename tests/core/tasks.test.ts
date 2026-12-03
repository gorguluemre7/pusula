import { describe, expect, it } from 'vitest'
import { createCore } from '../../src/core'
import { setup } from '../helpers'

describe('görevler — oluşturma ve güncelleme', () => {
  it('varsayılanlarla oluşturur, artan numara verir', () => {
    const { core, listId } = setup()
    const a = core.tasks.create({ listId, title: 'İlk görev' })
    const b = core.tasks.create({ listId, title: 'İkinci görev' })
    expect(a.status.name).toBe('Yapılacak')
    expect(a.num).toBe(1)
    expect(b.num).toBe(2)
    expect(b.position).toBeGreaterThan(a.position)
    expect(core.tasks.get('#2').id).toBe(b.id)
    expect(core.tasks.get(2).id).toBe(b.id)
  })

  it('durumu ad, tür veya kimlikle kabul eder; yoksa mevcutları listeler', () => {
    const { core, listId } = setup()
    expect(core.tasks.create({ listId, title: 'a', status: 'devam ediyor' }).status.type).toBe('active')
    expect(core.tasks.create({ listId, title: 'b', status: 'review' }).status.name).toBe('İncelemede')
    expect(() => core.tasks.create({ listId, title: 'c', status: 'Beklemede' })).toThrow(/Mevcut durumlar: Yapılacak/)
  })

  it('tüm alanları kaydeder', () => {
    const { core, listId, meId } = setup()
    const t = core.tasks.create({
      listId,
      title: 'Rapor',
      description: '# Başlık\n- madde',
      priority: 1,
      startDate: '2026-12-01',
      dueDate: '2026-12-05T17:00',
      estimateMin: 90,
      assigneeIds: [meId],
      tags: ['Acil iş', 'rapor']
    })
    expect(t).toMatchObject({
      priority: 1,
      startDate: '2026-12-01',
      dueDate: '2026-12-05T17:00',
      estimateMin: 90,
      assigneeIds: [meId],
      hasDescription: true
    })
    expect(t.tags.map((x) => x.name)).toEqual(['Acil iş', 'rapor'])
  })

  it('geçersiz tarih ve önceliği reddeder', () => {
    const { core, listId } = setup()
    expect(() => core.tasks.create({ listId, title: 'x', dueDate: '05.12.2026' })).toThrow(/Tarih/)
    expect(() => core.tasks.create({ listId, title: 'x', priority: 7 as 1 })).toThrow(/Geçersiz/)
    expect(() => core.tasks.create({ listId, title: '' })).toThrow(/Başlık/)
  })

  it('etiketleri Alan içinde yeniden kullanır (büyük/küçük harf duyarsız)', () => {
    const { core, listId, spaceId } = setup()
    core.tasks.create({ listId, title: 'a', tags: ['Tasarım'] })
    core.tasks.create({ listId, title: 'b', tags: ['tasarım', 'Yeni'] })
    expect(core.tags.list(spaceId).map((t) => t.name)).toEqual(['Tasarım', 'Yeni'])
  })

  it('güncellemede değişiklikleri aktiviteye yazar, tamamlanınca completed_at atar', () => {
    const { core, listId, meId } = setup()
    const t = core.tasks.create({ listId, title: 'Eski' })
    const u = core.tasks.update(t.id, { title: 'Yeni', status: 'Tamamlandı', priority: 2, assigneeIds: [meId] })
    expect(u.title).toBe('Yeni')
    expect(u.completedAt).not.toBeNull()
    const fields = core.activity.list(t.id).map((a) => a.field)
    expect(fields).toEqual(expect.arrayContaining(['title', 'status', 'priority', 'assignees']))
    const statusLog = core.activity.list(t.id).find((a) => a.field === 'status')!
    expect([statusLog.oldValue, statusLog.newValue]).toEqual(['Yapılacak', 'Tamamlandı'])

    const reopened = core.tasks.update(t.id, { status: 'open' })
    expect(reopened.completedAt).toBeNull()
  })

  it('değişmeyen alanlar için aktivite yazmaz', () => {
    const { core, listId } = setup()
    const t = core.tasks.create({ listId, title: 'Aynı' })
    const before = core.activity.list(t.id).length
    core.tasks.update(t.id, { title: 'Aynı', tags: [] })
    expect(core.activity.list(t.id).length).toBe(before)
  })

  it('MCP kaynağı aktivitede ayrı görünür', () => {
    const { db, listId } = setup()
    const mcp = createCore(db, 'mcp')
    const t = mcp.tasks.create({ listId, title: 'Claude ekledi' })
    expect(mcp.activity.list(t.id)[0]).toMatchObject({ action: 'created', source: 'mcp' })
  })
})

describe('görevler — alt görevler ve taşıma', () => {
  it('alt görev üst görevin listesini alır ve sayılır', () => {
    const { core, listId, spaceId } = setup()
    const other = core.lists.create({ spaceId, name: 'Başka' })
    const parent = core.tasks.create({ listId, title: 'Üst' })
    const sub = core.tasks.create({ listId: other.id, parentId: parent.id, title: 'Alt' })
    expect(sub.listId).toBe(listId)
    core.tasks.create({ listId, parentId: parent.id, title: 'Alt 2', status: 'done' })
    const p = core.tasks.get(parent.id)
    expect(p.subtasks.map((s) => s.title)).toEqual(['Alt', 'Alt 2'])
    expect([p.subtaskCount, p.subtaskDoneCount]).toEqual([2, 1])
    expect(core.tasks.list({ listId }).map((t) => t.title)).toEqual(['Üst']) // varsayılan: üst seviye
    expect(core.tasks.list({ listId, parentId: 'all' })).toHaveLength(3)
    expect(core.tasks.get(sub.id).parent?.title).toBe('Üst')
  })

  it('başka listeye taşırken durumu eşler ve alt görevleri de taşır', () => {
    const { core, listId, spaceId } = setup()
    const target = core.lists.create({
      spaceId,
      name: 'Hedef',
      statuses: [
        { name: 'Açık', color: '#94a3b8', type: 'open' },
        { name: 'İncelemede', color: '#a855f7', type: 'review' },
        { name: 'Bitti', color: '#22c55e', type: 'done' }
      ]
    })
    const parent = core.tasks.create({ listId, title: 'P', status: 'İncelemede' })
    const sub = core.tasks.create({ listId, parentId: parent.id, title: 'S', status: 'Tamamlandı' })
    const moved = core.tasks.move(parent.id, { listId: target.id })
    expect(moved.listId).toBe(target.id)
    expect(moved.status.name).toBe('İncelemede') // aynı ad
    const s = core.tasks.get(sub.id)
    expect(s.listId).toBe(target.id)
    expect(s.status.name).toBe('Bitti') // aynı tür
    expect(core.activity.list(parent.id)[0]).toMatchObject({ action: 'moved', oldValue: 'Görevler', newValue: 'Hedef' })
  })

  it('başka Alan’a taşınınca etiketler yeni Alan’da yeniden bağlanır', () => {
    const { core, listId } = setup()
    const space2 = core.spaces.create({ name: 'S2' })
    const list2 = core.lists.create({ spaceId: space2.id, name: 'L2' })
    const t = core.tasks.create({ listId, title: 'T', tags: ['ortak'] })
    const moved = core.tasks.move(t.id, { listId: list2.id })
    expect(moved.tags).toHaveLength(1)
    expect(moved.tags[0].spaceId).toBe(space2.id)
  })

  it('alt görevi üst seviyeye çıkarır, başka göreve bağlar; döngüyü engeller', () => {
    const { core, listId } = setup()
    const a = core.tasks.create({ listId, title: 'A' })
    const b = core.tasks.create({ listId, parentId: a.id, title: 'B' })
    const c = core.tasks.create({ listId, parentId: b.id, title: 'C' })
    expect(() => core.tasks.move(a.id, { parentId: c.id })).toThrow(/kendi alt görevinin/)
    expect(core.tasks.move(c.id, { parentId: null }).parentId).toBeNull()
    expect(core.tasks.move(c.id, { parentId: a.id }).parentId).toBe(a.id)
  })

  it('aynı listede durumu ve sırayı değiştirir (pano sürükle-bırak)', () => {
    const { core, listId } = setup()
    const a = core.tasks.create({ listId, title: 'A' })
    const b = core.tasks.create({ listId, title: 'B' })
    core.tasks.move(b.id, { status: 'Devam ediyor', position: a.position - 1 })
    const list = core.tasks.list({ listId })
    expect(list.map((t) => t.title)).toEqual(['B', 'A'])
    expect(list[0].status.name).toBe('Devam ediyor')
  })
})

describe('görevler — silme', () => {
  it('çöp kutusuna alt görevlerle gider ve birlikte geri gelir', () => {
    const { core, listId } = setup()
    const p = core.tasks.create({ listId, title: 'P' })
    const s = core.tasks.create({ listId, parentId: p.id, title: 'S' })
    core.tasks.remove(p.id)
    expect(core.tasks.list({ listId, parentId: 'all' })).toHaveLength(0)
    expect(core.trash.list().map((t) => t.id)).toEqual([p.id]) // alt görev ayrıca listelenmez
    core.tasks.restore(p.id)
    expect(core.tasks.list({ listId, parentId: 'all' }).map((t) => t.id).sort()).toEqual([p.id, s.id].sort())
  })

  it('üst görev silinmişken geri alınan alt görev üst seviyeye çıkar', () => {
    const { core, listId } = setup()
    const p = core.tasks.create({ listId, title: 'P' })
    const s = core.tasks.create({ listId, parentId: p.id, title: 'S' })
    core.tasks.remove(s.id)
    core.tasks.remove(p.id)
    expect(core.trash.list()).toHaveLength(2)
    expect(core.tasks.restore(s.id).parentId).toBeNull()
  })

  it('kalıcı silme ilişkili kayıtları da temizler', () => {
    const { core, db, listId } = setup()
    const t = core.tasks.create({ listId, title: 'T', tags: ['x'] })
    core.comments.add({ taskId: t.id, body: 'yorum' })
    core.checklist.add({ taskId: t.id, text: 'madde' })
    core.tasks.remove(t.id)
    core.trash.purge('task', t.id)
    for (const table of ['comments', 'checklist_items', 'task_tags', 'activity'])
      expect((db.prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE task_id = ?`).get(t.id) as { n: number }).n).toBe(0)
    expect((db.prepare('SELECT COUNT(*) AS n FROM tasks_fts').get() as { n: number }).n).toBe(0)
  })
})

describe('görevler — filtreleme, arama, sıralama', () => {
  const seed = () => {
    const f = setup()
    const { core, listId, meId } = f
    const ali = core.users.create({ name: 'Ali Yılmaz' })
    core.tasks.create({ listId, title: 'Çalışma planını hazırla', priority: 1, dueDate: '2026-12-01', assigneeIds: [meId], tags: ['plan'] })
    core.tasks.create({ listId, title: 'Müşteri toplantısı', priority: 3, dueDate: '2026-12-03T14:00', assigneeIds: [ali.id] })
    core.tasks.create({ listId, title: 'Fatura gönder', priority: 2, dueDate: '2026-12-10', status: 'Tamamlandı' })
    core.tasks.create({ listId, title: 'Notlar', description: 'Toplantı özeti burada' })
    return { ...f, aliId: ali.id }
  }

  it('tamamlananları hariç tutar ve durum türüne göre süzer', () => {
    const { core, listId } = seed()
    expect(core.tasks.list({ listId, includeDone: false })).toHaveLength(3)
    expect(core.tasks.list({ listId, statusTypes: ['done'] }).map((t) => t.title)).toEqual(['Fatura gönder'])
  })

  it('önceliğe, atanana ve etikete göre süzer', () => {
    const { core, listId, meId, aliId, spaceId } = seed()
    expect(core.tasks.list({ listId, priorities: [1, 2] })).toHaveLength(2)
    expect(core.tasks.list({ listId, priorities: [null] }).map((t) => t.title)).toEqual(['Notlar'])
    expect(core.tasks.list({ assigneeIds: [aliId] }).map((t) => t.title)).toEqual(['Müşteri toplantısı'])
    expect(core.tasks.list({ assigneeIds: [meId] })).toHaveLength(1)
    const plan = core.tags.list(spaceId).find((t) => t.name === 'plan')!
    expect(core.tasks.list({ tagIds: [plan.id] })).toHaveLength(1)
  })

  it('bitiş tarihi aralığına göre süzer (saatli tarihler dahil)', () => {
    const { core } = seed()
    expect(core.tasks.list({ dueFrom: '2026-12-01', dueTo: '2026-12-03' }).map((t) => t.title)).toEqual([
      'Çalışma planını hazırla',
      'Müşteri toplantısı'
    ])
    expect(core.tasks.list({ dueTo: '2026-12-02' })).toHaveLength(1)
    expect(core.tasks.list({ noDueDate: true }).map((t) => t.title)).toEqual(['Notlar'])
  })

  it('başlık ve açıklamada tam metin arar; Türkçe karakter duyarsız ve önek eşleşmeli', () => {
    const { core } = seed()
    expect(core.tasks.list({ text: 'toplantı' }).map((t) => t.title).sort()).toEqual(['Müşteri toplantısı', 'Notlar'])
    expect(core.tasks.list({ text: 'calisma' }).map((t) => t.title)).toEqual(['Çalışma planını hazırla'])
    expect(core.tasks.list({ text: 'müş top' })).toHaveLength(1)
    expect(core.tasks.list({ text: '#3' }).map((t) => t.title)).toEqual(['Fatura gönder'])
    expect(core.tasks.list({ text: 'yok-boyle-bir-sey' })).toHaveLength(0)
    expect(core.tasks.list({ text: '"(*' })).toHaveLength(4) // özel karakterler hata vermez
  })

  it('güncellenen başlık aramada yeni haliyle bulunur', () => {
    const { core, listId } = setup()
    const t = core.tasks.create({ listId, title: 'Eski başlık' })
    core.tasks.update(t.id, { title: 'Yepyeni' })
    expect(core.tasks.list({ text: 'eski' })).toHaveLength(0)
    expect(core.tasks.list({ text: 'yepyeni' })).toHaveLength(1)
  })

  it('önceliğe ve bitiş tarihine göre sıralar (boşlar sonda)', () => {
    const { core, listId } = seed()
    expect(core.tasks.list({ listId, sort: 'priority' }).map((t) => t.priority)).toEqual([1, 2, 3, null])
    expect(core.tasks.list({ listId, sort: 'dueDate', sortDir: 'desc' }).map((t) => t.title)[3]).toBe('Notlar')
  })

  it('sayfalama ve sayım', () => {
    const { core, listId } = seed()
    expect(core.tasks.count({ listId })).toBe(4)
    expect(core.tasks.list({ listId, limit: 2, offset: 2 })).toHaveLength(2)
  })
})

describe('görevler — toplu işlemler ve ekle/çıkar', () => {
  it('etiket ve atananları mevcutlara ekler / çıkarır', () => {
    const { core, listId, meId } = setup()
    const ali = core.users.create({ name: 'Ali' })
    const t = core.tasks.create({ listId, title: 'T', tags: ['a', 'b'], assigneeIds: [meId] })
    let u = core.tasks.update(t.id, { addTags: ['c'], removeTags: ['A'], addAssigneeIds: [ali.id] })
    expect(u.tags.map((x) => x.name)).toEqual(['b', 'c'])
    expect(u.assigneeIds.sort()).toEqual([meId, ali.id].sort())
    u = core.tasks.update(t.id, { removeAssigneeIds: [meId] })
    expect(u.assigneeIds).toEqual([ali.id])
  })

  it('toplu günceller, taşır ve siler', () => {
    const { core, listId, spaceId } = setup()
    const ids = ['A', 'B', 'C'].map((title) => core.tasks.create({ listId, title }).id)
    const done = core.tasks.bulkUpdate(ids.slice(0, 2), { status: 'done', priority: 1 })
    expect(done.map((t) => [t.status.type, t.priority])).toEqual([
      ['done', 1],
      ['done', 1]
    ])
    const other = core.lists.create({ spaceId, name: 'Diğer' })
    core.tasks.bulkMove([ids[2]], { listId: other.id })
    expect(core.tasks.list({ listId: other.id })).toHaveLength(1)
    core.tasks.bulkRemove(ids)
    expect(core.tasks.count({ spaceId })).toBe(0)
  })

  it('geçersiz bir öğe varsa toplu işlem hiç uygulanmaz', () => {
    const { core, listId } = setup()
    const a = core.tasks.create({ listId, title: 'A' })
    expect(() => core.tasks.bulkUpdate([a.id, 'yok'], { priority: 1 })).toThrow()
    expect(core.tasks.get(a.id).priority).toBeNull()
  })
})

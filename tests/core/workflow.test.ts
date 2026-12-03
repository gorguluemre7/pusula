import { describe, expect, it } from 'vitest'
import { localToday, shiftByDays } from '../../src/core/recurrence'
import { setup } from '../helpers'

describe('durum düzeni', () => {
  it('bir listenin durumlarını diğer listelere uygular, fazlaların görevlerini aynı tipe taşır', () => {
    const { core, spaceId, listId } = setup()
    const other = core.lists.create({ spaceId, name: 'Diğer' })
    const t = core.tasks.create({ listId: other.id, title: 'incelemedeki', status: 'İncelemede' })
    const st = core.statuses.list(listId)
    // Kaynak: "İncelemede" yerine "test" (review), yeni "blocked" (active)
    core.statuses.update(st.find((s) => s.name === 'İncelemede')!.id, { name: 'test', color: '#f8ae00' })
    core.statuses.create(listId, { name: 'blocked', color: '#e5484d', type: 'active' })
    expect(core.statuses.applyToLists(listId, [listId, other.id])).toBe(1)
    const names = core.statuses.list(other.id).map((s) => s.name)
    expect(names).toEqual(core.statuses.list(listId).map((s) => s.name))
    expect(core.tasks.get(t.id).status.name).toBe('test')
  })
})

describe('kilometre taşı', () => {
  it('görev tipi oluşturulur, güncellenir ve genel bakışta listelenir', () => {
    const { core, listId } = setup()
    const m = core.tasks.create({ listId, title: 'Demo teslimi', taskType: 'milestone', dueDate: '2027-01-24' })
    expect(m.taskType).toBe('milestone')
    const t = core.tasks.create({ listId, title: 'Normal' })
    expect(t.taskType).toBe('task')
    expect(core.tasks.update(t.id, { taskType: 'milestone' }).taskType).toBe('milestone')
    expect(core.reports.overview([listId]).milestones.map((x) => x.title)).toEqual(['Demo teslimi', 'Normal'])
  })
})

describe('sprintler', () => {
  it('ardışık tarihli listeler oluşturur ve bitmeyenleri sonrakine taşır', () => {
    const { core, spaceId, listId } = setup()
    const folder = core.folders.create({ spaceId, name: 'Demo (8 hafta)' })
    const sprints = core.sprints.create({ folderId: folder.id, count: 3, startDate: '2026-11-23', lengthDays: 7, prefix: 'H', statusesFromListId: listId })
    expect(sprints.map((s) => [s.name, s.startDate, s.dueDate])).toEqual([
      ['H 1', '2026-11-23', '2026-11-29'],
      ['H 2', '2026-11-30', '2026-12-06'],
      ['H 3', '2026-12-07', '2026-12-13']
    ])
    const open = core.tasks.create({ listId: sprints[0].id, title: 'bitmedi' })
    const done = core.tasks.create({ listId: sprints[0].id, title: 'bitti', status: 'Tamamlandı' })
    core.tasks.create({ listId: sprints[0].id, parentId: open.id, title: 'alt' })
    expect(core.sprints.next(sprints[0].id)?.id).toBe(sprints[1].id)
    expect(core.sprints.rollover(sprints[0].id)).toEqual({ moved: 1, toListId: sprints[1].id })
    expect(core.tasks.get(open.id).listId).toBe(sprints[1].id)
    expect(core.tasks.get(open.id).subtasks[0].listId).toBe(sprints[1].id)
    expect(core.tasks.get(done.id).listId).toBe(sprints[0].id)
    expect(() => core.sprints.rollover(sprints[2].id)).toThrow(/Sonraki sprint/)
    // Liste tarihleri güncellenebilir
    expect(core.lists.update(sprints[2].id, { dueDate: '2026-12-20' }).dueDate).toBe('2026-12-20')
  })
})

describe('otomasyonlar', () => {
  it('durum değişince eylemleri çalıştırır ve kaynağı "automation" olarak kaydeder', () => {
    const { core, listId, meId } = setup()
    const rule = core.automations.create({
      name: 'İncelemeye gelince bana ata',
      listId,
      trigger: { type: 'status_changed', to: 'İncelemede' },
      actions: [
        { type: 'add_assignee', userId: meId },
        { type: 'set_priority', priority: 2 },
        { type: 'add_tag', tag: 'kontrol' },
        { type: 'add_comment', text: 'İncelemeye hazır' }
      ]
    })
    const t = core.tasks.create({ listId, title: 'iş' })
    core.tasks.update(t.id, { status: 'Devam ediyor' })
    expect(core.tasks.get(t.id).assigneeIds).toEqual([])
    core.tasks.update(t.id, { status: 'İncelemede' })
    const after = core.tasks.get(t.id)
    expect(after.assigneeIds).toEqual([meId])
    expect(after.priority).toBe(2)
    expect(after.tags.map((g) => g.name)).toEqual(['kontrol'])
    expect(after.comments.map((c) => c.body)).toEqual(['İncelemeye hazır'])
    const act = core.activity.list(t.id)
    expect(act.find((a) => a.action === 'automation')).toMatchObject({ source: 'automation', newValue: 'İncelemeye gelince bana ata' })
    expect(core.automations.get(rule.id).runCount).toBe(1)
  })

  it('tüm alt görevler bitince üst görevi tamamlar; zincirleme kurallar çalışır ama döngüye girmez', () => {
    const { core, listId } = setup()
    core.automations.create({ name: 'alt görevler bitti', trigger: { type: 'subtasks_done' }, actions: [{ type: 'set_status', status: 'Tamamlandı' }] })
    // Döngü denemesi: iki kural birbirini tetikler
    core.automations.create({ name: 'A', listId, trigger: { type: 'status_changed', to: 'Devam ediyor' }, actions: [{ type: 'set_status', status: 'İncelemede' }] })
    core.automations.create({ name: 'B', listId, trigger: { type: 'status_changed', to: 'İncelemede' }, actions: [{ type: 'set_status', status: 'Devam ediyor' }] })
    const p = core.tasks.create({ listId, title: 'üst' })
    const a = core.tasks.create({ listId, parentId: p.id, title: 'a' })
    const b = core.tasks.create({ listId, parentId: p.id, title: 'b' })
    core.tasks.update(a.id, { status: 'Tamamlandı' })
    expect(core.tasks.get(p.id).status.type).not.toBe('done')
    core.tasks.update(b.id, { status: 'Tamamlandı' })
    expect(core.tasks.get(p.id).status.name).toBe('Tamamlandı')
    // Döngü sınırlı kalır ve hata fırlatmaz
    core.tasks.update(a.id, { status: 'Devam ediyor' })
    expect(['Devam ediyor', 'İncelemede']).toContain(core.tasks.get(a.id).status.name)
  })

  it('koşulları, kapsamı ve devre dışı bırakmayı dikkate alır; hatayı kurala yazar', () => {
    const { core, spaceId, listId } = setup()
    const other = core.lists.create({ spaceId, name: 'Diğer' })
    const r = core.automations.create({
      name: 'acil yeni görev',
      listId,
      trigger: { type: 'task_created' },
      conditions: { priority: 1 },
      actions: [{ type: 'set_due_in', days: 1 }, { type: 'create_subtask', title: 'Analiz' }]
    })
    expect(core.tasks.create({ listId, title: 'normal', priority: 3 }).dueDate).toBeNull()
    const urgent = core.tasks.create({ listId, title: 'acil', priority: 1 })
    expect(core.tasks.get(urgent.id).dueDate).toBe(shiftByDays(localToday(), 1))
    expect(core.tasks.get(urgent.id).subtasks.map((s) => s.title)).toEqual(['Analiz'])
    expect(core.tasks.create({ listId: other.id, title: 'başka liste', priority: 1 }).dueDate).toBeNull()
    core.automations.update(r.id, { enabled: false })
    expect(core.tasks.get(core.tasks.create({ listId, title: 'kapalı', priority: 1 }).id).dueDate).toBeNull()

    const bad = core.automations.create({ name: 'olmayan durum', listId, trigger: { type: 'comment_added' }, actions: [{ type: 'set_status', status: 'Yok böyle' }] })
    core.comments.add({ taskId: urgent.id, body: 'merhaba' })
    expect(core.automations.get(bad.id).lastError).toMatch(/durum/i)
    expect(core.automations.list({ listId }).length).toBe(2)
    expect(core.automations.list({ listId: other.id }).length).toBe(0)
  })
})

describe('raporlar', () => {
  it('genel bakış sayıları ve durumda geçen süre', () => {
    const { core, listId, meId } = setup()
    const today = localToday()
    core.tasks.create({ listId, title: 'gecikmiş', dueDate: shiftByDays(today, -2), assigneeIds: [meId], estimateMin: 60 })
    core.tasks.create({ listId, title: 'bugün', dueDate: today, priority: 1 })
    const t = core.tasks.create({ listId, title: 'bitti', status: 'Tamamlandı' })
    const o = core.reports.overview([listId])
    expect(o).toMatchObject({ total: 3, done: 1, open: 2, overdue: 1, dueToday: 1, dueThisWeek: 1, unassigned: 1, estimateMin: 60 })
    expect(o.byStatus.map((s) => [s.label, s.count])).toEqual([
      ['Yapılacak', 2],
      ['Tamamlandı', 1]
    ])
    expect(o.byAssignee[0]).toMatchObject({ key: meId, count: 1 })
    expect(o.lists[0]).toMatchObject({ total: 3, done: 1, overdue: 1 })
    expect(o.daily.at(-1)).toMatchObject({ date: today, created: 3, completed: 1 })

    core.tasks.update(t.id, { status: 'Devam ediyor' })
    const dur = core.reports.timeInStatus(t.id)
    expect(dur.map((d) => [d.status, d.current])).toEqual([
      ['Tamamlandı', false],
      ['Devam ediyor', true]
    ])
  })
})

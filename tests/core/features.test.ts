import { mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { describeRecurrence, nextOccurrence } from '../../src/core/recurrence'
import { setup } from '../helpers'

describe('yinelenme kuralları', () => {
  it('günlük, haftalık (günlerle), aylık (ay sonu) ve yıllık', () => {
    expect(nextOccurrence({ freq: 'daily', interval: 2 }, '2026-12-30')).toBe('2027-01-01')
    expect(nextOccurrence({ freq: 'weekly' }, '2026-12-03')).toBe('2026-12-10')
    // 3 Aralık 2026 Perşembe → Pazartesi(1) ve Cuma(5)
    expect(nextOccurrence({ freq: 'weekly', weekdays: [1, 5] }, '2026-12-03')).toBe('2026-12-04')
    expect(nextOccurrence({ freq: 'weekly', weekdays: [1, 5] }, '2026-12-04')).toBe('2026-12-07')
    expect(nextOccurrence({ freq: 'weekly', interval: 2, weekdays: [1] }, '2026-12-07')).toBe('2026-12-21')
    expect(nextOccurrence({ freq: 'monthly' }, '2027-01-31')).toBe('2027-02-28')
    expect(nextOccurrence({ freq: 'yearly' }, '2028-02-29')).toBe('2029-02-28')
    expect(nextOccurrence({ freq: 'daily' }, '2026-12-03T09:30')).toBe('2026-12-04T09:30')
    expect(nextOccurrence({ freq: 'daily', until: '2026-12-03' }, '2026-12-03')).toBeNull()
  })

  it('Türkçe açıklama', () => {
    expect(describeRecurrence({ freq: 'daily' })).toBe('Her gün')
    expect(describeRecurrence({ freq: 'weekly', interval: 2, weekdays: [5, 1] })).toBe('Her 2 haftada bir (Pazartesi, Cuma)')
  })

  it('tamamlanan yinelenen görev sonraki tekrarı oluşturur', () => {
    const { core, listId, meId } = setup()
    const t = core.tasks.create({
      listId,
      title: 'Haftalık rapor',
      dueDate: '2026-12-04',
      startDate: '2026-12-02',
      assigneeIds: [meId],
      tags: ['rapor'],
      recurrence: { freq: 'weekly' }
    })
    core.checklist.add({ taskId: t.id, text: 'Rakamları topla' })
    core.checklist.update(core.tasks.get(t.id).checklist[0].id, { done: true })
    core.tasks.update(t.id, { status: 'done' })
    const all = core.tasks.list({ listId })
    const next = all.find((x) => x.id !== t.id)!
    expect(next).toMatchObject({ title: 'Haftalık rapor', dueDate: '2026-12-11', startDate: '2026-12-09', assigneeIds: [meId], isRecurring: true })
    expect(next.status.type).toBe('open')
    expect(next.tags.map((x) => x.name)).toEqual(['rapor'])
    expect(core.tasks.get(next.id).checklist.map((c) => c.done)).toEqual([false])
    expect(core.tasks.get(t.id).recurrence).toBeNull()
  })
})

describe('zaman takibi', () => {
  it('başlat / durdur, tek çalışan zamanlayıcı, elle kayıt ve toplam süre', () => {
    const { core, db, listId } = setup()
    const a = core.tasks.create({ listId, title: 'A' })
    const b = core.tasks.create({ listId, title: 'B' })
    const e1 = core.time.start(a.id)
    expect(core.time.running()?.id).toBe(e1.id)
    db.prepare('UPDATE time_entries SET started_at = ? WHERE id = ?').run(new Date(Date.now() - 600_000).toISOString(), e1.id)
    core.time.start(b.id) // A'yı durdurur
    expect(core.time.running()?.taskId).toBe(b.id)
    expect(core.time.get(e1.id).durationSec).toBeGreaterThanOrEqual(599)
    core.time.stop()
    expect(core.time.running()).toBeNull()
    core.time.log(a.id, { minutes: 30, date: '2026-12-01', note: 'toplantı' })
    const sumA = core.tasks.summary(a.id).timeSpentSec
    expect(sumA).toBeGreaterThanOrEqual(600 + 1800 - 2)
    expect(core.time.list(a.id)).toHaveLength(2)
    expect(core.time.report('2026-12-01', '2026-12-01')).toHaveLength(1)
    expect(() => core.time.log(a.id, { minutes: 0 })).toThrow()
  })
})

describe('özel alanlar', () => {
  it('tür doğrulaması, açılır liste seçenekleri ve özet değerleri', () => {
    const { core, listId } = setup()
    const t = core.tasks.create({ listId, title: 'T' })
    const num = core.fields.create(listId, { name: 'Bütçe', type: 'number' })
    const dd = core.fields.create(listId, { name: 'Müşteri', type: 'dropdown', options: ['Acme', 'Beta'] })
    const cb = core.fields.create(listId, { name: 'Onaylı', type: 'checkbox' })
    const dt = core.fields.create(listId, { name: 'Teslim', type: 'date' })
    expect(core.fields.setValue(t.id, num.id, '1250,5')).toBe(1250.5)
    expect(() => core.fields.setValue(t.id, num.id, 'abc')).toThrow(/sayı/)
    const acme = dd.options[0].id
    expect(core.fields.setValue(t.id, dd.id, 'beta')).toBe(dd.options[1].id)
    core.fields.setValue(t.id, dd.id, acme)
    expect(() => core.fields.setValue(t.id, dd.id, 'Gama')).toThrow(/Seçenekler: Acme, Beta/)
    core.fields.setValue(t.id, cb.id, true)
    expect(() => core.fields.setValue(t.id, dt.id, '1 Ocak')).toThrow()
    const s = core.tasks.summary(t.id)
    expect(s.customValues).toEqual({ [num.id]: 1250.5, [dd.id]: acme, [cb.id]: true })
    expect(core.tasks.get(t.id).customFields.map((c) => c.field.name)).toEqual(['Bütçe', 'Müşteri', 'Onaylı', 'Teslim'])
    // seçenek silinince değer temizlenir
    core.fields.update(dd.id, { options: [{ id: dd.options[1].id, name: 'Beta' }] })
    expect(core.tasks.summary(t.id).customValues[dd.id]).toBeUndefined()
    core.fields.setValue(t.id, num.id, null)
    expect(core.tasks.summary(t.id).customValues[num.id]).toBeUndefined()
  })
})

describe('ekler', () => {
  let dir: string
  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), 'pusula-att-'))
    process.env.PUSULA_DATA = join(dir, 'data')
  })
  afterAll(() => {
    delete process.env.PUSULA_DATA
    rmSync(dir, { recursive: true, force: true })
  })

  it('dosyayı veri klasörüne kopyalar ve silince kaldırır', () => {
    const { core, listId } = setup()
    const t = core.tasks.create({ listId, title: 'T' })
    const src = join(dir, 'rapor.pdf')
    writeFileSync(src, 'PDF içeriği')
    const a = core.attachments.add(t.id, src)
    expect(a).toMatchObject({ fileName: 'rapor.pdf', mime: 'application/pdf', size: Buffer.byteLength('PDF içeriği') })
    expect(a.path.startsWith(join(dir, 'data', 'attachments'))).toBe(true)
    expect(readFileSync(a.path, 'utf8')).toBe('PDF içeriği')
    core.attachments.remove(a.id)
    expect(existsSync(a.path)).toBe(false)
    expect(() => core.attachments.add(t.id, join(dir, 'yok.txt'))).toThrow(/bulunamadı/)
  })
})

describe('hatırlatıcılar', () => {
  it('zamanı geleni verir, gösterilince tekrar vermez, tamamlanan görevi atlar', () => {
    const { core, listId } = setup()
    const t = core.tasks.create({ listId, title: 'Ara' })
    const done = core.tasks.create({ listId, title: 'Bitti', status: 'done' })
    const r = core.reminders.add(t.id, '2026-12-03T10:00')
    core.reminders.add(done.id, '2026-12-03T10:00')
    core.reminders.add(t.id, '2026-12-05')
    expect(core.reminders.due('2026-12-03T09:59')).toHaveLength(0)
    expect(core.reminders.due('2026-12-03T10:00').map((x) => x.id)).toEqual([r.id])
    core.reminders.markFired(r.id)
    expect(core.reminders.due('2026-12-03T23:00')).toHaveLength(0)
    expect(core.reminders.list(t.id).map((x) => x.remindAt)).toEqual(['2026-12-03T10:00', '2026-12-05T09:00'])
  })
})

describe('şablonlar', () => {
  it('görev şablonu alt görev ve kontrol listesiyle uygulanır', () => {
    const { core, listId } = setup()
    const t = core.tasks.create({ listId, title: 'Yeni müşteri', priority: 2, tags: ['satış'] })
    core.checklist.add({ taskId: t.id, text: 'Sözleşme' })
    core.tasks.create({ listId, parentId: t.id, title: 'Karşılama e-postası' })
    const tpl = core.templates.saveTask(t.id, 'Müşteri açılışı')
    const copy = core.templates.applyTask(tpl.id, { listId, title: 'Acme açılışı' })
    expect(copy).toMatchObject({ title: 'Acme açılışı', priority: 2 })
    expect(copy.tags.map((x) => x.name)).toEqual(['satış'])
    expect(copy.checklist.map((c) => c.text)).toEqual(['Sözleşme'])
    expect(copy.subtasks.map((s) => s.title)).toEqual(['Karşılama e-postası'])
  })

  it('liste şablonu durumları, özel alanları ve görevleri taşır', () => {
    const { core, listId, spaceId } = setup()
    core.statuses.create(listId, { name: 'Beklemede', color: '#f59e0b', type: 'active' })
    core.fields.create(listId, { name: 'Kaynak', type: 'dropdown', options: ['Web', 'Telefon'] })
    core.tasks.create({ listId, title: 'İlk temas' })
    const tpl = core.templates.saveList(listId, 'Satış hattı')
    const l = core.templates.applyList(tpl.id, { spaceId, name: 'Satış 2027' })
    expect(core.statuses.list(l.id).map((s) => s.name)).toContain('Beklemede')
    expect(core.fields.list(l.id).map((f) => [f.name, f.options.map((o) => o.name)])).toEqual([['Kaynak', ['Web', 'Telefon']]])
    expect(core.tasks.list({ listId: l.id }).map((t) => t.title)).toEqual(['İlk temas'])
    expect(core.templates.list('list')).toHaveLength(1)
  })
})

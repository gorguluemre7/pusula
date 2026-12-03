import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { backupNow, ensureDailyBackup, listBackups, pruneBackups } from '../../src/core/backup'
import { parseCsv } from '../../src/core/csv'
import { guessMapping, parseDateValue, parseList, parseMinutes, parsePriority } from '../../src/core/repos/importer'
import { openDatabase } from '../../src/core/db/connection'
import { setup } from '../helpers'

describe('CSV ayrıştırıcı', () => {
  it('tırnak, kaçış, satır içi yeni satır ve BOM', () => {
    const { headers, rows } = parseCsv('﻿Task Name,Task Content,Tags\r\n"Bir, iki","Satır 1\nSatır ""2""",[a, b]\nÜç,,\n')
    expect(headers).toEqual(['Task Name', 'Task Content', 'Tags'])
    expect(rows).toHaveLength(2)
    expect(rows[0]['Task Name']).toBe('Bir, iki')
    expect(rows[0]['Task Content']).toBe('Satır 1\nSatır "2"')
    expect(rows[1]['Task Name']).toBe('Üç')
  })
  it('noktalı virgül ayırıcıyı tanır', () => {
    expect(parseCsv('a;b\n1;2').rows[0]).toEqual({ a: '1', b: '2' })
  })
})

describe('ClickUp değer dönüştürücüler', () => {
  it('tarih, öncelik, liste ve süre', () => {
    expect(parseDateValue('2026-12-05')).toBe('2026-12-05')
    expect(parseDateValue('05.12.2026')).toBe('2026-12-05')
    expect(parseDateValue('Saturday, December 5th 2026')).toBe('2026-12-05')
    expect(parseDateValue(String(new Date(2026, 11, 5, 12).getTime()))).toBe('2026-12-05')
    expect(parseDateValue('')).toBeNull()
    expect(parsePriority('urgent')).toBe(1)
    expect(parsePriority('LOW')).toBe(4)
    expect(parsePriority('')).toBeNull()
    expect(parseList('[Ayşe, Mehmet]')).toEqual(['Ayşe', 'Mehmet'])
    expect(parseList('["x","y"]')).toEqual(['x', 'y'])
    expect(parseMinutes('5400000')).toBe(90)
    expect(parseMinutes('1h 30m')).toBe(90)
    expect(parseMinutes('45')).toBe(45)
  })
  it('ClickUp başlıklarını otomatik eşler', () => {
    const m = guessMapping(['Task ID', 'Task Name', 'Status', 'List Name', 'Space Name', 'Parent ID', 'Due Date'])
    expect(m).toMatchObject({ taskId: 'Task ID', title: 'Task Name', status: 'Status', list: 'List Name', space: 'Space Name', parentId: 'Parent ID', dueDate: 'Due Date' })
  })
})

describe('ClickUp içe aktarma', () => {
  const csv = [
    'Task ID,Task Name,Task Content,Status,Priority,Due Date,Assignees,Tags,Space Name,Folder Name,List Name,Parent ID,Checklists,Time Spent',
    'a1,Web sitesi yayını,Açıklama,in progress,high,2026-12-10,[Ayşe],[web],Müşteri X,Projeler,Sprint 1,,"[""Alan adı"",""SSL""]",3600000',
    'a2,Logo,,complete,low,,[Ayşe; Ben],[],Müşteri X,Projeler,Sprint 1,a1,,',
    'a3,Toplantı,,to do,,,,,Müşteri X,,Genel,,,',
    ',,,,,,,,,,,,,'
  ].join('\n')

  it('Alan/Klasör/Liste yapısını, durumları, kişileri ve alt görevleri kurar', () => {
    const { core } = setup()
    const { rows, headers } = parseCsv(csv)
    const r = core.importer.rows(rows, guessMapping(headers) as never, { mode: 'hierarchy' })
    expect(r).toMatchObject({ tasks: 3, spaces: 1, folders: 1, lists: 2, skipped: 1, errors: [] })
    const space = core.spaces.list().find((s) => s.name === 'Müşteri X')!
    const sprint = core.lists.list({ spaceId: space.id }).find((l) => l.name === 'Sprint 1')!
    expect(sprint.folderId).not.toBeNull()
    const st = core.statuses.list(sprint.id)
    expect(st.map((s) => [s.name, s.type])).toEqual([
      ['in progress', 'active'],
      ['complete', 'done']
    ])
    const parent = core.tasks.list({ listId: sprint.id })[0]
    expect(parent.title).toBe('Web sitesi yayını')
    expect(parent.priority).toBe(2)
    expect(parent.dueDate).toBe('2026-12-10')
    expect(parent.tags.map((t) => t.name)).toEqual(['web'])
    expect(parent.checklistTotal).toBe(2)
    expect(parent.timeSpentSec).toBe(3600)
    expect(parent.subtaskCount).toBe(1)
    const ayse = core.users.findByName('Ayşe')[0]
    expect(parent.assigneeIds).toEqual([ayse.id])
    // "Ben" mevcut kullanıcıyla eşleşir, yenisi oluşturulmaz
    const child = core.tasks.list({ parentId: parent.id })[0]
    expect(child.assigneeIds.sort()).toEqual([ayse.id, core.users.me()!.id].sort())
    expect(child.status.type).toBe('done')
  })

  it('tek liste modunda eksik durumları tipine göre eşler', () => {
    const { core, listId } = setup()
    const { rows, headers } = parseCsv(csv)
    const r = core.importer.rows(rows, guessMapping(headers) as never, { mode: 'single', listId })
    expect(r.tasks).toBe(3)
    const names = core.tasks.list({ listId, includeDone: true, parentId: 'all' }).map((t) => t.status.name)
    expect(names.sort()).toEqual(['Devam ediyor', 'Tamamlandı', 'Yapılacak'].sort())
  })
})

describe('JSON dışa / içe aktarma', () => {
  it('veriyi kopya olarak ekler: yeni kimlikler, kaydırılmış numaralar, eşleşen kişiler', () => {
    const a = setup()
    const t = a.core.tasks.create({ listId: a.listId, title: 'Ana görev', assigneeIds: [a.meId], tags: ['önemli'] })
    a.core.tasks.create({ listId: a.listId, parentId: t.id, title: 'Alt' })
    a.core.checklist.add({ taskId: t.id, text: 'madde' })
    a.core.docs.create({ taskId: t.id, title: 'Plan', content: '# Plan' })
    const file = JSON.parse(JSON.stringify(a.core.transfer.exportData()))

    const b = setup()
    b.core.tasks.create({ listId: b.listId, title: 'Mevcut' })
    const r = b.core.transfer.importData(file)
    expect(r).toMatchObject({ workspaces: 1, tasks: 2, docs: 1 })
    expect(b.core.workspaces.list().map((w) => w.name)).toContain('Çalışma Alanım (içe aktarıldı)')
    const imported = b.core.tasks.list({ text: 'Ana görev' })[0]
    expect(imported.id).not.toBe(t.id)
    expect(imported.num).toBe(t.num + 1)
    expect(imported.assigneeIds).toEqual([b.meId])
    expect(imported.tags.map((x) => x.name)).toEqual(['önemli'])
    expect(imported.subtaskCount).toBe(1)
    expect(imported.checklistTotal).toBe(1)
    expect(b.core.docs.list({ taskId: imported.id })).toHaveLength(1)
    expect(b.core.users.list().filter((u) => u.name === 'Ben')).toHaveLength(1)
    // aynı dosya ikinci kez de içe aktarılabilir
    expect(b.core.transfer.importData(file).tasks).toBe(2)
    expect(b.db.pragma('foreign_key_check')).toEqual([])
  })
  it('geçersiz dosyayı reddeder', () => {
    const { core } = setup()
    expect(() => core.transfer.importData({ foo: 1 } as never)).toThrow(/PUSULA/)
  })
})

describe('yedekler', () => {
  it('günlük yedek alır, tekrar almaz, eski yedekleri budar', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'pusula-bak-'))
    try {
      const { db, core } = setup()
      core.tasks.create({ listId: core.lists.list()[0].id, title: 'yedeklenecek' })
      const first = await ensureDailyBackup(db, dir)
      expect(first).not.toBeNull()
      expect(await ensureDailyBackup(db, dir)).toBeNull()
      const copy = openDatabase(first!.file)
      expect((copy.prepare('SELECT COUNT(*) AS n FROM tasks').get() as { n: number }).n).toBe(1)
      copy.close()
      await backupNow(db, { dir, manual: true })
      expect(listBackups(dir)).toHaveLength(2)
      pruneBackups(dir, 0)
      expect(listBackups(dir).filter((b) => !b.name.match(/-\d{6}\.db$/))).toHaveLength(0)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})

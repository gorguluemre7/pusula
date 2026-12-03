import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { createCore, openCore } from '../../src/core'
import { setup } from '../helpers'

const agentSetup = () => {
  const f = setup('mcp')
  const agent = f.core.agent.agentUser()!
  return { ...f, agentId: agent.id }
}

describe('ajan kuyruğu', () => {
  it('ajan kullanıcısı ilk açılışta oluşur', () => {
    const { core } = setup()
    expect(core.agent.agentUser()).toMatchObject({ name: 'Claude Code', isAgent: true })
    expect(core.agent.ensureAgentUser().id).toBe(core.agent.agentUser()!.id)
  })

  it('yalnız ajana atanmış, açık, bağımlılığı bitmiş ve başlama tarihi gelmiş görevleri sıralar', () => {
    const { core, listId, agentId, meId } = agentSetup()
    const a = core.tasks.create({ listId, title: 'A — düşük', priority: 4, assigneeIds: [agentId] })
    const b = core.tasks.create({ listId, title: 'B — acil', priority: 1, assigneeIds: [agentId] })
    core.tasks.create({ listId, title: 'Bana ait', assigneeIds: [meId] })
    core.tasks.create({ listId, title: 'Devam eden', status: 'active', assigneeIds: [agentId] })
    core.tasks.create({ listId, title: 'Gelecekte', startDate: '2999-01-01', assigneeIds: [agentId] })
    const c = core.tasks.create({ listId, title: 'C — B’ye bağlı', priority: 1, assigneeIds: [agentId] })
    core.dependencies.add(c.id, b.id)
    expect(core.agent.queue().map((t) => t.title)).toEqual(['B — acil', 'A — düşük'])
    core.tasks.update(b.id, { status: 'done' })
    expect(core.agent.queue().map((t) => t.id)).toEqual([c.id, a.id])
  })

  it('tamamlanmamış alt görevi olan üst görev beklemede kalır (önce adımlar)', () => {
    const { core, listId, agentId } = agentSetup()
    const plan = core.tasks.create({ listId, title: 'Plan', assigneeIds: [agentId] })
    const step = core.tasks.create({ listId, parentId: plan.id, title: 'Adım 1', assigneeIds: [agentId] })
    expect(core.agent.queue().map((t) => t.id)).toEqual([step.id])
    core.tasks.update(step.id, { status: 'done' })
    expect(core.agent.queue().map((t) => t.id)).toEqual([plan.id])
  })

  it('üst görevi bir bağımlılığı bekliyorsa alt görevleri de bekler', () => {
    const { core, listId, agentId } = agentSetup()
    const first = core.tasks.create({ listId, title: 'Önce', assigneeIds: [agentId] })
    const second = core.tasks.create({ listId, title: 'Sonra', assigneeIds: [agentId] })
    const sub = core.tasks.create({ listId, parentId: second.id, title: 'Sonra/alt', assigneeIds: [agentId] })
    core.dependencies.add(second.id, first.id)
    expect(core.agent.queue().map((t) => t.id)).toEqual([first.id])
    core.tasks.update(first.id, { status: 'done' })
    expect(core.agent.queue().map((t) => t.id)).toEqual([sub.id])
  })

  it('claim görevi alır, durumu "Devam ediyor" yapar, talimata belgeleri ve proje klasörünü ekler', () => {
    const { core, listId, agentId } = agentSetup()
    core.lists.update(listId, { workdir: 'E:\\Projeler\\site' })
    const t = core.tasks.create({ listId, title: 'Giriş sayfası', description: 'React ile giriş formu yap', assigneeIds: [agentId] })
    core.checklist.add({ taskId: t.id, text: 'Form doğrulama' })
    core.docs.create({ listId, title: 'Mimari', content: 'Vite + React kullanılıyor' })
    core.docs.create({ taskId: t.id, title: 'Tasarım notu', content: 'Koyu tema' })
    const job = core.agent.claim()!
    expect(job.task.id).toBe(t.id)
    expect(job.task.status.type).toBe('active')
    expect(job.workdir).toBe('E:\\Projeler\\site')
    expect(job.docs.map((d) => d.title).sort()).toEqual(['Mimari', 'Tasarım notu'])
    expect(job.prompt).toContain('React ile giriş formu yap')
    expect(job.prompt).toContain('Vite + React kullanılıyor')
    expect(job.prompt).toContain(job.run.id)
    expect(core.agent.claim()).toBeNull() // kuyruk boş: aynı görev ikinci kez alınmaz
    expect(() => core.agent.claim({ taskRef: t.id })).toThrow(/zaten/)
  })

  it('Alan klasörü liste klasörü yoksa kullanılır', () => {
    const { core, listId, spaceId, agentId } = agentSetup()
    core.spaces.update(spaceId, { workdir: 'C:\\repo' })
    core.tasks.create({ listId, title: 'X', assigneeIds: [agentId] })
    expect(core.agent.claim()!.workdir).toBe('C:\\repo')
  })

  it('ilerleme günlüğe yazılır ve kontrol maddeleri işaretlenir', () => {
    const { core, listId, agentId } = agentSetup()
    const t = core.tasks.create({ listId, title: 'T', assigneeIds: [agentId] })
    core.checklist.add({ taskId: t.id, text: 'Testleri yaz' })
    const job = core.agent.claim()!
    const run = core.agent.progress(job.run.id, { message: 'Bileşen oluşturuldu', checkItems: ['testleri'] })
    expect(run.log).toContain('Bileşen oluşturuldu')
    expect(core.tasks.get(t.id).checklist[0].done).toBe(true)
  })

  it('complete görevi İncelemede’ye taşır ve özeti ajan yorumu olarak ekler', () => {
    const { core, listId, agentId } = agentSetup()
    const t = core.tasks.create({ listId, title: 'T', assigneeIds: [agentId] })
    const job = core.agent.claim()!
    core.agent.complete(job.run.id, { summary: 'login.tsx eklendi, testler geçti' })
    const after = core.tasks.get(t.id)
    expect(after.status.type).toBe('review')
    expect(after.comments.at(-1)).toMatchObject({ userId: agentId, source: 'mcp' })
    expect(after.comments.at(-1)!.body).toContain('login.tsx eklendi')
    expect(core.agent.runs(t.id)[0]).toMatchObject({ status: 'succeeded', summary: 'login.tsx eklendi, testler geçti' })
    expect(() => core.agent.complete(job.run.id, { summary: 'tekrar' })).toThrow(/kapanmış/)
  })

  it('fail (retry=false) görevi açığa alır ve ajandan alıp bana atar', () => {
    const { core, listId, agentId, meId } = agentSetup()
    const t = core.tasks.create({ listId, title: 'T', assigneeIds: [agentId] })
    const job = core.agent.claim()!
    core.agent.fail(job.run.id, { reason: 'Derleme hatası' })
    const after = core.tasks.get(t.id)
    expect(after.status.type).toBe('open')
    expect(after.assigneeIds).toEqual([meId])
    expect(after.comments.at(-1)!.body).toContain('Derleme hatası')
    expect(core.agent.queue()).toHaveLength(0)
  })

  it('fail (retry=true) görevi kuyruğa geri koyar; ikinci başarısızlıktan sonra bana atar', () => {
    const { core, listId, agentId, meId } = agentSetup()
    const t = core.tasks.create({ listId, title: 'T', assigneeIds: [agentId] })
    core.agent.fail(core.agent.claim()!.run.id, { reason: 'geçici', retry: true })
    expect(core.agent.queue().map((x) => x.id)).toEqual([t.id])
    core.agent.fail(core.agent.claim()!.run.id, { reason: 'yine', retry: true })
    expect(core.tasks.get(t.id).assigneeIds).toEqual([meId])
  })

  it('sinyal kesilen çalıştırma zaman aşımına uğrar ve görev yeniden kuyruğa döner', () => {
    const { core, db, listId, agentId } = agentSetup()
    const t = core.tasks.create({ listId, title: 'T', assigneeIds: [agentId] })
    const job = core.agent.claim()!
    db.prepare('UPDATE agent_runs SET heartbeat_at = ? WHERE id = ?').run(new Date(Date.now() - 3600_000).toISOString(), job.run.id)
    const again = core.agent.claim({ staleMinutes: 30 })!
    expect(again.task.id).toBe(t.id)
    expect(again.previousRuns[0]).toMatchObject({ status: 'failed' })
  })

  it('cancel görevi açık duruma döndürür', () => {
    const { core, listId, agentId } = agentSetup()
    const t = core.tasks.create({ listId, title: 'T', assigneeIds: [agentId] })
    core.agent.cancel(core.agent.claim()!.run.id)
    expect(core.tasks.get(t.id).status.type).toBe('open')
    expect(core.agent.active()).toHaveLength(0)
    // durdurulan iş hemen yeniden kuyruğa girmez
    expect(core.tasks.get(t.id).assigneeIds).not.toContain(agentId)
    expect(core.agent.queue()).toHaveLength(0)
  })

  it('iki bağlantı aynı anda claim etse bile görev bir kez alınır', () => {
    const dir = mkdtempSync(join(tmpdir(), 'pusula-agent-'))
    try {
      const file = join(dir, 'data.db')
      const a = openCore('mcp', file)
      const b = openCore('cli', file)
      const listId = a.core.lists.list()[0].id
      a.core.tasks.create({ listId, title: 'Tek', assigneeIds: [a.core.agent.agentUser()!.id] })
      const j1 = a.core.agent.claim()
      const j2 = createCore(b.db, 'cli').agent.claim()
      expect(j1).not.toBeNull()
      expect(j2).toBeNull()
      a.db.close()
      b.db.close()
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})

describe('belgeler', () => {
  it('oluşturur, numarayla bulur, görevden liste ve Alan’ı türetir', () => {
    const { core, listId, spaceId } = setup()
    const t = core.tasks.create({ listId, title: 'T' })
    const d = core.docs.create({ taskId: `#${t.num}`, title: 'İş planı', content: '1. Adım' })
    expect(d).toMatchObject({ taskId: t.id, listId, spaceId, num: 1 })
    expect(core.docs.get('D1').title).toBe('İş planı')
    expect(core.docs.list({ taskId: t.id })).toHaveLength(1)
  })

  it('alt sayfa, içerik ekleme ve döngü kontrolü', () => {
    const { core, spaceId } = setup()
    const root = core.docs.create({ spaceId, title: 'Kök' })
    const child = core.docs.create({ parentId: root.id, title: 'Alt' })
    expect(child.spaceId).toBe(spaceId)
    expect(core.docs.list({ parentId: null }).map((d) => [d.title, d.childCount])).toEqual([['Kök', 1]])
    core.docs.update(child.id, { appendContent: 'satır 1' })
    expect(core.docs.update(child.id, { appendContent: 'satır 2' }).content).toBe('satır 1\nsatır 2')
    expect(() => core.docs.update(root.id, { parentId: child.id })).toThrow(/alt sayfasının/)
  })

  it('tam metin arar (Türkçe duyarsız) ve çöp kutusuna gider', () => {
    const { core, spaceId } = setup()
    const d = core.docs.create({ spaceId, title: 'Dağıtım süreci', content: 'Sunucuya ışık hızında yükleme' })
    expect(core.docs.list({ text: 'isik' })).toHaveLength(1)
    expect(core.docs.list({ text: 'dagitim' })).toHaveLength(1)
    core.docs.remove(d.id)
    expect(core.docs.list({ spaceId })).toHaveLength(0)
    expect(core.trash.list().map((x) => x.type)).toContain('doc')
    core.trash.restore('doc', d.id)
    expect(core.docs.list({ spaceId })).toHaveLength(1)
  })
})

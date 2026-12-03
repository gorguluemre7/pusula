import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { describe, expect, it } from 'vitest'
import { createMcpServer } from '../../src/mcp/server'
import { parseDateInput, parsePriorityInput, createResolver } from '../../src/core/resolve'
import { localToday, shiftByDays } from '../../src/core/recurrence'
import { setup } from '../helpers'

async function connect() {
  const f = setup('mcp')
  const server = createMcpServer(f.core, { tx: (fn) => f.db.transaction(fn)() })
  const [a, b] = InMemoryTransport.createLinkedPair()
  const client = new Client({ name: 'test', version: '1' })
  await Promise.all([server.connect(a), client.connect(b)])
  const call = async (name: string, args: Record<string, unknown> = {}) => {
    const r = (await client.callTool({ name, arguments: args })) as { isError?: boolean; content: { text: string }[] }
    return { error: !!r.isError, text: r.content[0].text, json: () => JSON.parse(r.content[0].text) }
  }
  return { ...f, client, call }
}

describe('ad çözümleme', () => {
  it('tarih ve öncelik girişleri', () => {
    const today = localToday()
    expect(parseDateInput('bugün')).toBe(today)
    expect(parseDateInput('yarın')).toBe(shiftByDays(today, 1))
    expect(parseDateInput('+3')).toBe(shiftByDays(today, 3))
    expect(parseDateInput('2026-12-31 9:30')).toBe('2026-12-31T09:30')
    expect(parseDateInput('31.12.2026')).toBe('2026-12-31')
    expect(parseDateInput('')).toBeNull()
    expect(() => parseDateInput('belki')).toThrow(/anlaşılamadı/)
    expect(parsePriorityInput('Yüksek')).toBe(2)
    expect(() => parsePriorityInput('çok')).toThrow()
  })
  it('liste, alan ve kişi adları', () => {
    const { core, spaceId, listId, meId } = setup()
    const R = createResolver(core)
    expect(R.listId('görevler')).toBe(listId)
    expect(R.listId('Genel / Görevler')).toBe(listId)
    expect(R.spaceId('genel')).toBe(spaceId)
    expect(R.userId('ben')).toBe(meId)
    expect(R.userId('Claude Code')).toBe(core.agent.agentUser()!.id)
    const other = core.spaces.create({ name: 'İş' })
    core.lists.create({ spaceId: other.id, name: 'Görevler' })
    expect(() => R.listId('Görevler')).toThrow(/birden çok/)
    expect(() => R.listId('yok')).toThrow(/Mevcut listeler/)
  })
})

describe('MCP sunucusu', () => {
  it('istenen tüm araçları sunar', async () => {
    const { client } = await connect()
    const names = (await client.listTools()).tools.map((t) => t.name)
    for (const n of ['list_spaces', 'list_lists', 'search_tasks', 'get_task', 'create_task', 'update_task', 'delete_task', 'add_comment', 'create_list', 'move_task', 'log_time', 'list_hierarchy', 'list_statuses', 'list_members', 'create_tasks_bulk', 'get_overdue_and_today', 'create_doc', 'claim_agent_task', 'complete_agent_task'])
      expect(names).toContain(n)
  })

  it('plan → görevler → ajan döngüsü', async () => {
    const { call, core } = await connect()
    const bulk = await call('create_tasks_bulk', {
      list: 'Görevler',
      assign_to_agent: true,
      sequential: true,
      plan_doc: { title: 'Plan', content: '# Plan' },
      tasks: [{ title: 'Bir', checklist: ['a'] }, { title: 'İki', subtasks: [{ title: 'İki/alt' }] }]
    })
    expect(bulk.error).toBe(false)
    expect(bulk.json().created).toBe(2)
    expect((await call('list_agent_queue')).json().tasks.map((t: { title: string }) => t.title)).toEqual(['Bir'])
    const claim = await call('claim_agent_task')
    const runId = /run_id: (\S+)/.exec(claim.text)![1]
    expect(claim.text).toContain('Belge D1: Plan')
    expect((await call('report_agent_progress', { run_id: runId, check_items: ['a'] })).error).toBe(false)
    expect((await call('complete_agent_task', { run_id: runId, summary: 'Bitti', done: true })).error).toBe(false)
    expect(core.tasks.get(1).status.type).toBe('done')
    expect((await call('list_agent_queue')).json().tasks.map((t: { title: string }) => t.title)).toEqual(['İki/alt'])
  })

  it('görev CRUD, ad çözümleme ve hata mesajları', async () => {
    const { call, core } = await connect()
    const c = await call('create_task', { list: 'Görevler', title: 'Rapor', due: 'yarın', priority: 'acil', assignees: ['ben'], tags: ['x'], subtasks: ['s1'] })
    expect(c.json().created).toBe('#1')
    const u = await call('update_task', { task: '#1', status: 'Devam ediyor', append_description: 'not', add_checklist: ['m'], check_items: ['m'] })
    expect(u.json().status).toBe('Devam ediyor')
    expect(u.json().checklistItems).toEqual(['[x] m'])
    expect((await call('search_tasks', { query: 'rapor', priority: 'acil' })).json().count).toBe(1)
    await call('create_list', { space: 'Genel', name: 'Arşiv' })
    expect((await call('move_task', { task: '1', list: 'Arşiv' })).json().list).toBe('Arşiv')
    expect((await call('log_time', { task: '#1', minutes: 15 })).error).toBe(false)
    expect(core.tasks.get(1).timeSpentSec).toBe(900)
    const bad = await call('update_task', { task: '#99' })
    expect(bad.error).toBe(true)
    expect(bad.text).toMatch(/bulunamadı/)
    expect((await call('delete_task', { task: '#1' })).error).toBe(false)
    expect(core.trash.list().length).toBeGreaterThan(0)
  })

  it('sprint, durum düzeni, kilometre taşı, genel bakış ve otomasyon araçları', async () => {
    const { call, core } = await connect()
    const sp = await call('create_sprints', { space: 'Genel', folder: 'Demo', prefix: 'H', count: 2, start: '2026-11-23' })
    expect(sp.json().map((l: { list: string; end: string }) => [l.list, l.end])).toEqual([
      ['H 1', '2026-11-29'],
      ['H 2', '2026-12-06']
    ])
    const st = await call('set_statuses', {
      list: 'H 1',
      apply_to: 'folder',
      statuses: [
        { name: 'yapılacak', type: 'open' },
        { name: 'yapılıyor', type: 'active' },
        { name: 'blocked', type: 'active', color: '#e5484d' },
        { name: 'test', type: 'review' },
        { name: 'submit edildi', type: 'done' }
      ]
    })
    expect(st.error).toBe(false)
    expect(st.json().appliedToOtherLists).toBe(1)
    expect(core.statuses.list(core.lists.findByName('H 2')[0].id).map((s) => s.name)).toEqual(['yapılacak', 'yapılıyor', 'blocked', 'test', 'submit edildi'])

    const auto = await call('create_automation', {
      name: 'test olunca bana ata',
      list: 'H 1',
      trigger: { type: 'status_changed', to: 'test' },
      actions: [{ type: 'add_assignee', user: 'ben' }, { type: 'add_comment', text: 'teste hazır' }]
    })
    expect(auto.error).toBe(false)
    await call('create_task', { list: 'H 1', title: 'Boss faz 1', milestone: true, due: '2027-01-03' })
    await call('create_task', { list: 'H 1', title: 'Hasar sistemi' })
    const u = await call('update_task', { task: '#2', status: 'test' })
    expect(u.json().assignees).toEqual(['Ben'])
    const ov = (await call('get_overview', { space: 'Genel', folder: 'Demo' })).json()
    expect(ov).toMatchObject({ total: 2, open: 2 })
    expect(ov.milestones[0]).toMatchObject({ ref: '#1', title: 'Boss faz 1' })
    expect((await call('list_automations')).json()[0].runs).toBe(1)
    expect((await call('rollover_sprint', { list: 'H 1' })).text).toMatch(/2 görev "H 2"/)
    expect((await call('update_list', { list: 'H 2', end: '2026-12-10' })).json().end).toBe('2026-12-10')
  })
})

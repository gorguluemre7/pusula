import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'
import type { Core } from '../core'
import { createResolver, parseDateInput, parsePriorityInput } from '../core/resolve'
import type { TaskDetail, TaskSummary } from '../core/types'
import { localToday, shiftByDays } from '../core/recurrence'

const PRIORITY_LABEL: Record<number, string> = { 1: 'acil', 2: 'yüksek', 3: 'normal', 4: 'düşük' }

export const SERVER_INSTRUCTIONS = `PUSULA: kullanıcının bu bilgisayardaki çevrimdışı proje ve görev yöneticisi (Çalışma Alanı > Alan > Klasör > Liste > Görev > Alt görev).

Görevler "#12" biçiminde numarayla, belgeler "D3" biçiminde anılır. Liste, alan ve kişi parametrelerine kimlik yerine ad yazılabilir ("Görevler", "Alan / Liste"). Kişi olarak "ben" ve "Claude Code" kullanılabilir. Tarihler: 2026-12-31, "2026-12-31 14:00", bugün, yarın, +3, cuma.

PLANLAMA (ör. Claude Desktop): Kullanıcı bir iş planı istediğinde önce list_hierarchy ile yapıyı gör. Planı create_doc ile belge olarak kaydet, uygulanacak adımları create_tasks_bulk ile görevlere dönüştür. Her görevin açıklamasına, başka bağlam olmadan uygulanabilecek kadar net talimat ve kabul ölçütleri yaz. Terminaldeki Claude Code'un otomatik yapmasını istediğin görevleri "Claude Code"a ata (assign_to_agent: true); sıralı yapılması gerekenler için sequential: true veya blocked_by kullan. Ajanın çalışacağı proje klasörünü set_workdir ile listeye/alana tanımla.

UYGULAMA (ör. Claude Code): claim_agent_task sıradaki işi alır ve tam talimatı döndürür. İş sırasında report_agent_progress ile ilerlemeyi bildir (tamamlanan kontrol maddelerini check_items ile işaretle). Bitince complete_agent_task ile özet ver; yapamazsan fail_agent_task ile nedenini yaz. Kullanıcının onayı gereken bir karar varsa fail_agent_task ile soruyu yaz.`

type Content = { content: { type: 'text'; text: string }[]; isError?: boolean }
const json = (data: unknown): Content => ({ content: [{ type: 'text', text: JSON.stringify(data, null, 2) }] })
const text = (t: string): Content => ({ content: [{ type: 'text', text: t }] })

export function createMcpServer(core: Core, opts: { version?: string; tx?: <T>(fn: () => T) => T } = {}): McpServer {
  const version = opts.version ?? '0.1.0'
  const tx = opts.tx ?? (<T,>(fn: () => T) => fn())
  const server = new McpServer({ name: 'pusula', version }, { instructions: SERVER_INSTRUCTIONS })
  const R = createResolver(core)

  const names = () => {
    const users = new Map(core.users.list().map((u) => [u.id, u.name]))
    const lists = new Map(core.lists.list().map((l) => [l.id, l.name]))
    return { users, lists }
  }
  const brief = (t: TaskSummary, n = names()) => ({
    ref: `#${t.num}`,
    title: t.title,
    status: t.status.name,
    ...(t.priority ? { priority: PRIORITY_LABEL[t.priority] } : {}),
    ...(t.startDate ? { start: t.startDate } : {}),
    ...(t.dueDate ? { due: t.dueDate } : {}),
    ...(t.assigneeIds.length ? { assignees: t.assigneeIds.map((id) => n.users.get(id) ?? id) } : {}),
    ...(t.tags.length ? { tags: t.tags.map((x) => x.name) } : {}),
    list: n.lists.get(t.listId),
    ...(t.subtaskCount ? { subtasks: `${t.subtaskDoneCount}/${t.subtaskCount}` } : {}),
    ...(t.checklistTotal ? { checklist: `${t.checklistDone}/${t.checklistTotal}` } : {}),
    ...(t.parentId ? { parentId: t.parentId } : {}),
    id: t.id
  })
  const detail = (t: TaskDetail) => {
    const n = names()
    return {
      ...brief(t, n),
      description: t.description,
      space: core.spaces.get(t.list.spaceId).name,
      ...(t.estimateMin ? { estimateMinutes: t.estimateMin } : {}),
      timeSpentMinutes: Math.round(t.timeSpentSec / 60),
      ...(t.recurrence ? { recurrence: t.recurrence } : {}),
      ...(t.parent ? { parent: `#${t.parent.num} ${t.parent.title}` } : {}),
      subtaskList: t.subtasks.map((s) => `#${s.num} [${s.status.name}] ${s.title}`),
      checklistItems: t.checklist.map((c) => `${c.done ? '[x]' : '[ ]'} ${c.text}`),
      blockedBy: t.blockedBy.map((b) => `#${b.num} ${b.title} (${b.statusType === 'done' ? 'bitti' : 'açık'})`),
      blocking: t.blocking.map((b) => `#${b.num} ${b.title}`),
      customFields: Object.fromEntries(t.customFields.filter((f) => f.value !== null && f.value !== undefined).map((f) => [f.field.name, f.field.type === 'dropdown' ? f.field.options.find((o) => o.id === f.value)?.name : f.value])),
      comments: t.comments.slice(-20).map((c) => ({ by: (c.userId && n.users.get(c.userId)) || c.source, at: c.createdAt, text: c.body })),
      docs: core.docs.list({ taskId: t.id }).map((d) => `D${d.num} ${d.title}`),
      url: `pusula://task/${t.num}`
    }
  }

  /** Hataları MCP hata yanıtına çevirir */
  const tool = <S extends z.ZodRawShape>(name: string, description: string, shape: S, fn: (a: z.infer<z.ZodObject<S>>) => Content | Promise<Content>, annotations: { readOnlyHint?: boolean; destructiveHint?: boolean } = {}) =>
    server.registerTool(name, { description, inputSchema: shape, annotations }, (async (args: z.infer<z.ZodObject<S>>) => {
      try {
        return await fn(args)
      } catch (e) {
        return { isError: true, content: [{ type: 'text', text: `Hata: ${(e as Error).message}` }] }
      }
    }) as never)

  const ro = { readOnlyHint: true }

  // ---------- Yapı ----------
  tool('list_hierarchy', 'Tüm yapıyı ağaç olarak döndürür: çalışma alanları, alanlar, klasörler, listeler (kimlikler, açık görev sayıları ve çalışma klasörleriyle).', {}, () =>
    json(
      core.hierarchy.tree().map((ws) => ({
        workspace: ws.name,
        spaces: ws.spaces.map((s) => ({
          space: s.name,
          id: s.id,
          ...(s.workdir ? { workdir: s.workdir } : {}),
          lists: s.lists.map((l) => ({ list: l.name, id: l.id, openTasks: l.taskCount, ...(l.workdir ? { workdir: l.workdir } : {}) })),
          folders: s.folders.map((f) => ({ folder: f.name, id: f.id, lists: f.lists.map((l) => ({ list: l.name, id: l.id, openTasks: l.taskCount, ...(l.workdir ? { workdir: l.workdir } : {}) })) }))
        }))
      }))
    ),
    ro
  )
  tool('list_spaces', 'Alanları listeler.', {}, () => json(core.spaces.list().map((s) => ({ name: s.name, id: s.id, workdir: s.workdir }))), ro)
  tool('list_lists', 'Listeleri döndürür (isteğe bağlı bir alanla sınırlı).', { space: z.string().optional().describe('Alan adı veya kimliği') }, ({ space }) => {
    const spaces = new Map(core.spaces.list().map((s) => [s.id, s.name]))
    return json(core.lists.list(space ? { spaceId: R.spaceId(space) } : {}).map((l) => ({ name: l.name, id: l.id, space: spaces.get(l.spaceId), folderId: l.folderId, workdir: l.workdir })))
  }, ro)
  tool('list_statuses', 'Bir listenin durumlarını sırasıyla döndürür (tip: open/active/review/done).', { list: z.string().describe('Liste adı veya kimliği') }, ({ list }) => json(core.statuses.list(R.listId(list)).map((s) => ({ name: s.name, type: s.type, color: s.color }))), ro)
  tool('list_members', 'Görev atanabilecek kişileri döndürür. "Claude Code" ajan kullanıcısıdır.', {}, () => json(core.users.list().map((u) => ({ name: u.name, id: u.id, ...(u.isMe ? { me: true } : {}), ...(u.isAgent ? { agent: true } : {}) }))), ro)
  tool(
    'create_list',
    'Yeni liste oluşturur. Durumlar verilmezse varsayılanlar (Yapılacak, Devam ediyor, İncelemede, Tamamlandı) kullanılır.',
    {
      space: z.string().describe('Alan adı veya kimliği'),
      name: z.string(),
      folder: z.string().optional().describe('Klasör adı (yoksa alan köküne)'),
      description: z.string().optional(),
      workdir: z.string().optional().describe('Claude Code için proje klasörü (mutlak yol)'),
      statuses: z.array(z.object({ name: z.string(), type: z.enum(['open', 'active', 'review', 'done']), color: z.string().optional() })).optional()
    },
    ({ space, name, folder, description, workdir, statuses }) => {
      const spaceId = R.spaceId(space)
      const l = core.lists.create({
        spaceId,
        folderId: folder ? R.folderId(folder, spaceId) : null,
        name,
        description,
        workdir: workdir ?? null,
        statuses: statuses?.map((s) => ({ name: s.name, type: s.type, color: s.color ?? { open: '#94a3b8', active: '#3b82f6', review: '#a855f7', done: '#22c55e' }[s.type] }))
      })
      return json({ created: l.name, id: l.id })
    }
  )
  tool(
    'set_workdir',
    'Bir liste veya alan için Claude Code çalışma klasörünü ayarlar (ajan görevleri bu klasörde çalıştırır). path boşsa kaldırır.',
    { list: z.string().optional(), space: z.string().optional(), path: z.string().nullable() },
    ({ list, space, path }) => {
      if (list) core.lists.update(R.listId(list), { workdir: path || null })
      else if (space) core.spaces.update(R.spaceId(space), { workdir: path || null })
      else throw new Error('list veya space verilmeli')
      return text(path ? `Çalışma klasörü ayarlandı: ${path}` : 'Çalışma klasörü kaldırıldı')
    }
  )

  // ---------- Görevler ----------
  tool(
    'search_tasks',
    'Görevleri arar ve filtreler. Varsayılan olarak tamamlananlar hariçtir.',
    {
      query: z.string().optional().describe('Başlık/açıklamada tam metin arama'),
      list: z.string().optional(),
      space: z.string().optional(),
      status: z.string().optional().describe('Durum adı veya tipi (open/active/review/done)'),
      assignee: z.string().optional().describe('Kişi adı, "ben" veya "Claude Code"'),
      priority: z.string().optional(),
      tag: z.string().optional(),
      due_before: z.string().optional(),
      due_after: z.string().optional(),
      include_done: z.boolean().optional(),
      include_subtasks: z.boolean().optional().describe('Alt görevleri de getir (varsayılan: evet)'),
      limit: z.number().int().min(1).max(200).optional()
    },
    (a) => {
      const types = ['open', 'active', 'review', 'done']
      const st = a.status && types.includes(a.status) ? { statusTypes: [a.status as 'open'] } : {}
      let statusIds: string[] | undefined
      if (a.status && !types.includes(a.status)) {
        statusIds = core.statuses.all().filter((s) => s.name.toLocaleLowerCase('tr') === a.status!.toLocaleLowerCase('tr')).map((s) => s.id)
        if (!statusIds.length) throw new Error(`Durum bulunamadı: ${a.status}`)
      }
      const tagIds = a.tag ? core.tags.list().filter((t) => t.name.toLocaleLowerCase('tr') === a.tag!.toLocaleLowerCase('tr')).map((t) => t.id) : undefined
      const p = parsePriorityInput(a.priority)
      const tasks = core.tasks.list({
        text: a.query,
        listId: a.list ? R.listId(a.list) : undefined,
        spaceId: a.space ? R.spaceId(a.space) : undefined,
        ...st,
        statusIds,
        includeDone: a.include_done || a.status === 'done' || !!statusIds,
        assigneeIds: a.assignee ? [R.userId(a.assignee)] : undefined,
        priorities: p ? [p] : undefined,
        tagIds: tagIds?.length ? tagIds : tagIds ? ['-'] : undefined,
        dueTo: parseDateInput(a.due_before) ?? undefined,
        dueFrom: parseDateInput(a.due_after) ?? undefined,
        parentId: a.include_subtasks === false ? undefined : 'all',
        sort: 'dueDate',
        limit: a.limit ?? 50
      })
      const n = names()
      return json({ count: tasks.length, tasks: tasks.map((t) => brief(t, n)) })
    },
    ro
  )
  tool('get_task', 'Bir görevin tüm ayrıntılarını döndürür: açıklama, alt görevler, kontrol listesi, bağımlılıklar, yorumlar, bağlı belgeler.', { task: z.string().describe('"#12", 12 veya kimlik') }, ({ task }) => json(detail(core.tasks.get(task))), ro)

  const taskFields = {
    description: z.string().optional().describe('Markdown açıklama'),
    status: z.string().optional().describe('Durum adı veya tipi'),
    priority: z.string().optional().describe('acil | yüksek | normal | düşük'),
    due: z.string().optional().describe('Bitiş tarihi'),
    start: z.string().optional().describe('Başlangıç tarihi'),
    assignees: z.array(z.string()).optional().describe('Kişi adları; "Claude Code" ajanı'),
    tags: z.array(z.string()).optional(),
    estimate_minutes: z.number().int().optional(),
    checklist: z.array(z.string()).optional().describe('Kontrol listesi maddeleri')
  }
  type TaskInput = { title: string; description?: string; status?: string; priority?: string; due?: string; start?: string; assignees?: string[]; tags?: string[]; estimate_minutes?: number; checklist?: string[] }
  const createOne = (listId: string, t: TaskInput, parentId: string | null, extraAssignees: string[] = []) => {
    const created = core.tasks.create({
      listId,
      parentId,
      title: t.title,
      description: t.description,
      status: t.status ? core.tasks.resolveStatus(listId, t.status).id : undefined,
      priority: parsePriorityInput(t.priority),
      dueDate: parseDateInput(t.due),
      startDate: parseDateInput(t.start),
      assigneeIds: [...new Set([...R.userIds(t.assignees), ...extraAssignees])],
      tags: t.tags,
      estimateMin: t.estimate_minutes ?? null
    })
    for (const c of t.checklist ?? []) core.checklist.add({ taskId: created.id, text: c })
    return created
  }

  tool(
    'create_task',
    'Yeni görev (veya parent verilirse alt görev) oluşturur.',
    { list: z.string().optional().describe('Liste adı veya kimliği (parent varsa gerekmez)'), title: z.string(), parent: z.string().optional().describe('Üst görev: "#12"'), ...taskFields, subtasks: z.array(z.string()).optional().describe('Alt görev başlıkları') },
    (a) => {
      const parent = a.parent ? core.tasks.get(a.parent) : null
      const listId = parent ? parent.listId : a.list ? R.listId(a.list) : null
      if (!listId) throw new Error('list veya parent verilmeli')
      const t = createOne(listId, a, parent?.id ?? null)
      for (const s of a.subtasks ?? []) core.tasks.create({ listId, parentId: t.id, title: s })
      return json({ created: `#${t.num}`, id: t.id, title: t.title })
    }
  )

  const bulkTask = z.object({
    title: z.string(),
    ...taskFields,
    subtasks: z.array(z.object({ title: z.string(), ...taskFields })).optional(),
    blocked_by: z.array(z.number().int()).optional().describe('Bu listedeki önceki görevlerin 1 tabanlı sıra numaraları; önce onlar bitmeli')
  })
  tool(
    'create_tasks_bulk',
    'Bir iş planını tek seferde görevlere dönüştürür (alt görevler, kontrol listeleri ve bağımlılıklarla). Hepsi tek işlemde oluşturulur.',
    {
      list: z.string().describe('Hedef liste adı veya kimliği'),
      tasks: z.array(bulkTask).min(1).max(200),
      assign_to_agent: z.boolean().optional().describe('Tüm görevleri Claude Code ajanına ata (otomatik uygulansın)'),
      sequential: z.boolean().optional().describe('Her görev bir öncekinin bitmesini beklesin'),
      plan_doc: z.object({ title: z.string(), content: z.string() }).optional().describe('Planın kendisini listeye bağlı belge olarak da kaydet')
    },
    (a) => {
      const listId = R.listId(a.list)
      const agent = a.assign_to_agent ? [core.agent.ensureAgentUser().id] : []
      const out = tx(() => {
        const created: { num: number; id: string; title: string }[] = []
        a.tasks.forEach((t, i) => {
          const c = createOne(listId, t, null, agent)
          for (const s of t.subtasks ?? []) createOne(listId, s as TaskInput, c.id, agent)
          created.push({ num: c.num, id: c.id, title: c.title })
          const deps = new Set(t.blocked_by ?? [])
          if (a.sequential && i > 0) deps.add(i)
          for (const d of deps) {
            if (d < 1 || d > i) throw new Error(`"${t.title}": blocked_by ${d} geçersiz (yalnız önceki görevler: 1..${i})`)
            core.dependencies.add(c.id, created[d - 1].id)
          }
        })
        return created
      })
      let doc: string | undefined
      if (a.plan_doc) {
        const d = core.docs.create({ title: a.plan_doc.title, content: a.plan_doc.content, listId })
        doc = `D${d.num}`
      }
      return json({ created: out.length, tasks: out.map((t) => `#${t.num} ${t.title}`), ...(doc ? { doc } : {}), ...(agent.length ? { note: 'Görevler Claude Code kuyruğuna eklendi.' } : {}) })
    }
  )

  tool(
    'update_task',
    'Görevi günceller. Yalnız verilen alanlar değişir; boş metin ("") tarihi/önceliği temizler.',
    {
      task: z.string(),
      title: z.string().optional(),
      description: z.string().optional(),
      append_description: z.string().optional().describe('Açıklamanın sonuna ekle'),
      status: z.string().optional(),
      priority: z.string().optional(),
      due: z.string().optional(),
      start: z.string().optional(),
      estimate_minutes: z.number().int().nullable().optional(),
      add_assignees: z.array(z.string()).optional(),
      remove_assignees: z.array(z.string()).optional(),
      add_tags: z.array(z.string()).optional(),
      remove_tags: z.array(z.string()).optional(),
      add_checklist: z.array(z.string()).optional(),
      check_items: z.array(z.string()).optional().describe('Tamamlandı işaretlenecek kontrol maddeleri (metin)'),
      add_blocked_by: z.array(z.string()).optional().describe('Bu görevden önce bitmesi gereken görevler'),
      remove_blocked_by: z.array(z.string()).optional()
    },
    (a) => {
      const t = core.tasks.get(a.task)
      const desc = a.append_description ? `${a.description ?? t.description}${(a.description ?? t.description) ? '\n\n' : ''}${a.append_description}` : a.description
      core.tasks.update(t.id, {
        title: a.title,
        description: desc,
        status: a.status ? core.tasks.resolveStatus(t.listId, a.status).id : undefined,
        priority: a.priority === undefined ? undefined : parsePriorityInput(a.priority),
        dueDate: a.due === undefined ? undefined : parseDateInput(a.due),
        startDate: a.start === undefined ? undefined : parseDateInput(a.start),
        estimateMin: a.estimate_minutes,
        addAssigneeIds: a.add_assignees ? R.userIds(a.add_assignees) : undefined,
        removeAssigneeIds: a.remove_assignees ? R.userIds(a.remove_assignees) : undefined,
        addTags: a.add_tags,
        removeTags: a.remove_tags
      })
      for (const c of a.add_checklist ?? []) core.checklist.add({ taskId: t.id, text: c })
      if (a.check_items?.length) {
        const items = core.tasks.get(t.id).checklist
        for (const want of a.check_items) {
          const hit = items.find((i) => i.text.toLocaleLowerCase('tr') === want.toLocaleLowerCase('tr')) ?? items.find((i) => i.text.toLocaleLowerCase('tr').includes(want.toLocaleLowerCase('tr')))
          if (hit) core.checklist.update(hit.id, { done: true })
        }
      }
      for (const b of a.add_blocked_by ?? []) core.dependencies.add(t.id, core.tasks.get(b).id)
      for (const b of a.remove_blocked_by ?? []) core.dependencies.remove(t.id, core.tasks.get(b).id)
      return json(detail(core.tasks.get(t.id)))
    }
  )
  tool('delete_task', 'Görevi (ve alt görevlerini) çöp kutusuna taşır; uygulamadan geri alınabilir.', { task: z.string() }, ({ task }) => {
    const t = core.tasks.get(task)
    core.tasks.remove(t.id)
    return text(`#${t.num} "${t.title}" çöp kutusuna taşındı.`)
  }, { destructiveHint: true })
  tool('add_comment', 'Göreve yorum ekler (Markdown).', { task: z.string(), text: z.string() }, (a) => {
    const t = core.tasks.get(a.task)
    core.comments.add({ taskId: t.id, body: a.text })
    return text(`#${t.num} görevine yorum eklendi.`)
  })
  tool(
    'move_task',
    'Görevi başka listeye, duruma veya üst göreve taşır. Durumlar listeler arasında ada/tipe göre eşlenir.',
    { task: z.string(), list: z.string().optional(), status: z.string().optional(), parent: z.string().nullable().optional().describe('"#12" alt görev yapar, null üst seviyeye çıkarır') },
    (a) => {
      const t = core.tasks.get(a.task)
      const moved = core.tasks.move(t.id, {
        listId: a.list ? R.listId(a.list) : undefined,
        status: a.status,
        parentId: a.parent === undefined ? undefined : a.parent === null ? null : core.tasks.get(a.parent).id
      })
      return json(brief(moved))
    }
  )
  tool('log_time', 'Göreve harcanan süre kaydeder.', { task: z.string(), minutes: z.number().int().min(1), date: z.string().optional(), note: z.string().optional() }, (a) => {
    const t = core.tasks.get(a.task)
    core.time.log(t.id, { minutes: a.minutes, date: parseDateInput(a.date) ?? undefined, note: a.note })
    return text(`#${t.num}: ${a.minutes} dk kaydedildi.`)
  })
  tool(
    'get_overdue_and_today',
    'Geciken, bugün biten ve önümüzdeki 7 günün görevlerini döndürür (varsayılan: bana atananlar).',
    { assignee: z.string().optional().describe('Kişi; "herkes" için "all"') },
    ({ assignee }) => {
      const who = assignee === 'all' ? {} : { assigneeIds: [R.userId(assignee ?? 'ben')] }
      const today = localToday()
      const n = names()
      const q = (f: object) => core.tasks.list({ ...who, parentId: 'all', sort: 'dueDate', limit: 100, ...f }).map((t) => brief(t, n))
      return json({ today, overdue: q({ dueTo: shiftByDays(today, -1) }), dueToday: q({ dueFrom: today, dueTo: today }), next7days: q({ dueFrom: shiftByDays(today, 1), dueTo: shiftByDays(today, 7) }) })
    },
    ro
  )

  // ---------- Belgeler ----------
  tool(
    'create_doc',
    'Belge (doküman, iş planı, not) oluşturur. Bir göreve, listeye veya alana bağlanabilir; parent ile alt sayfa olur.',
    { title: z.string(), content: z.string().describe('Markdown'), task: z.string().optional(), list: z.string().optional(), space: z.string().optional(), parent: z.string().optional().describe('Üst belge: "D3"') },
    (a) => {
      const d = core.docs.create({
        title: a.title,
        content: a.content,
        taskId: a.task ? core.tasks.get(a.task).id : null,
        listId: a.list ? R.listId(a.list) : null,
        spaceId: a.space ? R.spaceId(a.space) : null,
        parentId: a.parent ? core.docs.get(a.parent).id : null
      })
      return json({ created: `D${d.num}`, id: d.id, title: d.title })
    }
  )
  tool('update_doc', 'Belgeyi günceller; append ile içeriğin sonuna ekler.', { doc: z.string(), title: z.string().optional(), content: z.string().optional(), append: z.string().optional() }, (a) => {
    const d = core.docs.update(a.doc, { title: a.title, content: a.content, appendContent: a.append })
    return text(`D${d.num} güncellendi.`)
  })
  tool('get_doc', 'Belgenin tam içeriğini döndürür.', { doc: z.string().describe('"D3", 3 veya kimlik') }, ({ doc }) => {
    const d = core.docs.get(doc)
    return json({ ref: `D${d.num}`, title: d.title, content: d.content, task: d.taskId ? `#${core.tasks.get(d.taskId).num}` : null, updatedAt: d.updatedAt, children: core.docs.list({ parentId: d.id }).map((c) => `D${c.num} ${c.title}`) })
  }, ro)
  tool('list_docs', 'Belgeleri arar/listeler.', { query: z.string().optional(), space: z.string().optional(), list: z.string().optional(), task: z.string().optional(), limit: z.number().int().optional() }, (a) =>
    json(
      core.docs
        .list({ text: a.query, spaceId: a.space ? R.spaceId(a.space) : undefined, listId: a.list ? R.listId(a.list) : undefined, taskId: a.task ? core.tasks.get(a.task).id : undefined, limit: a.limit ?? 50 })
        .map((d) => ({ ref: `D${d.num}`, title: d.title, excerpt: d.excerpt, updatedAt: d.updatedAt }))
    ),
    ro
  )

  // ---------- Claude Code ajanı ----------
  tool('list_agent_queue', 'Claude Code’a atanmış ve şu an yapılabilir (bağımlılıkları bitmiş) görevlerin sırası.', { list: z.string().optional(), space: z.string().optional() }, (a) => {
    const n = names()
    const q = core.agent.queue({ listId: a.list ? R.listId(a.list) : undefined, spaceId: a.space ? R.spaceId(a.space) : undefined, limit: 100 })
    return json({ queued: q.length, running: core.agent.active().map((r) => `#${r.taskNum} ${r.taskTitle} (run ${r.id})`), tasks: q.map((t) => brief(t, n)) })
  }, ro)
  tool(
    'claim_agent_task',
    'Kuyruktaki sıradaki görevi (veya belirtilen görevi) Claude Code için alır, "devam ediyor"a taşır ve tam talimatı (çalışma klasörü, açıklama, kontrol listesi, bağlı belgeler) döndürür. Dönen run_id ile ilerleme ve sonuç bildirilir.',
    { task: z.string().optional().describe('Belirli bir görev; boşsa kuyruğun başı'), list: z.string().optional(), space: z.string().optional() },
    (a) => {
      const job = core.agent.claim({ taskRef: a.task, listId: a.list ? R.listId(a.list) : undefined, spaceId: a.space ? R.spaceId(a.space) : undefined })
      if (!job) return text('Kuyrukta yapılabilir görev yok.')
      return text(`run_id: ${job.run.id}\ngörev: #${job.task.num}\nçalışma klasörü: ${job.workdir ?? '(tanımlı değil)'}\n\n${job.prompt}`)
    }
  )
  tool('report_agent_progress', 'Çalışan ajan işinin ilerlemesini bildirir (görev günlüğüne eklenir) ve kontrol maddelerini işaretler.', { run_id: z.string(), message: z.string().optional(), check_items: z.array(z.string()).optional() }, (a) => {
    core.agent.progress(a.run_id, { message: a.message, checkItems: a.check_items })
    return text('İlerleme kaydedildi.')
  })
  tool('complete_agent_task', 'Ajan işini başarıyla bitirir: özet yorum olarak eklenir, görev incelemeye (done: true ise tamamlandıya) taşınır.', { run_id: z.string(), summary: z.string().describe('Ne yapıldı, hangi dosyalar değişti, nasıl doğrulandı'), done: z.boolean().optional() }, (a) => {
    const r = core.agent.complete(a.run_id, { summary: a.summary, done: a.done })
    return text(`Tamamlandı (#${core.tasks.get(r.taskId).num}).`)
  })
  tool('fail_agent_task', 'Ajan işini başarısız/engellendi olarak kapatır; neden yorum olarak eklenir ve görev kullanıcıya döner. retry: true ise tekrar kuyruğa girer.', { run_id: z.string(), reason: z.string(), retry: z.boolean().optional() }, (a) => {
    core.agent.fail(a.run_id, { reason: a.reason, retry: a.retry })
    return text('İş kapatıldı; kullanıcıya bildirildi.')
  })

  return server
}

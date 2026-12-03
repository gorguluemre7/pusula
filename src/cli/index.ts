import { Command, Option } from 'commander'
import { readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { openCore, type Core } from '../core'
import { backupNow } from '../core/backup'
import { parseCsv } from '../core/csv'
import { guessMapping, type ImportMapping } from '../core/repos/importer'
import { localToday, shiftByDays } from '../core/recurrence'
import { createResolver, parseDateInput, parsePriorityInput } from '../core/resolve'
import type { TaskSummary } from '../core/types'
import { runLoop } from './runner'

declare const __APP_VERSION__: string
const VERSION = typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : '0.1.0'

const color = process.stdout.isTTY && !process.env.NO_COLOR
const c = (code: string) => (s: string) => (color ? `\x1b[${code}m${s}\x1b[0m` : s)
const dim = c('2')
const bold = c('1')
const red = c('31')
const green = c('32')
const yellow = c('33')
const cyan = c('36')
const PRI = ['', red('acil'), yellow('yüksek'), cyan('normal'), dim('düşük')]

let opened: ReturnType<typeof openCore> | null = null
const core = (): Core => (opened ??= openCore('cli')).core
const R = () => createResolver(core())
const collect = (v: string, prev: string[] = []) => [...prev, v]

function printTasks(tasks: TaskSummary[], json?: boolean) {
  if (json) return console.log(JSON.stringify(tasks, null, 2))
  if (!tasks.length) return console.log(dim('(görev yok)'))
  const users = new Map(core().users.list().map((u) => [u.id, u.name]))
  const lists = new Map(core().lists.list().map((l) => [l.id, l.name]))
  const today = localToday()
  for (const t of tasks) {
    const done = t.status.type === 'done'
    const due = t.dueDate ? (t.dueDate.slice(0, 10) < today && !done ? red(t.dueDate) : t.dueDate.slice(0, 10) === today ? yellow(t.dueDate) : t.dueDate) : ''
    const who = t.assigneeIds.map((id) => users.get(id)).join(', ')
    console.log(
      [
        dim(`#${String(t.num).padEnd(4)}`),
        done ? green('✓') : t.status.type === 'active' ? cyan('◐') : t.status.type === 'review' ? yellow('◑') : '○',
        t.parentId ? dim('↳ ') + t.title : bold(t.title),
        dim(`[${t.status.name}]`),
        t.priority ? PRI[t.priority] : '',
        due,
        who ? dim(`@${who}`) : '',
        t.tags.length ? cyan(t.tags.map((x) => `#${x.name}`).join(' ')) : '',
        dim(lists.get(t.listId) ?? '')
      ]
        .filter(Boolean)
        .join('  ')
    )
  }
}

const fail = (e: unknown) => {
  console.error(red(`Hata: ${(e as Error).message}`))
  process.exitCode = 1
}
/** Komut gövdesini hata yakalayarak çalıştırır */
const act =
  <A extends unknown[]>(fn: (...a: A) => unknown) =>
  async (...a: A) => {
    try {
      await fn(...a)
    } catch (e) {
      fail(e)
    }
  }

const program = new Command()
program
  .name('pusula')
  .description('PUSULA görev yöneticisi komut satırı. Uygulamayla aynı veritabanını kullanır.')
  .version(VERSION)
  .showHelpAfterError()

// ---------- görevler ----------
const task = program.command('task').alias('t').description('Görev işlemleri')

task
  .command('add <title...>')
  .description('Görev ekle. Örnek: pusula task add "Rapor yaz" --list Görevler --due yarın --priority yüksek --assign "Claude Code"')
  .option('-l, --list <liste>', 'Liste adı/kimliği ("Alan / Liste" de olur)')
  .option('-p, --parent <görev>', 'Alt görev olarak ekle (#12)')
  .option('-d, --desc <metin>', 'Açıklama (Markdown)')
  .option('--desc-file <dosya>', 'Açıklamayı dosyadan oku')
  .option('--due <tarih>', 'Bitiş: 2026-12-31, yarın, +3, cuma')
  .option('--start <tarih>', 'Başlangıç')
  .option('--priority <öncelik>', 'acil | yüksek | normal | düşük')
  .option('-a, --assign <kişi>', 'Atanan (tekrarlanabilir); "ben", "Claude Code"', collect)
  .option('-t, --tag <etiket>', 'Etiket (tekrarlanabilir)', collect)
  .option('-s, --status <durum>', 'Durum adı veya tipi')
  .option('-c, --check <madde>', 'Kontrol listesi maddesi (tekrarlanabilir)', collect)
  .option('--agent', 'Claude Code ajanına ata')
  .action(
    act((titleParts: string[], o) => {
      const C = core()
      const parent = o.parent ? C.tasks.get(o.parent) : null
      const listId = parent ? parent.listId : o.list ? R().listId(o.list) : C.lists.list()[0]?.id
      if (!listId) throw new Error('Liste yok; --list verin')
      const assignees = R().userIds(o.assign)
      if (o.agent) assignees.push(C.agent.ensureAgentUser().id)
      const t = C.tasks.create({
        listId,
        parentId: parent?.id ?? null,
        title: titleParts.join(' '),
        description: o.descFile ? readFileSync(o.descFile, 'utf8') : o.desc,
        dueDate: parseDateInput(o.due),
        startDate: parseDateInput(o.start),
        priority: parsePriorityInput(o.priority),
        assigneeIds: [...new Set(assignees)],
        tags: o.tag,
        status: o.status ? C.tasks.resolveStatus(listId, o.status).id : undefined
      })
      for (const x of o.check ?? []) C.checklist.add({ taskId: t.id, text: x })
      console.log(`${green('✓')} #${t.num} ${t.title} ${dim(`→ ${C.lists.get(listId).name}`)}`)
    })
  )

task
  .command('list')
  .alias('ls')
  .description('Görevleri listele (varsayılan: tamamlanmamışlar)')
  .option('-l, --list <liste>')
  .option('-s, --space <alan>')
  .option('-a, --assignee <kişi>', '"ben", "Claude Code" veya ad')
  .option('--status <durum>', 'Durum adı veya tipi (open/active/review/done)')
  .option('-q, --query <metin>', 'Metin araması')
  .option('--all', 'Tamamlananları da göster')
  .option('--subtasks', 'Alt görevleri de göster')
  .option('-n, --limit <n>', 'En fazla', '100')
  .option('--json', 'JSON çıktı')
  .action(
    act((o) => {
      const C = core()
      const types = ['open', 'active', 'review', 'done']
      printTasks(
        C.tasks.list({
          listId: o.list ? R().listId(o.list) : undefined,
          spaceId: o.space ? R().spaceId(o.space) : undefined,
          assigneeIds: o.assignee ? [R().userId(o.assignee)] : undefined,
          statusTypes: o.status && types.includes(o.status) ? [o.status] : undefined,
          statusIds: o.status && !types.includes(o.status) ? C.statuses.all().filter((s) => s.name.toLocaleLowerCase('tr') === o.status.toLocaleLowerCase('tr')).map((s) => s.id) : undefined,
          includeDone: !!o.all || o.status === 'done',
          text: o.query,
          parentId: o.subtasks ? 'all' : undefined,
          sort: 'dueDate',
          limit: Number(o.limit)
        }),
        o.json
      )
    })
  )

task
  .command('show <görev>')
  .description('Görev ayrıntısı')
  .option('--json')
  .action(
    act((ref: string, o) => {
      const C = core()
      const t = C.tasks.get(ref)
      if (o.json) return console.log(JSON.stringify(t, null, 2))
      const users = new Map(C.users.list().map((u) => [u.id, u.name]))
      console.log(`${dim(`#${t.num}`)} ${bold(t.title)}  ${dim(`[${t.status.name}]`)}`)
      console.log(dim(`${C.spaces.get(t.list.spaceId).name} / ${t.list.name}${t.parent ? `  ↑ #${t.parent.num} ${t.parent.title}` : ''}`))
      const meta = [t.priority && `öncelik: ${PRI[t.priority]}`, t.startDate && `başlangıç: ${t.startDate}`, t.dueDate && `bitiş: ${t.dueDate}`, t.assigneeIds.length && `atanan: ${t.assigneeIds.map((i) => users.get(i)).join(', ')}`, t.tags.length && `etiket: ${t.tags.map((x) => x.name).join(', ')}`].filter(Boolean)
      if (meta.length) console.log(meta.join('  ·  '))
      if (t.description.trim()) console.log(`\n${t.description.trim()}`)
      if (t.checklist.length) console.log(`\n${bold('Kontrol listesi')}\n${t.checklist.map((x) => `  ${x.done ? green('[x]') : '[ ]'} ${x.text}`).join('\n')}`)
      if (t.subtasks.length) console.log(`\n${bold('Alt görevler')}\n${t.subtasks.map((s) => `  #${s.num} ${s.status.type === 'done' ? green('✓') : '○'} ${s.title}`).join('\n')}`)
      if (t.blockedBy.length) console.log(`\n${bold('Bekliyor')}\n${t.blockedBy.map((b) => `  #${b.num} ${b.title} ${b.statusType === 'done' ? green('(bitti)') : yellow('(açık)')}`).join('\n')}`)
      if (t.comments.length) console.log(`\n${bold('Yorumlar')}\n${t.comments.slice(-5).map((x) => `  ${dim(x.createdAt.slice(0, 16).replace('T', ' '))} ${(x.userId && users.get(x.userId)) || x.source}: ${x.body.split('\n')[0]}`).join('\n')}`)
    })
  )

task
  .command('done <görevler...>')
  .description('Görevleri tamamla')
  .action(
    act((refs: string[]) => {
      const C = core()
      for (const ref of refs) {
        const t = C.tasks.get(ref)
        C.tasks.update(t.id, { status: C.tasks.resolveStatus(t.listId, 'done').id })
        console.log(`${green('✓')} #${t.num} ${t.title}`)
      }
    })
  )

task
  .command('update <görev>')
  .alias('set')
  .description('Görevi güncelle')
  .option('--title <başlık>')
  .option('-d, --desc <metin>')
  .option('--status <durum>')
  .option('--due <tarih>', '"yok" temizler')
  .option('--start <tarih>')
  .option('--priority <öncelik>')
  .option('-a, --assign <kişi>', 'Ekle', collect)
  .option('--unassign <kişi>', 'Çıkar', collect)
  .option('-t, --tag <etiket>', 'Ekle', collect)
  .option('--untag <etiket>', 'Çıkar', collect)
  .option('--blocked-by <görev>', 'Önce bitmesi gereken görev', collect)
  .action(
    act((ref: string, o) => {
      const C = core()
      const t = C.tasks.get(ref)
      C.tasks.update(t.id, {
        title: o.title,
        description: o.desc,
        status: o.status ? C.tasks.resolveStatus(t.listId, o.status).id : undefined,
        dueDate: parseDateInput(o.due),
        startDate: parseDateInput(o.start),
        priority: parsePriorityInput(o.priority),
        addAssigneeIds: o.assign ? R().userIds(o.assign) : undefined,
        removeAssigneeIds: o.unassign ? R().userIds(o.unassign) : undefined,
        addTags: o.tag,
        removeTags: o.untag
      })
      for (const b of o.blockedBy ?? []) C.dependencies.add(t.id, C.tasks.get(b).id)
      console.log(`${green('✓')} #${t.num} güncellendi`)
    })
  )

task
  .command('comment <görev> <metin...>')
  .description('Yorum ekle')
  .action(
    act((ref: string, words: string[]) => {
      const t = core().tasks.get(ref)
      core().comments.add({ taskId: t.id, body: words.join(' ') })
      console.log(`${green('✓')} #${t.num} yorum eklendi`)
    })
  )

task
  .command('move <görev>')
  .description('Başka listeye/duruma taşı')
  .option('-l, --list <liste>')
  .option('--status <durum>')
  .action(
    act((ref: string, o) => {
      const t = core().tasks.move(ref, { listId: o.list ? R().listId(o.list) : undefined, status: o.status })
      console.log(`${green('✓')} #${t.num} → ${core().lists.get(t.listId).name} [${t.status.name}]`)
    })
  )

task
  .command('rm <görevler...>')
  .description('Çöp kutusuna taşı')
  .action(
    act((refs: string[]) => {
      for (const ref of refs) {
        const t = core().tasks.get(ref)
        core().tasks.remove(t.id)
        console.log(`${yellow('🗑')} #${t.num} ${t.title}`)
      }
    })
  )

program
  .command('log <görev> <süre>')
  .description('Süre kaydet: pusula log 12 90  |  pusula log 12 1s30dk')
  .option('--date <tarih>')
  .option('--note <not>')
  .action(
    act((ref: string, dur: string, o) => {
      const m = /^\d+$/.test(dur) ? Number(dur) : (() => {
        const h = /(\d+)\s*(s|sa|h)/i.exec(dur)
        const mm = /(\d+)\s*(dk|m)/i.exec(dur)
        return (h ? Number(h[1]) * 60 : 0) + (mm ? Number(mm[1]) : 0)
      })()
      if (!m) throw new Error('Süre anlaşılamadı (ör. 90, 1s30dk, 2h)')
      const t = core().tasks.get(ref)
      core().time.log(t.id, { minutes: m, date: parseDateInput(o.date) ?? undefined, note: o.note })
      console.log(`${green('✓')} #${t.num}: ${m} dk`)
    })
  )

program
  .command('today')
  .description('Geciken ve bugünkü görevlerim')
  .option('-a, --assignee <kişi>', 'Kişi (varsayılan: ben; herkes için "all")')
  .action(
    act((o) => {
      const who = o.assignee === 'all' ? {} : { assigneeIds: [R().userId(o.assignee ?? 'ben')] }
      const today = localToday()
      const overdue = core().tasks.list({ ...who, parentId: 'all', dueTo: shiftByDays(today, -1), sort: 'dueDate' })
      const now = core().tasks.list({ ...who, parentId: 'all', dueFrom: today, dueTo: today, sort: 'dueDate' })
      console.log(bold(red(`Geciken (${overdue.length})`)))
      printTasks(overdue)
      console.log(bold(yellow(`\nBugün (${now.length})`)))
      printTasks(now)
    })
  )

program
  .command('overview')
  .alias('rapor')
  .description('İlerleme özeti (liste, Alan veya tümü)')
  .option('-l, --list <liste>')
  .option('-s, --space <alan>')
  .option('--json')
  .action(
    act((o) => {
      const ids = o.list ? [R().listId(o.list)] : core().lists.list(o.space ? { spaceId: R().spaceId(o.space) } : {}).map((l) => l.id)
      const v = core().reports.overview(ids)
      if (o.json) return console.log(JSON.stringify(v, null, 2))
      const pct = v.total ? Math.round((v.done / v.total) * 100) : 0
      console.log(`${bold('Toplam')} ${v.total}  ${green(`bitti ${v.done} (%${pct})`)}  açık ${v.open}  ${v.overdue ? red(`geciken ${v.overdue}`) : 'geciken 0'}  bugün ${v.dueToday}  7 gün ${v.dueThisWeek}`)
      console.log(dim('Durumlar: ') + v.byStatus.map((s) => `${s.label} ${s.count}`).join(' · '))
      if (v.byAssignee.length) console.log(dim('İş yükü:  ') + v.byAssignee.map((a) => `${a.label} ${a.count}`).join(' · ') + (v.unassigned ? ` · atanmamış ${v.unassigned}` : ''))
      if (v.lists.length > 1 || v.lists.some((l) => l.startDate))
        for (const l of v.lists) {
          const bar = l.total ? '█'.repeat(Math.round((l.done / l.total) * 10)).padEnd(10, '░') : '░'.repeat(10)
          console.log(`  ${bar} ${l.name}${l.startDate ? dim(` ${l.startDate} → ${l.dueDate ?? '?'}`) : ''}  ${l.done}/${l.total}${l.overdue ? red(` · ${l.overdue} geciken`) : ''}`)
        }
      for (const m of v.milestones) console.log(`  ${m.done ? green('◆') : yellow('◆')} #${m.num} ${m.title}${m.dueDate ? dim(` ${m.dueDate}`) : ''}`)
    })
  )

const sprint = program.command('sprint').description('Sprint (tarihli liste) işlemleri')
sprint
  .command('new')
  .description('Ardışık tarihli sprint listeleri oluştur')
  .requiredOption('-s, --space <alan>')
  .option('-f, --folder <klasör>', 'Klasör adı (yoksa oluşturulur)')
  .option('-n, --count <sayı>', 'Sprint sayısı', '4')
  .requiredOption('--start <tarih>', 'İlk sprintin başlangıcı')
  .option('--length <gün>', 'Sprint uzunluğu (gün)', '7')
  .option('--prefix <ad>', 'Liste adı öneki', 'Sprint')
  .action(
    act((o) => {
      const spaceId = R().spaceId(o.space)
      let folderId: string | null = null
      if (o.folder) {
        try {
          folderId = R().folderId(o.folder, spaceId)
        } catch {
          folderId = core().folders.create({ spaceId, name: o.folder }).id
        }
      }
      const start = parseDateInput(o.start)
      if (!start) throw new Error('Geçersiz başlangıç tarihi')
      const lists = core().sprints.create({ spaceId, folderId, prefix: o.prefix, count: Number(o.count), startDate: start.slice(0, 10), lengthDays: Number(o.length) })
      for (const l of lists) console.log(`${green('+')} ${l.name} ${dim(`${l.startDate} → ${l.dueDate}`)}`)
    })
  )
sprint
  .command('close <liste>')
  .description('Bitmeyen görevleri sonraki sprinte taşı')
  .option('--to <liste>', 'Hedef liste (varsayılan: sıradaki sprint)')
  .action(
    act((list: string, o) => {
      const r = core().sprints.rollover(R().listId(list), o.to ? R().listId(o.to) : undefined)
      console.log(`${r.moved} görev → ${core().lists.get(r.toListId).name}`)
    })
  )

// ---------- yapı ----------
program
  .command('spaces')
  .description('Alanlar ve listeleri ağaç olarak göster')
  .option('--json')
  .action(
    act((o) => {
      const tree = core().hierarchy.tree()
      if (o.json) return console.log(JSON.stringify(tree, null, 2))
      for (const ws of tree) {
        console.log(bold(ws.name))
        for (const s of ws.spaces) {
          console.log(`  ${bold(s.name)}${s.workdir ? dim(`  📁 ${s.workdir}`) : ''}`)
          for (const l of s.lists) console.log(`    ${l.name} ${dim(`(${l.taskCount})`)}${l.workdir ? dim(`  📁 ${l.workdir}`) : ''}`)
          for (const f of s.folders) {
            console.log(`    ${cyan(f.name)}/`)
            for (const l of f.lists) console.log(`      ${l.name} ${dim(`(${l.taskCount})`)}${l.workdir ? dim(`  📁 ${l.workdir}`) : ''}`)
          }
        }
      }
    })
  )

program
  .command('list-add <ad>')
  .description('Liste oluştur')
  .requiredOption('-s, --space <alan>')
  .option('-f, --folder <klasör>')
  .option('-w, --workdir <yol>', 'Claude Code çalışma klasörü')
  .action(
    act((name: string, o) => {
      const sid = R().spaceId(o.space)
      const l = core().lists.create({ spaceId: sid, folderId: o.folder ? R().folderId(o.folder, sid) : null, name, workdir: o.workdir ? resolve(o.workdir) : null })
      console.log(`${green('✓')} ${l.name}  ${dim(l.id)}`)
    })
  )

program
  .command('workdir <yol>')
  .description('Bir liste veya alanın Claude Code çalışma klasörünü ayarla ("-" kaldırır)')
  .option('-l, --list <liste>')
  .option('-s, --space <alan>')
  .action(
    act((path: string, o) => {
      const dir = path === '-' ? null : resolve(path)
      if (o.list) core().lists.update(R().listId(o.list), { workdir: dir })
      else if (o.space) core().spaces.update(R().spaceId(o.space), { workdir: dir })
      else throw new Error('--list veya --space verin')
      console.log(`${green('✓')} çalışma klasörü: ${dir ?? '(kaldırıldı)'}`)
    })
  )

// ---------- belgeler ----------
const doc = program.command('doc').description('Belge işlemleri')
doc
  .command('add <başlık>')
  .description('Belge oluştur (içerik dosyadan veya stdin’den)')
  .option('-f, --file <dosya>', 'Markdown dosyası ("-" stdin)')
  .option('-c, --content <metin>')
  .option('--task <görev>')
  .option('-l, --list <liste>')
  .option('-s, --space <alan>')
  .action(
    act((title: string, o) => {
      const content = o.file === '-' ? readFileSync(0, 'utf8') : o.file ? readFileSync(o.file, 'utf8') : (o.content ?? '')
      const d = core().docs.create({ title, content, taskId: o.task ? core().tasks.get(o.task).id : null, listId: o.list ? R().listId(o.list) : null, spaceId: o.space ? R().spaceId(o.space) : null })
      console.log(`${green('✓')} D${d.num} ${d.title}`)
    })
  )
doc
  .command('show <belge>')
  .action(act((ref: string) => console.log(core().docs.get(ref).content)))
doc
  .command('list')
  .alias('ls')
  .option('-q, --query <metin>')
  .action(act((o) => core().docs.list({ text: o.query }).forEach((d) => console.log(`${dim(`D${d.num}`)} ${d.title} ${dim(d.updatedAt.slice(0, 10))}`))))

// ---------- ajan ----------
const agent = program.command('agent').description('Claude Code ajan kuyruğu')
agent
  .command('queue')
  .description('Ajan kuyruğunu göster')
  .action(
    act(() => {
      const C = core()
      const active = C.agent.active()
      if (active.length) {
        console.log(bold('Çalışan'))
        for (const r of active) console.log(`  ${cyan('▶')} #${r.taskNum} ${r.taskTitle} ${dim(`(run ${r.id}, ${r.startedAt.slice(11, 16)})`)}`)
        console.log()
      }
      console.log(bold('Kuyruk'))
      printTasks(C.agent.queue({ limit: 100 }))
    })
  )
agent
  .command('run')
  .description('Kuyruktaki görevleri sırayla Claude Code ile çalıştır')
  .option('--once', 'Yalnız sıradaki işi yap ve çık')
  .option('-l, --list <liste>', 'Yalnız bu listedeki görevler')
  .option('-s, --space <alan>', 'Yalnız bu alandaki görevler')
  .option('--cmd <komut>', 'Ajan komutu (varsayılan: Ayarlar → Claude entegrasyonu)')
  .option('-w, --workdir <yol>', 'Görevin klasörü tanımlı değilse kullanılacak klasör')
  .option('--timeout <dk>', 'İş başına en fazla dakika', '60')
  .option('--poll <sn>', 'Kuyruk boşken bekleme aralığı', '30')
  .option('--dry-run', 'Komutu çalıştırma, yalnız talimatı göster')
  .action(
    act(async (o) => {
      const C = core()
      const command = o.cmd ?? (C.settings.get('agent.command', 'claude -p --permission-mode acceptEdits') as string)
      console.log(dim(`PUSULA ajan döngüsü · komut: ${command}`))
      const n = await runLoop(C, {
        command,
        once: !!o.once,
        dryRun: !!o.dryRun,
        listId: o.list ? R().listId(o.list) : undefined,
        spaceId: o.space ? R().spaceId(o.space) : undefined,
        fallbackWorkdir: o.workdir ? resolve(o.workdir) : undefined,
        timeoutMin: Number(o.timeout),
        pollSec: Number(o.poll),
        log: (m) => console.log(m)
      })
      if (n) console.log(dim(`${n} iş işlendi.`))
    })
  )
agent
  .command('claim [görev]')
  .description('Sıradaki işi (veya belirtilen görevi) al ve talimatı yazdır')
  .option('--json')
  .action(
    act((ref: string | undefined, o) => {
      const job = core().agent.claim({ taskRef: ref })
      if (!job) return console.log('Kuyrukta yapılabilir görev yok.')
      if (o.json) return console.log(JSON.stringify({ runId: job.run.id, task: job.task.num, workdir: job.workdir, prompt: job.prompt }, null, 2))
      console.log(job.prompt)
    })
  )
agent
  .command('progress <run> <mesaj...>')
  .option('-c, --check <madde>', 'Tamamlanan kontrol maddesi', collect)
  .action(act((run: string, words: string[], o) => (core().agent.progress(run, { message: words.join(' '), checkItems: o.check }), console.log(green('✓')))))
agent
  .command('complete <run> <özet...>')
  .option('--done', 'İncelemeyi atla, doğrudan tamamla')
  .action(act((run: string, words: string[], o) => (core().agent.complete(run, { summary: words.join(' '), done: !!o.done }), console.log(green('✓ tamamlandı')))))
agent
  .command('fail <run> <neden...>')
  .option('--retry', 'Tekrar kuyruğa al')
  .action(act((run: string, words: string[], o) => (core().agent.fail(run, { reason: words.join(' '), retry: !!o.retry }), console.log(yellow('✓ kullanıcıya döndü')))))

// ---------- veri ----------
program
  .command('backup')
  .description('Veritabanını şimdi yedekle')
  .action(act(async () => console.log(`${green('✓')} ${(await backupNow((opened ??= openCore('cli')).db, { manual: true })).file}`)))
program
  .command('export <dosya>')
  .description('Tüm veriyi JSON olarak dışa aktar')
  .action(act((file: string) => (writeFileSync(file, JSON.stringify(core().transfer.exportData(), null, 1)), console.log(`${green('✓')} ${resolve(file)}`))))
program
  .command('import <dosya>')
  .description('PUSULA JSON dosyasını mevcut verinin yanına ekle')
  .action(act((file: string) => console.log(green('✓'), core().transfer.importData(JSON.parse(readFileSync(file, 'utf8'))))))
program
  .command('import-clickup <csv>')
  .description('ClickUp CSV dışa aktarmasını içe al')
  .option('-l, --list <liste>', 'Hepsini bu listeye koy (yoksa Alan/Klasör/Liste sütunlarından yapı kurulur)')
  .action(
    act((file: string, o) => {
      const { headers, rows } = parseCsv(readFileSync(file, 'utf8'))
      const map = guessMapping(headers)
      if (!map.title) throw new Error(`Görev adı sütunu bulunamadı. Sütunlar: ${headers.join(', ')}`)
      const r = core().importer.rows(rows, map as ImportMapping, o.list ? { mode: 'single', listId: R().listId(o.list) } : { mode: 'hierarchy' })
      console.log(`${green('✓')} ${r.tasks} görev, ${r.lists} liste, ${r.spaces} alan, ${r.users} kişi${r.skipped ? `, ${r.skipped} atlandı` : ''}`)
      for (const e of r.errors) console.log(red(`  ${e}`))
    })
  )
program
  .command('mcp')
  .description('MCP sunucusunu stdio üzerinde başlat (Claude için)')
  .action(async () => {
    await import('../mcp/index')
  })

program.addOption(new Option('--db <dosya>', 'Veritabanı dosyası').env('PUSULA_DB').hideHelp())
program.hook('preAction', (cmd) => {
  const dbOpt = cmd.opts().db
  if (dbOpt) process.env.PUSULA_DB = resolve(dbOpt)
})

program.parseAsync(process.argv).finally(() => {
  // mcp sunucusu çalışmaya devam eder; diğer komutlarda bağlantıyı kapat
  const name = process.argv[2]
  if (opened && name !== 'mcp') opened.db.close()
})

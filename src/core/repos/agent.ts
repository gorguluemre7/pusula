import type { Ctx } from '../context'
import { localToday } from '../recurrence'
import type { TaskDetail, User } from '../types'
import { NotFoundError, ValidationError, newId, nowIso } from '../util'
import { createDocRepo, type Doc } from './docs'
import { createStatusRepo } from './hierarchy'
import { createTaskRepo } from './tasks'

export const DEFAULT_AGENT = 'claude-code'
export const AGENT_USER_NAME = 'Claude Code'

export interface AgentRun {
  id: string
  taskId: string
  agent: string
  status: 'running' | 'succeeded' | 'failed' | 'cancelled'
  workdir: string | null
  startedAt: string
  heartbeatAt: string
  endedAt: string | null
  summary: string | null
  log: string
}

export interface AgentJob {
  run: AgentRun
  task: TaskDetail
  workdir: string | null
  list: { id: string; name: string }
  space: { id: string; name: string }
  docs: Doc[]
  previousRuns: AgentRun[]
  /** Ajana verilecek hazır talimat metni (Markdown) */
  prompt: string
}

export interface QueueOptions {
  listId?: string
  spaceId?: string
  limit?: number
}

const runCols = (p = '') =>
  `${p}id, ${p}task_id AS taskId, ${p}agent, ${p}status, ${p}workdir, ${p}started_at AS startedAt, ${p}heartbeat_at AS heartbeatAt,
  ${p}ended_at AS endedAt, ${p}summary, ${p}log`
const RUN_COLS = runCols()

/** Bir görev ajan kuyruğuna şu koşullarla girer:
 *  - ajan kullanıcısına atanmış, durumu "open" türünde, silinmemiş
 *  - başlangıç tarihi gelmiş (veya yok)
 *  - bağımlı olduğu görevler tamamlanmış
 *  - tamamlanmamış alt görevi yok (önce adımlar yapılır)
 *  - üzerinde çalışan bir ajan yok */
export function createAgentRepo(ctx: Ctx) {
  const { db } = ctx
  const tasks = createTaskRepo(ctx)
  const statuses = createStatusRepo(ctx)
  const docs = createDocRepo(ctx)

  const agentUser = (): User | null => {
    const u = db.prepare("SELECT id, name, email, color, is_me AS isMe, is_agent AS isAgent FROM users WHERE is_agent = 1 AND deleted_at IS NULL ORDER BY created_at LIMIT 1").get() as
      | (Omit<User, 'isMe' | 'isAgent'> & { isMe: number; isAgent: number })
      | undefined
    return u ? { ...u, isMe: !!u.isMe, isAgent: true } : null
  }
  const requireAgent = (): User => {
    const u = agentUser()
    if (!u) throw new ValidationError('Ajan kullanıcısı (Claude Code) bulunamadı')
    return u
  }

  const getRun = (id: string): AgentRun => {
    const r = db.prepare(`SELECT ${RUN_COLS} FROM agent_runs WHERE id = ?`).get(id) as AgentRun | undefined
    if (!r) throw new NotFoundError('Ajan çalıştırması', id)
    return r
  }
  const requireRunning = (id: string): AgentRun => {
    const r = getRun(id)
    if (r.status !== 'running') throw new ValidationError(`Bu çalıştırma zaten kapanmış (${r.status})`)
    return r
  }

  const appendLog = (runId: string, line: string) => {
    const stamp = new Date().toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit', second: '2-digit' })
    db.prepare("UPDATE agent_runs SET log = log || ?, heartbeat_at = ? WHERE id = ?").run(`[${stamp}] ${line}\n`, nowIso(), runId)
  }

  /** Görevin listesinde verilen türdeki ilk durum (yoksa null) */
  const statusOfType = (listId: string, ...types: string[]) => {
    const all = statuses.list(listId)
    for (const t of types) {
      const s = all.find((x) => x.type === t)
      if (s) return s
    }
    return null
  }

  const agentComment = (taskId: string, body: string) => {
    const now = nowIso()
    db.prepare('INSERT INTO comments (id, task_id, user_id, body, source, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)').run(
      newId(),
      taskId,
      agentUser()?.id ?? null,
      body,
      ctx.source,
      now,
      now
    )
  }

  const workdirOf = (taskId: string): { workdir: string | null; list: { id: string; name: string }; space: { id: string; name: string } } => {
    const r = db
      .prepare(
        `SELECT l.id AS listId, l.name AS listName, l.workdir AS lw, s.id AS spaceId, s.name AS spaceName, s.workdir AS sw
         FROM tasks t JOIN lists l ON l.id = t.list_id JOIN spaces s ON s.id = l.space_id WHERE t.id = ?`
      )
      .get(taskId) as { listId: string; listName: string; lw: string | null; spaceId: string; spaceName: string; sw: string | null }
    return { workdir: r.lw || r.sw || null, list: { id: r.listId, name: r.listName }, space: { id: r.spaceId, name: r.spaceName } }
  }

  /** Kalp atışı kesilen çalıştırmaları kapatır; görev yeniden kuyruğa döner (2 başarısızlıktan sonra size atanır) */
  const recoverStale = (staleMinutes: number): number => {
    const cutoff = new Date(Date.now() - staleMinutes * 60_000).toISOString()
    const stale = db.prepare("SELECT id, task_id AS taskId FROM agent_runs WHERE status = 'running' AND heartbeat_at < ?").all(cutoff) as { id: string; taskId: string }[]
    for (const s of stale) {
      db.prepare("UPDATE agent_runs SET status = 'failed', ended_at = ?, summary = ? WHERE id = ?").run(nowIso(), `Zaman aşımı: ${staleMinutes} dk boyunca sinyal gelmedi`, s.id)
      handBack(s.taskId, 'Zaman aşımı', true)
    }
    return stale.length
  }

  /** Başarısız görevi geri koyar: tekrar denenecekse kuyruğa, değilse "ben"e atanır */
  const handBack = (taskId: string, reason: string, requeue: boolean) => {
    const t = db.prepare('SELECT list_id AS listId FROM tasks WHERE id = ?').get(taskId) as { listId: string } | undefined
    if (!t) return
    const failures = (db.prepare("SELECT COUNT(*) AS n FROM agent_runs WHERE task_id = ? AND status = 'failed'").get(taskId) as { n: number }).n
    const open = statusOfType(t.listId, 'open')
    const agent = agentUser()
    const giveUp = !requeue || failures >= 2
    const patch: Parameters<typeof tasks.update>[1] = {}
    if (open) patch.status = open.id
    if (giveUp && agent) {
      patch.removeAssigneeIds = [agent.id]
      const me = ctx.meId()
      if (me) patch.addAssigneeIds = [me]
    }
    tasks.update(taskId, patch)
    agentComment(taskId, `⚠️ **Ajan işi tamamlayamadı.** ${reason}${giveUp ? '\n\nGörev incelemen için sana atandı.' : '\n\nGörev yeniden kuyruğa alındı.'}`)
  }

  const queue = (opts: QueueOptions = {}): TaskDetail[] => {
    const agent = agentUser()
    if (!agent) return []
    const where: string[] = []
    const params: unknown[] = [agent.id, localToday()]
    if (opts.listId) (where.push('t.list_id = ?'), params.push(opts.listId))
    if (opts.spaceId) (where.push('l.space_id = ?'), params.push(opts.spaceId))
    const ids = db
      .prepare(
        `SELECT t.id FROM tasks t
           JOIN statuses s ON s.id = t.status_id
           JOIN lists l ON l.id = t.list_id
           JOIN spaces sp ON sp.id = l.space_id
           LEFT JOIN folders f ON f.id = l.folder_id
         WHERE t.deleted_at IS NULL AND l.deleted_at IS NULL AND sp.deleted_at IS NULL AND (f.id IS NULL OR f.deleted_at IS NULL)
           AND s.type = 'open'
           AND EXISTS (SELECT 1 FROM task_assignees ta WHERE ta.task_id = t.id AND ta.user_id = ?)
           AND (t.start_date IS NULL OR substr(t.start_date, 1, 10) <= ?)
           AND NOT EXISTS (SELECT 1 FROM agent_runs r WHERE r.task_id = t.id AND r.status = 'running')
           AND NOT EXISTS (SELECT 1 FROM task_dependencies d JOIN tasks bt ON bt.id = d.depends_on_id JOIN statuses bs ON bs.id = bt.status_id
                           WHERE d.task_id = t.id AND bt.deleted_at IS NULL AND bs.type <> 'done')
           AND NOT EXISTS (SELECT 1 FROM tasks c JOIN statuses cs ON cs.id = c.status_id
                           WHERE c.parent_id = t.id AND c.deleted_at IS NULL AND cs.type <> 'done')
           -- üst görevi bir bağımlılığı bekliyorsa alt görevleri de bekler
           AND NOT EXISTS (SELECT 1 FROM task_dependencies pd JOIN tasks pbt ON pbt.id = pd.depends_on_id JOIN statuses pbs ON pbs.id = pbt.status_id
                           WHERE pd.task_id = t.parent_id AND pbt.deleted_at IS NULL AND pbs.type <> 'done')
           ${where.length ? 'AND ' + where.join(' AND ') : ''}
         ORDER BY t.priority IS NULL, t.priority, t.due_date IS NULL, t.due_date, sp.position, l.position, t.position, t.num
         LIMIT ?`
      )
      .all(...params, opts.limit ?? 50) as { id: string }[]
    return ids.map((r) => tasks.get(r.id))
  }

  const buildPrompt = (job: Omit<AgentJob, 'prompt'>): string => {
    const t = job.task
    const lines: string[] = []
    lines.push(`# PUSULA görevi #${t.num}: ${t.title}`, '')
    lines.push(`- Alan / liste: ${job.space.name} / ${job.list.name}`)
    lines.push(`- Proje klasörü: ${job.workdir ?? '(tanımlı değil — mevcut çalışma dizinini kullan)'}`)
    if (t.priority) lines.push(`- Öncelik: ${['', 'Acil', 'Yüksek', 'Normal', 'Düşük'][t.priority]}`)
    if (t.dueDate) lines.push(`- Bitiş: ${t.dueDate}`)
    if (t.parent) lines.push(`- Üst görev: #${t.parent.num} ${t.parent.title}`)
    lines.push(`- Çalıştırma kimliği (run_id): ${job.run.id}`, '')
    if (t.description.trim()) lines.push('## Açıklama / talimatlar', '', t.description.trim(), '')
    if (t.checklist.length) {
      lines.push('## Kontrol listesi', '')
      for (const c of t.checklist) lines.push(`- [${c.done ? 'x' : ' '}] ${c.text}  <!-- id: ${c.id} -->`)
      lines.push('')
    }
    if (t.subtasks.length) {
      lines.push('## Tamamlanmış alt görevler', '')
      for (const s of t.subtasks) lines.push(`- #${s.num} ${s.title} (${s.status.name})`)
      lines.push('')
    }
    if (t.blockedBy.length) {
      lines.push('## Önce tamamlanan bağımlı görevler', '')
      for (const b of t.blockedBy) lines.push(`- #${b.num} ${b.title}`)
      lines.push('')
    }
    if (t.comments.length) {
      lines.push('## Yorumlar', '')
      for (const c of t.comments.slice(-10)) lines.push(`- (${c.source}, ${c.createdAt.slice(0, 16).replace('T', ' ')}) ${c.body.replace(/\n/g, ' ')}`)
      lines.push('')
    }
    for (const d of job.docs) lines.push(`## Belge D${d.num}: ${d.title}`, '', d.content.trim(), '')
    if (job.previousRuns.length) {
      lines.push('## Önceki denemeler', '')
      for (const r of job.previousRuns.slice(0, 3)) lines.push(`- ${r.startedAt.slice(0, 16).replace('T', ' ')} → ${r.status}: ${r.summary ?? ''}`)
      lines.push('')
    }
    lines.push(
      '## Çalışma kuralları',
      '',
      '1. Yalnızca bu görevin kapsamındaki işi yap.',
      '2. PUSULA MCP araçları erişilebilirse ilerledikçe `report_agent_progress` ile kısa not düş ve tamamladığın kontrol listesi maddelerini işaretle.',
      '3. Bitirdiğinde `complete_agent_task` ile ne yaptığını özetle (değişen dosyalar, nasıl test edildiği). Devam edemiyorsan `fail_agent_task` ile nedenini yaz.',
      '4. MCP araçlarına erişimin yoksa son mesajın kısa bir özet olsun; PUSULA onu görev yorumu olarak kaydeder.'
    )
    return lines.join('\n')
  }

  const jobFor = (run: AgentRun): AgentJob => {
    const task = tasks.get(run.taskId)
    const place = workdirOf(run.taskId)
    const related = [
      ...docs.list({ taskId: task.id }),
      ...(task.parent ? docs.list({ taskId: task.parent.id }) : []),
      ...docs.list({ listId: place.list.id }).filter((d) => !d.taskId)
    ]
    const seen = new Set<string>()
    const fullDocs = related.filter((d) => !seen.has(d.id) && seen.add(d.id)).map((d) => docs.get(d.id))
    const previousRuns = (db.prepare(`SELECT ${RUN_COLS} FROM agent_runs WHERE task_id = ? AND id <> ? ORDER BY started_at DESC`).all(task.id, run.id) as AgentRun[])
    const base = { run, task, workdir: place.workdir, list: place.list, space: place.space, docs: fullDocs, previousRuns }
    return { ...base, prompt: buildPrompt(base) }
  }

  return {
    agentUser,
    /** Ajan kullanıcısını yoksa oluşturur */
    ensureAgentUser: (): User =>
      ctx.tx(() => {
        const u = agentUser()
        if (u) return u
        const id = newId()
        db.prepare('INSERT INTO users (id, name, color, is_me, is_agent, created_at) VALUES (?, ?, ?, 0, 1, ?)').run(id, AGENT_USER_NAME, '#d97706', nowIso())
        return requireAgent()
      }),
    queue,
    /** Sıradaki görevi atomik olarak alır ve "devam ediyor" durumuna geçirir. Kuyruk boşsa null. */
    claim: (opts: QueueOptions & { taskRef?: string | number; agent?: string; staleMinutes?: number } = {}): AgentJob | null => {
      // IMMEDIATE: iki ajan aynı anda aynı görevi alamasın
      return db
        .transaction(() => {
          recoverStale(opts.staleMinutes ?? 30)
          let taskId: string
          if (opts.taskRef !== undefined) {
            taskId = tasks.resolveRef(opts.taskRef)
            if (db.prepare("SELECT 1 FROM agent_runs WHERE task_id = ? AND status = 'running'").get(taskId)) throw new ValidationError('Bu görev zaten bir ajan tarafından işleniyor')
          } else {
            const next = queue({ ...opts, limit: 1 })[0]
            if (!next) return null
            taskId = next.id
          }
          const t = tasks.get(taskId)
          const place = workdirOf(taskId)
          const now = nowIso()
          const runId = newId()
          db.prepare(
            "INSERT INTO agent_runs (id, task_id, agent, status, workdir, started_at, heartbeat_at, log) VALUES (?, ?, ?, 'running', ?, ?, ?, '')"
          ).run(runId, taskId, opts.agent ?? DEFAULT_AGENT, place.workdir, now, now)
          const active = statusOfType(t.listId, 'active')
          if (active && active.id !== t.status.id) tasks.update(taskId, { status: active.id })
          ctx.log({ taskId, entityType: 'agent', entityId: runId, action: 'agent_claimed', newValue: opts.agent ?? DEFAULT_AGENT })
          appendLog(runId, 'Görev alındı')
          return jobFor(getRun(runId))
        })
        .immediate()
    },
    /** Çalışan bir işi yeniden okur (talimat metni dahil) */
    job: (runId: string): AgentJob => jobFor(getRun(runId)),
    /** İlerleme bildirir: günlüğe not ekler, kontrol maddelerini işaretler, kalp atışını yeniler */
    progress: (runId: string, input: { message?: string; checkItems?: string[] } = {}): AgentRun =>
      ctx.tx(() => {
        const r = requireRunning(runId)
        if (input.message) appendLog(runId, input.message)
        else db.prepare('UPDATE agent_runs SET heartbeat_at = ? WHERE id = ?').run(nowIso(), runId)
        for (const ref of input.checkItems ?? []) {
          const item = (db.prepare('SELECT id FROM checklist_items WHERE task_id = ? AND (id = ? OR text = ?)').get(r.taskId, ref, ref) ??
            db.prepare("SELECT id FROM checklist_items WHERE task_id = ? AND lower(text) LIKE lower(?) LIMIT 1").get(r.taskId, `%${ref}%`)) as { id: string } | undefined
          if (!item) throw new NotFoundError('Kontrol maddesi', ref)
          db.prepare('UPDATE checklist_items SET done = 1 WHERE id = ?').run(item.id)
          ctx.log({ taskId: r.taskId, entityType: 'checklist', entityId: item.id, action: 'checked' })
        }
        return getRun(runId)
      }),
    /** İşi bitirir: görev "İncelemede"ye (ya da done=true ise "Tamamlandı"ya) geçer, özet yorum olarak eklenir */
    complete: (runId: string, input: { summary: string; done?: boolean }): AgentRun =>
      ctx.tx(() => {
        const r = requireRunning(runId)
        if (!input.summary?.trim()) throw new ValidationError('Özet boş olamaz')
        db.prepare("UPDATE agent_runs SET status = 'succeeded', ended_at = ?, heartbeat_at = ?, summary = ? WHERE id = ?").run(nowIso(), nowIso(), input.summary.trim(), runId)
        const t = tasks.summary(r.taskId)
        const target = input.done ? statusOfType(t.listId, 'done') : statusOfType(t.listId, 'review', 'done')
        if (target) tasks.update(r.taskId, { status: target.id })
        agentComment(r.taskId, `✅ **Ajan işi tamamladı.**\n\n${input.summary.trim()}`)
        ctx.log({ taskId: r.taskId, entityType: 'agent', entityId: runId, action: 'agent_completed' })
        return getRun(runId)
      }),
    /** İş başarısız: görev açık duruma döner; retry=false ise ajandan alınıp sana atanır */
    fail: (runId: string, input: { reason: string; retry?: boolean }): AgentRun =>
      ctx.tx(() => {
        const r = requireRunning(runId)
        db.prepare("UPDATE agent_runs SET status = 'failed', ended_at = ?, summary = ? WHERE id = ?").run(nowIso(), input.reason, runId)
        handBack(r.taskId, input.reason, !!input.retry)
        ctx.log({ taskId: r.taskId, entityType: 'agent', entityId: runId, action: 'agent_failed', newValue: input.reason })
        return getRun(runId)
      }),
    cancel: (runId: string): AgentRun =>
      ctx.tx(() => {
        const r = requireRunning(runId)
        db.prepare("UPDATE agent_runs SET status = 'cancelled', ended_at = ? WHERE id = ?").run(nowIso(), runId)
        // Durdurulan iş hemen yeniden alınmasın: ajan ataması kaldırılır, kullanıcı yeniden atayabilir
        const open = statusOfType(tasks.summary(r.taskId).listId, 'open')
        const agent = agentUser()
        tasks.update(r.taskId, { ...(open ? { status: open.id } : {}), ...(agent ? { removeAssigneeIds: [agent.id] } : {}) })
        ctx.log({ taskId: r.taskId, entityType: 'agent', entityId: runId, action: 'agent_cancelled' })
        return getRun(runId)
      }),
    runs: (taskRef: string | number): AgentRun[] =>
      db.prepare(`SELECT ${RUN_COLS} FROM agent_runs WHERE task_id = ? ORDER BY started_at DESC`).all(tasks.resolveRef(taskRef)) as AgentRun[],
    /** Şu an çalışan tüm işler */
    active: (): (AgentRun & { taskNum: number; taskTitle: string })[] =>
      db
        .prepare(
          `SELECT ${runCols('r.')}, t.num AS taskNum, t.title AS taskTitle
           FROM agent_runs r JOIN tasks t ON t.id = r.task_id WHERE r.status = 'running' ORDER BY r.started_at`
        )
        .all() as (AgentRun & { taskNum: number; taskTitle: string })[],
    /** Son çalıştırmalar (geçmiş) */
    recent: (limit = 30): (AgentRun & { taskNum: number; taskTitle: string })[] =>
      db
        .prepare(
          `SELECT ${runCols('r.')}, t.num AS taskNum, t.title AS taskTitle
           FROM agent_runs r JOIN tasks t ON t.id = r.task_id ORDER BY r.started_at DESC LIMIT ?`
        )
        .all(limit) as (AgentRun & { taskNum: number; taskTitle: string })[],
    recoverStale
  }
}

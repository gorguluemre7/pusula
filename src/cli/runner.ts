import { spawn, type ChildProcess } from 'node:child_process'
import { existsSync } from 'node:fs'
import type { Core } from '../core'
import type { AgentJob } from '../core/repos/agent'

export interface RunnerOptions {
  command: string
  listId?: string
  spaceId?: string
  once?: boolean
  dryRun?: boolean
  /** Görevin klasörü yoksa kullanılacak klasör */
  fallbackWorkdir?: string
  timeoutMin: number
  pollSec: number
  log(msg: string): void
}

const MAX_OUT = 400_000
const tail = (s: string, n: number) => (s.length > n ? `…${s.slice(-n)}` : s)

function killTree(child: ChildProcess) {
  if (!child.pid) return
  if (process.platform === 'win32') spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' })
  else child.kill('SIGTERM')
}

/** `claude -p --output-format json` çıktısından sonuç metnini çıkarır; değilse düz metnin sonunu kullanır */
export function summarize(stdout: string): { summary: string; isError: boolean } {
  const trimmed = stdout.trim()
  const lastJson = trimmed.slice(trimmed.lastIndexOf('\n{') + 1)
  for (const candidate of [trimmed, lastJson]) {
    try {
      const j = JSON.parse(candidate)
      if (j && typeof j === 'object' && 'result' in j) return { summary: String(j.result ?? '').trim() || '(boş sonuç)', isError: !!j.is_error }
    } catch {
      /* JSON değil */
    }
  }
  return { summary: tail(trimmed, 6000) || '(çıktı yok)', isError: false }
}

/** Tek bir işi çalıştırır; işin sonucunu PUSULA'ya yazar */
export async function runJob(core: Core, job: AgentJob, o: RunnerOptions): Promise<'succeeded' | 'failed' | 'cancelled'> {
  const runId = job.run.id
  const workdir = job.workdir ?? o.fallbackWorkdir ?? null
  o.log(`▶ #${job.task.num} ${job.task.title}`)
  o.log(`  klasör: ${workdir ?? '(yok)'}  ·  run: ${runId}`)
  if (!workdir || !existsSync(workdir)) {
    const reason = workdir
      ? `Çalışma klasörü bulunamadı: ${workdir}`
      : 'Bu görev için çalışma klasörü tanımlı değil. PUSULA → Ayarlar → Çalışma klasörleri bölümünden listeye veya alana klasör seçin (ya da `pusula agent run --workdir <yol>`).'
    core.agent.fail(runId, { reason })
    o.log(`  ✗ ${reason}`)
    return 'failed'
  }
  if (o.dryRun) {
    o.log('  (deneme) komut çalıştırılmadı; iş geri bırakılıyor.\n')
    o.log(job.prompt)
    core.agent.fail(runId, { reason: 'Deneme çalıştırması (--dry-run)', retry: true })
    return 'cancelled'
  }

  const prompt = `${job.prompt}\n\n---\nBu oturum PUSULA ajan döngüsü tarafından başlatıldı. run_id: ${runId}`
  return new Promise((resolve) => {
    const child = spawn(o.command, { cwd: workdir, shell: true, env: { ...process.env, PUSULA_RUN_ID: runId, PUSULA_TASK: String(job.task.num), ELECTRON_RUN_AS_NODE: undefined }, windowsHide: true })
    let out = ''
    let err = ''
    let finished = false
    child.stdout.on('data', (b: Buffer) => {
      const s = b.toString('utf8')
      out = (out + s).slice(-MAX_OUT)
      process.stdout.write(s)
    })
    child.stderr.on('data', (b: Buffer) => {
      const s = b.toString('utf8')
      err = (err + s).slice(-MAX_OUT)
      process.stderr.write(s)
    })
    child.stdin.on('error', () => {})
    child.stdin.end(prompt, 'utf8')

    const started = Date.now()
    // Kalp atışı + arayüzden durdurma kontrolü
    const beat = setInterval(() => {
      try {
        const run = core.agent.runs(job.task.id).find((r) => r.id === runId)
        if (!run || run.status !== 'running') {
          o.log('  ⏹ İş PUSULA’dan durduruldu.')
          finished = true
          killTree(child)
          clearInterval(beat)
          return resolve('cancelled')
        }
        if (Date.now() - started > o.timeoutMin * 60_000) {
          finished = true
          killTree(child)
          clearInterval(beat)
          core.agent.progress(runId, { message: `Çıktı (son kısım):\n${tail(out, 8000)}` })
          core.agent.fail(runId, { reason: `Zaman aşımı: ${o.timeoutMin} dakika içinde bitmedi.`, retry: false })
          o.log('  ✗ zaman aşımı')
          return resolve('failed')
        }
        core.agent.progress(runId, {})
      } catch (e) {
        o.log(`  ! kalp atışı hatası: ${(e as Error).message}`)
      }
    }, 30_000)

    child.on('error', (e) => {
      if (finished) return
      finished = true
      clearInterval(beat)
      try {
        core.agent.fail(runId, { reason: `Komut başlatılamadı (${o.command}): ${e.message}` })
      } catch {
        /* zaten kapanmış */
      }
      resolve('failed')
    })
    child.on('close', (code) => {
      if (finished) return
      finished = true
      clearInterval(beat)
      const run = core.agent.runs(job.task.id).find((r) => r.id === runId)
      // Ajan MCP üzerinden kendisi tamamladıysa yalnız çıktıyı göster
      if (!run || run.status !== 'running') {
        o.log(`  ✓ ajan sonucu MCP ile bildirdi (${run?.status ?? '?'})`)
        return resolve(run?.status === 'succeeded' ? 'succeeded' : 'failed')
      }
      const { summary, isError } = summarize(out)
      try {
        if (code === 0 && !isError) {
          core.agent.complete(runId, { summary })
          o.log(`  ✓ tamamlandı → incelemede`)
          resolve('succeeded')
        } else {
          if (out.trim()) core.agent.progress(runId, { message: `Çıktı (son kısım):\n${tail(out, 8000)}` })
          core.agent.fail(runId, { reason: `Komut ${code} koduyla bitti.\n\n${tail(err.trim() || summary, 3000)}`, retry: false })
          o.log(`  ✗ başarısız (kod ${code})`)
          resolve('failed')
        }
      } catch (e) {
        o.log(`  ! sonuç yazılamadı: ${(e as Error).message}`)
        resolve('failed')
      }
    })
  })
}

/** Kuyruğu işler: --once ise tek iş, değilse yeni işleri bekleyerek sürekli */
export async function runLoop(core: Core, o: RunnerOptions): Promise<number> {
  let done = 0
  let waiting = false
  let stop = false
  process.on('SIGINT', () => {
    if (stop) process.exit(130)
    stop = true
    o.log('\nÇıkılıyor (mevcut iş bitince). Hemen çıkmak için tekrar Ctrl+C.')
  })
  for (;;) {
    if (stop) break
    const job = core.agent.claim({ listId: o.listId, spaceId: o.spaceId })
    if (!job) {
      if (o.once) {
        if (!done) o.log('Kuyrukta yapılabilir görev yok.')
        break
      }
      if (!waiting) o.log(`Kuyruk boş — yeni görevler bekleniyor (her ${o.pollSec} sn). Çıkmak için Ctrl+C.`)
      waiting = true
      await new Promise((r) => setTimeout(r, o.pollSec * 1000))
      continue
    }
    waiting = false
    await runJob(core, job, o)
    done++
    if (o.once) break
  }
  return done
}

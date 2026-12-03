import { useQuery } from '@tanstack/react-query'
import { Bot, CircleStop, Clock, FolderOpen, ListOrdered, Terminal } from 'lucide-react'
import { api, useAction } from '../lib/api'
import { relativeTime } from '../lib/activity'
import { useUi } from '../store'
import { StatusDot } from './list/cells'

const STATUS_LABEL = { running: 'Çalışıyor', succeeded: 'Başarılı', failed: 'Başarısız', cancelled: 'İptal' } as const
const STATUS_CLASS = {
  running: 'bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300',
  succeeded: 'bg-green-50 text-green-700 dark:bg-green-950/60 dark:text-green-300',
  failed: 'bg-red-50 text-red-700 dark:bg-red-950/60 dark:text-red-300',
  cancelled: 'bg-slate-100 text-slate-500 dark:bg-slate-800'
} as const

/** Claude Code ajanının kuyruğu, çalışan işleri ve geçmişi */
export function AgentView() {
  const openTask = useUi((s) => s.openTask)
  const run = useAction()
  const { data: queue = [] } = useQuery({ queryKey: ['agent', 'queue'], queryFn: () => api.agent.queue({ limit: 100 }), refetchInterval: 5000 })
  const { data: active = [] } = useQuery({ queryKey: ['agent', 'active'], queryFn: () => api.agent.active(), refetchInterval: 3000 })
  const { data: recent = [] } = useQuery({ queryKey: ['agent', 'recent'], queryFn: () => api.agent.recent(30), refetchInterval: 5000 })

  return (
    <div className="mx-auto max-w-5xl px-8 py-8">
      <div className="mb-6 flex items-center gap-3">
        <div className="grid size-10 place-items-center rounded-xl bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300">
          <Bot size={22} />
        </div>
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Claude Code ajanı</h1>
          <p className="text-[13px] text-slate-500">“Claude Code”a atanan görevler sırayla işlenir. Bağımlılıklar ve alt görevler sırayı belirler.</p>
        </div>
      </div>

      <section className="mb-8">
        <h2 className="mb-2 flex items-center gap-2 text-[15px] font-semibold">
          <Terminal size={16} className="text-blue-500" /> Şu an çalışan <span className="text-xs font-normal text-slate-400">{active.length}</span>
        </h2>
        {active.length ? (
          <div className="space-y-2">
            {active.map((r) => (
              <div key={r.id} className="rounded-lg border border-blue-200 bg-blue-50/40 p-3 dark:border-blue-900 dark:bg-blue-950/20">
                <div className="flex items-center gap-2">
                  <span className="size-2 animate-pulse rounded-full bg-blue-500" />
                  <button onClick={() => openTask(r.taskId)} className="min-w-0 flex-1 truncate text-left text-[13px] font-medium hover:underline">
                    #{r.taskNum} {r.taskTitle}
                  </button>
                  <span className="text-[12px] text-slate-500">{relativeTime(r.startedAt)} başladı · son sinyal {relativeTime(r.heartbeatAt)}</span>
                  <button onClick={() => run(() => api.agent.cancel(r.id))} className="flex items-center gap-1 rounded-md px-2 py-1 text-[12px] text-red-600 hover:bg-red-50 dark:hover:bg-red-950">
                    <CircleStop size={13} /> Durdur
                  </button>
                </div>
                {r.workdir && (
                  <div className="mt-1 flex items-center gap-1 text-[12px] text-slate-500">
                    <FolderOpen size={12} /> {r.workdir}
                  </div>
                )}
                {r.log && <pre className="mt-2 max-h-40 overflow-auto whitespace-pre-wrap rounded bg-slate-900 p-2 font-mono text-[11px] text-slate-200">{r.log}</pre>}
              </div>
            ))}
          </div>
        ) : (
          <div className="rounded-lg border border-dashed border-slate-200 px-4 py-5 text-[13px] text-slate-400 dark:border-slate-800">
            Çalışan iş yok. Terminalde <code className="rounded bg-slate-100 px-1 dark:bg-slate-800">pusula agent run</code> ile kuyruğu başlatabilir ya da Claude Code’a “PUSULA kuyruğundaki sıradaki görevi al” diyebilirsin.
          </div>
        )}
      </section>

      <section className="mb-8">
        <h2 className="mb-2 flex items-center gap-2 text-[15px] font-semibold">
          <ListOrdered size={16} className="text-amber-500" /> Kuyruk <span className="text-xs font-normal text-slate-400">{queue.length}</span>
        </h2>
        {queue.length ? (
          <ol className="divide-y divide-slate-100 rounded-lg border border-slate-200 dark:divide-slate-800 dark:border-slate-800">
            {queue.map((t, i) => (
              <li key={t.id} className="flex items-center gap-3 px-3 py-2">
                <span className="w-5 text-right text-[12px] text-slate-400">{i + 1}</span>
                <StatusDot status={t.status} size={12} />
                <button onClick={() => openTask(t.id)} className="min-w-0 flex-1 truncate text-left text-[13px] hover:underline">
                  <span className="mr-1 text-slate-400">#{t.num}</span>
                  {t.title}
                </button>
                <span className="text-[12px] text-slate-500">{t.list.name}</span>
              </li>
            ))}
          </ol>
        ) : (
          <div className="rounded-lg border border-dashed border-slate-200 px-4 py-5 text-[13px] text-slate-400 dark:border-slate-800">
            Kuyruk boş. Bir görevi ajana vermek için görev panelinde “Claude Code’a ata”yı kullan veya Claude Desktop’tan plan oluştururken görevleri Claude Code’a atat.
          </div>
        )}
      </section>

      <section>
        <h2 className="mb-2 flex items-center gap-2 text-[15px] font-semibold">
          <Clock size={16} className="text-slate-400" /> Geçmiş
        </h2>
        <div className="divide-y divide-slate-100 rounded-lg border border-slate-200 dark:divide-slate-800 dark:border-slate-800">
          {recent.map((r) => (
            <div key={r.id} className="flex items-center gap-3 px-3 py-2">
              <span className={`rounded px-1.5 py-0.5 text-[11px] font-medium ${STATUS_CLASS[r.status]}`}>{STATUS_LABEL[r.status]}</span>
              <button onClick={() => openTask(r.taskId)} className="min-w-0 shrink-0 truncate text-left text-[13px] hover:underline" style={{ maxWidth: '40%' }}>
                #{r.taskNum} {r.taskTitle}
              </button>
              <span className="min-w-0 flex-1 truncate text-[12px] text-slate-500">{r.summary}</span>
              <span className="text-[12px] text-slate-400">{relativeTime(r.startedAt)}</span>
            </div>
          ))}
          {!recent.length && <div className="px-3 py-4 text-[13px] text-slate-400">Henüz çalıştırma yok</div>}
        </div>
      </section>
    </div>
  )
}

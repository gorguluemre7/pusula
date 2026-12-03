import { useQuery } from '@tanstack/react-query'
import { Bell, Bot, Copy, Database, Download, FolderOpen, HardDriveDownload, Info, LayoutTemplate, Monitor, Moon, Palette, Pencil, Plus, Sun, Trash2, Upload, Users, X, FileSpreadsheet, Terminal, Zap } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import type { HierarchyWorkspace } from '../../../core/types'
import { Avatar } from '../components/ui/Avatar'
import { InlineInput } from '../components/ui/InlineInput'
import { api, refreshAll, useAction, useUsers } from '../lib/api'
import { PALETTE } from '../lib/constants'
import { toast, useUi } from '../store'
import type { ThemeMode } from '../theme'
import { ImportWizard } from './ImportWizard'
import { AutomationsSection } from './Automations'

const SECTIONS = [
  { id: 'general', label: 'Genel', icon: <Palette size={15} /> },
  { id: 'notify', label: 'Bildirimler', icon: <Bell size={15} /> },
  { id: 'users', label: 'Kişiler', icon: <Users size={15} /> },
  { id: 'automations', label: 'Otomasyonlar', icon: <Zap size={15} /> },
  { id: 'claude', label: 'Claude entegrasyonu', icon: <Bot size={15} /> },
  { id: 'workdirs', label: 'Çalışma klasörleri', icon: <FolderOpen size={15} /> },
  { id: 'templates', label: 'Şablonlar', icon: <LayoutTemplate size={15} /> },
  { id: 'data', label: 'Veri ve yedekler', icon: <Database size={15} /> },
  { id: 'about', label: 'Hakkında', icon: <Info size={15} /> }
] as const

function useSetting<T>(key: string, fallback: T): [T, (v: T) => void] {
  const { data } = useQuery({ queryKey: ['setting', key], queryFn: async () => (await api.settings.get(key, fallback)) as T })
  const run = useAction()
  return [data ?? fallback, (v: T) => void run(() => api.settings.set(key, v))]
}

const Card = ({ title, desc, children }: { title: string; desc?: ReactNode; children: ReactNode }) => (
  <section className="mb-5 rounded-xl border border-slate-200 p-5 dark:border-slate-800">
    <h3 className="text-[14px] font-semibold">{title}</h3>
    {desc && <p className="mt-0.5 text-[12.5px] text-slate-500">{desc}</p>}
    <div className="mt-4">{children}</div>
  </section>
)

const Toggle = ({ checked, onChange, label, desc }: { checked: boolean; onChange(v: boolean): void; label: string; desc?: string }) => (
  <label className="flex cursor-pointer items-start justify-between gap-4 py-2">
    <div>
      <div className="text-[13px]">{label}</div>
      {desc && <div className="text-[12px] text-slate-500">{desc}</div>}
    </div>
    <button
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className={`relative mt-0.5 h-5 w-9 shrink-0 rounded-full transition ${checked ? 'bg-brand-600' : 'bg-slate-300 dark:bg-slate-700'}`}
    >
      <span className={`absolute top-0.5 size-4 rounded-full bg-white shadow transition-all ${checked ? 'left-[18px]' : 'left-0.5'}`} />
    </button>
  </label>
)

function CodeBlock({ code }: { code: string }) {
  return (
    <div className="group relative">
      <pre className="overflow-x-auto rounded-lg bg-slate-900 p-3 pr-12 font-mono text-[11.5px] leading-relaxed text-slate-100">{code}</pre>
      <button
        onClick={() => {
          void window.pusula.app.copy(code)
          toast('Panoya kopyalandı')
        }}
        className="absolute right-2 top-2 flex items-center gap-1 rounded-md bg-slate-700 px-2 py-1 text-[11px] text-white hover:bg-slate-600"
      >
        <Copy size={11} /> Kopyala
      </button>
    </div>
  )
}

export function SettingsView({ tree, theme, onTheme, section }: { tree: HierarchyWorkspace[]; theme: ThemeMode; onTheme(t: ThemeMode): void; section?: string }) {
  const [active, setActive] = useState<string>(section ?? 'general')
  useEffect(() => {
    if (section) setActive(section)
  }, [section])
  return (
    <div className="flex h-full">
      <nav className="w-56 shrink-0 border-r border-slate-200 p-3 dark:border-slate-800">
        <h1 className="mb-3 px-2 text-[15px] font-semibold">Ayarlar</h1>
        {SECTIONS.map((s) => (
          <button
            key={s.id}
            onClick={() => setActive(s.id)}
            className={`mb-0.5 flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-[13px] ${active === s.id ? 'bg-brand-100/70 font-medium text-brand-800 dark:bg-brand-900/40 dark:text-brand-200' : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'}`}
          >
            <span className="text-slate-400">{s.icon}</span>
            {s.label}
          </button>
        ))}
      </nav>
      <div className="min-w-0 flex-1 overflow-y-auto">
        <div className="mx-auto max-w-3xl px-8 py-8">
          {active === 'general' && <General theme={theme} onTheme={onTheme} />}
          {active === 'notify' && <Notifications />}
          {active === 'users' && <People />}
          {active === 'automations' && <AutomationsSection tree={tree} />}
          {active === 'claude' && <Claude />}
          {active === 'workdirs' && <Workdirs tree={tree} />}
          {active === 'templates' && <Templates />}
          {active === 'data' && <DataSection tree={tree} />}
          {active === 'about' && <About />}
        </div>
      </div>
    </div>
  )
}

function General({ theme, onTheme }: { theme: ThemeMode; onTheme(t: ThemeMode): void }) {
  const [closeToTray, setCloseToTray] = useSetting('app.closeToTray', true)
  const { data: autoStart, refetch } = useQuery({ queryKey: ['autostart'], queryFn: () => window.pusula.app.getAutoStart() })
  return (
    <>
      <Card title="Görünüm">
        <div className="grid grid-cols-3 gap-2">
          {(
            [
              ['light', 'Açık', <Sun key="s" size={16} />],
              ['dark', 'Koyu', <Moon key="m" size={16} />],
              ['system', 'Sistem', <Monitor key="o" size={16} />]
            ] as const
          ).map(([t, l, icon]) => (
            <button key={t} onClick={() => onTheme(t)} className={`flex items-center justify-center gap-2 rounded-lg border py-3 text-[13px] ${theme === t ? 'border-brand-500 bg-brand-50 font-medium text-brand-800 dark:bg-brand-950/50 dark:text-brand-200' : 'border-slate-200 hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800'}`}>
              {icon} {l}
            </button>
          ))}
        </div>
      </Card>
      <Card title="Başlangıç ve pencere">
        <Toggle checked={!!autoStart} onChange={async (v) => (await window.pusula.app.setAutoStart(v), void refetch())} label="Windows açılışında başlat" desc="Tepside sessizce başlar; hatırlatıcılar ve ajan bildirimleri kaçmaz." />
        <Toggle checked={closeToTray} onChange={setCloseToTray} label="Kapatınca tepsiye küçült" desc="Pencereyi kapatınca uygulama arka planda çalışmaya devam eder." />
      </Card>
    </>
  )
}

function Notifications() {
  const [rem, setRem] = useSetting('notify.reminders', true)
  const [morning, setMorning] = useSetting('notify.morning', true)
  const [time, setTime] = useSetting('notify.morningTime', '09:00')
  const [agent, setAgent] = useSetting('notify.agent', true)
  return (
    <Card title="Windows bildirimleri" desc="Bildirime tıklayınca ilgili görev açılır.">
      <Toggle checked={rem} onChange={setRem} label="Hatırlatıcılar" desc="Görevlere eklediğin hatırlatıcıların zamanı gelince." />
      <Toggle checked={agent} onChange={setAgent} label="Claude Code sonuçları" desc="Ajan bir görevi bitirince, takılınca veya durdurulunca." />
      <Toggle checked={morning} onChange={setMorning} label="Sabah özeti" desc="Bugün biten, geciken görevler ve ajan kuyruğu." />
      {morning && (
        <label className="mt-1 flex items-center gap-2 pl-1 text-[13px] text-slate-600 dark:text-slate-300">
          Saat
          <input type="time" value={time} onChange={(e) => setTime(e.target.value)} className="rounded-md border border-slate-200 bg-transparent px-2 py-1 dark:border-slate-700 dark:[color-scheme:dark]" />
        </label>
      )}
    </Card>
  )
}

function People() {
  const run = useAction()
  const { data: users = [] } = useUsers()
  const [adding, setAdding] = useState(false)
  const [editing, setEditing] = useState<string | null>(null)
  return (
    <Card title="Kişiler" desc="Görev atamak için yerel kişiler. “Claude Code” ajan kullanıcısıdır; ona atanan görevler otomatik işlenir.">
      <div className="divide-y divide-slate-100 dark:divide-slate-800">
        {users.map((u) => (
          <div key={u.id} className="group flex items-center gap-3 py-2">
            <Avatar user={u} size={28} />
            {editing === u.id ? (
              <div className="flex-1">
                <InlineInput initial={u.name} onSubmit={(name) => (setEditing(null), void run(() => api.users.update(u.id, { name })))} onCancel={() => setEditing(null)} />
              </div>
            ) : (
              <div className="min-w-0 flex-1">
                <div className="text-[13px] font-medium">
                  {u.name} {u.isMe && <span className="ml-1 rounded bg-slate-100 px-1 text-[10px] text-slate-500 dark:bg-slate-800">sen</span>}
                  {u.isAgent && <span className="ml-1 rounded bg-amber-100 px-1 text-[10px] text-amber-700 dark:bg-amber-950 dark:text-amber-300">ajan</span>}
                </div>
              </div>
            )}
            <div className="flex gap-0.5">
              {PALETTE.slice(0, 8).map((c) => (
                <button key={c} onClick={() => run(() => api.users.update(u.id, { color: c }))} className={`size-4 rounded-full opacity-0 group-hover:opacity-100 ${u.color === c ? 'ring-2 ring-offset-1 ring-slate-400 dark:ring-offset-slate-950' : ''}`} style={{ background: c }} />
              ))}
            </div>
            <button onClick={() => setEditing(u.id)} className="rounded p-1 text-slate-400 opacity-0 hover:text-slate-700 group-hover:opacity-100" aria-label="Yeniden adlandır">
              <Pencil size={13} />
            </button>
            {!u.isMe && !u.isAgent && (
              <button onClick={() => run(() => api.users.remove(u.id))} className="rounded p-1 text-slate-400 opacity-0 hover:text-red-600 group-hover:opacity-100" aria-label="Sil">
                <Trash2 size={13} />
              </button>
            )}
          </div>
        ))}
      </div>
      {adding ? (
        <div className="mt-2">
          <InlineInput placeholder="Kişi adı" onSubmit={(name) => (setAdding(false), void run(() => api.users.create({ name, color: PALETTE[users.length % PALETTE.length] })))} onCancel={() => setAdding(false)} />
        </div>
      ) : (
        <button onClick={() => setAdding(true)} className="mt-2 flex items-center gap-1 text-[13px] text-brand-700 hover:underline dark:text-brand-300">
          <Plus size={14} /> Kişi ekle
        </button>
      )}
    </Card>
  )
}

const q = (s: string) => (s.includes(' ') ? `"${s}"` : s)

function Claude() {
  const { data: p } = useQuery({ queryKey: ['integration'], queryFn: () => window.pusula.app.integration() })
  const [cmd, setCmd] = useSetting('agent.command', 'claude -p --permission-mode acceptEdits')
  const [draft, setDraft] = useState(cmd)
  useEffect(() => setDraft(cmd), [cmd])
  if (!p) return null
  const desktop = JSON.stringify({ mcpServers: { pusula: { command: p.exe, args: [p.mcpScript], env: { ELECTRON_RUN_AS_NODE: '1' } } } }, null, 2)
  const code = `claude mcp add pusula --scope user -e ELECTRON_RUN_AS_NODE=1 -- ${q(p.exe)} ${q(p.mcpScript)}`
  return (
    <>
      <Card
        title="Claude Desktop (planlama)"
        desc={
          <>
            Claude Desktop’ta <b>Ayarlar → Geliştirici → Yapılandırmayı düzenle</b> ile açılan <code>claude_desktop_config.json</code> dosyasına ekle ve Claude Desktop’u yeniden başlat. Böylece Claude sohbette doküman ve iş planlarını PUSULA’ya kaydedip görev oluşturabilir.
          </>
        }
      >
        <CodeBlock code={desktop} />
      </Card>
      <Card title="Claude Code (uygulama)" desc="Terminalde bir kez çalıştır. Claude Code PUSULA görevlerini okuyabilir, kuyruktan iş alıp ilerlemesini ve sonucunu raporlayabilir.">
        <CodeBlock code={code} />
        <p className="mt-3 text-[12.5px] text-slate-500">Sonra Claude Code’a örneğin şunu söyle: “PUSULA kuyruğundaki sıradaki görevi al ve yap.”</p>
      </Card>
      <Card
        title="Otomatik ajan döngüsü"
        desc={
          <>
            <code>pusula agent run</code> Claude Code’a atanmış görevleri sırayla alır, görevin çalışma klasöründe aşağıdaki komutu çalıştırır (görev talimatı stdin’den verilir), çıktıyı görev yorumu olarak kaydeder ve görevi incelemeye taşır.
          </>
        }
      >
        <label className="text-[12px] font-medium text-slate-500">Ajan komutu</label>
        <div className="mt-1 flex gap-2">
          <input value={draft} onChange={(e) => setDraft(e.target.value)} className="flex-1 rounded-md border border-slate-200 bg-transparent px-2 py-1.5 font-mono text-[12px] dark:border-slate-700" />
          <button disabled={draft === cmd} onClick={() => setCmd(draft.trim())} className="rounded-md bg-brand-600 px-3 text-[13px] text-white disabled:opacity-40">
            Kaydet
          </button>
        </div>
        <p className="mt-2 text-[12px] text-slate-500">
          Tam otomatik çalışma için <code>--dangerously-skip-permissions</code> eklenebilir; yalnızca güvendiğin klasörlerde kullan.
        </p>
        <div className="mt-4 space-y-2">
          <div className="flex items-center gap-1.5 text-[12px] font-medium text-slate-500">
            <Terminal size={13} /> Komut satırı <code className="font-normal">{p.binDir}</code>
            <button
              onClick={async () => {
                try {
                  const r = await window.pusula.app.addToPath()
                  toast(r === 'zaten' ? 'Zaten PATH’te' : 'PATH’e eklendi — yeni açılan terminallerde “pusula” komutu çalışır')
                } catch (e) {
                  toast((e as Error).message, { tone: 'error' })
                }
              }}
              className="ml-auto rounded-md border border-slate-200 px-2 py-0.5 font-normal text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              PATH’e ekle
            </button>
          </div>
          <CodeBlock code={`pusula agent run              # kuyruğu sürekli işle\npusula agent run --once       # sadece sıradaki işi yap\npusula agent queue            # kuyruğu göster\npusula task add "Başlık" --list Görevler --due yarın --assign "Claude Code"`} />
        </div>
      </Card>
    </>
  )
}

function Workdirs({ tree }: { tree: HierarchyWorkspace[] }) {
  const run = useAction()
  const pick = async (kind: 'space' | 'list', id: string) => {
    const dir = await window.pusula.app.pickFolder('Çalışma klasörü seç')
    if (!dir) return
    await run<unknown>(() => (kind === 'space' ? api.spaces.update(id, { workdir: dir }) : api.lists.update(id, { workdir: dir })))
  }
  const clear = (kind: 'space' | 'list', id: string) => run<unknown>(() => (kind === 'space' ? api.spaces.update(id, { workdir: null }) : api.lists.update(id, { workdir: null })))
  const Row = ({ kind, id, name, workdir, inherited, indent }: { kind: 'space' | 'list'; id: string; name: string; workdir: string | null; inherited?: string | null; indent?: boolean }) => (
    <div className={`group flex items-center gap-3 py-1.5 ${indent ? 'pl-5' : ''}`}>
      <span className={`w-44 shrink-0 truncate text-[13px] ${kind === 'space' ? 'font-semibold' : ''}`}>{name}</span>
      <span className={`min-w-0 flex-1 truncate font-mono text-[11.5px] ${workdir ? 'text-slate-700 dark:text-slate-300' : 'text-slate-400'}`} title={workdir ?? inherited ?? ''}>
        {workdir ?? (inherited ? `↳ ${inherited}` : '—')}
      </span>
      <button onClick={() => pick(kind, id)} className="rounded-md px-2 py-0.5 text-[12px] text-brand-700 hover:bg-brand-50 dark:text-brand-300 dark:hover:bg-brand-950">
        Seç…
      </button>
      {workdir && (
        <button onClick={() => clear(kind, id)} className="rounded p-0.5 text-slate-400 hover:text-red-600" aria-label="Temizle">
          <X size={13} />
        </button>
      )}
    </div>
  )
  return (
    <Card title="Çalışma klasörleri" desc="Claude Code bir görevi bu klasörde çalıştırır. Liste klasörü yoksa Alan’ın klasörü kullanılır. Görev açıklamasında ayrıca belirtebilirsin.">
      {tree.flatMap((ws) =>
        ws.spaces.map((s) => (
          <div key={s.id} className="border-b border-slate-100 py-1 last:border-0 dark:border-slate-800">
            <Row kind="space" id={s.id} name={s.name} workdir={s.workdir ?? null} />
            {[...s.lists, ...s.folders.flatMap((f) => f.lists)].map((l) => (
              <Row key={l.id} kind="list" id={l.id} name={l.name} workdir={l.workdir ?? null} inherited={s.workdir} indent />
            ))}
          </div>
        ))
      )}
    </Card>
  )
}

function Templates() {
  const run = useAction()
  const { data: templates = [] } = useQuery({ queryKey: ['templates'], queryFn: () => api.templates.list() })
  const [editing, setEditing] = useState<string | null>(null)
  return (
    <Card title="Şablonlar" desc="Görev panelindeki “…” menüsünden görev, kenar çubuğundaki liste menüsünden liste şablonu kaydedebilirsin. Şablonlar Ctrl+K paletinden uygulanır.">
      {templates.length ? (
        <div className="divide-y divide-slate-100 dark:divide-slate-800">
          {templates.map((t) => (
            <div key={t.id} className="group flex items-center gap-3 py-2">
              <span className={`rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase ${t.kind === 'list' ? 'bg-violet-100 text-violet-700 dark:bg-violet-950 dark:text-violet-300' : 'bg-sky-100 text-sky-700 dark:bg-sky-950 dark:text-sky-300'}`}>{t.kind === 'list' ? 'Liste' : 'Görev'}</span>
              {editing === t.id ? (
                <div className="flex-1">
                  <InlineInput initial={t.name} onSubmit={(name) => (setEditing(null), void run(() => api.templates.rename(t.id, name)))} onCancel={() => setEditing(null)} />
                </div>
              ) : (
                <span className="flex-1 text-[13px]">{t.name}</span>
              )}
              <span className="text-[12px] text-slate-400">{new Date(t.createdAt).toLocaleDateString('tr-TR')}</span>
              <button onClick={() => setEditing(t.id)} className="rounded p-1 text-slate-400 opacity-0 hover:text-slate-700 group-hover:opacity-100">
                <Pencil size={13} />
              </button>
              <button onClick={() => run(() => api.templates.remove(t.id))} className="rounded p-1 text-slate-400 opacity-0 hover:text-red-600 group-hover:opacity-100">
                <Trash2 size={13} />
              </button>
            </div>
          ))}
        </div>
      ) : (
        <p className="text-[13px] text-slate-400">Henüz şablon yok.</p>
      )}
    </Card>
  )
}

const fmtSize = (n: number) => (n < 1024 ** 2 ? `${(n / 1024).toFixed(0)} KB` : `${(n / 1024 ** 2).toFixed(1)} MB`)

function DataSection({ tree }: { tree: HierarchyWorkspace[] }) {
  const { data: info } = useQuery({ queryKey: ['integration'], queryFn: () => window.pusula.app.integration() })
  const { data: backups = [], refetch } = useQuery({ queryKey: ['backups'], queryFn: () => window.pusula.app.backups() })
  const [wizard, setWizard] = useState(false)
  const [busy, setBusy] = useState(false)
  return (
    <>
      <Card title="Veri konumu" desc="Tüm verin bu bilgisayarda, tek bir SQLite dosyasında durur. İnternet bağlantısı gerekmez.">
        <div className="flex items-center gap-2">
          <code className="flex-1 truncate rounded bg-slate-100 px-2 py-1.5 text-[12px] dark:bg-slate-800">{info?.dbPath}</code>
          <button onClick={() => window.pusula.app.openDataDir()} className="flex items-center gap-1 rounded-md border border-slate-200 px-2.5 py-1.5 text-[12px] hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800">
            <FolderOpen size={13} /> Klasörü aç
          </button>
        </div>
      </Card>
      <Card title="Dışa / içe aktar">
        <div className="flex flex-wrap gap-2">
          <button
            disabled={busy}
            onClick={async () => {
              setBusy(true)
              try {
                const r = await window.pusula.app.exportJson()
                if (r) toast(`Dışa aktarıldı: ${r}`)
              } catch (e) {
                toast((e as Error).message, { tone: 'error' })
              } finally {
                setBusy(false)
              }
            }}
            className="flex items-center gap-1.5 rounded-md border border-slate-200 px-3 py-2 text-[13px] hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800"
          >
            <Download size={14} /> JSON olarak dışa aktar
          </button>
          <button
            disabled={busy}
            onClick={async () => {
              setBusy(true)
              try {
                const r = await window.pusula.app.importJson()
                if (r) {
                  toast(`İçe aktarıldı: ${r.tasks} görev, ${r.lists} liste, ${r.docs} belge`)
                  void refreshAll()
                }
              } catch (e) {
                toast((e as Error).message, { tone: 'error' })
              } finally {
                setBusy(false)
              }
            }}
            className="flex items-center gap-1.5 rounded-md border border-slate-200 px-3 py-2 text-[13px] hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800"
          >
            <Upload size={14} /> JSON içe aktar
          </button>
          <button onClick={() => setWizard(true)} className="flex items-center gap-1.5 rounded-md border border-slate-200 px-3 py-2 text-[13px] hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800">
            <FileSpreadsheet size={14} /> ClickUp CSV içe aktar
          </button>
        </div>
        <p className="mt-2 text-[12px] text-slate-500">JSON içe aktarma mevcut verinin üzerine yazmaz; yeni bir Çalışma Alanı olarak ekler.</p>
      </Card>
      <Card title="Yedekler" desc="Her gün otomatik yedek alınır ve son 7 gün saklanır.">
        <div className="mb-3 flex gap-2">
          <button
            onClick={async () => {
              const b = await window.pusula.app.backupNow()
              toast(`Yedek alındı: ${b.name}`)
              void refetch()
            }}
            className="flex items-center gap-1.5 rounded-md bg-brand-600 px-3 py-1.5 text-[13px] font-medium text-white hover:bg-brand-700"
          >
            <HardDriveDownload size={14} /> Şimdi yedekle
          </button>
          <button onClick={() => window.pusula.app.openBackupsDir()} className="flex items-center gap-1.5 rounded-md border border-slate-200 px-3 py-1.5 text-[13px] hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800">
            <FolderOpen size={14} /> Yedek klasörü
          </button>
        </div>
        <div className="divide-y divide-slate-100 text-[13px] dark:divide-slate-800">
          {backups.map((b) => (
            <div key={b.file} className="flex items-center gap-3 py-1.5">
              <span className="flex-1 font-mono text-[12px]">{b.name}</span>
              <span className="text-slate-400">{fmtSize(b.size)}</span>
              <span className="w-36 text-right text-slate-400">{new Date(b.createdAt).toLocaleString('tr-TR', { dateStyle: 'short', timeStyle: 'short' })}</span>
            </div>
          ))}
          {!backups.length && <div className="py-2 text-slate-400">Henüz yedek yok.</div>}
        </div>
        <p className="mt-2 text-[12px] text-slate-500">Geri yüklemek için PUSULA’yı kapat ve yedek dosyasını veri klasöründeki <code>data.db</code> ile değiştir.</p>
      </Card>
      {wizard && <ImportWizard tree={tree} onClose={() => setWizard(false)} />}
    </>
  )
}

function About() {
  const { data: info } = useQuery({ queryKey: ['app-info'], queryFn: () => window.pusula.app.info() })
  const navigate = useUi((s) => s.navigate)
  return (
    <Card title="PUSULA">
      <p className="text-[13px] text-slate-600 dark:text-slate-300">Çevrimdışı proje ve görev yöneticisi · sürüm {info?.version}</p>
      <p className="mt-2 text-[13px] text-slate-500">Claude Desktop ile planla, Claude Code ile uygula. Tüm veriler bu bilgisayarda kalır.</p>
      <button onClick={() => useUi.getState().setShortcutsOpen(true)} className="mt-3 text-[13px] text-brand-700 hover:underline dark:text-brand-300">
        Klavye kısayolları
      </button>
      <span className="mx-2 text-slate-300">·</span>
      <button onClick={() => navigate({ kind: 'agent' })} className="text-[13px] text-brand-700 hover:underline dark:text-brand-300">
        Ajan kuyruğu
      </button>
    </Card>
  )
}

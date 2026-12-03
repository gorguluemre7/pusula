import { ArrowLeft, ArrowRight, CheckCircle2, FileSpreadsheet, Upload, X } from 'lucide-react'
import { useMemo, useState } from 'react'
import { parseCsv } from '../../../core/csv'
import type { ImportMapping, ImportResult } from '../../../core/repos/importer'
import type { HierarchyWorkspace } from '../../../core/types'
import { api, refreshAll } from '../lib/api'
import { toast } from '../store'

const FIELDS: [keyof ImportMapping, string][] = [
  ['title', 'Görev adı *'],
  ['description', 'Açıklama'],
  ['status', 'Durum'],
  ['priority', 'Öncelik'],
  ['dueDate', 'Bitiş tarihi'],
  ['startDate', 'Başlangıç tarihi'],
  ['assignees', 'Atananlar'],
  ['tags', 'Etiketler'],
  ['space', 'Alan (Space)'],
  ['folder', 'Klasör (Folder)'],
  ['list', 'Liste (List)'],
  ['taskId', 'Görev kimliği'],
  ['parentId', 'Üst görev kimliği'],
  ['estimate', 'Tahmini süre'],
  ['timeSpent', 'Harcanan süre'],
  ['checklists', 'Kontrol listeleri'],
  ['comments', 'Yorumlar']
]

// Arayüz tarafında da aynı tahmin mantığı (çekirdekten bağımsız saf fonksiyon)
const GUESS: Record<string, string[]> = {
  title: ['task name', 'name', 'title'],
  description: ['task content', 'description', 'content'],
  status: ['status'],
  priority: ['priority'],
  dueDate: ['due date'],
  startDate: ['start date'],
  assignees: ['assignees', 'assignee'],
  tags: ['tags'],
  space: ['space name', 'space'],
  folder: ['folder name', 'folder'],
  list: ['list name', 'list'],
  taskId: ['task id'],
  parentId: ['parent id'],
  estimate: ['time estimated', 'time estimate'],
  timeSpent: ['time spent', 'time tracked'],
  checklists: ['checklists', 'checklist'],
  comments: ['comments']
}
function guess(headers: string[]): Partial<ImportMapping> {
  const lower = headers.map((h) => h.toLowerCase())
  const out: Partial<ImportMapping> = {}
  for (const [k, names] of Object.entries(GUESS)) {
    const i = names.map((n) => lower.indexOf(n)).find((x) => x >= 0)
    if (i !== undefined) out[k as keyof ImportMapping] = headers[i]
  }
  return out
}

export function ImportWizard({ tree, onClose }: { tree: HierarchyWorkspace[]; onClose(): void }) {
  const [step, setStep] = useState(0)
  const [fileName, setFileName] = useState('')
  const [csv, setCsv] = useState<{ headers: string[]; rows: Record<string, string>[] } | null>(null)
  const [map, setMap] = useState<Partial<ImportMapping>>({})
  const [mode, setMode] = useState<'hierarchy' | 'single'>('hierarchy')
  const lists = tree.flatMap((w) => w.spaces.flatMap((s) => [...s.lists, ...s.folders.flatMap((f) => f.lists)].map((l) => ({ l, s }))))
  const [listId, setListId] = useState(lists[0]?.l.id ?? '')
  const [workspaceId, setWorkspaceId] = useState(tree[0]?.id ?? '')
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<ImportResult | null>(null)

  const load = async (f: File) => {
    const text = await f.text()
    const parsed = parseCsv(text)
    if (!parsed.headers.length || !parsed.rows.length) return toast('CSV boş görünüyor', { tone: 'error' })
    setFileName(f.name)
    setCsv(parsed)
    const g = guess(parsed.headers)
    setMap(g)
    setMode(g.list || g.space ? 'hierarchy' : 'single')
    setStep(1)
  }

  const summary = useMemo(() => {
    if (!csv) return null
    const val = (r: Record<string, string>, k: keyof ImportMapping) => (map[k] ? r[map[k]!] : '')
    const withTitle = csv.rows.filter((r) => val(r, 'title'))
    return {
      tasks: withTitle.length,
      skipped: csv.rows.length - withTitle.length,
      lists: new Set(withTitle.map((r) => `${val(r, 'space')}/${val(r, 'folder')}/${val(r, 'list')}`)).size,
      statuses: [...new Set(withTitle.map((r) => val(r, 'status')).filter(Boolean))],
      people: [...new Set(withTitle.flatMap((r) => (val(r, 'assignees') ?? '').replace(/^\[|\]$/g, '').split(/[,;]/).map((x) => x.trim()).filter(Boolean)))]
    }
  }, [csv, map])

  const doImport = async () => {
    if (!csv || !map.title) return
    setBusy(true)
    try {
      const r = await api.importer.rows(csv.rows, map as ImportMapping, mode === 'single' ? { mode, listId } : { mode, workspaceId })
      setResult(r)
      setStep(3)
      void refreshAll()
    } catch (e) {
      toast((e as Error).message, { tone: 'error' })
    } finally {
      setBusy(false)
    }
  }

  const sel = 'w-full rounded-md border border-slate-200 bg-transparent px-2 py-1 text-[13px] dark:border-slate-700 dark:bg-slate-900'

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-slate-900/30 dark:bg-black/50">
      <div className="flex max-h-[86vh] w-[680px] flex-col rounded-xl border border-slate-200 bg-white shadow-2xl dark:border-slate-700 dark:bg-slate-900">
        <div className="flex items-center gap-2 border-b border-slate-200 px-5 py-3 dark:border-slate-800">
          <FileSpreadsheet size={17} className="text-brand-600" />
          <h2 className="text-[15px] font-semibold">ClickUp’tan içe aktar</h2>
          <div className="ml-4 flex gap-1 text-[11px]">
            {['Dosya', 'Eşleştirme', 'Hedef', 'Sonuç'].map((s, i) => (
              <span key={s} className={`rounded-full px-2 py-0.5 ${i === step ? 'bg-brand-600 text-white' : i < step ? 'bg-brand-100 text-brand-700 dark:bg-brand-950 dark:text-brand-300' : 'bg-slate-100 text-slate-400 dark:bg-slate-800'}`}>
                {i + 1}. {s}
              </span>
            ))}
          </div>
          <button onClick={onClose} className="ml-auto rounded p-1 hover:bg-slate-100 dark:hover:bg-slate-800">
            <X size={16} />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5">
          {step === 0 && (
            <label
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault()
                const f = e.dataTransfer.files[0]
                if (f) void load(f)
              }}
              className="flex cursor-pointer flex-col items-center gap-2 rounded-xl border-2 border-dashed border-slate-300 px-6 py-12 text-center hover:border-brand-400 dark:border-slate-700"
            >
              <Upload size={28} className="text-slate-400" />
              <div className="text-[14px] font-medium">CSV dosyasını seç veya buraya bırak</div>
              <div className="max-w-md text-[12.5px] text-slate-500">ClickUp’ta: Ayarlar → İçe/Dışa aktar → <b>Dışa aktar</b> (CSV), ya da bir liste görünümünde “…” → Dışa aktar. Diğer araçların CSV dosyaları da sütun eşleştirmeyle aktarılabilir.</div>
              <input type="file" accept=".csv,text/csv" className="hidden" onChange={(e) => e.target.files?.[0] && void load(e.target.files[0])} />
            </label>
          )}

          {step === 1 && csv && (
            <>
              <p className="mb-3 text-[13px] text-slate-500">
                <b>{fileName}</b> — {csv.rows.length} satır, {csv.headers.length} sütun. Sütunları PUSULA alanlarıyla eşleştir:
              </p>
              <div className="grid grid-cols-2 gap-x-6 gap-y-2">
                {FIELDS.map(([k, label]) => (
                  <label key={k} className="flex items-center gap-2 text-[13px]">
                    <span className="w-36 shrink-0 text-slate-600 dark:text-slate-300">{label}</span>
                    <select value={map[k] ?? ''} onChange={(e) => setMap({ ...map, [k]: e.target.value || undefined })} className={sel}>
                      <option value="">—</option>
                      {csv.headers.map((h) => (
                        <option key={h} value={h}>
                          {h}
                        </option>
                      ))}
                    </select>
                  </label>
                ))}
              </div>
              {map.title && (
                <div className="mt-4 rounded-lg bg-slate-50 p-3 text-[12px] dark:bg-slate-800/60">
                  <div className="mb-1 font-medium text-slate-500">Önizleme (ilk 3 satır)</div>
                  {csv.rows.slice(0, 3).map((r, i) => (
                    <div key={i} className="truncate">
                      • <b>{r[map.title!]}</b> {map.status && <span className="text-slate-500">· {r[map.status]}</span>} {map.list && <span className="text-slate-500">· {r[map.list]}</span>}
                    </div>
                  ))}
                </div>
              )}
            </>
          )}

          {step === 2 && summary && (
            <div className="space-y-4 text-[13px]">
              <div className="space-y-2">
                <label className="flex cursor-pointer items-start gap-2">
                  <input type="radio" checked={mode === 'hierarchy'} onChange={() => setMode('hierarchy')} className="mt-1 accent-brand-600" />
                  <div>
                    <div className="font-medium">Yapıyı koru</div>
                    <div className="text-slate-500">Alan / Klasör / Liste sütunlarına göre oluştur (aynı adlı olanlar yeniden kullanılır).</div>
                    {mode === 'hierarchy' && (
                      <select value={workspaceId} onChange={(e) => setWorkspaceId(e.target.value)} className={`${sel} mt-2 w-64`}>
                        {tree.map((w) => (
                          <option key={w.id} value={w.id}>
                            {w.name}
                          </option>
                        ))}
                      </select>
                    )}
                  </div>
                </label>
                <label className="flex cursor-pointer items-start gap-2">
                  <input type="radio" checked={mode === 'single'} onChange={() => setMode('single')} className="mt-1 accent-brand-600" />
                  <div>
                    <div className="font-medium">Tek listeye aktar</div>
                    {mode === 'single' && (
                      <select value={listId} onChange={(e) => setListId(e.target.value)} className={`${sel} mt-2 w-72`}>
                        {lists.map(({ l, s }) => (
                          <option key={l.id} value={l.id}>
                            {s.name} / {l.name}
                          </option>
                        ))}
                      </select>
                    )}
                  </div>
                </label>
              </div>
              <div className="rounded-lg border border-slate-200 p-3 dark:border-slate-700">
                <div className="font-medium">Aktarılacak</div>
                <ul className="mt-1 space-y-0.5 text-slate-600 dark:text-slate-300">
                  <li>• {summary.tasks} görev {summary.skipped > 0 && <span className="text-slate-400">({summary.skipped} başlıksız satır atlanacak)</span>}</li>
                  {mode === 'hierarchy' && <li>• {summary.lists} liste</li>}
                  {summary.statuses.length > 0 && <li>• Durumlar: {summary.statuses.slice(0, 8).join(', ')}</li>}
                  {summary.people.length > 0 && <li>• Kişiler: {summary.people.slice(0, 8).join(', ')} (olmayanlar oluşturulur)</li>}
                </ul>
              </div>
            </div>
          )}

          {step === 3 && result && (
            <div className="py-6 text-center">
              <CheckCircle2 size={40} className="mx-auto text-green-500" />
              <div className="mt-2 text-[15px] font-semibold">{result.tasks} görev aktarıldı</div>
              <div className="mt-1 text-[13px] text-slate-500">
                {result.spaces} alan, {result.folders} klasör, {result.lists} liste, {result.users} kişi oluşturuldu
                {result.skipped > 0 && ` · ${result.skipped} satır atlandı`}
              </div>
              {result.errors.length > 0 && (
                <div className="mx-auto mt-3 max-h-40 max-w-lg overflow-y-auto rounded-lg bg-red-50 p-2 text-left text-[12px] text-red-700 dark:bg-red-950/50 dark:text-red-300">
                  {result.errors.map((e, i) => (
                    <div key={i}>{e}</div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        <div className="flex items-center justify-between border-t border-slate-200 px-5 py-3 dark:border-slate-800">
          <button disabled={step === 0 || step === 3} onClick={() => setStep(step - 1)} className="flex items-center gap-1 rounded-md px-3 py-1.5 text-[13px] text-slate-600 hover:bg-slate-100 disabled:invisible dark:text-slate-300 dark:hover:bg-slate-800">
            <ArrowLeft size={14} /> Geri
          </button>
          {step === 1 && (
            <button disabled={!map.title} onClick={() => setStep(2)} className="flex items-center gap-1 rounded-md bg-brand-600 px-3 py-1.5 text-[13px] font-medium text-white disabled:opacity-40">
              Devam <ArrowRight size={14} />
            </button>
          )}
          {step === 2 && (
            <button disabled={busy || (mode === 'single' && !listId)} onClick={doImport} className="flex items-center gap-1 rounded-md bg-brand-600 px-3 py-1.5 text-[13px] font-medium text-white disabled:opacity-40">
              {busy ? 'Aktarılıyor…' : 'İçe aktar'}
            </button>
          )}
          {step === 3 && (
            <button onClick={onClose} className="rounded-md bg-brand-600 px-3 py-1.5 text-[13px] font-medium text-white">
              Bitti
            </button>
          )}
        </div>
      </div>
    </div>
  )
}

import { CalendarRange, Repeat } from 'lucide-react'
import { addDays, differenceInCalendarDays, format } from 'date-fns'
import { tr as trLocale } from 'date-fns/locale'
import { useMemo, useState } from 'react'
import type { HierarchyList } from '../../../core/types'
import { api, useAction, useTree } from '../lib/api'
import { parseLocal, today } from '../lib/dates'
import { toast, useUi } from '../store'
import { StatusEditor } from './StatusEditor'
import { btnGhost, btnPrimary, Dialog, inputCls } from './ui/Dialog'

const fmtDay = (d: string) => format(parseLocal(d), 'd MMM', { locale: trLocale })
export const rangeLabel = (start: string | null, due: string | null) =>
  start && due ? `${fmtDay(start)} – ${fmtDay(due)}` : start ? `${fmtDay(start)} →` : due ? `→ ${fmtDay(due)}` : ''

/** Bir sonraki pazartesi */
const nextMonday = () => {
  const d = new Date()
  const add = (8 - d.getDay()) % 7 || 7
  return format(addDays(d, d.getDay() === 1 ? 0 : add), 'yyyy-MM-dd')
}

function findList(tree: ReturnType<typeof useTree>['data'], id: string) {
  for (const ws of tree ?? [])
    for (const sp of ws.spaces) {
      const all = [...sp.lists, ...sp.folders.flatMap((f) => f.lists)]
      const l = all.find((x) => x.id === id)
      if (l) return { list: l, space: sp, siblings: all.filter((x) => x.folderId === l.folderId) }
    }
  return null
}

/** Klasör/Alan içine ardışık tarihli sprint listeleri oluşturur */
export function SprintDialog({ spaceId, folderId, onClose }: { spaceId: string; folderId: string | null; onClose(): void }) {
  const run = useAction()
  const { data: tree } = useTree()
  const navigate = useUi((s) => s.navigate)
  const container = useMemo(() => {
    for (const ws of tree ?? [])
      for (const sp of ws.spaces) {
        if (sp.id !== spaceId) continue
        const f = sp.folders.find((x) => x.id === folderId)
        return { name: f?.name ?? sp.name, lists: f ? f.lists : sp.lists, allLists: [...sp.lists, ...sp.folders.flatMap((x) => x.lists)] }
      }
    return null
  }, [tree, spaceId, folderId])
  // Klasörde zaten sprintler varsa adlandırmayı ve sıradaki başlangıcı oradan devam ettir
  const last = useMemo(() => {
    const dated = (container?.lists ?? []).filter((l) => l.dueDate).sort((x, y) => x.dueDate!.localeCompare(y.dueDate!))
    const l = dated.at(-1)
    if (!l) return null
    const m = /^(.*S)s+d+$/.exec(l.name)
    const len = l.startDate ? differenceInCalendarDays(parseLocal(l.dueDate!), parseLocal(l.startDate)) + 1 : 7
    return { prefix: m?.[1] ?? null, start: format(addDays(parseLocal(l.dueDate!), 1), 'yyyy-MM-dd'), length: [7, 14, 21, 28].includes(len) ? len : 7 }
  }, [container])
  const [prefix, setPrefix] = useState(last?.prefix ?? 'Sprint')
  const [count, setCount] = useState(4)
  const [length, setLength] = useState(last?.length ?? 7)
  const [start, setStart] = useState(last?.start ?? nextMonday())
  const [statusFrom, setStatusFrom] = useState<string>(container?.lists[0]?.id ?? container?.allLists[0]?.id ?? '')

  const existing = container?.lists.filter((l) => l.name.startsWith(prefix.trim() + ' ')).length ?? 0
  const preview = Array.from({ length: Math.min(count, 52) }, (_, i) => {
    const s = format(addDays(parseLocal(start), i * length), 'yyyy-MM-dd')
    const e = format(addDays(parseLocal(start), i * length + length - 1), 'yyyy-MM-dd')
    return `${prefix.trim() || 'Sprint'} ${existing + i + 1} · ${rangeLabel(s, e)}`
  })

  const create = async () => {
    const lists = await run(() =>
      api.sprints.create({ spaceId, folderId, prefix: prefix.trim() || 'Sprint', count, startDate: start, lengthDays: length, statusesFromListId: statusFrom || undefined })
    )
    if (lists?.length) {
      toast(`${lists.length} sprint listesi oluşturuldu`)
      navigate({ kind: 'list', id: lists[0].id })
      onClose()
    }
  }

  return (
    <Dialog
      title={`Sprint listeleri · ${container?.name ?? ''}`}
      icon={<CalendarRange size={17} />}
      onClose={onClose}
      footer={
        <>
          <button className={btnGhost} onClick={onClose}>
            Vazgeç
          </button>
          <button className={btnPrimary} onClick={() => void create()} disabled={!start || count < 1}>
            Oluştur
          </button>
        </>
      }
    >
      <div className="grid grid-cols-2 gap-3 text-[13px]">
        <label className="space-y-1">
          <span className="text-slate-500">Ad öneki</span>
          <input className={inputCls} value={prefix} onChange={(e) => setPrefix(e.target.value)} placeholder="Sprint, H, Hafta…" />
        </label>
        <label className="space-y-1">
          <span className="text-slate-500">İlk sprintin başlangıcı</span>
          <input type="date" className={inputCls} value={start} onChange={(e) => setStart(e.target.value)} />
        </label>
        <label className="space-y-1">
          <span className="text-slate-500">Sprint sayısı</span>
          <input type="number" min={1} max={52} className={inputCls} value={count} onChange={(e) => setCount(Math.max(1, Math.min(52, Number(e.target.value) || 1)))} />
        </label>
        <label className="space-y-1">
          <span className="text-slate-500">Sprint uzunluğu</span>
          <select className={inputCls} value={length} onChange={(e) => setLength(Number(e.target.value))}>
            {[7, 14, 21, 28].map((d) => (
              <option key={d} value={d}>
                {d / 7} hafta ({d} gün)
              </option>
            ))}
          </select>
        </label>
        {container && container.allLists.length > 0 && (
          <label className="col-span-2 space-y-1">
            <span className="text-slate-500">Durumları şu listeden kopyala</span>
            <select className={inputCls} value={statusFrom} onChange={(e) => setStatusFrom(e.target.value)}>
              <option value="">Varsayılan durumlar</option>
              {container.allLists.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
      <div className="mt-4 rounded-lg bg-slate-50 p-3 text-[12px] text-slate-600 dark:bg-slate-800/50 dark:text-slate-300">
        <div className="mb-1 font-medium">Önizleme</div>
        {preview.slice(0, 8).map((p) => (
          <div key={p}>{p}</div>
        ))}
        {preview.length > 8 && <div className="text-slate-400">… ve {preview.length - 8} tane daha</div>}
      </div>
    </Dialog>
  )
}

/** Listenin sprint tarihleri ve bitmeyenleri sonraki sprinte taşıma */
export function ListDatesDialog({ listId, onClose }: { listId: string; onClose(): void }) {
  const run = useAction()
  const { data: tree } = useTree()
  const info = useMemo(() => findList(tree, listId), [tree, listId])
  const [start, setStart] = useState(info?.list.startDate ?? today())
  const [due, setDue] = useState(info?.list.dueDate ?? '')
  if (!info) return null
  const sorted: HierarchyList[] = [...info.siblings].sort((a, b) => (a.startDate ?? '9999').localeCompare(b.startDate ?? '9999') || a.position - b.position)
  const next = sorted[sorted.findIndex((l) => l.id === listId) + 1]

  const save = async () => {
    if (start && due && due < start) return toast('Bitiş tarihi başlangıçtan önce olamaz', { tone: 'error' })
    await run(() => api.lists.update(listId, { startDate: start || null, dueDate: due || null }))
    onClose()
  }
  const rollover = async () => {
    const r = await run(() => api.sprints.rollover(listId, next?.id))
    if (r) toast(r.moved ? `${r.moved} bitmemiş görev "${next?.name ?? 'sonraki liste'}" listesine taşındı` : 'Taşınacak bitmemiş görev yok')
  }

  return (
    <Dialog
      title={`Sprint tarihleri · ${info.list.name}`}
      icon={<CalendarRange size={17} />}
      onClose={onClose}
      width={480}
      footer={
        <>
          <button className={btnGhost} onClick={() => void run(() => api.lists.update(listId, { startDate: null, dueDate: null })).then(onClose)}>
            Tarihleri kaldır
          </button>
          <button className={btnPrimary} onClick={() => void save()}>
            Kaydet
          </button>
        </>
      }
    >
      <div className="grid grid-cols-2 gap-3 text-[13px]">
        <label className="space-y-1">
          <span className="text-slate-500">Başlangıç</span>
          <input type="date" className={inputCls} value={start} onChange={(e) => setStart(e.target.value)} />
        </label>
        <label className="space-y-1">
          <span className="text-slate-500">Bitiş</span>
          <input type="date" className={inputCls} value={due} onChange={(e) => setDue(e.target.value)} />
        </label>
      </div>
      <div className="mt-5 rounded-lg bg-slate-50 p-3 dark:bg-slate-800/50">
        <div className="flex items-center gap-2 text-[13px] font-medium">
          <Repeat size={14} /> Sprinti kapat
        </div>
        <p className="mt-1 text-[12px] text-slate-500">
          {next ? (
            <>
              Bitmemiş üst seviye görevler (alt görevleriyle birlikte) <b>{next.name}</b> listesine taşınır.
            </>
          ) : (
            'Bu klasörde sonraki bir liste yok. Önce yeni sprint oluşturun.'
          )}
        </p>
        <button disabled={!next} onClick={() => void rollover()} className={`${btnGhost} mt-2 border border-slate-200 dark:border-slate-700`}>
          Bitmeyenleri sonraki sprinte taşı
        </button>
      </div>
    </Dialog>
  )
}

/** Uygulama genelindeki yönetim pencereleri */
export function Dialogs() {
  const dialog = useUi((s) => s.dialog)
  const setDialog = useUi((s) => s.setDialog)
  const close = () => setDialog(null)
  if (!dialog) return null
  if (dialog.kind === 'statuses') return <StatusEditor listId={dialog.listId} onClose={close} />
  if (dialog.kind === 'sprints') return <SprintDialog spaceId={dialog.spaceId} folderId={dialog.folderId} onClose={close} />
  return <ListDatesDialog listId={dialog.listId} onClose={close} />
}

import { ArrowDown, ArrowUp, CircleDot, Plus, Trash2 } from 'lucide-react'
import { useMemo, useState } from 'react'
import type { Status, StatusType } from '../../../core/types'
import { api, useAction, useAllStatuses, useTree } from '../lib/api'
import { btnGhost, btnPrimary, Dialog, fieldCls } from './ui/Dialog'
import { toast } from '../store'

export const STATUS_TYPE_LABELS: Record<StatusType, string> = {
  open: 'Başlanmadı',
  active: 'Aktif',
  review: 'İnceleme',
  done: 'Tamamlandı'
}
const TYPE_COLORS: Record<StatusType, string> = { open: '#94a3b8', active: '#3b82f6', review: '#a855f7', done: '#22c55e' }

/** Bir listenin durumlarını düzenler; isterse aynı klasör veya Alan'daki listelere uygular */
export function StatusEditor({ listId, onClose }: { listId: string; onClose(): void }) {
  const run = useAction()
  const { data: all = [] } = useAllStatuses()
  const { data: tree = [] } = useTree()
  const statuses = useMemo(() => all.filter((s) => s.listId === listId).sort((a, b) => a.position - b.position), [all, listId])
  const [newName, setNewName] = useState('')
  const [newType, setNewType] = useState<StatusType>('active')

  const ctx = useMemo(() => {
    for (const ws of tree)
      for (const sp of ws.spaces) {
        const lists = [...sp.lists, ...sp.folders.flatMap((f) => f.lists)]
        const l = lists.find((x) => x.id === listId)
        if (l) {
          const folder = sp.folders.find((f) => f.id === l.folderId)
          return { list: l, space: sp, folder, spaceLists: lists, folderLists: folder?.lists ?? [] }
        }
      }
    return null
  }, [tree, listId])

  const [scopeSel, setScope] = useState<'folder' | 'space' | null>(null)
  const scope = scopeSel ?? (ctx?.folder ? 'folder' : 'space')
  const patch = (s: Status, p: Partial<Pick<Status, 'name' | 'color' | 'type'>>) => run(() => api.statuses.update(s.id, p))
  const move = (i: number, dir: -1 | 1) => {
    const ids = statuses.map((s) => s.id)
    const j = i + dir
    if (j < 0 || j >= ids.length) return
    ;[ids[i], ids[j]] = [ids[j], ids[i]]
    void run(() => api.statuses.reorder(listId, ids))
  }
  const remove = (s: Status) => {
    const others = statuses.filter((x) => x.id !== s.id)
    const target = others.find((x) => x.type === s.type) ?? others[0]
    if (!target) return toast('Listenin son durumu silinemez', { tone: 'error' })
    void run(() => api.statuses.remove(s.id, target.id)).then(() => toast(`"${s.name}" silindi; görevleri "${target.name}" durumuna taşındı`))
  }
  const add = async () => {
    const name = newName.trim()
    if (!name) return
    if (statuses.some((s) => s.name.toLocaleLowerCase('tr') === name.toLocaleLowerCase('tr'))) return toast('Bu adda bir durum zaten var', { tone: 'error' })
    await run(() => api.statuses.create(listId, { name, type: newType, color: TYPE_COLORS[newType] }))
    setNewName('')
  }
  const targets = (scope === 'folder' ? ctx?.folderLists : ctx?.spaceLists)?.filter((l) => l.id !== listId) ?? []
  const apply = async () => {
    if (!targets.length) return
    const n = await run(() => api.statuses.applyToLists(listId, targets.map((l) => l.id)))
    if (n !== undefined) toast(`Durumlar ${n} listeye uygulandı`)
  }

  return (
    <Dialog
      title={`Durumlar · ${ctx?.list.name ?? ''}`}
      icon={<CircleDot size={17} />}
      onClose={onClose}
      width={600}
      footer={
        <button className={btnPrimary} onClick={onClose}>
          Bitti
        </button>
      }
    >
      <p className="mb-3 text-[12px] text-slate-500">
        Değişiklikler hemen kaydedilir. Durum <b>tipi</b>; panoda sütunları, “tamamlandı” sayımını ve Claude Code kuyruğunu belirler.
      </p>
      <div className="space-y-1.5">
        {statuses.map((s, i) => (
          <div key={s.id} className="group flex items-center gap-2 rounded-lg border border-slate-200 px-2 py-1.5 dark:border-slate-700">
            <input
              type="color"
              value={s.color}
              onChange={(e) => void patch(s, { color: e.target.value })}
              className="size-6 shrink-0 cursor-pointer rounded border-0 bg-transparent p-0"
              title="Renk"
            />
            <input
              defaultValue={s.name}
              key={s.name}
              onBlur={(e) => {
                const v = e.target.value.trim()
                if (v && v !== s.name) void patch(s, { name: v })
                else e.target.value = s.name
              }}
              onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
              className={`${fieldCls} flex-1 font-medium uppercase tracking-wide`}
              style={{ color: s.color }}
            />
            <select value={s.type} onChange={(e) => void patch(s, { type: e.target.value as StatusType })} className={`${fieldCls} w-36 shrink-0`}>
              {(Object.keys(STATUS_TYPE_LABELS) as StatusType[]).map((t) => (
                <option key={t} value={t}>
                  {STATUS_TYPE_LABELS[t]}
                </option>
              ))}
            </select>
            <button onClick={() => move(i, -1)} disabled={i === 0} className="rounded p-1 text-slate-400 hover:bg-slate-100 disabled:opacity-30 dark:hover:bg-slate-800" title="Yukarı">
              <ArrowUp size={14} />
            </button>
            <button
              onClick={() => move(i, 1)}
              disabled={i === statuses.length - 1}
              className="rounded p-1 text-slate-400 hover:bg-slate-100 disabled:opacity-30 dark:hover:bg-slate-800"
              title="Aşağı"
            >
              <ArrowDown size={14} />
            </button>
            <button onClick={() => remove(s)} className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/40" title="Sil">
              <Trash2 size={14} />
            </button>
          </div>
        ))}
      </div>

      <div className="mt-3 flex items-center gap-2">
        <input
          value={newName}
          onChange={(e) => setNewName(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && void add()}
          placeholder="Yeni durum adı (ör. Test, Engellendi)"
          className={`${fieldCls} flex-1`}
        />
        <select value={newType} onChange={(e) => setNewType(e.target.value as StatusType)} className={`${fieldCls} w-36 shrink-0`}>
          {(Object.keys(STATUS_TYPE_LABELS) as StatusType[]).map((t) => (
            <option key={t} value={t}>
              {STATUS_TYPE_LABELS[t]}
            </option>
          ))}
        </select>
        <button onClick={() => void add()} className={`${btnPrimary} flex items-center gap-1`}>
          <Plus size={14} /> Ekle
        </button>
      </div>

      {ctx && ctx.spaceLists.length > 1 && (
        <div className="mt-5 rounded-lg bg-slate-50 p-3 dark:bg-slate-800/50">
          <div className="mb-2 text-[13px] font-medium">Bu düzeni diğer listelere uygula</div>
          <div className="flex flex-wrap items-center gap-2">
            <select value={scope} onChange={(e) => setScope(e.target.value as 'folder' | 'space')} className={`${fieldCls}`}>
              {ctx.folder && <option value="folder">“{ctx.folder.name}” klasöründeki listeler ({ctx.folderLists.length - 1})</option>}
              <option value="space">“{ctx.space.name}” Alanındaki tüm listeler ({ctx.spaceLists.length - 1})</option>
            </select>
            <button onClick={() => void apply()} disabled={!targets.length} className={btnGhost + ' border border-slate-200 dark:border-slate-700'}>
              Uygula
            </button>
          </div>
          <p className="mt-2 text-[11px] text-slate-500">Aynı adlı durumlar eşleşir. Hedefte fazla olan durumların görevleri aynı tipteki duruma taşınır.</p>
        </div>
      )}
    </Dialog>
  )
}

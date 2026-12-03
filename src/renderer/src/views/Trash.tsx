import { FileText, Folder, List as ListIcon, RotateCcw, SquareCheck, Trash2, LayoutGrid } from 'lucide-react'
import type { TrashItem } from '../../../core/types'
import { api, useAction, useTrash } from '../lib/api'

const ICONS: Record<TrashItem['type'], typeof Folder> = { space: LayoutGrid, folder: Folder, list: ListIcon, task: SquareCheck, doc: FileText }
const LABELS: Record<TrashItem['type'], string> = { space: 'Alan', folder: 'Klasör', list: 'Liste', task: 'Görev', doc: 'Belge' }

export function Trash() {
  const { data: items = [] } = useTrash()
  const run = useAction()
  const restore = (it: TrashItem) => run(async () => {
      if (it.type === 'task') await api.tasks.restore(it.id)
      else if (it.type === 'doc') await api.docs.restore(it.id)
      else await api.trash.restore(it.type, it.id)
    })
  return (
    <div className="mx-auto max-w-4xl px-8 py-8">
      <div className="mb-6 flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Çöp kutusu</h1>
          <p className="text-sm text-slate-500">Silinen öğeler burada bekler; geri alabilir veya kalıcı olarak silebilirsin.</p>
        </div>
        {items.length > 0 && (
          <button onClick={() => run(() => api.trash.empty())} className="rounded-md border border-red-200 px-3 py-1.5 text-[13px] text-red-600 hover:bg-red-50 dark:border-red-900 dark:hover:bg-red-950">
            Çöp kutusunu boşalt
          </button>
        )}
      </div>
      {items.length === 0 ? (
        <div className="py-20 text-center text-slate-400">Çöp kutusu boş</div>
      ) : (
        <div className="divide-y divide-slate-100 rounded-lg border border-slate-200 dark:divide-slate-800 dark:border-slate-800">
          {items.map((it) => {
            const Icon = ICONS[it.type]
            return (
              <div key={`${it.type}:${it.id}`} className="group flex items-center gap-3 px-4 py-2.5">
                <Icon size={16} className="text-slate-400" />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[13px]">{it.name}</div>
                  <div className="text-xs text-slate-400">
                    {LABELS[it.type]} · {new Date(it.deletedAt).toLocaleString('tr-TR', { dateStyle: 'medium', timeStyle: 'short' })}
                  </div>
                </div>
                <button onClick={() => restore(it)} className="flex items-center gap-1 rounded-md px-2 py-1 text-[13px] text-brand-700 hover:bg-brand-50 dark:text-brand-300 dark:hover:bg-brand-950">
                  <RotateCcw size={14} /> Geri al
                </button>
                <button onClick={() => run(() => api.trash.purge(it.type, it.id))} className="flex items-center gap-1 rounded-md px-2 py-1 text-[13px] text-red-600 hover:bg-red-50 dark:hover:bg-red-950" title="Kalıcı olarak sil">
                  <Trash2 size={14} />
                </button>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}

import { Database } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import type { HierarchyWorkspace } from '../../core/types'
import { Sidebar } from './components/Sidebar'
import { tr } from './i18n/tr'
import { useTheme } from './theme'

export function App() {
  const [theme, setTheme] = useTheme()
  const [tree, setTree] = useState<HierarchyWorkspace[]>([])
  const [info, setInfo] = useState<{ version: string; dbPath: string } | null>(null)
  const [selectedListId, setSelectedListId] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(() => {
    window.pusula.core.hierarchy
      .tree()
      .then(setTree)
      .catch((e: Error) => setError(e.message))
  }, [])

  useEffect(() => {
    load()
    window.pusula.app.info().then(setInfo)
    // MCP / CLI başka süreçten değişiklik yaparsa yenile
    return window.pusula.onDbChanged(load)
  }, [load])

  const spaces = tree.flatMap((w) => w.spaces)
  const lists = spaces.flatMap((s) => [...s.lists, ...s.folders.flatMap((f) => f.lists)])
  const openTasks = lists.reduce((n, l) => n + l.taskCount, 0)
  const selected = lists.find((l) => l.id === selectedListId)

  return (
    <div className="flex h-full">
      <Sidebar tree={tree} selectedListId={selectedListId} onSelectList={setSelectedListId} theme={theme} onTheme={setTheme} />
      <main className="flex-1 overflow-y-auto">
        {error && <div className="m-4 rounded-md bg-red-50 p-3 text-sm text-red-700 dark:bg-red-950 dark:text-red-300">{error}</div>}
        {selected ? (
          <div className="p-8">
            <h1 className="text-xl font-semibold">{selected.name}</h1>
            <p className="mt-2 text-slate-500">Liste görünümü bir sonraki aşamada (b) gelecek.</p>
          </div>
        ) : (
          <div className="mx-auto max-w-3xl p-10">
            <h1 className="text-2xl font-semibold tracking-tight">{tr.home.welcome}</h1>
            <p className="mt-1 text-slate-500">{tr.home.subtitle}</p>
            <div className="mt-8 grid grid-cols-3 gap-4">
              {[
                [spaces.length, tr.home.stats.spaces],
                [lists.length, tr.home.stats.lists],
                [openTasks, tr.home.stats.openTasks]
              ].map(([n, label]) => (
                <div key={label} className="rounded-xl border border-slate-200 p-4 dark:border-slate-800">
                  <div className="text-2xl font-semibold text-brand-700 dark:text-brand-300">{n}</div>
                  <div className="text-sm text-slate-500">{label}</div>
                </div>
              ))}
            </div>
            {info && (
              <div className="mt-6 flex items-center gap-2 text-xs text-slate-500">
                <Database size={14} />
                <span>
                  {tr.home.database}: <code className="rounded bg-slate-100 px-1 dark:bg-slate-800">{info.dbPath}</code> · {tr.home.version} {info.version}
                </span>
              </div>
            )}
          </div>
        )}
      </main>
    </div>
  )
}

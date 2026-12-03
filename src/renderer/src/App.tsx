import { QueryClientProvider } from '@tanstack/react-query'
import { useEffect } from 'react'
import { Sidebar } from './components/Sidebar'
import { Toasts } from './components/ui/Toasts'
import { queryClient, refreshAll, useTree } from './lib/api'
import { useUi } from './store'
import { useTheme } from './theme'
import { Home, MyTasks } from './views/Home'
import { ScopeView } from './views/ScopeView'
import { Trash } from './views/Trash'
import { DocsView } from './views/Docs'
import { AgentView } from './views/AgentView'
import { TaskPanel } from './views/task/TaskPanel'
import { SettingsView } from './views/Settings'
import { CommandPalette } from './components/CommandPalette'
import { ShortcutsDialog, useGlobalKeys } from './components/Global'
import { Dialogs } from './components/SprintDialogs'

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <Shell />
    </QueryClientProvider>
  )
}

function Shell() {
  const [theme, setTheme] = useTheme()
  const { data: tree = [] } = useTree()
  const route = useUi((s) => s.route)
  const openTaskId = useUi((s) => s.openTaskId)

  // MCP / CLI başka süreçten değişiklik yaparsa her şeyi tazele
  useEffect(() => window.pusula.onDbChanged(() => void refreshAll()), [])
  useGlobalKeys()

  return (
    <div className="flex h-full">
      <Sidebar tree={tree} theme={theme} onTheme={setTheme} onSearch={() => useUi.getState().setPalette('search')} />
      <main className="min-w-0 flex-1 overflow-y-auto">
        {route.kind === 'home' && <Home tree={tree} />}
        {route.kind === 'my' && <MyTasks tree={tree} />}
        {route.kind === 'trash' && <Trash />}
        {route.kind === 'agent' && <AgentView />}
        {route.kind === 'settings' && <SettingsView tree={tree} theme={theme} onTheme={setTheme} section={route.section} />}
        {(route.kind === 'docs' || route.kind === 'doc') && <DocsView tree={tree} selectedId={route.kind === 'doc' ? route.id : null} spaceId={route.kind === 'docs' ? route.spaceId : undefined} />}
        {(route.kind === 'list' || route.kind === 'folder' || route.kind === 'space') && <ScopeView key={route.id} tree={tree} kind={route.kind} id={route.id} />}
      </main>
      {openTaskId && <TaskPanel key={openTaskId} taskId={openTaskId} tree={tree} />}
      <CommandPalette tree={tree} theme={theme} onTheme={setTheme} />
      <ShortcutsDialog />
      <Dialogs />
      <Toasts />
    </div>
  )
}

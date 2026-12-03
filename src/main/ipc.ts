import { ipcMain } from 'electron'
import type { Core } from '../core'
import { dbPath } from '../core/paths'

export interface IpcResult<T = unknown> {
  ok: boolean
  data?: T
  error?: { name: string; message: string }
}

/** Renderer'a açılan çekirdek yöntemlerinin listesi: { tasks: ['list', 'get', ...], ... } */
export function coreMethodMap(core: Core): Record<string, string[]> {
  return Object.fromEntries(
    Object.entries(core).map(([ns, repo]) => [
      ns,
      Object.entries(repo as Record<string, unknown>)
        .filter(([, fn]) => typeof fn === 'function')
        .map(([name]) => name)
    ])
  )
}

export function registerIpc(core: Core, info: { version: string }): void {
  const allowed = coreMethodMap(core)

  ipcMain.on('core:methods', (e) => {
    e.returnValue = allowed
  })

  // Tek kapı: core:call(namespace, method, args). Yalnız listede olan yöntemler çağrılabilir.
  ipcMain.handle('core:call', (_e, ns: string, method: string, args: unknown[]): IpcResult => {
    try {
      if (!allowed[ns]?.includes(method)) throw new Error(`İzin verilmeyen çağrı: ${ns}.${method}`)
      const repo = core[ns as keyof Core] as unknown as Record<string, (...a: unknown[]) => unknown>
      return { ok: true, data: repo[method](...(Array.isArray(args) ? args : [])) }
    } catch (err) {
      const e = err as Error
      return { ok: false, error: { name: e.name ?? 'Error', message: e.message ?? String(err) } }
    }
  })

  ipcMain.handle('app:info', () => ({ version: info.version, dbPath: dbPath() }))
}

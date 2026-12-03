import { contextBridge, ipcRenderer } from 'electron'
import type { IpcResult } from '../main/ipc'

// Ana süreçten izinli yöntem listesini al ve her biri için IPC köprüsü kur
const methods = ipcRenderer.sendSync('core:methods') as Record<string, string[]>

const core: Record<string, Record<string, (...args: unknown[]) => Promise<unknown>>> = {}
for (const [ns, names] of Object.entries(methods)) {
  core[ns] = {}
  for (const m of names) {
    core[ns][m] = async (...args: unknown[]) => {
      const r = (await ipcRenderer.invoke('core:call', ns, m, args)) as IpcResult
      if (!r.ok) {
        const err = new Error(r.error?.message)
        err.name = r.error?.name ?? 'Error'
        throw err
      }
      return r.data
    }
  }
}

const api = {
  core,
  app: {
    info: (): Promise<{ version: string; dbPath: string }> => ipcRenderer.invoke('app:info')
  },
  /** Dış kaynaklı (MCP/CLI) veritabanı değişikliklerini dinler; aboneliği iptal eden fonksiyon döner */
  onDbChanged: (cb: () => void): (() => void) => {
    const handler = () => cb()
    ipcRenderer.on('db:changed', handler)
    return () => ipcRenderer.removeListener('db:changed', handler)
  }
}

contextBridge.exposeInMainWorld('pusula', api)

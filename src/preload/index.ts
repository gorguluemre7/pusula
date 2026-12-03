import { contextBridge, ipcRenderer, webUtils } from 'electron'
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
    info: (): Promise<{ version: string; dbPath: string; dataDir: string }> => ipcRenderer.invoke('app:info'),
    pickFiles: (): Promise<string[]> => ipcRenderer.invoke('app:pickFiles'),
    pickFolder: (title?: string): Promise<string | null> => ipcRenderer.invoke('app:pickFolder', title),
    openAttachment: (path: string): Promise<void> => ipcRenderer.invoke('app:openAttachment', path),
    showInFolder: (path: string): Promise<void> => ipcRenderer.invoke('app:showInFolder', path),
    openExternal: (url: string): Promise<void> => ipcRenderer.invoke('app:openExternal', url),
    integration: (): Promise<{ exe: string; mcpScript: string; cliScript: string; binDir: string; dbPath: string; dataDir: string }> => ipcRenderer.invoke('app:integration'),
    addToPath: (): Promise<string> => ipcRenderer.invoke('app:addToPath'),
    isPackaged: (): Promise<boolean> => ipcRenderer.invoke('app:isPackaged'),
    copy: (text: string): Promise<void> => ipcRenderer.invoke('app:copy', text),
    getAutoStart: (): Promise<boolean> => ipcRenderer.invoke('app:getAutoStart'),
    setAutoStart: (on: boolean): Promise<void> => ipcRenderer.invoke('app:setAutoStart', on),
    openDataDir: (): Promise<string> => ipcRenderer.invoke('app:openDataDir'),
    backups: (): Promise<{ file: string; name: string; size: number; createdAt: string }[]> => ipcRenderer.invoke('app:backups'),
    backupNow: (): Promise<{ file: string; name: string; size: number; createdAt: string }> => ipcRenderer.invoke('app:backupNow'),
    openBackupsDir: (): Promise<string> => ipcRenderer.invoke('app:openBackupsDir'),
    exportJson: (): Promise<string | null> => ipcRenderer.invoke('app:exportJson'),
    importJson: (): Promise<{ workspaces: number; lists: number; tasks: number; docs: number } | null> => ipcRenderer.invoke('app:importJson'),
    /** Sürükle-bırakılan dosyanın diskteki yolu */
    pathForFile: (file: File): string => webUtils.getPathForFile(file)
  },
  /** Ana süreçten gelen komutlar (bildirime tıklama, tepsi menüsü) */
  onCommand: (cb: (cmd: { type: string; id?: string; route?: Record<string, unknown> }) => void): (() => void) => {
    const handler = (_e: unknown, cmd: { type: string; id?: string; route?: Record<string, unknown> }) => cb(cmd)
    ipcRenderer.on('app:command', handler)
    return () => ipcRenderer.removeListener('app:command', handler)
  },
  /** Dış kaynaklı (MCP/CLI) veritabanı değişikliklerini dinler; aboneliği iptal eden fonksiyon döner */
  onDbChanged: (cb: () => void): (() => void) => {
    const handler = () => cb()
    ipcRenderer.on('db:changed', handler)
    return () => ipcRenderer.removeListener('db:changed', handler)
  }
}

contextBridge.exposeInMainWorld('pusula', api)

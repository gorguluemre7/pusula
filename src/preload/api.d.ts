import type { Core } from '../core'

/** Çekirdek depoların asenkron (IPC) karşılığı */
export type CoreApi = {
  [NS in keyof Core]: {
    [M in keyof Core[NS]]: Core[NS][M] extends (...args: infer A) => infer R ? (...args: A) => Promise<Awaited<R>> : never
  }
}

export interface BackupInfo {
  file: string
  name: string
  size: number
  createdAt: string
}

export type AppCommand = { type: 'openTask'; id: string } | { type: 'navigate'; route: Record<string, unknown> } | { type: 'quickAdd' } | { type: 'palette' }

export interface PusulaApi {
  core: CoreApi
  app: {
    info(): Promise<{ version: string; dbPath: string; dataDir: string }>
    pickFiles(): Promise<string[]>
    pickFolder(title?: string): Promise<string | null>
    openAttachment(path: string): Promise<void>
    showInFolder(path: string): Promise<void>
    openExternal(url: string): Promise<void>
    pathForFile(file: File): string
    integration(): Promise<{ exe: string; mcpScript: string; cliScript: string; binDir: string; dbPath: string; dataDir: string }>
    addToPath(): Promise<string>
    isPackaged(): Promise<boolean>
    copy(text: string): Promise<void>
    getAutoStart(): Promise<boolean>
    setAutoStart(on: boolean): Promise<void>
    openDataDir(): Promise<string>
    backups(): Promise<BackupInfo[]>
    backupNow(): Promise<BackupInfo>
    openBackupsDir(): Promise<string>
    exportJson(): Promise<string | null>
    importJson(): Promise<{ workspaces: number; lists: number; tasks: number; docs: number } | null>
  }
  onCommand(cb: (cmd: AppCommand) => void): () => void
  onDbChanged(cb: () => void): () => void
}

declare global {
  interface Window {
    pusula: PusulaApi
  }
}

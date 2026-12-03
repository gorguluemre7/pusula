import type { Core } from '../core'

/** Çekirdek depoların asenkron (IPC) karşılığı */
export type CoreApi = {
  [NS in keyof Core]: {
    [M in keyof Core[NS]]: Core[NS][M] extends (...args: infer A) => infer R ? (...args: A) => Promise<Awaited<R>> : never
  }
}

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
  }
  onDbChanged(cb: () => void): () => void
}

declare global {
  interface Window {
    pusula: PusulaApi
  }
}

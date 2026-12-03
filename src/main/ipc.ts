import { app, BrowserWindow, clipboard, dialog, ipcMain, shell } from 'electron'
import { join, resolve, sep } from 'node:path'
import { readFileSync, writeFileSync } from 'node:fs'
import type { DB } from '../core/db/connection'
import { backupNow, listBackups } from '../core/backup'
import type { Core } from '../core'
import { attachmentsDir, backupsDir, dataDir, dbPath } from '../core/paths'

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

/** MCP sunucusu ve CLI, kurulu exe ile ELECTRON_RUN_AS_NODE=1 altında çalışır */
export function integrationPaths() {
  const base = app.isPackaged ? process.resourcesPath : join(app.getAppPath(), 'out')
  return {
    exe: process.execPath,
    mcpScript: join(base, 'node', 'mcp.js'),
    cliScript: join(base, 'node', 'cli.js'),
    binDir: app.isPackaged ? join(process.resourcesPath, 'bin') : join(app.getAppPath(), 'resources', 'bin')
  }
}

export function registerIpc(core: Core, info: { version: string; db: DB; resourcePath(n: string): string }): void {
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

  ipcMain.handle('app:info', () => ({ version: info.version, dbPath: dbPath(), dataDir: dataDir() }))

  ipcMain.handle('app:pickFiles', async (e) => {
    const win = BrowserWindow.fromWebContents(e.sender)
    const r = await dialog.showOpenDialog(win!, { title: 'Dosya ekle', properties: ['openFile', 'multiSelections'] })
    return r.canceled ? [] : r.filePaths
  })
  ipcMain.handle('app:pickFolder', async (e, title?: string) => {
    const win = BrowserWindow.fromWebContents(e.sender)
    const r = await dialog.showOpenDialog(win!, { title: title ?? 'Klasör seç', properties: ['openDirectory'] })
    return r.canceled ? null : r.filePaths[0]
  })
  // Yalnız veri klasöründeki dosyalar (ekler) açılabilir
  ipcMain.handle('app:openAttachment', async (_e, p: string) => {
    const full = resolve(p)
    if (!full.startsWith(resolve(attachmentsDir()) + sep)) throw new Error('İzin verilmeyen yol')
    const err = await shell.openPath(full)
    if (err) throw new Error(err)
  })
  ipcMain.handle('app:showInFolder', (_e, p: string) => shell.showItemInFolder(resolve(p)))
  ipcMain.handle('app:integration', () => ({ ...integrationPaths(), dbPath: dbPath(), dataDir: dataDir() }))
  // CLI klasörünü kullanıcı PATH'ine ekler (yalnız kurulu sürümde anlamlı)
  ipcMain.handle('app:addToPath', async () => {
    const { binDir } = integrationPaths()
    const { execFileSync } = await import('node:child_process')
    const ps = `$d='${binDir.replace(/'/g, "''")}'; $p=[Environment]::GetEnvironmentVariable('Path','User'); if (-not $p) { $p='' }; if (($p -split ';') -notcontains $d) { [Environment]::SetEnvironmentVariable('Path', ($p.TrimEnd(';') + ';' + $d).TrimStart(';'), 'User'); 'eklendi' } else { 'zaten' }`
    return execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], { encoding: 'utf8' }).trim()
  })
  ipcMain.handle('app:isPackaged', () => app.isPackaged)
  ipcMain.handle('app:copy', (_e, text: string) => clipboard.writeText(String(text)))
  ipcMain.handle('app:getAutoStart', () => app.getLoginItemSettings().openAtLogin)
  ipcMain.handle('app:setAutoStart', (_e, on: boolean) => app.setLoginItemSettings({ openAtLogin: !!on, args: ['--hidden'] }))
  ipcMain.handle('app:openDataDir', () => shell.openPath(dataDir()))
  ipcMain.handle('app:backups', () => listBackups())
  ipcMain.handle('app:backupNow', async () => backupNow(info.db, { manual: true }))
  ipcMain.handle('app:openBackupsDir', () => shell.openPath(backupsDir()))
  ipcMain.handle('app:exportJson', async (e) => {
    const win = BrowserWindow.fromWebContents(e.sender)
    const d = new Date().toISOString().slice(0, 10)
    const r = await dialog.showSaveDialog(win!, { title: 'Dışa aktar', defaultPath: `pusula-${d}.json`, filters: [{ name: 'JSON', extensions: ['json'] }] })
    if (r.canceled || !r.filePath) return null
    writeFileSync(r.filePath, JSON.stringify(core.transfer.exportData(), null, 1), 'utf8')
    return r.filePath
  })
  ipcMain.handle('app:importJson', async (e) => {
    const win = BrowserWindow.fromWebContents(e.sender)
    const r = await dialog.showOpenDialog(win!, { title: 'İçe aktar', properties: ['openFile'], filters: [{ name: 'PUSULA JSON', extensions: ['json'] }] })
    if (r.canceled || !r.filePaths[0]) return null
    let data: unknown
    try {
      data = JSON.parse(readFileSync(r.filePaths[0], 'utf8'))
    } catch {
      throw new Error('Dosya okunamadı veya geçerli JSON değil')
    }
    return core.transfer.importData(data as never)
  })
  ipcMain.handle('app:openExternal', (_e, url: string) => {
    if (url.startsWith('https://') || url.startsWith('http://')) return shell.openExternal(url)
  })
}

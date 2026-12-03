import { app, BrowserWindow, net, protocol, shell } from 'electron'
import { pathToFileURL } from 'node:url'
import { resolve, sep } from 'node:path'
import { attachmentsDir } from '../core/paths'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { openCore } from '../core'
import { registerIpc } from './ipc'
import { watchExternalChanges } from './dbWatcher'

let mainWindow: BrowserWindow | null = null

// Ek önizlemeleri için yalnız ek klasörünü sunan protokol: pusula-att://file/<görev>/<dosya>
protocol.registerSchemesAsPrivileged([{ scheme: 'pusula-att', privileges: { standard: true, secure: true, supportFetchAPI: true } }])

if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  app.on('second-instance', () => {
    if (!mainWindow) return
    if (mainWindow.isMinimized()) mainWindow.restore()
    mainWindow.show()
    mainWindow.focus()
  })

  app.whenReady().then(() => {
    protocol.handle('pusula-att', (req) => {
      const rel = decodeURIComponent(new URL(req.url).pathname).replace(/^\/+/, '')
      const root = resolve(attachmentsDir())
      const full = resolve(root, rel)
      if (!full.startsWith(root + sep)) return new Response('Yasak', { status: 403 })
      return net.fetch(pathToFileURL(full).toString())
    })
    const { db, core } = openCore('app')
    registerIpc(core, { version: app.getVersion() })
    createWindow()
    watchExternalChanges(db, () => mainWindow)

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow()
    })
    app.on('will-quit', () => db.close())
  })

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit()
  })
}

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1400,
    height: 900,
    minWidth: 960,
    minHeight: 600,
    show: false,
    title: 'PUSULA',
    backgroundColor: '#0f172a',
    autoHideMenuBar: true,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  })

  mainWindow.on('ready-to-show', () => mainWindow?.show())

  // Duman testi: PUSULA_SMOKE=<png yolu> verilirse sayfa yüklenince ekran görüntüsü alıp çıkar
  const smoke = process.env.PUSULA_SMOKE
  if (smoke) {
    mainWindow.webContents.on('console-message', (e) => console.log('[renderer]', e.level, e.message))
    mainWindow.webContents.once('did-finish-load', () => {
      setTimeout(async () => {
        const script = process.env.PUSULA_SMOKE_JS
        if (script) {
          try {
            await mainWindow!.webContents.executeJavaScript(readFileSync(script, 'utf8'))
          } catch (e) {
            console.log('[smoke] betik hatası:', e)
          }
          await new Promise((r) => setTimeout(r, 1200))
        }
        const img = await mainWindow!.webContents.capturePage()
        writeFileSync(smoke, img.toPNG())
        app.quit()
      }, 1500)
    })
  }
  mainWindow.on('closed', () => (mainWindow = null))

  // Dış bağlantılar varsayılan tarayıcıda açılsın
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) shell.openExternal(url)
    return { action: 'deny' }
  })

  if (process.env.ELECTRON_RENDERER_URL) mainWindow.loadURL(process.env.ELECTRON_RENDERER_URL)
  else mainWindow.loadFile(join(__dirname, '../renderer/index.html'))
}

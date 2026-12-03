import { app, BrowserWindow, Menu, nativeImage, net, Notification, protocol, shell, Tray } from 'electron'
import { readFileSync, writeFileSync } from 'node:fs'
import { join, resolve, sep } from 'node:path'
import { pathToFileURL } from 'node:url'
import { openCore, type Core } from '../core'
import { attachmentsDir } from '../core/paths'
import { watchExternalChanges } from './dbWatcher'
import { registerIpc } from './ipc'
import { SETTINGS_DEFAULTS, startNotifier, type AppCommand } from './notifier'
import { startBackups } from './backup'

let mainWindow: BrowserWindow | null = null
let tray: Tray | null = null
let quitting = false
let core: Core
const pendingCommands: AppCommand[] = []

app.setAppUserModelId('com.pusula.app')

// Ek önizlemeleri için yalnız ek klasörünü sunan protokol: pusula-att://file/<görev>/<dosya>
protocol.registerSchemesAsPrivileged([{ scheme: 'pusula-att', privileges: { standard: true, secure: true, supportFetchAPI: true } }])

export const resourcePath = (name: string) => (app.isPackaged ? join(process.resourcesPath, name) : join(app.getAppPath(), 'resources', name))

const smoke = process.env.PUSULA_SMOKE
// Duman testi kurulu uygulamayla çakışmasın: ayrı Chromium profili ve tek-örnek kilidi
if (smoke) app.setPath('userData', join(app.getPath('temp'), 'pusula-smoke-profile'))
// Windows açılışında --hidden ile başlarsa doğrudan tepside bekler
let startHidden = process.argv.includes('--hidden')

if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  app.on('second-instance', () => showWindow())

  app.whenReady().then(() => {
    protocol.handle('pusula-att', (req) => {
      const rel = decodeURIComponent(new URL(req.url).pathname).replace(/^\/+/, '')
      const root = resolve(attachmentsDir())
      const full = resolve(root, rel)
      if (!full.startsWith(root + sep)) return new Response('Yasak', { status: 403 })
      return net.fetch(pathToFileURL(full).toString())
    })
    const opened = openCore('app')
    core = opened.core
    registerIpc(core, { version: app.getVersion(), db: opened.db, resourcePath })
    createWindow()
    watchExternalChanges(opened.db, () => mainWindow)
    if (!smoke) {
      createTray()
      startNotifier(core, sendCommand)
      startBackups(opened.db)
    }

    app.on('activate', () => showWindow())
    app.on('before-quit', () => (quitting = true))
    app.on('will-quit', () => opened.db.close())
  })

  // Tepsi açıkken pencereler kapansa da uygulama çalışmaya devam eder
  app.on('window-all-closed', () => {
    if (!tray) app.quit()
  })
}

function showWindow() {
  startHidden = false
  if (!mainWindow) createWindow()
  else {
    if (mainWindow.isMinimized()) mainWindow.restore()
    mainWindow.show()
    mainWindow.focus()
  }
}

/** Renderer'a komut gönder (pencere yoksa açılır, yüklenince iletilir) */
function sendCommand(cmd: AppCommand) {
  showWindow()
  const wc = mainWindow!.webContents
  if (wc.isLoading()) pendingCommands.push(cmd)
  else wc.send('app:command', cmd)
}

function createTray() {
  const img = nativeImage.createFromPath(resourcePath('tray.png'))
  tray = new Tray(img.isEmpty() ? nativeImage.createEmpty() : img.resize({ width: 16, height: 16, quality: 'best' }))
  tray.setToolTip('PUSULA')
  const refreshMenu = () => {
    const queue = core.agent.queue({ limit: 500 }).length
    const running = core.agent.active().length
    tray!.setContextMenu(
      Menu.buildFromTemplate([
        { label: 'PUSULA’yı aç', click: () => showWindow() },
        { label: 'Hızlı görev ekle…', click: () => sendCommand({ type: 'quickAdd' }) },
        { label: 'Ara…  (Ctrl+K)', click: () => sendCommand({ type: 'palette' }) },
        { type: 'separator' },
        { label: `Claude Code: ${running ? `${running} çalışıyor, ` : ''}${queue} kuyrukta`, click: () => sendCommand({ type: 'navigate', route: { kind: 'agent' } }) },
        { label: 'Bana atananlar', click: () => sendCommand({ type: 'navigate', route: { kind: 'my' } }) },
        { type: 'separator' },
        {
          label: 'Çıkış',
          click: () => {
            quitting = true
            app.quit()
          }
        }
      ])
    )
  }
  refreshMenu()
  tray.on('right-click', refreshMenu)
  tray.on('mouse-move', refreshMenu)
  tray.on('click', () => showWindow())
}

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1400,
    height: 900,
    minWidth: 960,
    minHeight: 600,
    show: false,
    title: 'PUSULA',
    icon: resourcePath('icon.png'),
    backgroundColor: '#0f172a',
    autoHideMenuBar: true,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  })

  mainWindow.on('ready-to-show', () => {
    if (startHidden && tray) startHidden = false
    else mainWindow?.show()
  })
  mainWindow.webContents.on('did-finish-load', () => {
    while (pendingCommands.length) mainWindow?.webContents.send('app:command', pendingCommands.shift())
  })

  // Kapatınca tepsiye küçül (ayarlardan kapatılabilir)
  let hintShown = false
  mainWindow.on('close', (e) => {
    if (quitting || !tray || !core.settings.get('app.closeToTray', SETTINGS_DEFAULTS['app.closeToTray'])) return
    e.preventDefault()
    mainWindow?.hide()
    if (!hintShown && !core.settings.get('app.trayHintShown') && Notification.isSupported()) {
      hintShown = true
      core.settings.set('app.trayHintShown', true)
      new Notification({ title: 'PUSULA arka planda çalışıyor', body: 'Hatırlatıcılar ve Claude Code bildirimleri için tepside kaldım. Çıkmak için tepsi simgesine sağ tıkla.' }).show()
    }
  })

  // Duman testi: PUSULA_SMOKE=<png yolu> verilirse sayfa yüklenince ekran görüntüsü alıp çıkar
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
        quitting = true
        app.quit()
      }, 1500)
    })
  }
  mainWindow.on('closed', () => (mainWindow = null))

  // Dış bağlantılar varsayılan tarayıcıda açılsın
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) void shell.openExternal(url)
    return { action: 'deny' }
  })
  mainWindow.webContents.on('will-navigate', (e, url) => {
    if (!url.startsWith(process.env.ELECTRON_RENDERER_URL ?? 'file:')) {
      e.preventDefault()
      if (/^https?:/.test(url)) void shell.openExternal(url)
    }
  })

  if (process.env.ELECTRON_RENDERER_URL) void mainWindow.loadURL(process.env.ELECTRON_RENDERER_URL)
  else void mainWindow.loadFile(join(__dirname, '../renderer/index.html'))
}

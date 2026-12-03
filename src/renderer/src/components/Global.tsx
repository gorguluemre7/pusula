import { useQuery } from '@tanstack/react-query'
import { Square, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { api, useAction } from '../lib/api'
import { formatClock } from '../lib/duration'
import { useUi, type Route } from '../store'

const isTyping = (t: EventTarget | null) => {
  const el = t as HTMLElement | null
  return !!el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName))
}

/** Uygulama genelindeki klavye kısayolları ve ana süreç komutları */
export function useGlobalKeys() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const ui = useUi.getState()
      const mod = e.ctrlKey || e.metaKey
      if (mod && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        ui.setPalette(ui.palette ? null : 'search')
        return
      }
      if (mod && e.key === ',') {
        e.preventDefault()
        ui.navigate({ kind: 'settings' })
        return
      }
      if (ui.palette || isTyping(e.target) || mod || e.altKey) return
      if (e.key === 'n' || e.key === 'N') {
        e.preventDefault()
        ui.setPalette('new')
      } else if (e.key === '?') {
        e.preventDefault()
        ui.setShortcutsOpen(true)
      } else if (e.key === '/') {
        e.preventDefault()
        ui.setPalette('search')
      } else if (e.key === 'Escape' && ui.shortcutsOpen) ui.setShortcutsOpen(false)
    }
    // "g h" gibi iki tuşlu gezinme
    let gPressed = 0
    const onSeq = (e: KeyboardEvent) => {
      if (isTyping(e.target) || e.ctrlKey || e.metaKey || e.altKey || useUi.getState().palette) return
      if (e.key === 'g') return void (gPressed = Date.now())
      if (Date.now() - gPressed > 1200) return
      const map: Record<string, Route> = { h: { kind: 'home' }, m: { kind: 'my' }, d: { kind: 'docs' }, a: { kind: 'agent' }, s: { kind: 'settings' }, t: { kind: 'trash' } }
      const r = map[e.key]
      if (r) {
        gPressed = 0
        useUi.getState().navigate(r)
      }
    }
    window.addEventListener('keydown', onKey)
    window.addEventListener('keydown', onSeq)
    const offCmd = window.pusula.onCommand((cmd) => {
      const ui = useUi.getState()
      if (cmd.type === 'openTask') ui.openTask(cmd.id)
      else if (cmd.type === 'navigate') ui.navigate(cmd.route as unknown as Route)
      else if (cmd.type === 'quickAdd') ui.setPalette('new')
      else if (cmd.type === 'palette') ui.setPalette('search')
    })
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('keydown', onSeq)
      offCmd()
    }
  }, [])
}

const SHORTCUTS: [string, string][] = [
  ['Ctrl K  veya  /', 'Ara ve komut paleti'],
  ['N', 'Yeni görev (hızlı ekleme)'],
  ['Tab (palette)', 'Arama ↔ yeni görev'],
  ['Esc', 'Paneli / pencereyi kapat'],
  ['Ctrl ,', 'Ayarlar'],
  ['g h', 'Ana sayfa'],
  ['g m', 'Bana atananlar'],
  ['g d', 'Belgeler'],
  ['g a', 'Claude Code ajanı'],
  ['g t', 'Çöp kutusu'],
  ['Ctrl Enter', 'Açıklama / yorum kaydet'],
  ['?', 'Bu pencere']
]

export function ShortcutsDialog() {
  const { shortcutsOpen, setShortcutsOpen } = useUi()
  if (!shortcutsOpen) return null
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-slate-900/30 dark:bg-black/50" onClick={() => setShortcutsOpen(false)}>
      <div className="w-[440px] rounded-xl border border-slate-200 bg-white p-5 shadow-2xl dark:border-slate-700 dark:bg-slate-900" onClick={(e) => e.stopPropagation()}>
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-[15px] font-semibold">Klavye kısayolları</h2>
          <button onClick={() => setShortcutsOpen(false)} className="rounded p-1 hover:bg-slate-100 dark:hover:bg-slate-800">
            <X size={15} />
          </button>
        </div>
        <div className="space-y-1">
          {SHORTCUTS.map(([k, d]) => (
            <div key={k} className="flex items-center justify-between py-1 text-[13px]">
              <span className="text-slate-600 dark:text-slate-300">{d}</span>
              <kbd className="rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 font-mono text-[11px] dark:border-slate-700 dark:bg-slate-800">{k}</kbd>
            </div>
          ))}
        </div>
        <div className="mt-4 rounded-lg bg-slate-50 p-3 text-[12px] text-slate-500 dark:bg-slate-800/60">
          <b>Hızlı görev sözdizimi:</b> <code>Rapor yaz !yüksek @yarın #müşteri +claude</code> — öncelik (!acil/!1…), tarih (@bugün, @yarın, @cum, @+3, @2026-12-31), etiket (#), Claude Code’a ata (+claude).
        </div>
      </div>
    </div>
  )
}

/** Kenar çubuğunun altında çalışan zamanlayıcı */
export function RunningTimer() {
  const run = useAction()
  const openTask = useUi((s) => s.openTask)
  const { data: running } = useQuery({ queryKey: ['time', 'running'], queryFn: () => api.time.running() })
  const { data: task } = useQuery({ queryKey: ['task', running?.taskId], queryFn: () => api.tasks.get(running!.taskId), enabled: !!running })
  const [, tick] = useState(0)
  useEffect(() => {
    if (!running) return
    const t = setInterval(() => tick((n) => n + 1), 1000)
    return () => clearInterval(t)
  }, [running])
  if (!running) return null
  const sec = Math.floor((Date.now() - new Date(running.startedAt).getTime()) / 1000)
  return (
    <div className="mx-2 mb-2 flex items-center gap-2 rounded-lg bg-red-50 px-2.5 py-2 dark:bg-red-950/40">
      <span className="size-2 animate-pulse rounded-full bg-red-500" />
      <button onClick={() => openTask(running.taskId)} className="min-w-0 flex-1 text-left">
        <div className="truncate text-[12px] font-medium text-slate-700 dark:text-slate-200">{task?.title ?? '…'}</div>
        <div className="font-mono text-[11px] tabular-nums text-red-600 dark:text-red-400">{formatClock(sec)}</div>
      </button>
      <button onClick={() => run(() => api.time.stop())} title="Durdur" className="rounded-md p-1 text-red-600 hover:bg-red-100 dark:hover:bg-red-900/50">
        <Square size={13} fill="currentColor" />
      </button>
    </div>
  )
}

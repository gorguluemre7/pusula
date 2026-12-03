import { create } from 'zustand'

export type Route =
  | { kind: 'home' }
  | { kind: 'my' }
  | { kind: 'trash' }
  | { kind: 'list'; id: string }
  | { kind: 'folder'; id: string }
  | { kind: 'space'; id: string }
  | { kind: 'docs'; spaceId?: string }
  | { kind: 'doc'; id: string }
  | { kind: 'agent' }
  | { kind: 'settings'; section?: string }

/** Ortada açılan yönetim pencereleri */
export type DialogState =
  | { kind: 'statuses'; listId: string }
  | { kind: 'sprints'; spaceId: string; folderId: string | null }
  | { kind: 'listDates'; listId: string }
  | null

export interface Toast {
  id: number
  message: string
  tone: 'info' | 'error'
  action?: { label: string; run: () => void }
}

interface UiState {
  route: Route
  navigate(r: Route): void
  /** Detay panelinde açık görev */
  openTaskId: string | null
  openTask(id: string | null): void
  toasts: Toast[]
  dismissToast(id: number): void
  /** Ctrl+K paleti: null kapalı; 'search' arama, 'new' hızlı görev */
  palette: null | 'search' | 'new'
  setPalette(p: null | 'search' | 'new'): void
  shortcutsOpen: boolean
  setShortcutsOpen(v: boolean): void
  dialog: DialogState
  setDialog(d: DialogState): void
}

export const useUi = create<UiState>((set) => ({
  route: { kind: 'home' },
  navigate: (route) => set({ route }),
  openTaskId: null,
  openTask: (openTaskId) => set({ openTaskId }),
  toasts: [],
  dismissToast: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),
  palette: null,
  setPalette: (palette) => set({ palette }),
  shortcutsOpen: false,
  setShortcutsOpen: (shortcutsOpen) => set({ shortcutsOpen }),
  dialog: null,
  setDialog: (dialog) => set({ dialog })
}))

let toastSeq = 0
export function toast(message: string, opts: { tone?: Toast['tone']; action?: Toast['action'] } = {}): void {
  const id = ++toastSeq
  useUi.setState((s) => ({ toasts: [...s.toasts.slice(-3), { id, message, tone: opts.tone ?? 'info', action: opts.action }] }))
  setTimeout(() => useUi.getState().dismissToast(id), opts.action ? 6000 : 4000)
}

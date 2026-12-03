import { QueryClient, useQuery } from '@tanstack/react-query'
import { useCallback } from 'react'
import type { TaskFilterInput } from '../../../core/schemas'
import { toast } from '../store'

export const api = window.pusula.core

export const queryClient = new QueryClient({
  defaultOptions: { queries: { staleTime: 30_000, refetchOnWindowFocus: false, retry: false } }
})

/** Yerel veritabanı: her değişiklikten sonra tüm sorguları tazelemek ucuz ve güvenli */
export const refreshAll = (): Promise<void> => queryClient.invalidateQueries()

export const useTree = () => useQuery({ queryKey: ['tree'], queryFn: () => api.hierarchy.tree() })
export const useTasks = (filter: TaskFilterInput, enabled = true) =>
  useQuery({ queryKey: ['tasks', filter], queryFn: () => api.tasks.list(filter), enabled })
export const useAllStatuses = () => useQuery({ queryKey: ['statuses'], queryFn: () => api.statuses.all() })
export const useUsers = () => useQuery({ queryKey: ['users'], queryFn: () => api.users.list() })
export const useTags = (spaceId?: string) =>
  useQuery({ queryKey: ['tags', spaceId ?? 'all'], queryFn: () => api.tags.list(spaceId) })
export const useTrash = () => useQuery({ queryKey: ['trash'], queryFn: () => api.trash.list() })
export function useViewSettings<T>(scopeId: string, view: string, defaults: T) {
  return useQuery({
    queryKey: ['view', scopeId, view],
    queryFn: async () => ({ ...defaults, ...((await api.settings.getView(scopeId, view)) as Partial<T> | null) }) as T
  })
}

/**
 * Bir değişiklik çalıştırır, ardından ekranı tazeler; hata olursa bildirim gösterir.
 * Kullanım: const run = useAction(); run(() => api.tasks.update(id, {...}))
 */
export function useAction() {
  return useCallback(async <T,>(fn: () => Promise<T>): Promise<T | undefined> => {
    try {
      const r = await fn()
      await refreshAll()
      return r
    } catch (e) {
      toast((e as Error).message, { tone: 'error' })
      await refreshAll()
      return undefined
    }
  }, [])
}

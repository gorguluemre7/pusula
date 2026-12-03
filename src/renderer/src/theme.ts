import { useCallback, useEffect, useState } from 'react'

export type ThemeMode = 'light' | 'dark' | 'system'

const media = window.matchMedia('(prefers-color-scheme: dark)')

function apply(mode: ThemeMode) {
  const dark = mode === 'dark' || (mode === 'system' && media.matches)
  document.documentElement.classList.toggle('dark', dark)
}

/** Tema tercihi veritabanında (settings.theme) saklanır */
export function useTheme(): [ThemeMode, (m: ThemeMode) => void] {
  const [mode, setMode] = useState<ThemeMode>('system')

  useEffect(() => {
    window.pusula.core.settings.get('theme', 'system').then((m) => {
      setMode((m as ThemeMode) ?? 'system')
    })
  }, [])

  useEffect(() => {
    apply(mode)
    const onChange = () => apply(mode)
    media.addEventListener('change', onChange)
    return () => media.removeEventListener('change', onChange)
  }, [mode])

  const set = useCallback((m: ThemeMode) => {
    setMode(m)
    void window.pusula.core.settings.set('theme', m)
  }, [])

  return [mode, set]
}

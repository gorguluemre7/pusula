/** "1s 30dk", "90", "1:30", "1.5s", "2 saat", "45 dk" → dakika. Geçersizse null. */
export function parseDuration(input: string): number | null {
  const s = input.trim().toLocaleLowerCase('tr').replace(',', '.')
  if (!s) return null
  const colon = /^(\d+):(\d{1,2})$/.exec(s)
  if (colon) return Number(colon[1]) * 60 + Number(colon[2])
  if (/^\d+(\.\d+)?$/.test(s)) return Math.round(Number(s))
  let total = 0
  let matched = false
  for (const m of s.matchAll(/(\d+(?:\.\d+)?)\s*(saat|sa|s|h|dakika|dk|d|m|min)\b/g)) {
    matched = true
    const n = Number(m[1])
    total += ['saat', 'sa', 's', 'h'].includes(m[2]) ? n * 60 : n
  }
  return matched ? Math.round(total) : null
}

/** dakika → "1s 30dk" */
export function formatMinutes(min: number | null | undefined): string {
  if (!min) return ''
  const h = Math.floor(min / 60)
  const m = Math.round(min % 60)
  return [h ? `${h}s` : '', m ? `${m}dk` : ''].filter(Boolean).join(' ') || '0dk'
}

/** saniye → "1:05:09" veya "5:09" */
export function formatClock(sec: number): string {
  const h = Math.floor(sec / 3600)
  const m = Math.floor((sec % 3600) / 60)
  const s = Math.floor(sec % 60)
  const p = (n: number) => String(n).padStart(2, '0')
  return h ? `${h}:${p(m)}:${p(s)}` : `${m}:${p(s)}`
}

export const formatSeconds = (sec: number): string => (sec < 60 ? (sec > 0 ? '<1dk' : '') : formatMinutes(Math.round(sec / 60)))

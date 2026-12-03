/** İki komşu arasına yerleştirmek için sıra değeri üretir (sürükle-bırak). Saf: renderer da kullanır. */
export function positionBetween(before: number | null | undefined, after: number | null | undefined): number {
  const b = before ?? null
  const a = after ?? null
  if (b === null && a === null) return 1024
  if (b === null) return a! - 1024
  if (a === null) return b + 1024
  return (b + a) / 2
}

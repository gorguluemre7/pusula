import { randomUUID } from 'node:crypto'

export const newId = (): string => randomUUID()
export const nowIso = (): string => new Date().toISOString()

/** İki komşu arasına yerleştirmek için sıra değeri üretir (sürükle-bırak). */
export function positionBetween(before: number | null | undefined, after: number | null | undefined): number {
  const b = before ?? null
  const a = after ?? null
  if (b === null && a === null) return 1024
  if (b === null) return a! - 1024
  if (a === null) return b + 1024
  return (b + a) / 2
}

export class NotFoundError extends Error {
  constructor(what: string, id: string) {
    super(`${what} bulunamadı: ${id}`)
    this.name = 'NotFoundError'
  }
}

export class ValidationError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'ValidationError'
  }
}

/** SQL IN (...) için parametre listesi: json_each(?) ile kullanılır. */
export const jsonList = (ids: readonly string[]): string => JSON.stringify(ids)

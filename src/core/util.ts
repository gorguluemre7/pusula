import { randomUUID } from 'node:crypto'

export const newId = (): string => randomUUID()
export const nowIso = (): string => new Date().toISOString()

export { positionBetween } from './position'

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

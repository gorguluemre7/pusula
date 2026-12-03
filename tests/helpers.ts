import { createCore, seedIfEmpty, type Core } from '../src/core'
import { openDatabase, type DB } from '../src/core/db/connection'
import type { Source } from '../src/core/schemas'

export interface Fixture {
  db: DB
  core: Core
  spaceId: string
  listId: string
  meId: string
}

/** Bellek içi veritabanı + varsayılan veriler */
export function setup(source: Source = 'app'): Fixture {
  const db = openDatabase(':memory:')
  const core = createCore(db, source)
  seedIfEmpty(core)
  const space = core.spaces.list()[0]
  const list = core.lists.list({ spaceId: space.id })[0]
  return { db, core, spaceId: space.id, listId: list.id, meId: core.users.me()!.id }
}

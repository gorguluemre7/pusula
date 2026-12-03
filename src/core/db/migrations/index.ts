import m001 from './001_init'
import m002 from './002_agents_docs'

/** Sıralı migration listesi. Yeni migration'ı sona ekle; mevcutları asla değiştirme. */
export const migrations: readonly string[] = [m001, m002]

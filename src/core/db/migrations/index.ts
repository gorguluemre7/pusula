import m001 from './001_init'
import m002 from './002_agents_docs'
import m003 from './003_sprints_automations'

/** Sıralı migration listesi. Yeni migration'ı sona ekle; mevcutları asla değiştirme. */
export const migrations: readonly string[] = [m001, m002, m003]

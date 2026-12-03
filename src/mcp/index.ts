import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { openCore } from '../core'
import { createMcpServer } from './server'

declare const __APP_VERSION__: string

/** PUSULA MCP sunucusu (stdio). Kurulu exe ile: ELECTRON_RUN_AS_NODE=1 PUSULA.exe resources/node/mcp.js */
async function main() {
  const { db, core } = openCore('mcp')
  const server = createMcpServer(core, { version: typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : '0.1.0', tx: (fn) => db.transaction(fn)() })
  const close = () => {
    try {
      db.close()
    } catch {
      /* zaten kapalı */
    }
    process.exit(0)
  }
  process.on('SIGINT', close)
  process.on('SIGTERM', close)
  process.stdin.on('close', close)
  await server.connect(new StdioServerTransport())
  console.error(`[pusula-mcp] hazır — veritabanı: ${db.name}`)
}

main().catch((e) => {
  console.error('[pusula-mcp] başlatılamadı:', e)
  process.exit(1)
})

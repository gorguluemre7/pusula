// MCP sunucusu ve CLI'yi tek klasöre (out/node) paketler. better-sqlite3 dışarıda kalır:
// kurulumda resources/node/node_modules/better-sqlite3 olarak yanına kopyalanır.
import { build } from 'rolldown'
import { readFileSync } from 'node:fs'
import { builtinModules } from 'node:module'

const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
const external = ['better-sqlite3', 'electron', ...builtinModules, ...builtinModules.map((m) => `node:${m}`)]

await build({
  input: { mcp: 'src/mcp/index.ts', cli: 'src/cli/index.ts' },
  platform: 'node',
  external,
  transform: { define: { __APP_VERSION__: JSON.stringify(pkg.version) } },
  output: { dir: 'out/node', format: 'cjs', entryFileNames: '[name].js', chunkFileNames: 'chunks/[name]-[hash].js', banner: (c) => (c.name === 'cli' ? '#!/usr/bin/env node' : '') },
  logLevel: 'warn'
})
console.log('MCP + CLI → out/node')

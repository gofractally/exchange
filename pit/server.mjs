import { api } from './node/api.mjs'
const demo = await api()
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
// Host the preview in a same-origin frame or allow one explicit Home origin.
const home = process.env.PIT_HOME_ORIGIN
if (home && (!/^https?:\/\//.test(home) || new URL(home).origin !== home))
  throw Error('PIT_HOME_ORIGIN must be an exact HTTP(S) origin without a path.')
const ancestors = home ? `'self' ${home}` : "'self'"
const types = {
  html: 'text/html',
  js: 'text/javascript',
  mjs: 'text/javascript',
  css: 'text/css',
  wasm: 'application/wasm',
}
const server = createServer(async (req, res) => {
  if (req.url === '/api') return demo.serve(req, res)
  const path = req.url.split('?')[0]
  if (path === '/favicon.ico') return res.writeHead(204).end()
  const file = path === '/' || path === '/sample' ? 'index.html' : path.slice(1)
  if (
    !/^(?:index\.html|room-miner\.(?:js|wasm)|engines\/ct\.wasm|vendor\/psio\.mjs|vendor\/native\/(?:wallet|screen)\.mjs|vendor\/chat\/(?:[a-z]+\.mjs|judge\.wasm)|src\/[a-z-]+\.(?:js|css))$/.test(
      file,
    )
  ) {
    res.writeHead(404).end()
    return
  }
  try {
    const body = await readFile(new URL(file, import.meta.url))
    res
      .writeHead(200, {
        'Content-Type': types[file.split('.').pop()],
        'Cache-Control': 'no-store',
        'Content-Security-Policy': `default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; frame-ancestors ${ancestors}; object-src 'none'; base-uri 'none'`,
        'X-Content-Type-Options': 'nosniff',
      })
      .end(body)
  } catch {
    res.writeHead(404).end()
  }
})
server.listen(Number(process.env.PORT || 4180), '127.0.0.1', () =>
  console.log('Pit sandbox at http://127.0.0.1:' + server.address().port),
)

for (const sig of ['SIGINT', 'SIGTERM'])
  process.once(sig, async () => {
    server.close()
    await demo.close()
    process.exit(0)
  })

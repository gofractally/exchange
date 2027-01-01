// Loopback demonstration only. A fresh CA is trusted solely by these test
// connectors. Each psinode still owns its own session DB and routes signals.
import { execFileSync } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const [chat, east, west, hub] = process.argv.slice(2)
if (!chat || !east || !west)
  throw Error(
    'Expected Chat source root, east socket, west socket and optionally hub socket',
  )
const sockets = [east, west, hub].filter(Boolean).map((s) => statSync(s))
if (
  sockets.some((s) => !s.isSocket()) ||
  new Set(sockets.map((s) => s.dev + '-' + s.ino)).size !== sockets.length
)
  throw Error('Each psinode needs its own Unix socket')
const { federate } = await import(
  pathToFileURL(resolve(chat, 'side-channels/federate.mjs'))
)
const dir = mkdtempSync(join(tmpdir(), 'pit-links-'))
const ssl = (...args) =>
  execFileSync('openssl', args, { cwd: dir, stdio: 'ignore' })
const links = []
const run = (c) => {
  const link = federate(c)
  links.push(link)
  return link
}
function setup(name, socket) {
  const key = join(dir, name + '.key')
  const cert = join(dir, name + '.crt')
  const csr = name + '.csr'
  ssl(
    'req',
    '-newkey',
    'rsa:2048',
    '-nodes',
    '-keyout',
    key,
    '-out',
    csr,
    '-subj',
    '/CN=' + name,
  )
  ssl(
    'x509',
    '-req',
    '-in',
    csr,
    '-CA',
    'ca.pem',
    '-CAkey',
    'ca.key',
    '-CAcreateserial',
    '-days',
    '1',
    '-out',
    cert,
    '-extfile',
    'ext.cnf',
  )
  return {
    host: name + '.localhost',
    socket,
    key,
    cert,
    ca: join(dir, 'ca.pem'),
  }
}
try {
  ssl(
    'req',
    '-x509',
    '-newkey',
    'rsa:2048',
    '-nodes',
    '-keyout',
    'ca.key',
    '-out',
    'ca.pem',
    '-days',
    '1',
    '-subj',
    '/CN=disposable-chat-links',
    '-addext',
    'basicConstraints=critical,CA:TRUE',
  )
  writeFileSync(
    join(dir, 'ext.cnf'),
    'subjectAltName=IP:127.0.0.1\nextendedKeyUsage=clientAuth,serverAuth\nbasicConstraints=critical,CA:FALSE\n',
  )
  const a = setup('pitnet', east),
    b = setup('pitwest', west)
  const root = hub ? setup('pithub', hub) : a
  const { server } = run({ ...root, listen: { address: '127.0.0.1', port: 0 } })
  await once(server, 'listening')
  const peers = ['https://127.0.0.1:' + server.address().port]
  if (hub) run({ ...a, peers })
  run({ ...b, peers })
  await new Promise((resolve) => {
    process.once('SIGTERM', resolve)
    process.once('SIGINT', resolve)
  })
} finally {
  for (const link of links) link.close()
  rmSync(dir, { recursive: true, force: true })
}

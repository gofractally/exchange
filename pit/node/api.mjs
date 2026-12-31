import { readFile } from 'node:fs/promises'
import { bitcoin, verify } from './bitcoin.mjs'
import { bookkeeper } from './ledger.mjs'
import { confidential } from '../src/ct.js'

export async function api() {
  const ct = await confidential(
    await readFile(new URL('../engines/ct.wasm', import.meta.url)),
  )
  let cluster
  const coins = {}
  if (process.env.PIT_COINS) {
    const { isolatedNodes, genesis } =
      await import('../vendor/native/nodes.mjs')
    const { relay } = await import('../vendor/native/relay.mjs')
    const { nativeBridge } = await import('../vendor/native/bridge.mjs')
    cluster = await isolatedNodes(process.env.PIT_COINS)
    for (const k of Object.keys(genesis))
      coins[k] = await nativeBridge(relay(k, cluster.rpc), verify)
  }
  const btc = process.env.PIT_BITCOIND
    ? await bitcoin(process.env.PIT_BITCOIND)
    : null
  const ledger = bookkeeper({ ct, btc, coins }),
    sessions = new Map()
  function lookup(req) {
    const id = sessions.get(req.headers.authorization)
    if (!id) throw Error('Session ended')
    return id
  }
  let mining = false
  const timer =
    (btc || cluster) &&
    setInterval(async () => {
      if (mining) return
      mining = true
      try {
        await ledger.tick()
      } catch (e) {
        console.error('Regtest clock', e.message)
      } finally {
        mining = false
      }
    }, 1700)
  return {
    close: async () => {
      if (timer) clearInterval(timer)
      await Promise.all([btc?.close(), cluster?.close()])
    },
    async serve(req, res) {
      function send(data, status = 200) {
        res
          .writeHead(status, {
            'Content-Type': 'application/json',
            'Cache-Control': 'no-store',
            'X-Content-Type-Options': 'nosniff',
          })
          .end(JSON.stringify(data))
      }
      try {
        if (
          req.method !== 'POST' ||
          req.headers['content-type'] !== 'application/json' ||
          req.headers.origin !== 'http://' + req.headers.host ||
          !/^127\.0\.0\.1:\d+$/.test(req.headers.host)
        )
          throw Error('Loopback only')
        const parts = []
        let n = 0
        for await (const b of req) {
          n += b.length
          if (n > 24000) throw Error('Request too large')
          parts.push(b)
        }
        const { op, arg } = JSON.parse(Buffer.concat(parts).toString())
        if (op === 'join') {
          const id = ledger.register(arg),
            token = crypto.randomUUID()
          sessions.set('Bearer ' + token, id)
          return send({ id, chain: ledger.chain, token })
        }
        const id = lookup(req)
        if (op === 'poll') return send(ledger.poll(id))
        if (op === 'connect') return send(ledger.connect(id, arg.key))
        if (op === 'signal') {
          ledger.signal(id, arg)
          return send(true)
        }
        if (op === 'projection') return send(await ledger.projections(id, arg))
        if (op === 'status') return send(ledger.hasSettled(id, arg.id))
        return send((await ledger.execute(id, op, arg)) ?? true)
      } catch (e) {
        send({ error: e.message.slice(0, 170) }, 400)
      }
    },
  }
}

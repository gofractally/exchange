import { verifyRegtestWork } from './work.mjs'
import { createHash } from 'node:crypto'
import { genesis } from './nodes.mjs'
const sha = (b) => createHash('sha256').update(b).digest()
const digest = (b) => sha(sha(b))
const hash = (b) => Buffer.from(b).reverse().toString('hex')
const little = (id) => Buffer.from(id, 'hex').reverse()
function check(ok, msg) {
  if (!ok) throw Error(msg)
}
function branch(ids, i) {
  let level = ids.map(little),
    path = []
  while (level.length > 1) {
    if (level.length % 2) level.push(level.at(-1))
    path.push(hash(level[i ^ 1]))
    const next = []
    for (let k = 0; k < level.length; k += 2)
      next.push(digest(Buffer.concat([level[k], level[k + 1]])))
    level = next
    i = Math.floor(i / 2)
  }
  return { root: hash(level[0]), path }
}
// Core selects the chain and checks its consensus rules. This relay verifies
// the selected header, its successor, depth and transaction inclusion.
// It never assigns work to an arbitrary header supplied by a page.
export function relay(coin, rpc) {
  check(Object.hasOwn(genesis, coin), 'Unknown network')
  const call = (...args) => rpc(coin, ...args)
  const height = () => call('getblockcount')
  const blockAt = (n) => call('getblockhash', n)
  async function headerAt(n) {
    const id = await blockAt(n)
    const raw = await call('getblockheader', id, false)
    const work = verifyRegtestWork(coin, raw, id)
    const bytes = Buffer.from(raw, 'hex')
    return {
      id,
      raw,
      work,
      prev: hash(bytes.subarray(4, 36)),
      root: hash(bytes.subarray(36, 68)),
      height: n,
    }
  }
  async function recent() {
    const n = await height()
    return Promise.all(
      Array.from({ length: Math.min(5, n + 1) }, (_, i) => headerAt(n - i)),
    )
  }
  async function prove(id, expectedCoin = coin) {
    check(
      coin === expectedCoin && (await blockAt(0)) === genesis[coin],
      'Wrong network',
    )
    const tx = await call('getrawtransaction', id, true)
    check(
      tx.txid === id && tx.confirmations >= 2,
      'Waiting for two confirmations',
    )
    const block = await call('getblock', tx.blockhash, 1)
    const h = await headerAt(block.height)
    check(
      h.id === tx.blockhash && (await headerAt(h.height + 1)).prev === h.id,
      'Stale block',
    )
    const index = block.tx.indexOf(id)
    check(index > 0, 'No non-coinbase transaction')
    const { root, path } = branch(block.tx, index)
    check(root === h.root, 'Wrong Merkle root')
    const proof = {
      network: coin,
      genesis: genesis[coin],
      block: h.id,
      height: h.height,
      header: h.raw,
      raw: tx.hex,
      path,
      index,
    }
    await current(proof)
    return proof
  }
  async function current(proof) {
    check(
      proof.network === coin &&
        proof.genesis === genesis[coin] &&
        (await blockAt(proof.height)) === proof.block &&
        (await height()) >= proof.height + 1,
      'Wrong chain or insufficient depth',
    )
    verifyRegtestWork(coin, proof.header, proof.block)
  }
  return Object.freeze({ coin, call, height, recent, prove, current })
}

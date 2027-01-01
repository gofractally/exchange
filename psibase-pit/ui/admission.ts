// The public room transports the maker's original signed binary orders.
// The room peer and the human-readable author are not quota identities.
import { packets, consistent } from './batch'
import { level } from './priority'

const tag = new TextEncoder().encode('psibase/pit/offer/v1\0')
const decode = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true })
const curve = { name: 'ECDSA', namedCurve: 'P-256' }
const algorithm = { name: 'ECDSA', hash: 'SHA-256' }
const halfOrder =
  0x7fffffff800000007fffffffffffffffde737d56d38bcf4279dce5617e3192a8n
function canonical(proof: Uint8Array) {
  if (proof.length !== 64) return false
  if (proof[32] !== 127) return proof[32] < 127
  let s = 0n
  for (const b of proof.subarray(32)) s = (s << 8n) | BigInt(b)
  return s <= halfOrder
}
export function interval(active: number) {
  // One mark per parent per UTC day over the previous 32 days.
  return active >= 3 ? 1000 : active ? 3000 : 10000
}
async function readTrader(name: string) {
  const response = await fetch('/trader/' + name, {
    cache: 'no-store',
    signal: AbortSignal.timeout(2000),
  })
  if (!response.ok) throw Error('Trading seat unavailable')
  return new Uint8Array(await response.arrayBuffer())
}
async function profile(read: typeof readTrader, name: string) {
  const raw = await read(name)
  // PSSZ (child, authSequence, activeDays, mode, SPKI[91]).
  if (
    raw.length !== 110 ||
    raw[0] !== 109 ||
    raw[17] > 32 ||
    ![3, 4].includes(raw[18])
  )
    return
  const view = new DataView(raw.buffer, raw.byteOffset, raw.length)
  const key =
    raw[18] === 4
      ? await crypto.subtle.importKey('spki', raw.subarray(19), curve, false, [
          'verify',
        ])
      : undefined
  return {
    maker: view.getBigUint64(1, true),
    auth: view.getBigUint64(9, true),
    every: interval(raw[17]),
    key,
  }
}
type Context = { available: (identity: string, issuedAt: number) => boolean }
export function orderAdmission(
  chain: Uint8Array,
  base: number,
  quote: number,
  clock: () => number,
  verifyVault: (author: string, packet: Uint8Array) => Promise<void>,
  read = readTrader,
  now = Date.now,
) {
  // Session-local hints only. Settlement always checks the current seat anew.
  const cache = new Map<
    string,
    { until: number; value: ReturnType<typeof profile> }
  >()
  let budget = 0,
    reset = 0
  function lookup(name: string) {
    const time = now()
    const existing = cache.get(name)
    if (existing && time < existing.until) return existing.value
    if (time >= reset) {
      budget = 64
      reset = time + 1000
    }
    if (!budget) return
    --budget
    const record = {
      until: time + 10000,
      value: profile(read, name).catch(() => undefined),
    }
    record.value.then((v) => {
      if (!v) record.until = time + 500
    })
    cache.set(name, record)
    if (cache.size > 1024) cache.delete(cache.keys().next().value!)
    return record.value
  }
  return async (body: Uint8Array, { available }: Context) => {
    const rows = packets(body)
    if (!rows) return
    const t = clock()
    const levels = rows.map((row) => level(row, chain, base, quote, 0))
    const first = levels[0]
    if (
      !first ||
      levels.some((l) => !l) ||
      first.issued > t + 1 ||
      first.until <= t + 3 ||
      !consistent(rows)
    )
      return
    const at = first.at
    const v = new DataView(rows[0].buffer, rows[0].byteOffset, rows[0].length)
    const maker = v.getBigUint64(at + 32, true),
      auth = v.getBigUint64(at + 40, true)
    const parent = maker & ~255n,
      slot = maker & 255n
    const identity = parent.toString(),
      issuedAt = first.issued * 1000,
      expires = first.until * 1000
    if (!slot || !parent || !available(identity, issuedAt)) return
    const author = decode.decode(rows[0].subarray(12, at - 13))
    if (!/^[a-z][a-z0-9-]{0,23}$/.test(author)) return
    const trader = await lookup(author + '+' + slot)
    if (
      !trader ||
      trader.maker !== maker ||
      trader.auth !== auth ||
      first.until <= clock() + 3 ||
      !available(identity, issuedAt)
    )
      return
    // All records must authenticate. A valid first level gives no authority
    // to append arbitrary prices, even if all other fields match.
    const verified = await Promise.all(
      rows.map(async (row) => {
        const proof = row.subarray(at + 108)
        if (!trader.key) {
          if (proof.length !== 68) return false
          await verifyVault(author, row.subarray(at - 13))
          return true
        }
        if (!canonical(proof)) return false
        const message = new Uint8Array(tag.length + 109)
        message.set(tag)
        message.set(row.subarray(at - 1, at + 108), tag.length)
        return crypto.subtle.verify(algorithm, trader.key, proof, message)
      }),
    )
    if (!verified.every(Boolean) || first.until <= clock() + 3) return
    return { identity, issuedAt, expires, every: trader.every }
  }
}

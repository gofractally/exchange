// Executable reference. A caller supplies an independently authenticated finalized
// head. A peer's claimed head, a tip count or a proof of work cannot substitute.
export const WEEK = 7 * 86400
const ZERO = '0'.repeat(64)
const raw = (h) => Uint8Array.from(h.match(/../g), (x) => parseInt(x, 16))
const hex = (b) =>
  Array.from(new Uint8Array(b), (x) => x.toString(16).padStart(2, '0')).join('')
const hash = (h) => typeof h === 'string' && /^[0-9a-f]{64}$/.test(h)
const uint = (n) => Number.isInteger(n) && n >= 0 && n <= 0xffffffff
const u64 = (n) => typeof n === 'bigint' && n >= 0n && n < 1n << 64n
const valid = (h) =>
  u64(h.seq) &&
  uint(h.time) &&
  hash(h.digest) &&
  (h.seq === 0n
    ? h.digest === ZERO && h.time === 0
    : h.digest !== ZERO && h.time > 0)
export const genesis = () => ({ seq: 0n, time: 0, digest: ZERO })
const DOMAIN = new TextEncoder().encode('pit/public-tape/v1\0')

// Ordering is the committed execution order in a single public market.
export async function append(market, prev, fill) {
  const { chain, policy, low, high } = market
  const { time, block, lowAtoms, highAtoms, makerSellsLow } = fill
  if (
    !hash(chain) ||
    !hash(policy) ||
    !uint(low) ||
    !uint(high) ||
    low >= high ||
    !valid(prev) ||
    !u64(prev.seq + 1n) ||
    !uint(time) ||
    time === 0 ||
    time < prev.time ||
    !uint(block) ||
    !block ||
    !u64(lowAtoms) ||
    !lowAtoms ||
    !u64(highAtoms) ||
    !highAtoms ||
    typeof makerSellsLow !== 'boolean'
  )
    throw Error('Invalid tape record')
  const buf = new Uint8Array(DOMAIN.length + 72 + 69)
  buf.set(DOMAIN)
  buf.set(raw(chain), DOMAIN.length)
  buf.set(raw(policy), DOMAIN.length + 32)
  const v = new DataView(buf.buffer, DOMAIN.length + 64)
  v.setUint32(0, low, true)
  v.setUint32(4, high, true)
  v.setBigUint64(8, prev.seq + 1n, true)
  v.setUint32(16, prev.time, true)
  buf.set(raw(prev.digest), DOMAIN.length + 84)
  v.setUint32(52, block, true)
  v.setUint32(56, time, true)
  v.setBigUint64(60, lowAtoms, true)
  v.setBigUint64(68, highAtoms, true)
  v.setUint8(76, Number(makerSellsLow))
  return {
    seq: prev.seq + 1n,
    time,
    digest: hex(await crypto.subtle.digest('SHA-256', buf)),
  }
}
export class Archive {
  #byDigest = new Map()
  async add(market, prev, fill) {
    const head = await append(market, prev, fill)
    this.#byDigest.set(head.digest, structuredClone({ prev, fill }))
    return head
  }
  async page(digest, limit) {
    const result = []
    while (result.length < Math.min(limit, 64)) {
      const entry = this.#byDigest.get(digest)
      if (!entry) break
      result.push(structuredClone(entry))
      digest = entry.prev.digest
    }
    return result
  }
}
const same = (a, b) =>
  a.seq === b.seq && a.digest === b.digest && a.time === b.time

// One request per source per cursor. A failed page cannot advance the cursor.
// The caller's network adapter must bound response bytes and time before decoding.
export async function week(market, anchor, sources, { limit = 4096 } = {}) {
  if (
    !valid(anchor.head) ||
    !uint(anchor.asOf) ||
    !uint(anchor.height) ||
    anchor.head.time > anchor.asOf ||
    !Number.isSafeInteger(limit) ||
    limit < 1 ||
    sources.length > 8
  )
    throw Error('Invalid checkpoint or budget')
  const cutoff = Math.max(0, anchor.asOf - WEEK)
  let cursor = anchor.head,
    height = anchor.height
  const prints = []
  while (cursor.seq !== 0n && cursor.time >= cutoff && prints.length < limit) {
    let advanced = false
    const max = Math.min(64, limit - prints.length)
    for (const peer of sources) {
      let rows
      try {
        rows = await peer.page(cursor.digest, max)
      } catch {
        continue
      }
      if (!Array.isArray(rows) || rows.length > max) continue
      for (const row of rows) {
        if (cursor.seq === 0n || cursor.time < cutoff) break
        try {
          const { prev, fill } = structuredClone(row)
          if (
            fill.block > height ||
            !same(cursor, await append(market, prev, fill))
          )
            break
          prints.push({
            seq: cursor.seq,
            block: fill.block,
            time: fill.time,
            lowAtoms: fill.lowAtoms,
            highAtoms: fill.highAtoms,
            makerSellsLow: fill.makerSellsLow,
          })
          height = fill.block
          cursor = prev
          advanced = true
        } catch {
          break
        }
      }
      if (advanced) break
    }
    if (!advanced) break
  }
  const complete = cursor.seq === 0n || cursor.time < cutoff
  return {
    complete,
    prints,
    missing: complete ? null : cursor,
    cutoff,
    asOf: anchor.asOf,
  }
}

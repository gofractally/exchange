// Pit orders v2 uses a PSSZ list of 1–4 PublicOffer records. A relay needs
// only bounded views. The plugin does the canonical decode before trading.
export function packets(data: Uint8Array) {
  if (data.length < 4 || data.length > 960) return
  const v = new DataView(data.buffer, data.byteOffset, data.length)
  const table = v.getUint32(0, true)
  if (!table || table > 16 || table % 4 || table >= data.length) return
  const rows: Uint8Array[] = []
  let start = table
  for (let i = 4; i <= table; i += 4) {
    const end = i === table ? data.length : v.getUint32(i, true)
    if (end <= start || end > data.length) return
    rows.push(data.subarray(start, end))
    start = end
  }
  return rows
}
type Score = ((at: number) => bigint) & { release: () => void }
type Priority = (
  data: Uint8Array,
  author: string,
  expires: number,
) => Score | undefined
export function batchPriority(priority: Priority) {
  return (data: Uint8Array, author: string, expires: number) => {
    const rows = packets(data)
    if (!rows) return
    const scores: Score[] = []
    const release = () => {
      for (const f of scores) f.release()
    }
    // All members must be from one signed maker with the same market,
    // direction and lifespan. Family IDs distinguish executable levels.
    let first: Uint8Array | undefined
    const families = new Set<bigint>()
    for (const row of rows) {
      const score = priority(row, author, expires)
      if (!score) {
        release()
        return
      }
      scores.push(score)
      // The single-offer view already checked all offsets and bounds.
      const view = new DataView(row.buffer, row.byteOffset, row.length)
      const at = 17 + view.getUint32(8, true)
      const family = view.getBigUint64(at + 56, true)
      if (
        families.has(family) ||
        (first &&
          (first[8] !== row[8] ||
            row.subarray(12, at - 13).some((b, i) => first![12 + i] !== b) ||
            row
              .subarray(at + 32, at + 56)
              .some((b, i) => first![at + 32 + i] !== b) ||
            row
              .subarray(at + 64, at + 84)
              .some((b, i) => first![at + 64 + i] !== b)))
      ) {
        release()
        return
      }
      families.add(family)
      first ??= row
    }
    return groupScore(scores)
  }
}
// Capture only the level scorers, never a view into a verification buffer.
// The closest level leads, and the average distinguishes equally close batches.
function groupScore(scores: Score[]) {
  const rank = (at: number) => {
    let best = 0n,
      sum = 0n
    for (const score of scores) {
      const n = score(at)
      if (n > best) best = n
      sum += n
    }
    return (best << 257n) + sum / BigInt(scores.length)
  }
  rank.release = () => {
    for (const score of scores) score.release()
  }
  return rank
}

type Anchor = { block: number; id: Uint8Array; madeMs: number }
async function readStart(block: number) {
  const r = await fetch('/work-start/' + block, {
    cache: 'no-store',
    signal: AbortSignal.timeout(2000),
  })
  if (!r.ok) throw Error('No confirmed block for Chat work')
  return new Uint8Array(await r.arrayBuffer())
}
// The head and exact-block paths are both resolved by this browser's node.
// Coalesce concurrent reads and bound misses caused by unknown block hints.
export function workStarts(
  chain: Uint8Array,
  read = readStart,
  now = Date.now,
) {
  const cache = new Map<number, Anchor>()
  const pending = new Map<number, Promise<Anchor | undefined>>()
  let last: Anchor | undefined,
    refresh = 0,
    budget = 0,
    reset = 0
  return async (block = 0) => {
    const t = now()
    if (block && (block < 1 || (block >= 32 && block % 32))) return
    const hit = block ? cache.get(block) : t < refresh ? last : undefined
    if (hit && hit.madeMs + 600000 >= t) return hit
    if (pending.has(block)) return pending.get(block)
    if (t >= reset) {
      budget = 4
      reset = t + 1000
    }
    if (block && (budget <= 0 || pending.size >= 4)) return
    if (block) budget--
    const fetchBlock = async () => {
      const data = await read(block)
      if (
        data.length !== 73 ||
        data[0] !== 72 ||
        chain.length !== 32 ||
        chain.some((b, i) => data[i + 1] !== b)
      )
        return
      const v = new DataView(data.buffer, data.byteOffset, data.length)
      const n = v.getUint32(33, true)
      const madeMs = v.getUint32(69, true) * 1000
      if (
        !n ||
        (block && block !== n) ||
        (n >= 32 && n % 32) ||
        v.getUint32(37) !== n ||
        madeMs > t + 120000 ||
        madeMs + 600000 < t
      )
        return
      const a = { block: n, id: data.subarray(37, 69), madeMs }
      cache.set(n, a)
      if (cache.size > 24) cache.delete(cache.keys().next().value!)
      if (!block) {
        last = a
        refresh = t + 20000
      }
      return a
    }
    const promise = fetchBlock()
      .catch(() => undefined)
      .finally(() => pending.delete(block))
    pending.set(block, promise)
    return promise
  }
}
export function orderPolicy(start: ReturnType<typeof workStarts>) {
  return {
    revision: 1,
    ttl: 60,
    minRemainingMs: 3000,
    keep: 512,
    maxBytes: 960,
    every: 1000,
    perSecond: 100,
    work: 1,
    adaptive: { max: 4, target: 25 },
    start,
  }
}

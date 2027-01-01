// PublicOffer { author, packet: Signed { offer, proof } }, PSSZ v1.
// This bounded view reads provisional prices only. It cannot authorize fills.
// read_offer, preview and maker verification remain the authority for trading.
type Level = { give: bigint; want: bigint; until: number; expires: number }
export function level(
  data: Uint8Array,
  chain: Uint8Array,
  base: number,
  quote: number,
  expires: number,
) {
  const v = new DataView(data.buffer, data.byteOffset, data.byteLength)
  if (
    v.byteLength < 12 ||
    v.getUint32(0, true) !== 8 ||
    v.getUint32(4, true) !== 8
  )
    return
  const signed = 4 + v.getUint32(8, true)
  const proof = v.byteLength - signed - 121
  if (signed < 13 || signed > 36 || (proof !== 64 && proof !== 68)) return
  if (
    v.getUint32(signed, true) !== 8 ||
    v.getUint32(signed + 4, true) !== 8 ||
    v.getUint32(signed + 8, true) !== 117 ||
    v.getUint8(signed + 12) !== 108
  )
    return
  const at = signed + 13
  for (let i = 0; i < 32; i++) if (data[at + i] !== chain[i]) return
  if (v.getBigUint64(at + 48, true) !== 0n || !v.getBigUint64(at + 56, true))
    return
  const end = v.getUint32(at + 64, true),
    issued = v.getUint32(at + 68, true),
    until = v.getUint32(at + 72, true),
    sell = v.getUint32(at + 76, true),
    buy = v.getUint32(at + 80, true),
    give = v.getBigUint64(at + 84, true),
    want = v.getBigUint64(at + 92, true),
    minimum = v.getBigUint64(at + 100, true)
  if (
    !((sell === base && buy === quote) || (sell === quote && buy === base)) ||
    !minimum ||
    minimum > give ||
    !want ||
    issued >= until ||
    until - issued > 60 ||
    until > end ||
    end - issued > 3600
  )
    return
  return { sell, give, want, until, issued, expires, at }
}

// On either side a better maker gives more per unit wanted. Normalize to
// that side's best so the best bid and best ask tie, even in a crossed book.
// Ratio denominators are products of two u64s. Scaling by 2^256 separates
// unequal fractions without converting token quantities to JS numbers.
const bestScore = 1n << 256n
function side() {
  const live = new Set<Level>()
  let top: Level | undefined
  function better(a: Level, b: Level) {
    return a.give * b.want > b.give * a.want
  }
  function release(e: Level) {
    live.delete(e)
    if (top === e) top = undefined
  }
  return (entry: Level, clock: () => number) => {
    if (!live.size || (top && better(entry, top))) top = entry
    live.add(entry)
    const score = (now: number) => {
      const limit = clock() + 3
      const active = (e: Level) => e.expires > now && e.until > limit
      if (!active(entry)) return 0n
      if (!top || !active(top)) {
        top = undefined
        for (const e of live) {
          if (!active(e)) continue
          if (!top || better(e, top)) top = e
        }
      }
      if (!top) return 0n
      const n = entry.give * top.want,
        d = entry.want * top.give
      return n === d ? bestScore : (n * bestScore) / d
    }
    score.release = () => release(entry)
    return score
  }
}

export function marketPriority(
  chain: Uint8Array,
  base: number,
  quote: number,
  clock: () => number,
) {
  const asks = side(),
    bids = side()
  return (data: Uint8Array, _author: string, expires: number) => {
    const e = level(data, chain, base, quote, expires)
    if (!e) return
    const t = clock()
    if (e.issued > t + 1 || e.until <= t + 3) return
    return (e.sell === base ? asks : bids)(e, clock)
  }
}

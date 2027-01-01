// Pit orders v3 uses a PSSZ list of 1–4 PublicOffer records. A relay needs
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
    for (const row of rows) {
      const score = priority(row, author, expires)
      if (!score) {
        release()
        return
      }
      scores.push(score)
    }
    if (!consistent(rows)) {
      release()
      return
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

// Call only after each record has passed the bounded single-level parser.
export function consistent(rows: Uint8Array[]) {
  // All members must be from one signed maker with the same market,
  // direction and lifespan. Family IDs distinguish executable levels.
  let first: Uint8Array | undefined
  const families = new Set<bigint>()
  for (const row of rows) {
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
      return false
    }
    families.add(family)
    first ??= row
  }
  return true
}

export function orderPolicy() {
  return {
    revision: 1,
    ttl: 60,
    minRemainingMs: 3000,
    keep: 512,
    maxBytes: 960,
    every: 1000,
    perSecond: 100,
  }
}

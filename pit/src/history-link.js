// The reliable archive channel carries no live orders and accepts no peer-selected anchor.
const SIZE = 69
const digest = (buf) =>
  Array.from(buf, (x) => x.toString(16).padStart(2, '0')).join('')
function copyHash(bytes, i, hex) {
  if (!/^[0-9a-f]{64}$/.test(hex)) throw Error('Invalid digest')
  bytes.set(
    Uint8Array.from(hex.match(/../g), (x) => parseInt(x, 16)),
    i,
  )
}
function encode(rows, id) {
  const bytes = new Uint8Array(6 + rows.length * SIZE)
  const v = new DataView(bytes.buffer)
  v.setUint8(0, 2)
  v.setUint32(1, id, true)
  v.setUint8(5, rows.length)
  rows.forEach(({ prev, fill }, i) => {
    const a = 6 + SIZE * i
    v.setBigUint64(a, prev.seq, true)
    v.setUint32(a + 8, prev.time, true)
    copyHash(bytes, a + 12, prev.digest)
    v.setUint32(a + 44, fill.block, true)
    v.setUint32(a + 48, fill.time, true)
    v.setBigUint64(a + 52, fill.lowAtoms, true)
    v.setBigUint64(a + 60, fill.highAtoms, true)
    v.setUint8(a + 68, Number(fill.makerSellsLow))
  })
  return bytes
}
function decode(v, n) {
  if (v.byteLength !== 6 + SIZE * n) return []
  const rows = []
  for (let i = 0; i < n; i++) {
    const a = 6 + SIZE * i
    if (v.getUint8(a + 68) > 1) return []
    rows.push({
      prev: {
        seq: v.getBigUint64(a, true),
        time: v.getUint32(a + 8, true),
        digest: digest(new Uint8Array(v.buffer, a + 12, 32)),
      },
      fill: {
        block: v.getUint32(a + 44, true),
        time: v.getUint32(a + 48, true),
        lowAtoms: v.getBigUint64(a + 52, true),
        highAtoms: v.getBigUint64(a + 60, true),
        makerSellsLow: !!v.getUint8(a + 68),
      },
    })
  }
  return rows
}
export function historyLink(ch, archive) {
  let pending,
    sequence = 0,
    serving = false,
    credits = 8,
    updated = performance.now()
  const ready = () => ch.readyState === 'open' && ch.bufferedAmount < 32768
  const end = (rows) => {
    if (!pending) return
    clearTimeout(pending.timer)
    pending.resolve(rows)
    pending = null
  }
  ch.addEventListener('close', () => end([]))
  ch.binaryType = 'arraybuffer'
  ch.onmessage = async ({ data }) => {
    if (
      !(data instanceof ArrayBuffer) ||
      data.byteLength < 6 ||
      data.byteLength > 6 + 64 * SIZE
    )
      return
    const v = new DataView(data),
      op = v.getUint8(0),
      id = v.getUint32(1, true),
      n = v.getUint8(5)
    if (n > 64) return
    if (op === 2 && id === pending?.id && n <= pending.limit)
      return end(decode(v, n))
    if (op !== 1 || !n || data.byteLength !== 38 || serving || !ready()) return
    const now = performance.now()
    credits = Math.min(8, credits + (now - updated) / 125)
    updated = now
    if (credits < 1) return
    --credits
    serving = true
    try {
      const rows = await archive.page(digest(new Uint8Array(data, 6, 32)), n)
      if (ready()) ch.send(encode(rows, id))
    } catch {
    } finally {
      serving = false
    }
  }
  return {
    ready,
    page(hash, limit) {
      if (
        !ready() ||
        pending ||
        !Number.isInteger(limit) ||
        limit < 1 ||
        limit > 64
      )
        return Promise.resolve([])
      const bytes = new Uint8Array(38),
        v = new DataView(bytes.buffer)
      const id = (sequence = (sequence + 1) >>> 0)
      v.setUint8(0, 1)
      v.setUint32(1, id, true)
      v.setUint8(5, limit)
      copyHash(bytes, 6, hash)
      return new Promise((resolve) => {
        pending = { resolve, id, limit, timer: setTimeout(() => end([]), 1500) }
        try {
          ch.send(bytes)
        } catch {
          end([])
        }
      })
    },
  }
}
